// Once a gesture sees multiple pointers, only a fresh pointer sequence can edit.
export function createPointerInteraction({ begin, update, finish, cancel, navigate }) {
  const pointers = new Map();
  let navigating = false;
  const pair = () => [...pointers.values()].slice(0, 2);

  return {
    down(pointer) {
      pointers.set(pointer.id, pointer);
      if (pointers.size === 1) begin(pointer);
      else if (!navigating) {
        navigating = true;
        cancel();
      }
    },
    move(pointer) {
      if (!pointers.has(pointer.id)) return;
      const before = pair();
      pointers.set(pointer.id, pointer);
      if (navigating) {
        if (before.length === 2) navigate(before, pair());
      } else update(pointer);
    },
    end(pointer, canceled = false) {
      if (!pointers.delete(pointer.id)) return;
      if (!navigating) {
        if (canceled) cancel();
        else finish(pointer);
      }
      if (!pointers.size) navigating = false;
    },
    reset() {
      pointers.clear();
      navigating = false;
      cancel();
    },
    get active() { return pointers.size > 0; },
  };
}

export function pinchGeometry([a, b]) {
  return {
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
  };
}

// Screen pixels keep the tap tolerance independent of the canvas zoom.
export function eraserTap(start, target) {
  const tolerance = start.type === "touch" ? 12 : 5;
  let withinTap = true;
  function track(point) {
    if (Math.hypot(point.x - start.x, point.y - start.y) > tolerance) withinTap = false;
    return withinTap;
  }
  return {
    track,
    released(point, hit) {
      return track(point) && target && hit?.kind === target.kind && hit.id === target.id ? target : null;
    },
  };
}
