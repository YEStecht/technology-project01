import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { productionIssues } from "../scripts/check-production.js";

test("offline production check rejects missing settings without returning secret input",()=>{
  const marker = randomUUID();
  const issues = productionIssues({FIREBASE_SERVICE_ACCOUNT:marker,BRIDGE_PIN_PEPPER:marker});
  const report = issues.join("\n");
  for (const name of ["NETLIFY_SITE_ID","BRIDGE_PIN_PEPPER","FIREBASE_SERVICE_ACCOUNT"]) {
    assert.ok(report.includes(name));
  }
  assert.ok(!report.includes(marker));
});

test("offline production check rejects mixed projects, emulator settings and client secrets",()=>{
  const {privateKey} = generateKeyPairSync("rsa",{modulusLength:2048});
  const account = {type:"service_account",project_id:"bridge-challenge",
    client_email:"fixture@bridge-challenge.iam.gserviceaccount.com",
    private_key:privateKey.export({type:"pkcs8",format:"pem"})};
  const env = {NETLIFY_SITE_ID:randomUUID(),BRIDGE_PIN_PEPPER:randomBytes(32).toString("hex"),
    FIREBASE_SERVICE_ACCOUNT:JSON.stringify(account)};
  assert.deepEqual(productionIssues(env),[]);
  for (const name of ["GCLOUD_PROJECT","GOOGLE_CLOUD_PROJECT","FIRESTORE_EMULATOR_HOST",
    "FIREBASE_AUTH_EMULATOR_HOST","BRIDGE_RANKING_EMULATOR","VITE_BRIDGE_RANKING_EMULATOR",
    "VITE_BRIDGE_PIN_PEPPER","VITE_FIREBASE_SERVICE_ACCOUNT"]) {
    assert.ok(productionIssues({...env,[name]:"unexpected"}).length,name);
  }
  for (const patch of [{project_id:"other"},{private_key:"invalid"},{client_email:"invalid"}]) {
    assert.ok(productionIssues({...env,FIREBASE_SERVICE_ACCOUNT:JSON.stringify({...account,...patch})}).length);
  }
});
