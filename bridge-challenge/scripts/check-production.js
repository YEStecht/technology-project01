// Offline check for a trusted operator shell. Do not expose function secrets to Vite.
import { decodePem } from "../server/service-config.js";
import { createPrivateKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function productionIssues(env) {
  const issues = [];
  const project = "bridge-challenge";
  const site = env.NETLIFY_SITE_ID ?? "";
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(site)) {
    issues.push("NETLIFY_SITE_ID (expected existing project UUID)");
  }
  if (!/^[a-f\d]{64}$/i.test(env.BRIDGE_PIN_PEPPER ?? "")) issues.push("BRIDGE_PIN_PEPPER");
  try {
    const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
    if (account.type !== "service_account" || account.project_id !== project ||
        typeof account.client_email !== "string" ||
        !account.client_email.endsWith("@" + project + ".iam.gserviceaccount.com") ||
        typeof account.private_key !== "string" ||
        createPrivateKey(decodePem(account.private_key)).asymmetricKeyType !== "rsa") {
      issues.push("FIREBASE_SERVICE_ACCOUNT (type, project or signing key)");
    }
  } catch {
    // JSON/parser errors may include secret material.
    issues.push("FIREBASE_SERVICE_ACCOUNT (missing or invalid)");
  }
  for (const name of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST",
    "BRIDGE_RANKING_EMULATOR", "VITE_BRIDGE_RANKING_EMULATOR"]) {
    if (env[name]) issues.push(name + " must be unset");
  }
  if (Object.keys(env).some(k => /^VITE_.*(SERVICE_ACCOUNT|PRIVATE_KEY|PIN_PEPPER|AUTH_TOKEN)/i.test(k))) {
    issues.push("Remove client-exposed secrets");
  }
  for (const name of ["GOOGLE_CLOUD_PROJECT","GCLOUD_PROJECT"]) {
    if (env[name] && env[name] !== project) issues.push(name + " project mismatch");
  }
  return issues;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const issues = productionIssues(process.env);
  const client = readFileSync(new URL("../src/firebase-account.js",import.meta.url),"utf8");
  if (!/projectId:\s*"bridge-challenge"/.test(client) ||
      !/authDomain:\s*"bridge-challenge\.firebaseapp\.com"/.test(client)) {
    issues.push("Review client project and auth domain");
  }
  console.log("Local configuration only. No remote checks or deployment.");
  for (const issue of issues) console.error("CHECK",issue);
  if (issues.length) process.exitCode = 1;
  else console.log("Local format checks passed. Verify live settings separately.");
}
