import { FIT_VIEW } from "./editor-geometry.js";
import { GRID_SIZE } from "./bridge-model.js";
import { TRAFFIC, trafficRoute, trafficSchedule } from "./traffic.js";
import { selectTrafficVariant, trafficArt, trafficAssetUrl, trafficFrameIndex } from "./traffic-art.js";

export const EXAGGERATION = 10;
export const TRAFFIC_VISUAL_SCALE = 0.8;
export const TRAFFIC_VEHICLE_SCALE = 0.68;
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

function spriteDimensions(item, variant) {
  const [w, h] = variant.size;
  if (variant.targetHeight) {
    const height = variant.targetHeight * TRAFFIC_VISUAL_SCALE;
    return { width: (height * w) / h, height };
  }
  const width = item.width * GRID_SIZE * TRAFFIC_VEHICLE_SCALE;
  return { width, height: (width * h) / w };
}

function buildSprite(ns, item, vehicle, options) {
  const variant = selectTrafficVariant(vehicle.type, vehicle.id, options);
  const group = document.createElementNS(ns, "g");
  group.dataset.trip = vehicle.id;

  const fallback = document.createElementNS(ns, "use");
  fallback.setAttribute("href", "#traffic-sprite-" + item.id);
  const scale = variant?.targetHeight ? TRAFFIC_VISUAL_SCALE : TRAFFIC_VEHICLE_SCALE;
  fallback.setAttribute("transform", `scale(${(item.width * GRID_SIZE * scale) / 100})`);
  fallback.style.display = "none";

  if (!variant) {
    fallback.style.display = "";
    group.append(fallback);
    return { group, variant: null, images: [], fallback };
  }

  const { width, height } = spriteDimensions(item, variant);
  const x = -width * variant.anchor[0];
  const y = -height * variant.anchor[1];
  const images = variant.frames.map((file, index) => {
    const image = document.createElementNS(ns, "image");
    image.setAttribute("href", trafficAssetUrl(file));
    image.setAttribute("x", String(x));
    image.setAttribute("y", String(y));
    image.setAttribute("width", String(width));
    image.setAttribute("height", String(height));
    image.setAttribute("preserveAspectRatio", "none");
    if (index !== 0) image.style.display = "none";
    image.addEventListener("error", () => {
      group.dataset.fallback = "true";
      images.forEach(img => { img.style.display = "none"; });
      fallback.style.display = "";
    });
    group.append(image);
    return image;
  });

  group.append(fallback);
  return { group, variant, images, fallback };
}

