// Fills in the OpenSCAD template (stand.scad) with one customer's stand.
import template from "./stand.scad?raw";
import { MAX_SLOTS, standLengthOf } from "./geometry.js";

/** Replace the value of a top-level `name = …;` line in the template. */
const setVariable = (text, name, value) =>
  text.replace(new RegExp(`^${name} = [^;]*;`, "m"), `${name} = ${value};`);

/**
 * @param {{slots: number, tall: number, width: number, widths?: number[]}} state
 * @param {string} colour colour name, written in the header comment
 * @returns {string} a complete .scad file
 */
export function standScad({ slots, tall, width, widths }, colour = "") {
  const each = widths?.length ? widths : Array.from({ length: slots }, () => width);
  let file = setVariable(template, "number_of_slots", slots);
  file = setVariable(file, "tall_count", tall);
  // The template always has 8 slot widths; unused ones repeat the last slot.
  for (let i = 1; i <= MAX_SLOTS; i++) {
    file = setVariable(file, `slot_${i}_width`, each[Math.min(i, each.length) - 1]);
  }
  const header = [
    "// IYOZ Vågen, made to order",
    `// Colour: ${colour || "-"} · Length ${standLengthOf(each)} mm`,
    "",
  ].join("\n");
  return `${header}\n${file}`;
}
