#!/usr/bin/env bash
# Usage: run.sh <SLICE> <DEPTH> [census|digest]     e.g. run.sh L-left 600 ; run.sh U2700-3200 700 digest
# Output goes to $M15_CENSUS_OUT (default: <os tmpdir>/m15-census-out), never into the repository.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
: "${M15_CENSUS_OUT:=$(node -p 'require("node:os").tmpdir()')/m15-census-out}"
export M15_CENSUS_OUT
cd "$ROOT"
SLICE="$1" DEPTH="$2" CENSUS_MODE="${3:-census}" pnpm exec vitest run --config "$HERE/vitest.census.config.mjs"
