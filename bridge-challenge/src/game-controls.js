let audio, muted = false;
try { muted = localStorage.getItem("bridge-challenge.muted") === "1"; } catch {}
const notes = {talk:[420], place:[300,470], erase:[250,170], pier:[150,280], arrival:[520,690],
  break:[140,75], fail:[260,170], approved:[440,660], chapter:[440,550,660,880]};

export function sound(event) {
  if (!audio || muted || audio.state !== "running") return;
  try {
    notes[event].forEach((hz,i)=>{
      const oscillator=audio.createOscillator(), gain=audio.createGain();
      const at=audio.currentTime+i*.075;
      oscillator.frequency.value=hz;
      gain.gain.setValueAtTime(.0001,at);
      gain.gain.exponentialRampToValueAtTime(event==="talk"?.015:.043,at+.008);
      gain.gain.exponentialRampToValueAtTime(.0001,at+.07);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(at); oscillator.stop(at+.08);
    });
  } catch { /* Audio is optional. */ }
}
export function installControls({suspend, resume}) {
  function unlock() {
    if(muted) return;
    try {
      audio ??= new AudioContext();
      if(audio.state==="suspended") audio.resume().catch(()=>{});
    } catch {}
  }
  document.addEventListener("pointerdown",unlock);
  document.addEventListener("keydown",unlock);
  const button=document.querySelector("#sound-switch");
  function display() {button.textContent=muted?"♪ 꺼짐":"♪ 소리";button.setAttribute("aria-pressed",String(!muted));}
  button.onclick=()=>{
    muted=!muted;
    try {localStorage.setItem("bridge-challenge.muted",muted?"1":"0");} catch {}
    display(); unlock(); sound("place");
  };
  display();
  const full=document.querySelector("#fullscreen");
  wireFullscreen(document,full,screen.orientation);
  const gate=document.querySelector("#rotation-gate");
  const portrait=matchMedia("(orientation:portrait) and (pointer:coarse), (orientation:portrait) and (max-width:600px)");
  const title=gate.querySelector("h2"), help=gate.querySelector("p"), next=gate.querySelector("button");
  let interrupted=false;
  function sync() {
    if (portrait.matches) {
      interrupted=suspend() || interrupted;
      title.textContent="기기를 가로로 돌려 주세요";
      help.hidden=false;
      next.hidden=true;
      if (!gate.open) gate.showModal();
    } else if (interrupted) {
      title.textContent="통행 실험이 일시 정지됐어요";
      help.hidden=true;
      next.hidden=false;
      next.focus();
    } else if (gate.open) gate.close();
  }
  gate.addEventListener("cancel", event=>event.preventDefault());
  next.onclick=()=>{
    if (portrait.matches) return;
    interrupted=false;
    gate.close();
    resume();
  };
  portrait.addEventListener("change", sync);
  sync();
}

export function wireFullscreen(doc, button, orientation) {
  button.disabled=!doc.fullscreenEnabled;
  function sync() {
    const active=Boolean(doc.fullscreenElement);
    button.setAttribute("aria-pressed",String(active));
    button.title=active ? "전체 화면 해제" : "전체 화면";
    button.setAttribute("aria-label",button.title);
    button.textContent=active ? "⛶ 해제" : "⛶ 전체 화면";
  }
  button.onclick=async()=>{
    try {
      if (doc.fullscreenElement) await doc.exitFullscreen();
      else {
        await doc.documentElement.requestFullscreen();
        if (doc.fullscreenElement) await orientation?.lock?.("landscape").catch(()=>{});
      }
    } catch { button.title="일반 창에서 계속 플레이할 수 있어요."; }
  };
  doc.addEventListener("fullscreenchange",sync);
  sync();
}
