#!/usr/bin/env bash
# Usage: run.sh <SLICE> <DEPTH> [MODE] [CEILING_MM]
#   MODE is census (default) | digest | verdicts | moves | absorb | over-tall | corner | move-verdicts
#   e.g. run.sh L-left 600 ; run.sh U2700-3200 700 digest ; run.sh linear 600 over-tall 2900
# The ceiling (room height) is the fourth argument or the CEILING_MM environment variable; the default is 2600, and any
# other value is part of every output file name (`-c2900`).
# Output goes to $M15_CENSUS_OUT (default: <os tmpdir>/m15-census-out), never into the repository.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
: "${M15_CENSUS_OUT:=$(node -p 'require("node:os").tmpdir()')/m15-census-out}"
export M15_CENSUS_OUT
cd "$ROOT"
SLICE="$1" DEPTH="$2" CENSUS_MODE="${3:-census}" CEILING_MM="${4:-${CEILING_MM:-}}" pnpm exec vitest run --config "$HERE/vitest.census.config.mjs"
