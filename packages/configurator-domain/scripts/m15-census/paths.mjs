// Where a run writes. Never the repository: the default is under the OS temp directory, and a caller names another
// with `M15_CENSUS_OUT` (the shell scripts pass it through).
import { tmpdir } from "node:os";
import { join } from "node:path";

/** @returns {string} */
export function outputDirectory() {
  return process.env["M15_CENSUS_OUT"] ?? join(tmpdir(), "m15-census-out");
}
