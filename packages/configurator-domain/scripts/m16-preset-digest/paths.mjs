// Where a run writes. Never the repository: the default is under the OS temp directory, and a caller names another
// with `M16_PRESET_DIGEST_OUT` (`run.sh` passes it through).
import { tmpdir } from "node:os";
import { join } from "node:path";

/** @returns {string} */
export function outputDirectory() {
  return (
    process.env["M16_PRESET_DIGEST_OUT"] ??
    join(tmpdir(), "m16-preset-digest-out")
  );
}

export const DIGEST_FILE_NAME = "preset-digest.json";
