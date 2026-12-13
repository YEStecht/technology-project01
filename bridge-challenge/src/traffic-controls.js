import { DEFAULT_TRAFFIC, MAX_COUNT, TRAFFIC } from "./traffic.js";
import { trafficArt } from "./traffic-art.js";

export function trafficInventory(container, counter, change, initial = DEFAULT_TRAFFIC) {
  const counts = { ...initial };
  let locked = false;
  const slots = TRAFFIC.map(item => {
    const slot = document.createElement("div");
    slot.className = "traffic-item";
    slot.innerHTML = `<svg viewBox="-52 -88 104 90" aria-hidden="true">${trafficArt(item.graphic)}</svg>
      <strong>${item.name}</strong><div><button aria-label="${item.name} 줄이기">−</button>
      <output aria-label="${item.name} 수량"></output><button aria-label="${item.name} 늘리기">+</button></div>`;
    const buttons = slot.querySelectorAll("button");
    buttons.forEach((button, index) => button.onclick = () => {
      if (button.disabled || locked) return;
      counts[item.id] = (counts[item.id] ?? 0) + (index ? 1 : -1);
      update();
      change();
    });
    container.append(slot);
    return { id: item.id, buttons, output: slot.querySelector("output") };
  });
  function update() {
    let total = 0;
    for (const { id, buttons, output } of slots) {
      const n = counts[id] ?? 0;
      total += n;
      output.value = n;
      buttons[0].disabled = locked || n === 0;
      buttons[1].disabled = locked || n === MAX_COUNT;
    }
    counter.textContent = total;
  }
  update();
  return { counts, setCounts(next) {
    for (const { id } of slots) counts[id] = next[id] ?? 0;
    update();
  }, lock(value) { locked = value; update(); } };
}

// Keep at most one request in flight. A slow device can drop pictures but never
// a load case. Terminating the worker also cancels an instant-result request.
export function playTraffic(design, counts, speed, onReady, onFrame, onError, modeId = "free", toolOrder) {
  const worker = new Worker(new URL("./traffic-worker.js", import.meta.url), { type: "module" });
  let handle, approach, clock = 0, last, stopped = false;
  let paused = false, pending, waiting = true;
  function stop() {
    stopped = true;
    cancelAnimationFrame(handle);
    worker.terminate();
  }
  function advance(now) {
    if (paused || stopped) return;
    waiting = true;
    const rate = speed();
    if (last !== undefined) clock += Math.min((now - last) / 1000, 0.2) * (rate === "2" ? 2 : 1);
    last = now;
    if (clock < 0 && rate !== "instant") {
      waiting = false;
      approach.draw(clock);
      handle = requestAnimationFrame(advance);
      return;
    }
    worker.postMessage({ until: rate === "instant" ? Infinity : clock });
  }
  function receive(data) {
    if (stopped) return;
    waiting = false;
    if (paused) { pending = data; return; }
    if (data.error) { stop(); onError(data.error); return; }
    if (data.ready) {
      approach = onReady(data);
      if (approach?.lead) clock = -approach.lead;
    } else {
      onFrame(data);
      if (data.done) { stop(); return; }
    }
    handle = requestAnimationFrame(advance);
  }
  worker.onmessage = ({data}) => receive(data);
  worker.onerror = () => {
    if (stopped) return;
    stop();
    onError({ passed: false, analysisStatus: "error", failureDetails: [],
      failureReasons: ["실험 계산을 완료하지 못했어요."] });
  };
  const { nodes, members, piers } = design;
  worker.postMessage({ design: { nodes, members, piers }, counts, modeId, toolOrder });
  return Object.assign(stop, {
    pause() {
      paused = true;
      cancelAnimationFrame(handle);
      last = undefined;
    },
    resume() {
      if (!paused || stopped) return;
      paused = false;
      if (pending) {
        const data = pending;
        pending = undefined;
        receive(data);
      } else if (!waiting) handle = requestAnimationFrame(advance);
    },
  });
}
