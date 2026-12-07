// Source-art landmarks measured in the 720-wide composition. Draw in world
// coordinates, so the camera moves the painted surface and the model together.
export function paintSchoolCreek(image, mission) {
  const canvas = document.createElement("canvas");
  canvas.width = 1920;
  canvas.height = 1040;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);
  ctx.imageSmoothingEnabled = false;
  const unit = image.naturalWidth / 720;
  const bottom = image.naturalHeight / unit;
  const [left, right] = mission.supports;
  const { ground, waterY } = mission.terrain;
  const [, , bedLeft, bedRight] = ground;
  const landmarks = [0, 270, 281, 425, 441, 720];
  const lerp = (a, b, t) => a + (b - a) * t;
  for (let i = 1; i < ground.length; i++) {
    const [x0, y0] = ground[i - 1], [x1, y1] = ground[i];
    for (let x = x0; x < x1; x += 0.5) {
      const t = (x - x0) / (x1 - x0);
      const y = lerp(y0, y1, t);
      const depth = (y - left.y) / (bedLeft[1] - left.y);
      const u = lerp(landmarks[i - 1], landmarks[i], t);
      const sw = (landmarks[i] - landmarks[i - 1]) / (x1 - x0) * 0.5;
      function strip(s0, s1, d0, d1) {
        if (d1 > d0) ctx.drawImage(image, u * unit, s0 * unit, sw * unit,
          (s1 - s0) * unit, x, d0, 0.5, d1 - d0);
      }
      // Keep the village and sky at their original proportions. Only the
      // foreground meadow below the village bends down toward the creek.
      const lip = lerp(285, 312, depth);
      strip(0, 195, -19, 241);
      const surface = Math.min(y, waterY);
      const shore = Math.min(lip, 300);
      strip(195, shore, 241, surface);
      if (surface < y) {
        // Sample across the water, clipping each column at the actual bed.
        // The surface stays horizontal even where it meets a sloping bank.
        const waterU = 290 + (x - bedLeft[0]) * 0.65;
        ctx.drawImage(image, waterU * unit, 301 * unit, unit * 0.5,
          10 * unit * (y - surface) / (bedRight[1] - waterY),
          x, surface, 0.5, y - surface);
      }
      if (depth > 0 && depth < 1) {
        // Expose a cut rock face on the slope. Sampling the old shoreline
        // here would carry a second diagonal stripe of water up the rock.
        const rockU = 45 + x % 130;
        ctx.drawImage(image, rockU * unit, 309 * unit, unit * 0.5,
          (bottom - 309) * unit, x, y, 0.5, 520 - y);
      } else {
        strip(lip, bottom, y, 520);
      }
    }
  }
  // Tile the approach with staggered, weathered pixel stones. The last
  // stone ends at the bearing, with its top edge flush with the deck.
  for (const [node, direction] of [[left, -1], [right, 1]]) {
    ctx.save();
    ctx.translate(node.x, node.y);
    ctx.scale(direction, 1);
    ctx.fillStyle = "#705848";
    ctx.fillRect(0, 0, 43, 6);
    for (let n = 0; n < 5; n++) {
      ctx.fillStyle = ["#bb9f79", "#c7ab85", "#af9471"][n % 3];
      ctx.fillRect(n * 9, 0, 8, 4);
      ctx.fillStyle = "#e0c9a1";
      ctx.fillRect(n * 9, 0, 6, 1);
    }
    ctx.restore();
  }
  return canvas.toDataURL();
}

let texture;
export function applySchoolCreek(art, mission) {
  art.classList.remove("school-creek");
  if (mission?.id !== "ch1-1") return;
  const original = art.getAttribute("href");
  if (!texture) {
    const image = new Image();
    image.src = original;
    texture = image.decode().then(() => paintSchoolCreek(image, mission));
  }
  texture.then(url => {
    if (art.getAttribute("href") !== original) return;
    art.setAttribute("href", url);
    art.classList.add("school-creek");
  }).catch(() => { texture = undefined; });
}
