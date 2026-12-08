# M16 preset digest

A read-only record of what adapting a preset to a room produces. It imports the package's `src` (and the suite's own
test support) under vitest and writes nothing into the repository. It exists so that W1b (tops over tall columns in
adapted presets, `docs/milestones/M16-selection-restyle-and-tops-over-tall-columns.md` §6 row W1b, §9 AC-P1 to AC-P8)
can be proven against what adaptation did before it:

- **AC-P2**: every placement an adapted design held before is still there, unmoved;
- **AC-P4**: the set of presets offered per room is the same;
- **AC-P5**: `isUnchanged`, `removed`, `added`, `droppedCornerPieceCount` and the offer order are the same.

The same style as `../m15-census/` (a `*.census.mjs` driver run by vitest, a plain-node tool for the files).

## Commands

```sh
packages/configurator-domain/scripts/m16-preset-digest/run.sh                       # writes $M16_PRESET_DIGEST_OUT/preset-digest.json, prints the summary
node packages/configurator-domain/scripts/m16-preset-digest/digest-tool.mjs summary <digest>       # .json or .json.gz
node packages/configurator-domain/scripts/m16-preset-digest/digest-tool.mjs pack <digest.json> <out.json.gz>
node packages/configurator-domain/scripts/m16-preset-digest/digest-tool.mjs compare <before> <after> [--limit N]
```

`M16_PRESET_DIGEST_OUT` defaults to `<OS temp dir>/m16-preset-digest-out`. A run takes under a minute.

The baseline taken at W1's tip is `baseline-preset-digest.json.gz` (the plain file is about 18 MB; it compresses to under
0.5 MB, and `digest-tool.mjs` reads either). `baseline-preset-digest.summary.json` is its summary. The `fileSha256` in it
is the hash of the **plain** JSON text, which `digest-tool.mjs summary` reproduces from the gzip.

## What is adapted to what

**Presets** (`fixtures.mjs`, `base-rooms.mjs`): each base room is saved as a kitchen by `generateKitchen` (through the suite's
`generatedKitchenOrUndefined`) at cabinet depths 600 and 700. The base rooms are the six `PRESET_ROOMS` of
`tests/preset/preset-offers.refill-absorb.test.ts`, the run-end absorb test's linear 4200 mm room, `LARGE_U_AT` and
`SMALL_U_AT` of `tests/support/run-end-absorb-kitchens.ts`, and coverage rooms chosen so each of these appears: a tall
pantry, an oven tower, the freestanding fridge, a large U (`isBackWallBaseOnly`), a small U, an L, a linear room.

Each is saved in up to two forms, because HEAD already hangs a cabinet over every tall column (ADR 0193) and W1b only
fills an opening that is empty:

| Suffix     | What it is                                                                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `-live`    | the kitchen as HEAD generates it, with its tops                                                                                                                                                                    |
| `-pre0193` | the same room generated with the column declaration read as absent (`tests/support/before-adr-0193.ts`): a preset saved before the rule, with a tall column and nothing over it. Left out where it equals `-live`. |

`run.census.mjs` installs the `vi.mock` the switch needs, and `fixtures.mjs` refuses to go on if a `-pre0193` kitchen
still has a top over a column (a mock that did not apply would make it a copy of `-live`). The switch is flipped around
generation only, never around an adaptation.

**Witnesses** (`witnesses.mjs`): two kinds of preset the generator never saves, built from a `-live` or `-pre0193` kitchen
by the editor's own commands (`afterRemoving` the column and everything over it, `afterInserting` in the opening):

- `witness-housing-*`: the first `tall-pantry` replaced by a `tall-fridge-housing` (the generator never places one);
- `witness-largeU-tall-on-A-*`: on a large U, a tall body in place of the first base cabinet on wall A (AC-P8; the generator
  places none there).

A witness the commands refuse is named in `meta.unbuiltWitnesses` with the refusal, and left out. Nothing is invented.

`ADAPTATIONS_BY_SHAPE` of `tests/support/adapted-preset-rooms.ts` is a set of fast-check arbitraries, not fixtures, and is
not sampled.

**Rooms** (`rooms.mjs`): per shape, a grid of whole-millimetre wall lengths spread across the union of the presets'
600 mm windows (so not all whole hundreds), plus each preset's own room, at ceilings **2500, 2599, 2600, 2900** (`axes.mjs`);
an L both ways round. A room no preset's window holds is counted (`meta.roomsInNoWindow`) and left out. The cabinet depth
belongs to the preset (`DesignRoom` has none): 600 and 700 are the two depths each preset is saved at.

## The path adapted by

`adapt-digest.mjs` runs what `evaluatePresetOffers` runs, opened up because that function drops the reason a preset is
not offered: `matchPresets`, then `adaptPresetToRoom` for each match, then `orderPresetOffers` on the offers. Presets are
handed in in name order, which stands in for "newest first" (it breaks ties). In every room a preset matches the digest also runs
`evaluatePresetOffers` itself and stops if it offers other presets, in another order, or with another design or changes.

## The file

One JSON document, keys sorted, one record per line, **no timestamp**: two runs of the same tree are byte-identical.

- `presets[]`: `name`, `source`, `variant`, the base room, and `tags` (depth, large-U, tall build ids, those on wall A,
  how many bodies are owed a wall body and how many have one over them).
- `rooms[]`: `key`, `room`, `offerOrder` (preset names, after `orderPresetOffers`), and `results` by preset name:
  - not offered: `{ offered: false, reason }`, the full reason object (code and facts);
  - offered: `{ offered: true, design, isUnchanged, removed, added, droppedCornerPieceCount }`.
- `designs{}`: by hash (the `design` of a result), `cabinetDepthMm` and `placements`, each placement the row
  `[wall, alongMm, y0Mm, buildId, widthMm, heightMm, seatDepthMm | null]`, sorted. `seatDepthMm` is the body's recorded
  depth (`body.seatDepthMm`); the cabinet depth the design stands at is `cabinetDepthMm`.
- `meta`: counts and the unbuilt witnesses. Not compared.

`summary` prints counts by reason and four hashes besides the file's: `offerSetSha256`, `offerOrderSha256`,
`changesSha256`, `placementsSha256`, so a change in one is told from a change in another.

## `compare <before> <after>`

Exit 1 if anything but an added placement differs.

- **fixtures**: each preset carries `designSha256`, a hash of its own design; one that differs between the two digests
  fails as `presetInputChanged`, so a changed fixture is not read as a changed adaptation.
- **(a) offers**: per room, presets offered before and not after (with the reason now) or the reverse; a changed offer order
  where the set is the same.
- **(b) kept**: for each (preset, room) offered in both, placements present before and missing or moved after. A placement is
  matched on its whole row as a multiset; a leftover differing only in seat depth is reported as that; leftovers on the same
  wall, build id and width are paired as moved; the rest are missing.
- **(d) changes**: `isUnchanged`, `removed`, `added`, `droppedCornerPieceCount` or the design's cabinet depth that differ.
- **(c) added**: placements present only after, **listed apart and never a failure** (W1b's tops are expected there), with a
  tally by body, y0, width and height.

Also listed, without failing: a preset not offered before and after with a different reason; rooms or presets only on one
side (these do fail, since the two digests must be of the same fixtures: refresh the baseline's fixtures deliberately).

## Limits

- Fixtures only. The owner's stored presets are not read (AC-P4's own caveat).
- The fake probe, one timestamp (`axes.mjs`).
- `emptyColumns` and `columnExtents` of the adapted design are not recorded; the placements are.
