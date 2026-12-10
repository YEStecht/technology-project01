// Keep the decryption key in an owner-only Firestore document. No key survives a lock in the browser.
import { doc,runTransaction } from "firebase/firestore";
const encode=data=>Array.from(new Uint8Array(data),b=>b.toString(16).padStart(2,"0")).join("");
const decode=data=>Uint8Array.from(data.match(/../g),b=>parseInt(b,16));
export async function openBackup(db,uid,saveSlot="chapter1") {
  const ref=doc(db,"users",uid,"private","backupKey");
  const hex=await runTransaction(db, async tx=>{
    const current=await tx.get(ref);
    if(current.exists()) return current.get("key");
    const key=encode(crypto.getRandomValues(new Uint8Array(32)));
    tx.set(ref,{key});return key;
  });
  const key=await crypto.subtle.importKey("raw",decode(hex),"AES-GCM",false,["encrypt","decrypt"]);
  // Separate tabs have independent pending snapshots. Never discard a sibling tab's edits.
  const prefix=(saveSlot==="teacher-demo"?"bridge-challenge.demo.pending.":"bridge-challenge.pending.")+uid+".";
  const tab=sessionStorage.getItem(prefix) || crypto.randomUUID();
  sessionStorage.setItem(prefix,tab);
  const slot=prefix+tab;
  let pending=Promise.resolve();
  async function read(name) {
    const [iv,blob]=JSON.parse(localStorage.getItem(name));
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(iv)},key,decode(blob))));
  }
  return {
    async keepCopyAndRestart(){await pending;sessionStorage.removeItem(prefix);},
    async recover(){return localStorage.getItem(slot) ? read(slot) : null;},
    async copies(){return Promise.all(Object.keys(localStorage).filter(k=>k.startsWith(prefix)).map(read));},
    store(revision,json) {
      pending=pending.catch(()=>{}).then(async()=>{
        const iv=crypto.getRandomValues(new Uint8Array(12));
        const data=new TextEncoder().encode(JSON.stringify({revision,json}));
        const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,data);
        localStorage.setItem(slot,JSON.stringify([encode(iv),encode(cipher)]));
      });
      return pending;
    },
    async clear(){await pending;localStorage.removeItem(slot);}
  };
}
