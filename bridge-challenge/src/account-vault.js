// The credential and its PRF stay with the student. Only ciphertext and credential IDs persist.
import { inMemoryPersistence } from "firebase/auth";
const prefix = "bridge-challenge.vault.";
const bytes = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const encode = value => btoa(Array.from(new Uint8Array(value), c => String.fromCharCode(c)).join(""));
const challenge = () => crypto.getRandomValues(new Uint8Array(32));
export async function openVault(create, personal) {
  let ids = Object.keys(localStorage).filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length));
  if (create) {
    const credential = await navigator.credentials.create({publicKey:{
      challenge:challenge(), rp:{name:"Bridge Challenge"}, user:{id:challenge(),name:"bridge-student",displayName:"Bridge Challenge"},
      pubKeyCredParams:[{type:"public-key",alg:-7},{type:"public-key",alg:-257}],
      authenticatorSelection:{userVerification:"required", ...(personal ? {} : {authenticatorAttachment:"cross-platform"})},
      extensions:{prf:{}}
    }});
    ids = [encode(credential.rawId)];
  }
  if (!ids.length) throw Error("이 브라우저에 잠금 해제할 학습 세션이 없습니다.");
  const proof = await navigator.credentials.get({publicKey:{challenge:challenge(),userVerification:"required",
    allowCredentials:ids.map(id=>({type:"public-key",id:bytes(id)})),
    extensions:{prf:{eval:{first:new TextEncoder().encode("Bridge Challenge anonymous session v1")}}}
  }});
  const secret = proof.getClientExtensionResults().prf?.results?.first;
  if (!secret) throw Error("이 인증기는 학습 세션 잠금을 지원하지 않습니다. Google 로그인을 이용하세요.");
  const key = await crypto.subtle.importKey("raw",secret,"AES-GCM",false,["encrypt","decrypt"]);
  const storageKey = prefix+encode(proof.rawId);
  // Firebase Auth persistence adapter. Keep the SDK pinned and test before upgrading.
  return class VaultPersistence extends inMemoryPersistence {
    async _set(name,value) {
      if (!name.startsWith("firebase:authUser:")) return super._set(name,value);
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(JSON.stringify(value)));
      localStorage.setItem(storageKey,JSON.stringify([encode(iv),encode(encrypted)]));
    }
    async _get(name) {
      if (!name.startsWith("firebase:authUser:")) return super._get(name);
      const stored=localStorage.getItem(storageKey);
      if (!stored) return null;
      const [iv,data]=JSON.parse(stored);
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(iv)},key,bytes(data))));
    }
    async _remove(name) {
      if (name.startsWith("firebase:authUser:")) localStorage.removeItem(storageKey);
      else super._remove(name);
    }
  };
}
