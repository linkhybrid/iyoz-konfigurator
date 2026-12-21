// <ori-configurator>: wires the controls inside it to the 3D preview, keeps
// the hidden order fields and the address bar in sync, and animates changes.
//
// Markup hooks (all inside the element unless noted):
//   [data-ori-canvas]               preview canvas(es), anywhere on the page
//   [data-preset]                   JSON {tall, widths} applied on click
//   [data-toggle="same"]            switch between one width and per-slot widths
//   [data-mode="same"|"each"]       shown for the matching mode
//   [data-input="width"]            the shared width slider
//   [data-slot-row=i] / [data-input="slot-width"]  per-slot rows and sliders
//   [data-step=slots|tall][data-dir=±1]            stepper buttons
//   input[name="properties[Colour]"]                colour radios (data-hex)
//   [data-toggle="boards"]          show/hide example boards, anywhere on the page
//   [data-value=key]                text outputs
//   [data-summary]                  screen-reader summary from data-template
//   [data-prop=key]                 hidden order fields
import {
  MAX_BOTTOM_R,
  MAX_SLOTS,
  SHORT_H,
  TALL_H,
  THICKNESS,
  TOP_GAP,
  DEPTH,
  loopHeight,
  standGeometry,
  standLength,
  standLengthOf,
  wallsAndGaps,
} from "./geometry.js";
import { drawStand, hexToRgb } from "./render.js";
import { standScad } from "./scad.js";

const SITE_URL = "https://config.iyoz.se/";

// Animation time constants (ms) for the exponential easing.
const TAU = 90;
const TAU_LEAVE = 70;
const TAU_BOARDS = 140;
const POP_MS = 280; // wobble after a slot disappears
// Height a new top loop grows from.
const H_MIN = THICKNESS + TOP_GAP / 2 + THICKNESS;

// Example boards for "Show boards": wood tones and [height, length] in mm.
const BOARD_WOODS = ["#C49A6C", "#7B5236", "#D9BE94", "#A86E48", "#E0CDA9", "#9C6B3F", "#CFA77C", "#B79466"];
const BOARD_SIZES = [[240, 330], [220, 300], [210, 290], [200, 270], [200, 280], [190, 260], [220, 300], [200, 270]];
const GLASS_RGB = [196, 214, 220]; // slots 13 mm and narrower get a glass pane instead
const GLASS_MAX_WIDTH = 13;

const COLOUR_INPUT = 'input[name="properties[Colour]"]';

