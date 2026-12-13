import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { createRankingApi } from "../../server/ranking-api.js";
import { AccountError, createClassAccounts } from "../../server/class-accounts.js";

const studentActions = new Set(["register", "login", "redeemPinReset"]);
const teacherActions = new Set(["createClass", "listClasses", "updateClass", "listStudents", "issuePinReset", "copyLegacySave"]);
const maxBody = 124000;
const maxAccountBody = 4096;
let service, ranking;

function accounts() {
  if (!service) {
    let app;
    try {
      const account = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
      if (!account.project_id || !/^[a-fA-F0-9]{64}$/.test(process.env.BRIDGE_PIN_PEPPER ?? "")) throw Error();
      app = initializeApp({ credential: cert(account), projectId: account.project_id });
    } catch {
      throw new AccountError(503, "service-not-configured");
    }
    const deps = { db: getFirestore(app), auth: getAuth(app) };
    service = createClassAccounts({ ...deps, pepper: process.env.BRIDGE_PIN_PEPPER });
    // No request field or production project can enable submission.
    const enableExperimentalSubmission = process.env.BRIDGE_RANKING_EMULATOR === "1" &&
      app.options.projectId === "demo-bridge-challenge" &&
      process.env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:18088" &&
      process.env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:9099";
    ranking = createRankingApi({ ...deps, enableExperimentalSubmission });
  }
  return service;
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

async function readInput(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    throw new AccountError(415, "invalid-input");
  }
  if (Number(request.headers.get("content-length")) > maxBody) throw new AccountError(413, "invalid-input");
  const reader = request.body?.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0, body = "";
  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > maxBody) {
        await reader.cancel();
        throw new AccountError(413, "invalid-input");
      }
      try { body += decoder.decode(value, { stream: true }); }
      catch { throw new AccountError(400, "invalid-input"); }
    }
  }
  try {
    const input = JSON.parse(body + decoder.decode());
    if (length > maxAccountBody && !(input?.action === "ranking" && input.query?.action === "submit")) throw new AccountError(413,"invalid-input");
    return input;
  }
  catch (error) {
    if (error instanceof AccountError) throw error;
    throw new AccountError(length > maxAccountBody ? 413 : 400, "invalid-input");
  }
}

export default async function handler(request, context) {
  if (request.method !== "POST") return json({ error: "method-not-allowed" }, 405);
  try {
    const input = await readInput(request);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new AccountError(400, "invalid-input");
    if (input.action === "ranking") {
      accounts();
      return json(await ranking(input.query, request.headers.get("authorization")));
    }
    if (studentActions.has(input.action)) return json(await accounts().student(input.action, input, context.ip));
    if (teacherActions.has(input.action)) return json(await accounts().teacher(input.action, input, request.headers.get("authorization")));
    return json({ error: "invalid-action" }, 400);
  } catch (error) {
    if (error instanceof AccountError) return json({ error: error.message }, error.status);
    console.error("Bridge authentication service error", String(error?.code ?? error?.name ?? "unknown"));
    return json({ error: "unavailable" }, 503);
  }
}