// Purely visual extensions of the road. The worker owns every point
// between entry and exit, including both endpoints and all applied loads.
export function roadsideTraffic(design, counts) {
  const route = trafficRoute(design);
  const trips = trafficSchedule(route, counts);
  const start = route.segments[0].a, end = route.segments.at(-1).b;
  // World coordinates and simulation seconds only. Ramp for a quarter
  // second at rest, reaching the scheduled speed before the first load.
  const ramp = 0.25;
  const lead = start.x / 2 / (trips[0].item.speed * GRID_SIZE) + ramp / 2;
  const gap = (a,b) => (a.width + b.width) * GRID_SIZE * TRAFFIC_VEHICLE_SCALE / 2 + 8;
  const last = trips.at(-1);
  const bank = FIT_VIEW.width - end.x;
  const queue = trips.slice(1).reduce((sum,trip,i) => sum + gap(trips[i].item,trip.item),0);
  // Centre a group when it fits. On short banks keep the last arrival
  // clear of the support and let the front of the queue continue offstage.
  const clearance = last.item.width * GRID_SIZE * TRAFFIC_VEHICLE_SCALE / 2 + 4;
  let stop = Math.min(bank/2, Math.max(clearance,(bank-queue)/2));
  let tail = 0;
  // Make room for followers. Long queues can extend beyond the viewport.
  for (let i = trips.length - 1; i >= 0; i--) {
    const trip = trips[i];
    if (trip !== last) stop += gap(trip.item, trips[i+1].item);
    trip.stopTime = stop / (trip.item.speed * GRID_SIZE) + ramp / 2;
    tail = Math.max(tail, trip.exit + trip.stopTime - last.exit);
  }
  function at(time, active = []) {
    const visible = [...active];
    const elapsed = Math.max(0, time + lead);
    const clock = elapsed < ramp ? -lead + ramp/2 + elapsed ** 2 / (2*ramp) : time;
    let previous;
    for (const {id, item, enter, exit, stopTime} of trips) {
      const incoming = time < enter - 1e-9;
      if (!incoming && time <= exit + 1e-9) {
        // Keep the queue continuous as the preceding sprite enters the span.
        previous = { offset:(enter-clock)*item.speed*GRID_SIZE, item };
        continue;
      }
      const remaining = Math.max(0, stopTime - (time-exit));
      const parked = !incoming && remaining === 0;
      const travel = remaining < ramp ? stopTime - ramp/2 - remaining ** 2 / (2*ramp) : time-exit;
      let offset = item.speed * GRID_SIZE * (incoming ? enter-clock : travel);
      if (incoming) {
        if (previous) offset = Math.max(offset, previous.offset + gap(previous.item,item));
        previous = { offset, item };
      }
      const x = incoming ? start.x-offset : end.x+offset;
      if (x < -180 || x > FIT_VIEW.width+180) continue;
      visible.push({id, type:item.id, x, y:incoming ? start.y : end.y, angle:0, parked,
        distance:incoming ? -offset / GRID_SIZE : route.length + offset / GRID_SIZE});
    }
    return visible;
  }
  return { lead, tail, at };
}

export function createTrafficDisplay(svg, layer) {
  const ns = svg.namespaceURI;
  const defs = svg.querySelector("defs");
  for (const item of TRAFFIC) {
    if (defs.querySelector("#traffic-sprite-" + item.id)) continue;
    const art = document.createElementNS(ns, "g");
    art.id = "traffic-sprite-" + item.id;
    art.innerHTML = trafficArt(item.graphic);
    defs.append(art);
  }
  const sprites = new Map();
  return (active = [], forces = [], options = {}) => {
    const { moving = true } = options;
    if (!active.length) {
      sprites.clear();
      layer.replaceChildren();
      return;
    }
    const profiles = new Map(forces.map(f => [f.memberId, f.profile]));
    const visible = new Set(active.map(v => v.id));
    for (const [tripId, entry] of sprites) {
      if (!visible.has(tripId)) {
        entry.group.remove();
        sprites.delete(tripId);
      }
    }
    for (const vehicle of active) {
      const item = TRAFFIC.find(t => t.id === vehicle.type);
      if (!item) continue;
      let entry = sprites.get(vehicle.id);
      if (!entry) {
        entry = buildSprite(ns, item, vehicle, options);
        sprites.set(vehicle.id, entry);
        layer.append(entry.group);
      }
      if (entry.variant && entry.group.dataset.fallback !== "true") {
        const lastIndex = Number(entry.group.dataset.frameIndex ?? 0);
        const frameIndex = trafficFrameIndex(entry.variant, vehicle.distance ?? 0, moving && !vehicle.falling && !vehicle.parked, lastIndex);
        entry.group.dataset.frameIndex = String(frameIndex);
        entry.images.forEach((img, idx) => {
          img.style.display = idx === frameIndex ? "" : "none";
        });
      }
      const motion = profiles.get(vehicle.memberId)?.find(p => p.position === vehicle.position);
      const pos = Number.isFinite(vehicle.overrideX) && Number.isFinite(vehicle.overrideY)
        ? { x: vehicle.overrideX, y: vehicle.overrideY }
        : displaced(vehicle, motion);
      entry.group.setAttribute("transform", `translate(${pos.x} ${pos.y}) rotate(${vehicle.angle}) translate(0 -7)`);
    }
  };
}
