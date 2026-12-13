import { cert, initializeApp } from "firebase-admin/app";
import { AccountError } from "./class-accounts.js";

// Parser and SDK exception messages can contain credentials. Log only fixed
// stage names, and return the same generic 503 for every configuration error.
export function initializeService(env, log = console.error) {
  function fail(stage) {
    log("bridge-auth configuration: " + stage);
    throw new AccountError(503, "service-not-configured");
  }
  if (!env.FIREBASE_SERVICE_ACCOUNT) fail("account-missing");
  let account;
  try { account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT); }
  catch { fail("account-json"); }
  if (!account?.project_id || !account.client_email || typeof account.private_key !== "string") fail("account-fields");
  if (!env.BRIDGE_PIN_PEPPER) fail("pepper-missing");
  if (!/^[a-fA-F0-9]{64}$/.test(env.BRIDGE_PIN_PEPPER)) fail("pepper-format");
  let credential;
  try {
    credential = cert({ ...account, private_key: decodePem(account.private_key) });
  } catch { fail("account-cert"); }
  try {
    return initializeApp({ credential, projectId: account.project_id });
  } catch { fail("app-init"); }
}

// Some variable editors escape the PEM line breaks a second time.
export function decodePem(key) {
  return key.replace(/\\n/g, "\n");
}
