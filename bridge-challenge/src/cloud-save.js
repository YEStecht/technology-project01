// A single writer per tab; Firestore compares revisions across devices.
export function createSave(initial, revision, commit, notify, backup, recovered) {
  const state = recovered ? JSON.parse(recovered.json) : initial;
  let serverRevision=revision, committing=false;
  let acknowledged=JSON.stringify(initial), running, timer, pendingBackup;
  function dirty() { return JSON.stringify(state)!==acknowledged; }
  if (recovered && dirty()) revision=recovered.revision;
  const backupError=()=>notify("기기 임시 저장 실패");
  function storePending() {
    pendingBackup=backup?.store(revision,JSON.stringify(state)).catch(backupError);
  }
  async function drain() {
    while (dirty()) {
      const json=JSON.stringify(state);
      if (new TextEncoder().encode(json).length>240000) throw Error("저장 용량을 초과했습니다.");
      committing=true;
      try { await commit(revision,json); }
      finally { committing=false; }
      serverRevision=++revision;
      acknowledged=json;
      // A second write may fail. Its backup must use the newly confirmed revision.
      if (dirty()) storePending();
    }
    if (backup) await backup.clear();
    if (dirty()) return drain();
    notify("저장됨");
  }
  function flush() {
    clearTimeout(timer);
    if (!running) running=drain().catch(async error=>{
      await pendingBackup;
      notify(error.message || "저장 실패 · 네트워크 확인"); throw error;
    }).finally(()=>{running=null;});
    return running;
  }
  function changed() {
    clearTimeout(timer);
    // During a commit even the original state may need a compensating write.
    if (!dirty() && !committing) {
      revision=serverRevision;
      pendingBackup=backup?.clear().catch(backupError);
      notify("저장됨");
      return;
    }
    storePending();
    notify("저장 대기");
    timer=setTimeout(()=>flush().catch(()=>{}),2000);
  }
  return {state,changed,dirty,flush};
}
