import { TEST_YEAR } from "./ranking-core.js";
import { createHash, createHmac, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { promisify } from "node:util";

const derive = promisify(scrypt);
const minute = 60_000;
const resetLifetime = 15 * minute;
const day = 24 * 60 * minute;

export class AccountError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function requireValue(condition, status, code) {
  if (!condition) throw new AccountError(status, code);
}

function nicknameOf(value) {
  requireValue(typeof value === "string" && value.length <= 80, 400, "invalid-input");
  const nickname = value.normalize("NFKC").trim().replace(/\s+/gu, " ");
  requireValue(nickname.length >= 1 && nickname.length <= 20 && /^[\p{L}\p{N} _-]+$/u.test(nickname),
    400, "invalid-nickname");
  return nickname;
}

function classIdOf(value) {
  requireValue(typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value), 400, "invalid-input");
  return value;
}

function networkOf(ip) {
  if (typeof ip !== "string") return null;
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) !== 6) return null;
  const address = new URL(`http://[${ip}]`).hostname.slice(1, -1);
  if (address.startsWith("::ffff:")) {
    return address.slice(7).split(":").flatMap(part => {
      const number = parseInt(part, 16);
      return [number >> 8, number & 255];
    }).join(".");
  }
  const [first, last] = address.split("::");
  const prefix = first ? first.split(":") : [];
  if (last !== undefined) {
    const tail = last ? last.split(":") : [];
    prefix.push(...Array(8 - prefix.length - tail.length).fill("0"), ...tail);
  }
  return prefix.slice(0, 4).join(":");
}

