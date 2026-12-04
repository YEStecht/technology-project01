import { GRID_SIZE } from "./bridge-model.js";
import { TRAFFIC } from "./traffic.js";
import { trafficArt } from "./traffic-art.js";

export const EXAGGERATION = 10;
export function displaced(point, motion) {
  const scale = GRID_SIZE * EXAGGERATION;
  return { x: point.x + (motion?.x ?? 0) * scale, y: point.y + (motion?.y ?? 0) * scale };
}

export function roadPoints(a, b, profile) {
  return profile.map(motion => displaced({
    x: a.x + (b.x - a.x) * motion.position,
    y: a.y + (b.y - a.y) * motion.position,
  }, motion));
}

export function createTrafficDisplay(svg, layer) {
  const ns = svg.namespaceURI;
  const defs = svg.querySelector("defs");
  for (const item of TRAFFIC) {
    const art = document.createElementNS(ns, "g");
    art.id = "traffic-sprite-" + item.id;
    art.innerHTML = trafficArt(item.graphic);
    defs.append(art);
  }
  return (active = [], forces = []) => {
    const profiles = new Map(forces.map(f => [f.memberId, f.profile]));
    const visible = new Set(active.map(v => v.id));
    for (const sprite of [...layer.children]) if (!visible.has(sprite.dataset.trip)) sprite.remove();
    for (const vehicle of active) {
      const item = TRAFFIC.find(t => t.id === vehicle.type);
      let sprite = layer.querySelector('[data-trip="' + vehicle.id + '"]');
      if (!sprite) {
        sprite = document.createElementNS(ns, "use");
        sprite.dataset.trip = vehicle.id;
        sprite.setAttribute("href", "#traffic-sprite-" + item.id);
        layer.append(sprite);
      }
      const motion = profiles.get(vehicle.memberId)?.find(p => p.position === vehicle.position);
      const { x, y } = displaced(vehicle, motion);
      sprite.setAttribute("transform", `translate(${x} ${y}) rotate(${vehicle.angle}) translate(0 -6) scale(${item.width * GRID_SIZE / 100})`);
    }
  };
}
