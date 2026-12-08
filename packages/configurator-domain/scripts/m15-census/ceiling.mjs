// The ceiling axis: the room height every grid room is generated at. Plain node with no `.ts` import, so the shell
// scripts and the aggregators can read it as well as the vitest driver. `grid.mjs` checks the bounds against the room
// policy, which only the driver can import.
import { argv } from "node:process";
import { fileURLToPath } from "node:url";

export const DEFAULT_CEILING_MM = 2600;

/**
 * The ceiling a run is for: `CEILING_MM`, or 2600 when it is unset or empty. A value that is not a positive whole
 * number of millimetres stops the run, because a mistyped ceiling would silently measure the wrong room.
 * @returns {number}
 */
export function ceilingMm() {
  const text = process.env["CEILING_MM"] ?? "";
  if (text === "") return DEFAULT_CEILING_MM;
  const ceiling = Number(text);
  if (!Number.isInteger(ceiling) || ceiling < 1) {
    throw new Error(
      `m15-census: CEILING_MM must be a positive whole number of millimetres, got "${text}"`,
    );
  }
  return ceiling;
}

/**
 * What a run at another ceiling appends to its file names, after the depth: `-c2900`. Empty at the default, so every
 * name, summary key and digest the harness wrote before the axis existed is unchanged.
 * @returns {string}
 */
export function ceilingSuffix() {
  const ceiling = ceilingMm();
  return ceiling === DEFAULT_CEILING_MM ? "" : `-c${String(ceiling)}`;
}

if (argv[1] === fileURLToPath(import.meta.url) && argv[2] === "suffix") {
  process.stdout.write(ceilingSuffix());
}
