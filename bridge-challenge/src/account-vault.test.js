import test from "node:test";
import assert from "node:assert/strict";
import {openVault} from "./account-vault.js";
test("anonymous persistence reopens with the same PRF and rejects a different secret",async t=>{
  const stored={};
  const storage=new Proxy(stored,{get:(o,k)=>k==="setItem" ? (key,v)=>o[key]=v :
    k==="getItem" ? key=>o[key]??null : k==="removeItem" ? key=>delete o[key] : o[k]});
  const rawId=new Uint8Array([1,2,3]);
  let first=crypto.getRandomValues(new Uint8Array(32));
  const credentials={create:async()=>({rawId}),get:async()=>({rawId,getClientExtensionResults:()=>({prf:{results:{first}}})})};
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:storage});
  Object.defineProperty(navigator,"credentials",{configurable:true,value:credentials});
  t.after(()=>{delete globalThis.localStorage;delete navigator.credentials;});
  const Vault=await openVault(true,false), slot="firebase:authUser:test:class";
  await new Vault()._set(slot,{uid:"private-fixture",refreshToken:"test-token"});
  assert.ok(!JSON.stringify(stored).includes("test-token"));
  const Resume=await openVault(false,false);
  assert.equal((await new Resume()._get(slot)).uid,"private-fixture");
  first=crypto.getRandomValues(new Uint8Array(32));
  const Other=await openVault(false,false);
  await assert.rejects(new Other()._get(slot));
});
