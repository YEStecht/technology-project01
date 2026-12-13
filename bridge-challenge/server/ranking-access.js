import { AccountError } from './class-accounts.js';
import { TEST_YEAR } from './ranking-core.js';

// The caller never supplies a UID, role or class. Repeat these reads in the
// write transaction because the session may have changed during replay.
export async function rankingIdentity({db,auth}, header, tx) {
  const deny = (status,code) => { throw new AccountError(status,code); };
  if (typeof header !== 'string' || !/^Bearer [\w.-]{1,8192}$/.test(header)) deny(401,'sign-in-required');
  let claims;
  try { claims = await auth.verifyIdToken(header.slice(7),true); }
  catch (error) {
    if (['auth/argument-error','auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked',
      'auth/user-disabled','auth/user-not-found'].includes(error.code)) deny(401,'sign-in-required');
    throw error;
  }
  const uid=claims?.uid;
  if (typeof uid !== 'string' || !uid || uid.includes('/')) deny(401,'sign-in-required');
  const restricted=()=>deny(403,'ranking-restricted');
  if (claims.admin || claims.teacher || ['admin','teacher'].includes(claims.role)) restricted();
  const read=path=>tx ? tx.get(db.doc(path)) : db.doc(path).get();
  const [config,teacher,admin,profile,access]=await Promise.all([
    'config/access',`teachers/${uid}`,`admins/${uid}`,`users/${uid}`,`bridgeStudentAccess/${uid}`
  ].map(read));
  if (config.data()?.rulesVersion!==2) deny(503,'unavailable');
  if (config.data()?.rankingEnabled !== true) deny(503,'ranking-disabled');
  if (teacher.exists || admin.exists) restricted();
  const p=profile.data(), a=access.data(), provider=claims.firebase?.sign_in_provider;
  if (!p || p.teacherTrial!==false || typeof p.nickname!=='string' || !p.nickname.trim() || p.nickname.length>20 ||
      (p.schoolYear!=null && p.schoolYear!==TEST_YEAR)) restricted();
  const identity={uid,nickname:p.nickname,schoolYear:TEST_YEAR};
  if (provider==='google.com' && !access.exists && !p.accountType && p.groupId===null) return identity;
  if (provider!=='custom' || !a || !Number.isInteger(a.version) || claims.bridgeStudentVersion!==a.version ||
      p.accountType!=='student' || p.groupId!==a.classId || typeof a.classId!=='string' || !/^[\w-]{1,128}$/.test(a.classId)) restricted();
  const [policy,room]=await Promise.all([read(`bridgeClassAccess/${a.classId}`),read(`bridgeClasses/${a.classId}`)]);
  if (policy.data()?.active!==true || policy.data().chapters?.chapter1!==true || room.data()?.schoolYear!==TEST_YEAR) restricted();
  return {...identity,classId:a.classId};
}