export function createClassAccounts({ db, auth, pepper, now = Date.now, drawInt = randomInt }) {
  if (!/^[a-fA-F0-9]{64}$/.test(pepper ?? "")) throw Error("Invalid BRIDGE_PIN_PEPPER");
  const secret = Buffer.from(pepper, "hex");
  const digest = (kind, value) => createHmac("sha256", secret).update(kind).update("\0").update(value).digest("hex");
  const pinHash = async (pin, salt) => (await derive(digest("pin", pin), salt, 32, {
    N: 65_536, r: 8, p: 1, maxmem: 96 * 1024 * 1024,
  })).toString("hex");
  const equal = (a, b) => timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  async function seal(pin) {
    const salt = randomBytes(16).toString("hex");
    return { salt, hash: await pinHash(pin, salt) };
  }

  async function reserve(ref, windows, refundable = false) {
    return db.runTransaction(async tx => {
      const current = (await tx.get(ref)).data() ?? {};
      const time = now();
      const counters = windows.map(([duration, maximum], index) => {
        const saved = current.counters?.[index];
        const counter = saved?.until > time && saved.count > 0 ? saved : { until: time + duration, count: 0 };
        requireValue(counter.count < maximum, 429, "rate-limit");
        return { until: counter.until, count: counter.count + 1 };
      });
      // A PIN reset deletes the document. Never refund into a replacement
      // document, even when both windows started in the same millisecond.
      const record = { counters, expiresAt: new Date(Math.max(...counters.map(counter => counter.until))) };
      if (refundable) record.generation = current.generation ?? randomUUID();
      tx.set(ref, record);
      return record;
    });
  }

  async function student(action, input, ip) {
    requireValue(["register", "login", "redeemPinReset"].includes(action), 400, "invalid-action");
    const network = networkOf(ip);
    requireValue(network, 503, "unavailable");
    const code = typeof input.code === "string" ? input.code.trim().toUpperCase() : "";
    const nickname = nicknameOf(input.nickname);
    const attendanceNumber = typeof input.attendanceNumber === "string" && /^[1-9][0-9]?$/.test(input.attendanceNumber) ? Number(input.attendanceNumber) : null;
    requireValue(attendanceNumber !== null, 400, "invalid-attendance-number");
    requireValue(/^(?:[0-9]{6}|[A-Z0-9]{8,32})$/.test(code) && typeof input.pin === "string" && /^[0-9]{6}$/.test(input.pin),
      400, "invalid-input");
    if (action === "register") requireValue(input.pin === input.confirm, 400, "pin-mismatch");
    if (action === "redeemPinReset") {
      requireValue(typeof input.resetCode === "string" && /^[\da-fA-F]{24}$/.test(input.resetCode.trim()),
        400, "invalid-input");
    }

    const readinessRef = db.doc("config/access");
    requireValue((await readinessRef.get()).data()?.rulesVersion === 2, 503, "unavailable");
    await reserve(db.doc(`bridgeAttempts/ip-${digest("network", network)}`), [[10 * minute, 180], [day, 1000]]);
    const codeRef = db.doc(`bridgeClassCodes/${code}`);
    const classId = (await codeRef.get()).data()?.classId;
    requireValue(classId, 401, "invalid-credentials");
    const accessRef = db.doc(`bridgeClassAccess/${classId}`);
    requireValue((await accessRef.get()).data()?.active === true, 401, "invalid-credentials");
    const nameKey = createHash("sha256").update(nickname.toLowerCase()).digest("hex");
    const nameRef = db.doc(`bridgeClasses/${classId}/names/${nameKey}`);
    const numberRef = db.doc(`bridgeClasses/${classId}/attendance/${attendanceNumber}`);
    const existingUid = (await nameRef.get()).data()?.uid;

    async function validateClass(tx) {
      requireValue((await tx.get(readinessRef)).data()?.rulesVersion === 2, 503, "unavailable");
      requireValue((await tx.get(codeRef)).data()?.classId === classId &&
        (await tx.get(accessRef)).data()?.active === true, 401, "invalid-credentials");
    }

    if (action === "register") {
      requireValue(!existingUid, 409, "nickname-taken");
      const uid = `student_${randomUUID()}`;
      const pin = await seal(input.pin);
      await db.runTransaction(async tx => {
        await validateClass(tx);
        const room = (await tx.get(db.doc(`bridgeClasses/${classId}`))).data();
        requireValue(room, 401, "invalid-credentials");
        requireValue(!(await tx.get(nameRef)).exists, 409, "nickname-taken");
        requireValue(!(await tx.get(numberRef)).exists, 409, "attendance-taken");
        tx.create(numberRef, { uid });
        tx.create(nameRef, { uid });
        tx.create(db.doc(`bridgeStudentSecrets/${uid}`), { pin });
        tx.create(db.doc(`bridgeStudentAccess/${uid}`), { classId, version: 1 });
        tx.create(db.doc(`users/${uid}`), { nickname, groupId: classId, teacherTrial: false, accountType: "student", attendanceNumber, schoolYear: room.schoolYear ?? null });
      });
      return token(uid, 1);
    }

    const limits = [[15 * minute, 6], [day, 20]];
    if (!existingUid && action === "login") {
      // Match the failure and throttling responses for unknown nicknames.
      const missing = digest("missing", classId + ":" + nameKey);
      await reserve(db.doc(`bridgeAttempts/missing-${missing}`), limits);
      await pinHash(input.pin, missing.slice(0,32));
    }
    requireValue(existingUid, 401, "invalid-credentials");
    const attemptType = action === "redeemPinReset" ? "reset" : "pin";
    const attemptRef = db.doc(`bridgeAttempts/${attemptType}-${existingUid}`);
    const reservation = await reserve(attemptRef, limits, action === "login");
    const secretRef = db.doc(`bridgeStudentSecrets/${existingUid}`);
    const studentRef = db.doc(`bridgeStudentAccess/${existingUid}`);
    const studentAccess = (await studentRef.get()).data();
    requireValue(studentAccess?.classId === classId, 401, "invalid-credentials");

    async function bindAttendance(tx) {
      const profileRef = db.doc(`users/${existingUid}`);
      const profile = (await tx.get(profileRef)).data();
      const number = (await tx.get(numberRef)).data();
      requireValue(profile?.accountType === "student" && profile.teacherTrial === false && profile.groupId === classId, 401, "invalid-credentials");
      requireValue(profile.attendanceNumber == null || profile.attendanceNumber === attendanceNumber, 401, "invalid-credentials");
      requireValue(!number || number.uid === existingUid, 409, "attendance-taken");
      if (!number) tx.create(numberRef, { uid: existingUid });
      if (profile.attendanceNumber == null) tx.update(profileRef, { attendanceNumber });
    }

    if (action === "login") {
      const saved = (await secretRef.get()).data()?.pin;
      requireValue(saved && equal(saved.hash, await pinHash(input.pin, saved.salt)), 401, "invalid-credentials");
      await db.runTransaction(async tx => {
        await validateClass(tx);
        const current = (await tx.get(studentRef)).data();
        requireValue(current?.classId === classId && current.version === studentAccess.version, 401, "invalid-credentials");
        const attempts = (await tx.get(attemptRef)).data();
        await bindAttendance(tx);
        // Reserve before hashing, refund exactly this login in the same
        // transaction as attendance validation. Other attempts remain charged.
        if (attempts?.generation === reservation.generation) {
          const counters = attempts.counters.map((counter, i) =>
            counter.until === reservation.counters[i].until && counter.count > 0
              ? { ...counter, count: counter.count - 1 } : counter);
          tx.update(attemptRef, { counters });
        }
      });
      return token(existingUid, studentAccess.version);
    }

    const resetHash = digest("reset", input.resetCode.trim().toLowerCase());
    const validReset = reset => reset && reset.expiresAt > now() && equal(reset.hash, resetHash);
    requireValue(validReset((await secretRef.get()).data()?.reset), 401, "invalid-reset");
    const pin = await seal(input.pin);
    const version = await db.runTransaction(async tx => {
      await validateClass(tx);
      const current = (await tx.get(studentRef)).data();
      const saved = (await tx.get(secretRef)).data();
      requireValue(current?.classId === classId && current.version === studentAccess.version && validReset(saved?.reset), 401, "invalid-reset");
      await bindAttendance(tx);
      tx.set(secretRef, { pin });
      tx.update(studentRef, { version: current.version + 1 });
      // Give the student a fresh login budget after successful recovery.
      tx.delete(db.doc(`bridgeAttempts/pin-${existingUid}`));
      return current.version + 1;
    });
    return token(existingUid, version);
  }

  async function token(uid, version) {
    const customToken = await auth.createCustomToken(uid, { bridgeStudentVersion: version });
    return { customToken };
  }

  async function googleUser(header) {
    requireValue(typeof header === "string" && /^Bearer [\w.-]{1,8192}$/.test(header), 401, "sign-in-required");
    let claims;
    try {
      claims = await auth.verifyIdToken(header.slice(7), true);
    } catch (error) {
      if (["auth/argument-error", "auth/invalid-id-token", "auth/id-token-expired", "auth/id-token-revoked",
        "auth/user-disabled", "auth/user-not-found"].includes(error.code)) {
        throw new AccountError(401, "sign-in-required");
      }
      throw error;
    }
    requireValue(claims.firebase?.sign_in_provider === "google.com", 403, "teacher-required");
    return claims.uid;
  }

  async function teacher(action, input, header) {
    const uid = await googleUser(header);
    // The presentation filter can only narrow the teacher's existing access.
    const testOnly = input.schoolYear === TEST_YEAR;
    requireValue(input.schoolYear === undefined || testOnly, 400, "invalid-input");
    const role = db.doc(`teachers/${uid}`);
    async function assertApproved(tx) {
      const [teacher,student] = await Promise.all([tx.get(role),tx.get(db.doc(`bridgeStudentAccess/${uid}`))]);
      requireValue(teacher.exists && !student.exists, 403, "teacher-required");
    }

    if (action === "listClasses") {
      return db.runTransaction(async tx => {
        await assertApproved(tx);
        const classes = await tx.get(db.collection("bridgeClasses").where("teacherUid", "==", uid));
        return { classes: classes.docs.filter(doc => !testOnly || doc.data().schoolYear === TEST_YEAR).map(doc => ({ ...doc.data(), id: doc.id })) };
      });
    }

    if (action === "createClass") {
      const name = className(input.name);
      const id = randomUUID();
      for (let attempt = 0; attempt < 3; attempt++) {
        const code = String(drawInt(1_000_000)).padStart(6, "0");
        const codeRef = db.doc(`bridgeClassCodes/${code}`);
        const policy = { active: true, chapters: { chapter1: true, chapter2: false, chapter3: false }, freeDesign: true };
        const room = { teacherUid: uid, code, name, schoolYear: TEST_YEAR, ...policy };
        const created = await db.runTransaction(async tx => {
          await assertApproved(tx);
          if ((await tx.get(codeRef)).exists) return false;
          tx.create(codeRef, { classId: id });
          tx.create(db.doc(`bridgeClasses/${id}`), room);
          tx.create(db.doc(`bridgeClassAccess/${id}`), policy);
          return true;
        });
        if (created) return { class: { id, ...room } };
      }
      throw new AccountError(503, "unavailable");
    }

    const id = classIdOf(input.classId);
    const classRef = db.doc(`bridgeClasses/${id}`);
    const ownedClass = async tx => {
      await assertApproved(tx);
      const room = (await tx.get(classRef)).data();
      requireValue(room?.teacherUid === uid && (!testOnly || room.schoolYear === TEST_YEAR), 404, "class-not-found");
      return room;
    };

    if (action === "updateClass") {
      return db.runTransaction(async tx => {
        const room = await ownedClass(tx);
        const name = input.name === undefined ? room.name : className(input.name);
        const active = flag(input.active, room.active);
        const freeDesign = flag(input.freeDesign, room.freeDesign);
        const chapters = { ...room.chapters };
        if (input.chapters !== undefined) {
          requireValue(input.chapters && typeof input.chapters === "object" && !Array.isArray(input.chapters), 400, "invalid-input");
          for (const [chapter, enabled] of Object.entries(input.chapters)) {
            requireValue(Object.hasOwn(chapters, chapter) && typeof enabled === "boolean", 400, "invalid-input");
            chapters[chapter] = enabled;
          }
        }
        const policy = { active, chapters, freeDesign };
        const updated = { ...room, name, ...policy };
        tx.set(classRef, updated);
        tx.set(db.doc(`bridgeClassAccess/${id}`), policy);
        return { class: { id, ...updated } };
      });
    }

    if (action === "listStudents") {
      return db.runTransaction(async tx => {
        const room = await ownedClass(tx);
        const [roster, access] = await Promise.all([
          tx.get(db.collection("users").where("groupId", "==", id)),
          tx.get(db.collection("bridgeStudentAccess").where("classId", "==", id))
        ]);
        const enrolled = new Set(access.docs.map(doc => doc.id));
        return { students: roster.docs.flatMap(doc => {
          const { nickname, accountType, teacherTrial, attendanceNumber, schoolYear } = doc.data();
          if (room.schoolYear === TEST_YEAR && schoolYear != null && schoolYear !== TEST_YEAR) return [];
          return enrolled.has(doc.id) && accountType === "student" && teacherTrial === false ? [{ uid: doc.id, nickname, attendanceNumber: attendanceNumber ?? null }] : [];
        }) };
      });
    }

    const studentUid = classIdOf(input.studentUid);
    const studentRef = db.doc(`bridgeStudentAccess/${studentUid}`);
    if (action === "copyLegacySave") {
      const legacyUid = classIdOf(input.legacyUid);
      await db.runTransaction(async tx => {
        await ownedClass(tx);
        const student = (await tx.get(studentRef)).data();
        requireValue(student?.classId === id, 404, "student-not-found");
        const legacy = (await tx.get(db.doc(`users/${legacyUid}`))).data();
        requireValue(typeof legacy?.groupId === "string" && typeof legacy.joinCode === "string" &&
          legacy.teacherTrial === false && !legacy.accountType, 404, "legacy-save-not-found");
        const group = (await tx.get(db.doc(`groups/${legacy.groupId}`))).data();
        requireValue(group?.teacherUid === uid, 404, "legacy-save-not-found");
        const account = await auth.getUser(legacyUid).catch(error => {
          if (error.code !== "auth/user-not-found") throw error;
          return null;
        });
        requireValue(!account?.providerData.length, 404, "legacy-save-not-found");
        const source = (await tx.get(db.doc(`users/${legacyUid}/saves/chapter1`))).data();
        const destination = db.doc(`users/${studentUid}/saves/chapter1`);
        const migration = db.doc(`bridgeLegacyMigrations/${legacyUid}`);
        const previous = (await tx.get(migration)).data();
        if (previous?.studentUid === studentUid) return;
        requireValue(!previous && !(await tx.get(destination)).exists, 409, "save-already-exists");
        requireValue(typeof source?.json === "string", 404, "legacy-save-not-found");
        tx.create(destination, { revision: 1, json: source.json });
        tx.create(migration, { studentUid, classId: id });
      });
      return { copied: true };
    }

    requireValue(action === "issuePinReset", 400, "invalid-action");
    const secretRef = db.doc(`bridgeStudentSecrets/${studentUid}`);
    const resetCode = randomBytes(12).toString("hex").toUpperCase();
    return db.runTransaction(async tx => {
      const room = await ownedClass(tx);
      if (room.schoolYear === TEST_YEAR) {
        const profile = (await tx.get(db.doc(`users/${studentUid}`))).data();
        requireValue(profile?.groupId === id && profile.accountType === "student" && profile.teacherTrial === false &&
          (profile.schoolYear == null || profile.schoolYear === TEST_YEAR), 404, "student-not-found");
      }
      const access = (await tx.get(studentRef)).data();
      requireValue(access?.classId === id, 404, "student-not-found");
      const expiresAt = now() + resetLifetime;
      tx.set(secretRef, { reset: { hash: digest("reset", resetCode.toLowerCase()), expiresAt } });
      tx.update(studentRef, { version: access.version + 1 });
      return { resetCode, expiresAt };
    });
  }

  return { student, teacher };
}

function className(value) {
  requireValue(typeof value === "string", 400, "invalid-input");
  const name = value.trim();
  requireValue(name.length >= 1 && name.length <= 80 && !/[\p{C}]/u.test(name), 400, "invalid-input");
  return name;
}

function flag(value, fallback) {
  if (value === undefined) return fallback;
  requireValue(typeof value === "boolean", 400, "invalid-input");
  return value;
}
