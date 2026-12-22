// Shape of the Vågen stand: one 5 mm ribbon folded into loops. Seen from the
// end, the ribbon goes up into a narrow top loop, down into a slot that holds a
// board, up into the next top loop, and so on. All sizes are in millimetres.
//
//   x: along the stand, from the left end
//   y: up from the table
//   z: through the stand, front (0) to back (DEPTH)

export const THICKNESS = 5; // ribbon wall
export const TOP_GAP = 5; // inside width of every top loop
export const TALL_H = 75; // height of a tall loop
export const SHORT_H = 55; // height of a short loop
export const DEPTH = 100; // front to back
export const CHAMFER = 1; // 45° bevel on every outside edge
export const MAX_SLOTS = 8;
export const MAX_BOTTOM_R = 15; // wider slots get a flat bottom instead of a deeper half-circle

/** Overall length of a stand with `slots` slots that are all `width` wide. */
export function standLength(slots, width) {
  return wallsAndGaps(slots) + slots * width;
}

/** Overall length of a stand with these slot widths. */
export function standLengthOf(widths) {
  return wallsAndGaps(widths.length) + widths.reduce((a, w) => a + w, 0);
}

/** Length taken by everything except the slots: 2 walls per top loop, plus each loop's gap. */
export function wallsAndGaps(slots) {
  return (2 * slots + 2) * THICKNESS + (slots + 1) * TOP_GAP;
}

/** Loop height for top loop `b`: the first `tall` loops from the left are tall. */
export function loopHeight(b, tall) {
  return b < tall ? TALL_H : SHORT_H;
}

/**
 * The stand's end profile as a closed polygon.
 *
 * @param widths  slot widths, left to right
 * @param heights height of each top loop (one more than there are slots)
 * @param seg     points per half-circle
 * @param inset   shrink the outline by this much (used for the bevelled face)
 * @param foot    size of the bevel cut off the two bottom corners of each end wall
 * @returns {{pts: number[][], length: number, slotStarts: number[]}}
 */
export function ribbonProfile(widths, heights, seg = 16, inset = 0, foot = 0) {
  const d = inset;
  const n = widths.length;

  // Left edge of every wall. Walls come in pairs around each top loop,
  // with a slot between the pairs.
  const wallX = [0];
  for (let i = 1; i < 2 * n + 2; i++) {
    wallX[i] = wallX[i - 1] + THICKNESS + (i % 2 ? TOP_GAP : widths[i / 2 - 1]);
  }

  const rIn = TOP_GAP / 2;
  const rOut = rIn + THICKNESS;
  // Height where a wall stops being straight and the top loop's arc starts.
  const straightTop = (b) => heights[b] - (rIn + THICKNESS);

  const arc = (cx, cy, r, a0, a1) => {
    const pts = [];
    for (let s = 1; s <= seg; s++) {
      const a = a0 + ((a1 - a0) * s) / seg;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  };

  // Bottom of a slot: two quarter-circles of radius R, joined by a flat
  // stretch when the slot is wider than 2R. `inner` walks the inside of the
  // slot left to right; otherwise the underside right to left.
  const slotBottom = (cx, w, inner) => {
    const R = Math.min(w / 2, MAX_BOTTOM_R);
    const cy = R + THICKNESS;
    const flat = w - 2 * R;
    const cl = cx - w / 2 + R;
    const cr = cx + w / 2 - R;
    const half = Math.max(1, Math.round(seg / 2));
    // Without a flat stretch the two quarters meet; skip the shared point.
    const s0 = flat > 1e-6 ? 0 : 1;
    const pts = [];
    if (inner) {
      const r = R + d;
      for (let s = 1; s <= half; s++) {
        const a = Math.PI + ((Math.PI / 2) * s) / half;
        pts.push([cl + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      for (let s = s0; s <= half; s++) {
        const a = 1.5 * Math.PI + ((Math.PI / 2) * s) / half;
        pts.push([cr + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
    } else {
      const r = R + THICKNESS - d;
      for (let s = 1; s <= half; s++) {
        const a = ((-Math.PI / 2) * s) / half;
        pts.push([cr + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      for (let s = s0; s <= half; s++) {
        const a = -Math.PI / 2 - ((Math.PI / 2) * s) / half;
        pts.push([cl + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
    }
    return pts;
  };
  const slotBottomY = (w) => Math.min(w / 2, MAX_BOTTOM_R) + THICKNESS;

  // Bottom-left corner of the left end wall.
  const pts = foot > 0 ? [[d + foot, d], [d, d + foot]] : [[d, d]];

  // Walk the top surface left to right: over each top loop, down into each slot.
  for (let b = 0; b <= n; b++) {
    const h = straightTop(b);
    const cx = wallX[2 * b] + THICKNESS + rIn;
    pts.push([wallX[2 * b] + d, h], ...arc(cx, h, rOut - d, Math.PI, 0));
    if (b < n) {
      const w = widths[b];
      const slotCx = wallX[2 * b + 1] + THICKNESS + w / 2;
      pts.push([wallX[2 * b + 1] + THICKNESS - d, slotBottomY(w)], ...slotBottom(slotCx, w, true));
    }
  }

  // Bottom of the right end wall.
  const length = wallX[2 * n + 1] + THICKNESS;
  if (foot > 0) {
    pts.push(
      [length - d, d + foot],
      [length - d - foot, d],
      [length - THICKNESS + d + foot, d],
      [length - THICKNESS + d, d + foot],
    );
  } else {
    pts.push([length - d, d], [length - THICKNESS + d, d]);
  }

  // Walk the underside right to left: inside each top loop, under each slot.
  for (let b = n; b >= 0; b--) {
    const h = straightTop(b);
    const cx = wallX[2 * b] + THICKNESS + rIn;
    pts.push([wallX[2 * b + 1] + d, h], ...arc(cx, h, rIn + d, 0, Math.PI));
    if (b > 0) {
      const w = widths[b - 1];
      const slotCx = wallX[2 * b - 1] + THICKNESS + w / 2;
      pts.push([wallX[2 * b] + THICKNESS - d, slotBottomY(w)], ...slotBottom(slotCx, w, false));
    } else if (foot > 0) {
      pts.push([THICKNESS - d, d + foot], [THICKNESS - d - foot, d]);
    } else {
      pts.push([THICKNESS - d, d]);
    }
  }

  const slotStarts = widths.map((_, k) => wallX[2 * k + 1] + THICKNESS);
  return { pts, length, slotStarts };
}

/**
 * Everything the renderer needs: the outer outline (`body`), the same outline
 * shrunk by the chamfer (`face`, drawn on the two ends), and where each slot starts.
 */
export function standGeometry(widths, heights) {
  const body = ribbonProfile(widths, heights, 16, 0, CHAMFER);
  const face = ribbonProfile(widths, heights, 16, CHAMFER, CHAMFER * (Math.SQRT2 - 1));
  return {
    body: body.pts,
    face: face.pts,
    length: body.length,
    slotStarts: body.slotStarts,
  };
}
