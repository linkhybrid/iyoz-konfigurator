// Draws the stand on a 2D canvas as a lit, perspective 3D model, without WebGL.
// The profile is extruded front to back; each edge becomes a strip of small
// quads (plus the two 45° chamfer strips), sorted back to front and filled.
import { CHAMFER, TALL_H } from "./geometry.js";
import { drawDimensions } from "./dimensions.js";

const CAMERA_DISTANCE = 900;
const FRAME_SPAN = 265; // mm of stand that fit across the canvas at zoom 1
const FRAME_HALF_LENGTH = 125; // framing assumes the longest stand (250 mm) so the view doesn't jump while editing
const LIGHT = normalize([0.35, 0.7, -0.6]);

const initialised = new WeakSet();

export function hexToRgb(hex) {
  const v = parseInt(hex.replace("#", ""), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function normalize(v) {
  const m = Math.hypot(...v);
  return v.map((c) => c / m);
}

function tracePath(ctx, poly) {
  poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{body, face, length, maxH, depth}} model from standGeometry()
 * @param {{yaw: number, pitch: number}} view camera angles in radians
 * @param {number[]|string} colour RGB array or hex
 * @param {{sx: number, sy: number}} squash brief wobble after a slot is removed
 * @param {{zoom?: number, lift?: number, boards?: object[]}} extras boards shown in the slots
 */
export function drawStand(canvas, model, view, colour, squash = { sx: 1, sy: 1 }, extras = {}) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;

  // Fade the canvas in the first time it is drawn.
  if (!initialised.has(canvas)) {
    initialised.add(canvas);
    canvas.style.opacity = "0";
    canvas.style.transition = "opacity 1.4s ease";
    requestAnimationFrame(() => requestAnimationFrame(() => (canvas.style.opacity = "1")));
  }

  const depth = model.depth ?? 100;
  if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
  if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const { body, face, length } = model;

  // ---- Camera ----
  const cy = Math.cos(view.yaw);
  const sy = Math.sin(view.yaw);
  const cp = Math.cos(view.pitch);
  const sp = Math.sin(view.pitch);
  let scale = ((w * 0.94) / FRAME_SPAN) * (extras.zoom ?? 1);
  let shiftY = 0;
  const ox = length / 2;
  const oy = TALL_H * 0.42 + (extras.lift ?? 0);
  const oz = depth / 2;

  // Model space (mm) to camera space: centre the stand, then yaw and pitch.
  const toCam = ([x, y, z]) => {
    x = (x - ox) * squash.sx;
    y = y * squash.sy - oy;
    z -= oz;
    const x1 = cy * x + sy * z;
    const z1 = -sy * x + cy * z;
    const y2 = cp * y + sp * z1;
    const z2 = -sp * y + cp * z1;
    return [x1, y2, z2 + CAMERA_DISTANCE];
  };
  // Camera space to canvas pixels.
  const project = ([x, y, z]) => {
    const f = CAMERA_DISTANCE / z;
    return [w / 2 + x * f * scale, h * 0.6 - y * f * scale + shiftY];
  };
  // Rotate a normal into camera space.
  const rotN = ([x, y, z]) => {
    const x1 = cy * x + sy * z;
    const z1 = -sy * x + cy * z;
    return [x1, cp * y + sp * z1, -sp * y + cp * z1];
  };

  // ---- Framing: fit the largest possible stand inside the padded canvas ----
  {
    const corners = () => {
      const pts = [];
      for (const x of [ox - FRAME_HALF_LENGTH, ox + FRAME_HALF_LENGTH])
        for (const y of [0, TALL_H]) for (const z of [0, depth]) pts.push(project(toCam([x, y, z])));
      return pts;
    };
    const pts = corners();
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const bw = Math.max(...xs) - Math.min(...xs);
    const bh = Math.max(...ys) - Math.min(...ys);
    const padX = w * (w < 520 ? 0.17 : 0.14);
    const padY = h * 0.16;
    const k = Math.min(1, (w - 2 * padX) / bw, (h - 2 * padY) / bh);
    if (k < 1) {
      scale *= k;
      const ys2 = corners().map((p) => p[1]);
      const top = Math.min(...ys2);
      const bot = Math.max(...ys2);
      if (top < padY) shiftY = padY - top;
      else if (bot > h - padY) shiftY = h - padY - bot;
    } else {
      const top = Math.min(...ys);
      const bot = Math.max(...ys);
      if (top < padY) shiftY = Math.min(padY - top, h - padY - bot);
      else if (bot > h - padY) shiftY = Math.max(h - padY - bot, padY - top);
    }
  }

  // ---- Soft shadow under the stand ----
  const shadow = [
    [0, 0, 0],
    [length, 0, 0],
    [length, 0, depth],
    [0, 0, depth],
  ].map((p) => project(toCam(p)));
  ctx.save();
  ctx.fillStyle = "rgba(29, 27, 24, 0.10)";
  ctx.shadowColor = "rgba(29, 27, 24, 0.28)";
  ctx.shadowBlur = 28;
  ctx.beginPath();
  tracePath(ctx, shadow);
  ctx.fill();
  ctx.restore();

  // ---- Shading ----
  const base = Array.isArray(colour) ? colour : hexToRgb(colour);
  const shade = (n, rgb = base) => {
    const k = 0.42 + 0.58 * Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    return `rgb(${rgb.map((c) => Math.round(c * k)).join(",")})`;
  };
  const centroid = (cam) =>
    cam.reduce((a, p) => [a[0] + p[0] / cam.length, a[1] + p[1] / cam.length, a[2] + p[2] / cam.length], [0, 0, 0]);
  const facesCamera = (n, c) => {
    const nr = rotN(n);
    return nr[0] * c[0] + nr[1] * c[1] + nr[2] * c[2] < 0;
  };

  // ---- Side faces: walk the outline and extrude each edge ----
  const isCcw = (poly) => {
    let area = 0;
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i];
      const [x1, y1] = poly[(i + 1) % poly.length];
      area += x0 * y1 - x1 * y0;
    }
    return area > 0;
  };
  const C = CHAMFER;
  const k45 = Math.SQRT1_2;
  const faces = [];
  const addFace = (quad, n) => {
    const cam = quad.map(toCam);
    const c = centroid(cam);
    if (facesCamera(n, c)) faces.push({ depth: c[2], poly: cam.map(project), fill: shade(n) });
  };
  const ccw = isCcw(body);
  for (let i = 0; i < body.length; i++) {
    const j = (i + 1) % body.length;
    const [x0, y0] = body[i];
    const [x1, y1] = body[j];
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const nm = ccw ? [dy / len, -dx / len, 0] : [-dy / len, dx / len, 0];
    const [u0, v0] = face[i];
    const [u1, v1] = face[j];
    // Split long edges so depth sorting stays right.
    const pieces = Math.max(1, Math.ceil(len / 6));
    for (let s = 0; s < pieces; s++) {
      const ta = s / pieces;
      const tb = (s + 1) / pieces;
      const xa = x0 + dx * ta;
      const ya = y0 + dy * ta;
      const xb = x0 + dx * tb;
      const yb = y0 + dy * tb;
      const ua = u0 + (u1 - u0) * ta;
      const va = v0 + (v1 - v0) * ta;
      const ub = u0 + (u1 - u0) * tb;
      const vb = v0 + (v1 - v0) * tb;
      // Straight side, then the front and back chamfers.
      addFace([[xa, ya, C], [xb, yb, C], [xb, yb, depth - C], [xa, ya, depth - C]], nm);
      addFace([[ua, va, 0], [ub, vb, 0], [xb, yb, C], [xa, ya, C]], [nm[0] * k45, nm[1] * k45, -k45]);
      addFace([[xa, ya, depth - C], [xb, yb, depth - C], [ub, vb, depth], [ua, va, depth]], [nm[0] * k45, nm[1] * k45, k45]);
    }
  }
  faces.sort((a, b) => b.depth - a.depth);

  const paint = (poly, fill) => {
    if (poly.length < 3) return;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    tracePath(ctx, poly);
    ctx.fillStyle = fill;
    ctx.strokeStyle = fill;
    ctx.lineWidth = 0.6;
    ctx.fill("nonzero");
    ctx.stroke();
  };
  const endCap = (z) => face.map(([x, y]) => project(toCam([x, y, z])));

  // Semi-transparent solids with visible edges (the boards).
  const paintSolids = (polys) => {
    ctx.lineJoin = "round";
    for (const p of polys) {
      ctx.beginPath();
      tracePath(ctx, p.poly);
      ctx.globalAlpha = p.alpha * 0.42;
      ctx.fillStyle = p.fill;
      ctx.fill();
      ctx.globalAlpha = p.alpha * 0.55;
      ctx.strokeStyle = p.fill;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      p.poly.forEach((pt, i) => {
        if (p.skip[i]) return;
        const next = p.poly[(i + 1) % p.poly.length];
        ctx.moveTo(pt[0], pt[1]);
        ctx.lineTo(next[0], next[1]);
      });
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  // ---- Boards standing in the slots ----
  // Each board is split at the stand's front or back face, so the part behind
  // the stand is drawn first and the part sticking out in front last.
  const frontVisible = rotN([0, 0, -1])[2] < 0;
  const boards = extras.boards || [];
  const drawBoards = (inFront) => {
    const polys = [];
    for (const b of boards) {
      const end0 = depth / 2 - b.len / 2;
      const end1 = depth / 2 + b.len / 2;
      let za = end0;
      let zb = end1;
      if (frontVisible) {
        if (inFront) zb = Math.min(zb, 0);
        else za = Math.max(za, 0);
      } else if (inFront) za = Math.max(za, depth);
      else zb = Math.min(zb, depth);
      if (zb - za < 0.5) continue;

      const y1 = b.y0 + b.h;
      // Don't outline the edges where the board was cut.
      const cut = [za !== end0, false, zb !== end1, false];
      const quads = [
        [[[b.x0, b.y0, za], [b.x0, y1, za], [b.x0, y1, zb], [b.x0, b.y0, zb]], [-1, 0, 0], cut],
        [[[b.x1, b.y0, za], [b.x1, y1, za], [b.x1, y1, zb], [b.x1, b.y0, zb]], [1, 0, 0], cut],
        [[[b.x0, y1, za], [b.x1, y1, za], [b.x1, y1, zb], [b.x0, y1, zb]], [0, 1, 0], cut],
      ];
      if (za === end0) quads.push([[[b.x0, b.y0, za], [b.x1, b.y0, za], [b.x1, y1, za], [b.x0, y1, za]], [0, 0, -1]]);
      if (zb === end1) quads.push([[[b.x0, b.y0, zb], [b.x1, b.y0, zb], [b.x1, y1, zb], [b.x0, y1, zb]], [0, 0, 1]]);
      for (const [quad, n, skip = []] of quads) {
        const cam = quad.map(toCam);
        const c = centroid(cam);
        if (facesCamera(n, c)) {
          polys.push({ depth: c[2], poly: cam.map(project), fill: shade(n, b.rgb), alpha: b.alpha, skip });
        }
      }
    }
    polys.sort((a, b) => b.depth - a.depth);
    paintSolids(polys);
  };

  // ---- Paint, back to front ----
  if (boards.length) drawBoards(false);
  if (!frontVisible) paint(endCap(depth), shade([0, 0, 1]));
  for (const f of faces) paint(f.poly, f.fill);
  if (frontVisible) paint(endCap(0), shade([0, 0, -1]));
  if (boards.length) drawBoards(true);
  ctx.globalAlpha = 1;

  drawDimensions(ctx, project, toCam, length, model.maxH ?? TALL_H, depth, w);
}
