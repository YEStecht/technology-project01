// A single writer per tab; Firestore compares revisions across devices.
export function createSave(initial, revision, commit, notify, backup, recovered) {
  const state = recovered ? JSON.parse(recovered.json) : initial;
  if (recovered) revision=recovered.revision;
  let acknowledged=JSON.stringify(initial), running, timer;
  function dirty() { return JSON.stringify(state)!==acknowledged; }
  async function drain() {
    while (dirty()) {
      const json=JSON.stringify(state);
      if (new TextEncoder().encode(json).length>240000) throw Error("저장 용량을 초과했습니다.");
      await commit(revision,json);
      revision++;
      acknowledged=json;
    }
    if (backup) await backup.clear();
    notify("저장됨");
  }
  function flush() {
    clearTimeout(timer);
    if (!running) running=drain().catch(error=>{
      notify(error.message || "저장 실패 · 네트워크 확인"); throw error;
    }).finally(()=>{running=null;});
    return running;
  }
  function changed() {
    clearTimeout(timer);
    if (!dirty()) return;
    backup?.store(revision,JSON.stringify(state)).catch(()=>notify("기기 임시 저장 실패"));
    notify("저장 대기");
    timer=setTimeout(()=>flush().catch(()=>{}),2000);
  }
  return {state,changed,dirty,flush};
}
