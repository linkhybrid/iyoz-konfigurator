// Checks that the OpenSCAD print file matches the 3D preview's cross-section.
//
// Usage: node tests/check-print-file.mjs [path/to/index.html]
// Needs node 18+ and openscad on PATH.
//
// For each case it renders the print file's 2D profile (corrugated_profile)
// with OpenSCAD, rasterises it and the preview's ribbonProfile on a 0.5 mm
// grid, and fails if they differ by more than a thin outline's worth of area,
// or if a probe point at the bottom of any slot disagrees.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const htmlPath = resolve(process.argv[2] ?? new URL("../index.html", import.meta.url).pathname);
const html = readFileSync(htmlPath, "utf8");
const src = html
  .split('<script type="module">')
  .slice(1)
  .map((s) => s.split("</script>")[0])
  .find((s) => s.includes("export function oriScad"));
if (!src) throw new Error("configurator module not found in " + htmlPath);

const dir = mkdtempSync(join(tmpdir(), "iyoz-check-"));
writeFileSync(join(dir, "module.mjs"), src);
const { oriScad, ribbonProfile } = await import(pathToFileURL(join(dir, "module.mjs")).href);

const CASES = [
  { name: "default 5 x 20 mm", slots: 5, tall: 2, widths: [20, 20, 20, 20, 20] },
  { name: "exactly 30 mm", slots: 3, tall: 1, widths: [30, 30, 30] },
  { name: "just over 30 mm", slots: 2, tall: 1, widths: [31, 31] },
  { name: "wide 45 mm", slots: 3, tall: 3, widths: [45, 45, 45] },
  { name: "max 100 mm", slots: 1, tall: 1, widths: [100] },
  { name: "narrow 5 mm", slots: 4, tall: 0, widths: [5, 5, 5, 5] },
  { name: "mixed", slots: 5, tall: 2, widths: [12, 60, 30, 35, 8] },
];

const STEP = 0.5;

function scadPolygons(scad) {
  const file = join(dir, "case.scad");
  const svg = join(dir, "case.svg");
  writeFileSync(
    file,
    scad.replace(/^\$fn = \d+;/m, "$fn = 180;").replace(/^build_final_model\(\);/m, "corrugated_profile();"),
  );
  execFileSync("openscad", ["-o", svg, file], { stdio: "pipe" });
  const d = [...readFileSync(svg, "utf8").matchAll(/ d="([^"]*)"/g)].map((m) => m[1]).join(" ");
  return d
    .split(/M/)
    .map((c) => [...c.matchAll(/(-?[\d.e+-]+),(-?[\d.e+-]+)/g)].map((m) => [+m[1], -m[2]]))
    .filter((c) => c.length > 2);
}

function inside(polys, x, y) {
  let hit = false;
  for (const p of polys)
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i], [xj, yj] = p[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
  return hit;
}

let failed = 0;
for (const c of CASES) {
  const heights = Array.from({ length: c.slots + 1 }, (_, b) => (b < c.tall ? 75 : 55));
  const preview = ribbonProfile(c.widths, heights, 128, 0, 0);
  const print = scadPolygons(oriScad({ slots: c.slots, tall: c.tall, widths: c.widths }));
  const prev = [preview.pts];

  let union = 0, diff = 0;
  for (let x = STEP / 2; x < preview.length; x += STEP)
    for (let y = STEP / 2; y < 76; y += STEP) {
      const a = inside(prev, x, y), b = inside(print, x, y);
      if (a || b) union++;
      if (a !== b) diff++;
    }
  const diffArea = diff * STEP * STEP;
  // Allow a sliver along the outline from polygon facets and the 0.1 mm overlaps.
  const okArea = diffArea < 15;

  // Probe each slot bottom: solid at y = 2.5 (inside the wall), empty at y = 5.5.
  const probes = [];
  c.widths.forEach((w, k) => {
    const cx = preview.slotStarts[k] + w / 2;
    for (const [y, want] of [[2.5, true], [5.5, false]]) {
      const a = inside(prev, cx, y), b = inside(print, cx, y);
      if (a !== want || b !== want) probes.push(`slot ${k + 1} (${w} mm) at y=${y}: preview ${a}, print ${b}`);
    }
    // Wide slots: the flat bottom should reach the corner start, 15 mm in from each wall.
    if (w > 30) {
      for (const x of [preview.slotStarts[k] + 15.5, preview.slotStarts[k] + w - 15.5]) {
        const a = inside(prev, x, 5.5), b = inside(print, x, 5.5);
        if (a || b) probes.push(`slot ${k + 1} (${w} mm) flat at x=${x.toFixed(1)}: preview ${a}, print ${b}`);
      }
    }
  });

  const ok = okArea && probes.length === 0;
  if (!ok) failed++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${c.name}: differing area ${diffArea.toFixed(1)} mm² of ${(union * STEP * STEP).toFixed(0)} mm²`,
  );
  for (const p of probes) console.log("       " + p);
}

rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} of ${CASES.length} cases differ` : `\nall ${CASES.length} cases match`);
process.exit(failed ? 1 : 0);
