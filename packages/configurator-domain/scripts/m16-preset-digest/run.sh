#!/usr/bin/env bash
# Usage: run.sh
# Adapts every preset fixture to every preset room and writes $M16_PRESET_DIGEST_OUT/preset-digest.json
# (default: <os tmpdir>/m16-preset-digest-out), never into the repository. Prints the summary.
# Then: node digest-tool.mjs summary <digest>   |   node digest-tool.mjs compare <before> <after>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
: "${M16_PRESET_DIGEST_OUT:=$(node -p 'require("node:os").tmpdir()')/m16-preset-digest-out}"
export M16_PRESET_DIGEST_OUT
cd "$ROOT"
pnpm exec vitest run --config "$HERE/vitest.census.config.mjs"
