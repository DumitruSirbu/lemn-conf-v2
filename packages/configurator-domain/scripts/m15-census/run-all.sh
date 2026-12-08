#!/usr/bin/env bash
# Runs every slice at both depths, JOBS (default 6) at a time, then reports.
#   run-all.sh census                  the census; prints the aggregate tables
#   run-all.sh verdicts                the census, plus a per-attempt verdict file per slice (verdicts-<slice>-<depth>.jsonl,
#                                      not committed); compare two of them with compare-verdicts.mjs
#   run-all.sh moves                   every ordinary placement-direction through `moveColumn`; exits 1 if any refusal
#                                      code outside the allow-list appears (MOVES_CHECK_EVERY, default 20, sets the sample checked for new overlaps)
#   run-all.sh absorb                  per-room records for the run-end absorb (absorb-<slice>-<depth>.jsonl, not committed);
#                                      compare a run before and after with compare-absorb.mjs
#   run-all.sh over-tall               M16 W0: per slice, the full-height bodies, what stands over them, and the voids at
#                                      wall and top level, by rule; prints the tables (<slice>-<depth>.over-tall.json)
#   run-all.sh corner                  M17 W0: for each corner, what stands beside it and past it, today's verdict toward it, and whether a
#                                      jump would be offered; plus the named witness rooms and the catalogue's reach (<slice>-<depth>.corner.json)
#   run-all.sh move-verdicts           M17 W0: every placement-direction through `moveColumn`, one row each (move-verdicts-<slice>-<depth>.jsonl,
#                                      not committed); prints the totals. Compare two runs with compare-move-verdicts.mjs (AC-J16)
#   run-all.sh digest                  the digests; writes $M15_CENSUS_OUT/baseline-digest.json (the summary to commit)
#                                      and $M15_CENSUS_OUT/per-room-digest.json (not committed)
#   run-all.sh compare <digest-file>   the digests; compares them with <digest-file>, exit 1 naming the differing slices
# CEILING_MM=<mm> runs every mode at that room height (default 2600). Any other value is part of every file name this
# script and its tools read and write: <slice>-<depth>-c2900.json, baseline-digest-c2900.json. A run at one ceiling
# never reads or overwrites another's. The census, moves and absorb modes are checked at 2600 only.
# Output goes to $M15_CENSUS_OUT (default: <os tmpdir>/m15-census-out), never into the repository.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
MODE="${1:-census}"
BASELINE="${2:-}"
: "${M15_CENSUS_OUT:=$(node -p 'require("node:os").tmpdir()')/m15-census-out}"
export M15_CENSUS_OUT HERE
SLICES=(L-left L-right linear U2700-3200 U3300-3800 U3900-4400 U4500-5000 U5100-5600 U5700-6000)
case "$MODE" in
  census|verdicts|moves|absorb|over-tall) RUN_MODE="$MODE" ;;
  move-verdicts) RUN_MODE="$MODE" ;;
  corner) RUN_MODE="$MODE"; SLICES+=(witness) ;;
  digest|compare) RUN_MODE="digest" ;;
  *) echo "run-all.sh: unknown mode \"$MODE\"; expected census, verdicts, moves, absorb, over-tall, corner, move-verdicts, digest or compare" >&2; exit 2 ;;
esac
# "" at the default ceiling, else "-c<mm>"; stops the run on a CEILING_MM that is not a whole number of millimetres.
CEILING_SUFFIX="$(node "$HERE/ceiling.mjs" suffix)"
export CEILING_SUFFIX
if [ "$MODE" = "compare" ] && [ -z "$BASELINE" ]; then echo "usage: run-all.sh compare <digest-file>" >&2; exit 2; fi
mkdir -p "$M15_CENSUS_OUT"
export RUN_MODE

for depth in 600 700; do
  for slice in "${SLICES[@]}"; do echo "$slice $depth"; done
done | xargs -P "${JOBS:-6}" -L 1 bash -c '"$HERE/run.sh" "$0" "$1" "$RUN_MODE" > "$M15_CENSUS_OUT/$0-$1$CEILING_SUFFIX.log" 2>&1'

case "$MODE" in
  census|verdicts) node "$HERE/aggregate.mjs" "$M15_CENSUS_OUT" ;;
  moves) node "$HERE/aggregate-moves.mjs" "$M15_CENSUS_OUT" ;;
  absorb) echo "wrote absorb-<slice>-<depth>$CEILING_SUFFIX.jsonl to $M15_CENSUS_OUT; compare two runs with compare-absorb.mjs" ;;
  over-tall) node "$HERE/aggregate-over-tall.mjs" "$M15_CENSUS_OUT" ;;
  corner) node "$HERE/aggregate-corner.mjs" "$M15_CENSUS_OUT" ;;
  move-verdicts) node "$HERE/compare-move-verdicts.mjs" "$M15_CENSUS_OUT" ;;
  digest) node "$HERE/digest-tool.mjs" merge "$M15_CENSUS_OUT" "$M15_CENSUS_OUT/baseline-digest$CEILING_SUFFIX.json" ;;
  compare) node "$HERE/digest-tool.mjs" compare "$M15_CENSUS_OUT" "$BASELINE" ;;
esac
