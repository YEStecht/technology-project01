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
export function installControls() {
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
  full.disabled=!document.fullscreenEnabled;
  full.onclick=async()=>{
    try {
      if(document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {full.title="이 환경에서는 창 크기로 계속 플레이할 수 있어요.";}
  };
  document.addEventListener("fullscreenchange",()=>{
    full.textContent=document.fullscreenElement?"⛶ 해제":"⛶ 전체 화면";
    full.setAttribute("aria-pressed",String(Boolean(document.fullscreenElement)));
  });
}
