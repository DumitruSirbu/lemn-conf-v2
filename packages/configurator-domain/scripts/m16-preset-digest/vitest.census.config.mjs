// Runs the digest driver under vitest, which is what lets a plain `.mjs` import the package's TypeScript source.
// `--config` names this file explicitly; the package's own `vitest.config.ts` (`include: tests/**/*.test.ts`) never
// sees the driver, whose name (`*.census.mjs`) matches no pattern of it.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { outputDirectory } from "./paths.mjs";

const SCRIPT_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const TWO_HOURS_MS = 7_200_000;

export default defineConfig({
  root: join(SCRIPT_DIRECTORY, "..", ".."),
  cacheDir: join(outputDirectory(), ".vite-cache"),
  test: {
    environment: "node",
    include: ["scripts/m16-preset-digest/**/*.census.mjs"],
    testTimeout: TWO_HOURS_MS,
  },
});