const prefersReducedMotion = () =>
  typeof matchMedia == "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class OriConfigurator extends HTMLElement {
  // What the customer chose. `widths` always has one entry per slot.
  #state = { slots: 5, tall: 2, width: 20, same: true, widths: [] };
  #view = { yaw: 0.3, pitch: 0.2 };
  #canvases = [];

  // What is on screen right now, easing towards #state.
  #slots = []; // {w, target, leaving}
  #heights = []; // one per top loop
  #rgb = [93, 106, 79];
  #rgbTarget = [93, 106, 79];
  #boards = false;
  #boardsT = 0; // 0 hidden … 1 shown
  #popAt = -Infinity;

  #frame = 0;
  #last = 0;
  #ready = false;
  #urlTimer = 0;

  connectedCallback() {
    const d = this.dataset;
    this.maxLength = Number(d.maxLength || 250);
    this.minWidth = Number(d.minWidth || 10);
    this.maxWidth = Number(d.maxWidth || 40);
    this.colour = d.colour || "#5d6a4f";
    this.#canvases = [...document.querySelectorAll("[data-ori-canvas]")];
    const params = new URLSearchParams(location.search);

    // Colour: from ?colour= if it matches a swatch, else the checked radio.
    const wanted = params.get("colour");
    const match = wanted && [...this.querySelectorAll(COLOUR_INPUT)].find((i) => i.value.toLowerCase() === wanted.toLowerCase());
    if (match) match.checked = true;
    this.#setColour(this.querySelector(`${COLOUR_INPUT}:checked`));
    this.#rgb = [...this.#rgbTarget];

    this.addEventListener("change", (e) => {
      const radio = e.target.closest?.(COLOUR_INPUT);
      if (!radio) return;
      this.#setColour(radio);
      this.#updateControls();
      if (prefersReducedMotion()) {
        this.#rgb = [...this.#rgbTarget];
        this.#draw();
      } else {
        this.#animate();
      }
    });

    this.addEventListener("click", (e) => {
      const step = e.target.closest("[data-step]");
      if (step) {
        const key = step.dataset.step;
        this.#set({ [key]: this.#state[key] + Number(step.dataset.dir) });
        return;
      }
      const preset = e.target.closest("[data-preset]");
      if (preset) {
        const p = JSON.parse(preset.dataset.preset);
        if (p.widths.every((w) => w === p.widths[0])) {
          this.#set({ same: true, slots: p.widths.length, tall: p.tall, width: p.widths[0] });
        } else {
          this.#set({ same: false, slots: p.widths.length, tall: p.tall, widths: p.widths });
        }
      }
    });

    this.querySelector('[data-input="width"]')?.addEventListener("input", (e) => this.#set({ width: Number(e.target.value) }));

    this.querySelector('[data-toggle="same"]')?.addEventListener("click", () => {
      const { same, widths, width } = this.#state;
      if (same) {
        this.#set({ same: false, widths: widths.map(() => width) });
      } else {
        this.#set({ same: true, width: Math.round(widths.reduce((a, w) => a + w, 0) / widths.length) });
      }
    });

    // Per-slot slider: a slot can only grow into the room the others leave.
    this.addEventListener("input", (e) => {
      const range = e.target.closest?.('[data-input="slot-width"]');
      if (!range) return;
      const i = Number(range.dataset.index);
      const widths = [...this.#state.widths];
      const others = widths.reduce((a, w) => a + w, 0) - widths[i];
      const room = this.maxLength - wallsAndGaps(widths.length) - others;
      widths[i] = Math.max(this.minWidth, Math.min(this.maxWidth, room, Math.round(Number(range.value))));
      this.#set({ widths });
    });

    for (const canvas of this.#canvases) this.#bindDrag(canvas);
    this.resizer = new ResizeObserver(() => this.#draw());
    this.#canvases.forEach((c) => this.resizer.observe(c));

    this.boardButtons = [...document.querySelectorAll('[data-toggle="boards"]')];
    for (const button of this.boardButtons) {
      button.addEventListener("click", () => {
        this.#boards = !this.#boards;
        for (const b of this.boardButtons) {
          b.setAttribute("aria-pressed", String(this.#boards));
          b.textContent = this.#boards ? b.dataset.labelOn : b.dataset.labelOff;
        }
        if (prefersReducedMotion()) {
          this.#boardsT = this.#boards ? 1 : 0;
          this.#draw();
        } else {
          this.#animate();
        }
      });
    }

    this.#set(this.#initialState(params), true);
    this.#ready = true;
  }

  disconnectedCallback() {
    this.resizer?.disconnect();
    cancelAnimationFrame(this.#frame);
  }

  /** Link to this stand on the live site. */
  shareLink() {
    const s = this.#state;
    const u = new URL(SITE_URL);
    u.searchParams.set("w", s.widths.join(","));
    u.searchParams.set("tall", String(s.tall));
    if (this.colourName) u.searchParams.set("colour", this.colourName);
    return u.toString();
  }

  /** Start values from data-*, replaced by ?w=…&tall=… when the link is valid. */
  #initialState(params) {
    const d = this.dataset;
    const shared = (params.get("w") || "").split(",").filter(Boolean).map(Number);
    const valid =
      shared.length &&
      shared.length <= MAX_SLOTS &&
      shared.every((v) => Number.isInteger(v) && v >= this.minWidth && v <= this.maxWidth) &&
      standLengthOf(shared) <= this.maxLength;
    if (!valid) {
      return { slots: Number(d.slots || 5), tall: Number(d.tall || 2), width: Number(d.width || 20) };
    }
    const tall = clamp(Number(params.get("tall") ?? 2) || 0, 0, shared.length + 1);
    return shared.every((v) => v === shared[0])
      ? { same: true, slots: shared.length, tall, width: shared[0] }
      : { same: false, slots: shared.length, tall, widths: shared };
  }

  #setColour(radio) {
    this.colourName = radio?.value || "";
    this.#rgbTarget = hexToRgb(radio?.dataset.hex || this.colour);
  }

  #bindDrag(canvas) {
    let start = null;
    canvas.addEventListener("pointerdown", (e) => {
      start = { x: e.clientX, y: e.clientY, yaw: this.#view.yaw, pitch: this.#view.pitch };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!start) return;
      this.#view.yaw = clamp(start.yaw - (e.clientX - start.x) * 0.008, -1.2, 1.2);
      this.#view.pitch = clamp(start.pitch + (e.clientY - start.y) * 0.006, 0.05, 0.75);
      this.#draw();
    });
    const end = () => (start = null);
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  /** Apply a change, keeping the stand within the length limit. */
  #set(patch, instant = false) {
    const prev = this.#state;
    const s = { ...prev, ...patch };
    s.slots = clamp(Math.round(s.slots), 1, MAX_SLOTS);
    if (s.same) {
      // Don't add a slot that wouldn't fit (a share link may still start there).
      if (!instant && s.slots > prev.slots && standLength(s.slots, s.width) > this.maxLength) s.slots = prev.slots;
      s.width = Math.max(this.minWidth, Math.min(this.#widthMax(s.slots), Math.round(s.width)));
      s.widths = Array.from({ length: s.slots }, () => s.width);
    } else {
      const widths = (patch.widths || prev.widths)
        .slice(0, s.slots)
        .map((w) => Math.max(this.minWidth, Math.min(this.maxWidth, Math.round(w))));
      // New slots copy the last width, shrunk to whatever room is left.
      while (widths.length < s.slots) {
        const room = this.maxLength - wallsAndGaps(widths.length + 1) - widths.reduce((a, w) => a + w, 0);
        if (room < this.minWidth) break;
        widths.push(Math.min(widths[widths.length - 1] ?? s.width, this.maxWidth, Math.floor(room)));
      }
      s.slots = widths.length;
      s.widths = widths;
    }
    s.tall = clamp(s.tall, 0, s.slots + 1);
    this.#state = s;
    this.#updateControls();
    this.#retarget(instant || prefersReducedMotion());
  }

  /** Widest a slot can be when all `slots` slots share one width. */
  #widthMax(slots) {
    const room = (this.maxLength - wallsAndGaps(slots)) / slots;
    return Math.max(this.minWidth, Math.min(this.maxWidth, Math.floor(room)));
  }

  #updateControls() {
    const s = this.#state;
    const widthMax = this.#widthMax(s.slots);
    const length = standLengthOf(s.widths);
    const height = s.tall > 0 ? TALL_H : SHORT_H;
    const out = (key, text) => this.querySelectorAll(`[data-value="${key}"]`).forEach((el) => (el.textContent = text));
    out("slots", s.slots);
    out("tall", s.tall);
    out("width", `${s.width} mm`);
    out("colour", this.colourName);
    out("width-max", `${widthMax} mm`);

    const range = this.querySelector('[data-input="width"]');
    if (range) {
      range.max = String(widthMax);
      if (Number(range.value) !== s.width) range.value = s.width;
    }

    this.querySelector('[data-toggle="same"]')?.setAttribute("aria-checked", String(s.same));
    this.querySelectorAll("[data-mode]").forEach((el) => (el.hidden = (el.dataset.mode === "same") !== s.same));
    this.querySelectorAll("[data-slot-row]").forEach((row) => {
      const i = Number(row.dataset.slotRow);
      row.hidden = i >= s.slots;
      if (row.hidden) return;
      const input = row.querySelector('[data-input="slot-width"]');
      if (input) {
        input.max = String(this.maxWidth);
        if (Number(input.value) !== s.widths[i]) input.value = s.widths[i];
      }
      const value = row.querySelector("[data-slot-value]");
      if (value) value.textContent = `${s.widths[i]} mm`;
    });

    const disable = (key, dir, off) => {
      const b = this.querySelector(`[data-step="${key}"][data-dir="${dir}"]`);
      if (b) b.disabled = off;
    };
    const roomForAnother = s.same
      ? standLength(s.slots + 1, s.width) <= this.maxLength
      : length + 2 * THICKNESS + TOP_GAP + this.minWidth <= this.maxLength;
    disable("slots", -1, s.slots <= 1);
    disable("slots", 1, s.slots >= MAX_SLOTS || !roomForAnother);
    disable("tall", -1, s.tall <= 0);
    disable("tall", 1, s.tall >= s.slots + 1);

    const summary = this.querySelector("[data-summary]");
    if (summary) {
      summary.textContent = (summary.dataset.template || "")
        .replace("__L__", length)
        .replace("__H__", height)
        .replace("__D__", DEPTH);
    }

    const prop = (key, value) => {
      const el = this.querySelector(`[data-prop="${key}"]`);
      if (el) el.value = value;
    };
    prop("slots", String(s.slots));
    prop("tall", String(s.tall));
    prop("width", s.same ? `${s.width} mm` : `${s.widths.join(" / ")} mm`);
    prop("length", `${length} mm`);
    prop("scad", standScad(s, this.colourName));

    this.querySelectorAll("[data-preset]").forEach((b) => {
      const p = JSON.parse(b.dataset.preset);
      const on = p.tall === s.tall && p.widths.length === s.widths.length && p.widths.every((w, i) => w === s.widths[i]);
      b.setAttribute("aria-pressed", String(on));
    });

    // Keep the address bar a shareable link (after the first render only).
    if (this.#ready) {
      clearTimeout(this.#urlTimer);
      this.#urlTimer = setTimeout(() => history.replaceState(history.state, "", new URL(this.shareLink()).search), 300);
    }
  }

  /** Point the on-screen slots and loops at the new state. */
  #retarget(instant) {
    const { slots: n, tall, widths } = this.#state;
    for (let k = 0; k < Math.max(n, this.#slots.length); k++) {
      const slot = this.#slots[k];
      if (k < n) {
        if (slot) Object.assign(slot, { target: widths[k], leaving: false });
        else this.#slots.push({ w: instant ? widths[k] : 0, target: widths[k], leaving: false });
      } else if (slot) {
        slot.leaving = true;
      }
    }
    while (this.#heights.length < this.#slots.length + 1) {
      const b = this.#heights.length;
      this.#heights.push(instant ? loopHeight(b, tall) : H_MIN);
    }
    if (instant) {
      this.#slots = this.#slots.filter((s) => !s.leaving);
      this.#slots.forEach((s) => (s.w = s.target));
      this.#heights = this.#heights.slice(0, n + 1).map((_, b) => loopHeight(b, tall));
      this.#draw();
      return;
    }
    this.#animate();
  }

  #animate() {
    cancelAnimationFrame(this.#frame);
    this.#last = performance.now();
    const step = (now) => {
      const dt = Math.min(64, now - this.#last);
      this.#last = now;
      const ease = (tau) => 1 - Math.exp(-dt / tau);
      const { tall, slots: n } = this.#state;
      let moving = false;

      for (const s of this.#slots) {
        const target = s.leaving ? 0 : s.target;
        s.w += (target - s.w) * ease(s.leaving ? TAU_LEAVE : TAU);
        if (Math.abs(target - s.w) > 0.05) moving = true;
        else s.w = target;
      }

      this.#heights = this.#heights.map((hgt, b) => {
        const target = b > n ? H_MIN : loopHeight(b, tall);
        const next = hgt + (target - hgt) * ease(b > n ? TAU_LEAVE : TAU);
        if (Math.abs(target - next) > 0.05) {
          moving = true;
          return next;
        }
        return target;
      });

      // Drop slots that have shrunk away, from the right end.
      while (this.#slots.length && this.#slots[this.#slots.length - 1].leaving && this.#slots[this.#slots.length - 1].w < 0.5) {
        this.#slots.pop();
        this.#heights.length = this.#slots.length + 1;
        this.#popAt = now;
        navigator.vibrate?.(8);
      }
      if (this.#slots.some((s) => s.leaving)) moving = true;
      if (now - this.#popAt < POP_MS) moving = true;

      this.#rgb = this.#rgb.map((c, i) => {
        const target = this.#rgbTarget[i];
        const next = c + (target - c) * ease(TAU);
        if (Math.abs(target - next) > 0.5) {
          moving = true;
          return next;
        }
        return target;
      });

      const boardsTarget = this.#boards ? 1 : 0;
      this.#boardsT += (boardsTarget - this.#boardsT) * ease(TAU_BOARDS);
      if (Math.abs(boardsTarget - this.#boardsT) > 0.002) moving = true;
      else this.#boardsT = boardsTarget;

      this.#draw(now);
      if (moving) this.#frame = requestAnimationFrame(step);
    };
    this.#frame = requestAnimationFrame(step);
  }

  #draw(now = performance.now()) {
    if (!this.#slots.length) return;
    const widths = this.#slots.map((s) => Math.max(0, s.w));
    const heights = this.#heights.slice(0, widths.length + 1);
    const model = standGeometry(widths, heights);
    model.maxH = Math.max(...heights);

    // Squash and stretch for a moment after a slot pops off.
    let squash = { sx: 1, sy: 1 };
    const t = (now - this.#popAt) / POP_MS;
    if (t >= 0 && t < 1) {
      const k = Math.exp(-5 * t) * Math.sin(t * Math.PI * 3);
      squash = { sx: 1 + 0.03 * k, sy: 1 - 0.06 * k };
    }

    let extras = {};
    const bt = this.#boardsT;
    if (bt > 0.001) {
      extras = { zoom: 1 - 0.54 * bt, lift: 30 * bt, boards: this.#exampleBoards(widths, model.slotStarts, bt) };
    }
    for (const canvas of this.#canvases) drawStand(canvas, model, this.#view, this.#rgb, squash, extras);
  }

  /** One board per slot, sitting on the slot bottom, dropping in as `bt` goes 0 → 1. */
  #exampleBoards(widths, slotStarts, bt) {
    const boards = [];
    widths.forEach((wd, k) => {
      if (wd < 6 || this.#slots[k].leaving) return;
      const thick = Math.max(4, wd - 3);
      const glass = wd <= GLASS_MAX_WIDTH;
      const x0 = slotStarts[k] + (wd - thick) / 2;
      const [h, len] = BOARD_SIZES[k % BOARD_SIZES.length];
      // Where the board's edges touch the rounded slot bottom.
      const r = wd / 2;
      const R = Math.min(r, MAX_BOTTOM_R);
      const flatHalf = r - R;
      const edge = thick / 2;
      const restY = edge <= flatHalf ? THICKNESS : R + THICKNESS - Math.sqrt(Math.max(0, R * R - (edge - flatHalf) ** 2));
      boards.push({
        x0,
        x1: x0 + thick,
        h,
        len,
        y0: restY + (1 - bt) * 60,
        rgb: glass ? GLASS_RGB : hexToRgb(BOARD_WOODS[k % BOARD_WOODS.length]),
        alpha: (glass ? 0.5 : 1) * Math.min(1, bt * 1.4),
      });
    });
    return boards;
  }
}

if (!customElements.get("ori-configurator")) customElements.define("ori-configurator", OriConfigurator);
