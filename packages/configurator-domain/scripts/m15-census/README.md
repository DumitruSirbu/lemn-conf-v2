# M15 census harness

A read-only measurement over the generated-kitchen grid. It imports the package's `src` and writes nothing into the
repository. M15 uses it for three things (`docs/milestones/M15-cabinet-move-and-extend.md`, §6 W0b, §11, §13):

- the **W0 census** (§11): what a move meets, whether a column's members share one extent, and what _Extinde_ offers;
- the three **§13 additions**: the funded gap's `regions`, **G-Q5**, and the bare run-end remainders by cause;
- the **baseline digest** that AC-P3 and AC-G5 compare against.

## Commands

Run from anywhere; the scripts find the repository themselves. Output goes to `$M15_CENSUS_OUT`, by default
`<OS temp dir>/m15-census-out`. Nothing is written under the repository, and `testing-reports/` is not used.

```sh
packages/configurator-domain/scripts/m15-census/run-all.sh census            # all slices, then the tables
packages/configurator-domain/scripts/m15-census/run-all.sh verdicts          # the census plus per-attempt verdict files (see below)
packages/configurator-domain/scripts/m15-census/run-all.sh digest           # writes the summary baseline-digest.json and per-room-digest.json
packages/configurator-domain/scripts/m15-census/run-all.sh compare <file>   # exit 1, naming the slices that differ from <file>

packages/configurator-domain/scripts/m15-census/run.sh L-left 600          # one slice: <slice> <depth> [mode] [ceiling]; mode is census (default), digest, verdicts, moves, absorb, over-tall, corner or move-verdicts
node packages/configurator-domain/scripts/m15-census/aggregate.mjs <outDir> # tables from the slice files in <outDir>

packages/configurator-domain/scripts/m15-census/run-all.sh over-tall        # M16 W0: the full-height bodies, what stands over them, and the voids (see below)
CEILING_MM=2900 packages/configurator-domain/scripts/m15-census/run-all.sh over-tall   # any mode at another ceiling

packages/configurator-domain/scripts/m15-census/run-all.sh move-verdicts    # M17 W0: every placement-direction through moveColumn, one row each: the AC-J16 base (see below)
packages/configurator-domain/scripts/m15-census/run-all.sh corner           # M17 W0: what stands beside each corner, what is past it, and whether a jump would be offered (see below)
```

`run-all.sh` runs the nine slices at both depths `JOBS` (default 6) at a time, one vitest process each, with
a log per slice (`<slice>-<depth>.log`) beside its JSON. The U's wall A sweep is cut into six slices so they run in
parallel.

## The grid

Height 2600 (the ceiling axis below changes it), the fake probe, `newKitchenSettings.cabinetDepthMm` **600 and 700**,
one timestamp.

| Shape   | Rooms per depth | Definition                                                                                  |
| ------- | --------------- | ------------------------------------------------------------------------------------------- |
| L left  | 3 136           | wall A, wall B each in {870, 900, 1000 ... 6300}                                            |
| L right | 3 136           | the same, `cornerDirection: "right"`                                                        |
| Linear  | 52              | the same widths within the linear bounds, `depthMm` 3400                                    |
| U       | 88 434          | wall A 2700 to 6000, walls B and C 1000 to 6000, all in steps of 100 (six slices by wall A) |

## The ceiling axis (M16 W0)

The room height every grid room is generated at is `CEILING_MM`, a whole number of millimetres inside the room
policy's height bounds (`ENGINE_ROOM_LIMITS.heightBounds`; 2500 and 2599 are inside). **Unset, or exactly 2600, nothing
changes**: the grid, every file name, every summary key and every digest are those of M15, byte for byte. Any other
ceiling is part of every file name, after the depth, so a run at one ceiling never reads or overwrites another's:

| Default (2600)              | `CEILING_MM=2900`                 |
| --------------------------- | --------------------------------- |
| `L-left-600.json`           | `L-left-600-c2900.json`           |
| `L-left-600.over-tall.json` | `L-left-600-c2900.over-tall.json` |
| `digest-L-left-600.json`    | `digest-L-left-600-c2900.json`    |
| `L-left-600.log`            | `L-left-600-c2900.log`            |
| `baseline-digest.json`      | `baseline-digest-c2900.json`      |
| `per-room-digest.json`      | `per-room-digest-c2900.json`      |

`ceiling.mjs` is the one place that parses it (a value that is not a positive whole number stops the run) and builds the
suffix; `run-all.sh` reads the suffix from it, so the shell and the node tools cannot disagree.

```sh
# one slice at a ceiling: the environment variable, or the fourth argument of run.sh
CEILING_MM=2900 packages/configurator-domain/scripts/m15-census/run.sh linear 600 over-tall
packages/configurator-domain/scripts/m15-census/run.sh linear 600 over-tall 2900

# the digests at a ceiling, and a later comparison with them
CEILING_MM=2900 packages/configurator-domain/scripts/m15-census/run-all.sh digest      # writes baseline-digest-c2900.json
CEILING_MM=2900 packages/configurator-domain/scripts/m15-census/run-all.sh compare <that file>
```

- **A digest summary at another ceiling** carries a `ceilingMm` field (the default's does not, so M15's two committed
  summaries are unchanged), and `compare` reports a baseline whose ceiling differs from the run's. `merge` and `compare`
  read only the partials of the run's own ceiling, so a directory holding several ceilings is safe.
- **What was exercised at another ceiling:** the `digest` and `over-tall` modes. `census`, `verdicts`, `moves` and
  `absorb` take the same suffix in their file names (`aggregate.mjs` and `aggregate-moves.mjs` read the run's own
  ceiling only), but they have not been run at another ceiling.
- **A ceiling above 2600 changes nothing the engine builds**: `LEVELS` (`module-grid.ts`) ends at 2600, so no void or
  body is ever placed above that line. Below 2600 the top level shrinks: at 2599 it is 399 mm, short of a 400 mm wall
  cabinet; at 2500 it is 300 mm, which `isOpeningSpan` rejects (an opening must exceed `MIN_SPAN_M`, 300 mm).

## Over a tall column (M16 W0, `CENSUS_MODE=over-tall`)

`run-all.sh over-tall` (or `run.sh <slice> <depth> over-tall`) measures what stands over each full-height body and what
is left empty at wall and top level, in every composed room. It reads the finished design and changes nothing: it
generates the room, derives its placement records and recomputes the voids with the editor's own `recomputeVoids`.
Each slice writes `<slice>-<depth>[-c<ceiling>].over-tall.json`, and `aggregate-over-tall.mjs <outDir>` prints one table
per ceiling and depth, one column per shape (the U's six slices summed) and a total that leaves out L-right, the mirror of
L-left. It reads **every ceiling in the directory**, where the other aggregators read the one `CEILING_MM` names.

```sh
CEILING_MM=2900 packages/configurator-domain/scripts/m15-census/run-all.sh over-tall   # all slices, then the tables
node packages/configurator-domain/scripts/m15-census/aggregate-over-tall.mjs <outDir>   # the tables again, any ceilings in <outDir>
OVER_TALL_RECORDS=1 packages/configurator-domain/scripts/m15-census/run.sh L-left 600 over-tall   # also over-tall-L-left-600.jsonl
```

`OVER_TALL_RECORDS=1` also writes each composed room's record, one JSON line per room (about 2 MB for L-left), for a
question the tables do not answer. A record holds the room key, the ceiling, the placement count, whether the room's back
wall is base-only, every full-height body, and every classified void.

**Definitions** (`over-tall-room.mjs`):

- A **full-height body** is a placement whose record `band` is `column` (the test `isFullHeightUnder` in
  `void-engine.ts` uses). The freestanding fridge is one.
- **What stands over it** is every placement on the same wall that overlaps it along the wall (by more than 1e-6 m) and
  starts at or above its top less 20 mm (`LEVEL_SNAP_M`). One line per such placement: build id, y0, height, width, depth.
  "Nothing" is an empty list.
- A **void** is a record of `recomputeVoids(records, columns)` whose top is above the wall level's start (1500 mm less
  `LEVEL_SNAP_M`), so a span that begins mid-level and runs up counts, and whose width is 200 mm or more. Its `along` is
  the world coordinate of its centre on its wall, in millimetres.
- **`under`** is the build id of what stands under it: a full-height body on its wall overlapping it and ending at or
  below its start, else the overlapping placement with the highest top there, else `nothing`. `underBand` is `column`
  for a full-height body.
- **`rule`** is the first of these that holds, in this order, so a void two rules explain is counted once and `under`
  still says what stands beneath:
  1. `large-U wall A`: `isBackWallBaseOnly(room)` holds (imported from `run-layout.ts`, not restated) and the void is on
     wall A;
  2. `ceiling under 2600`: the room is lower than 2600 and the void's top is the ceiling (within 1 mm), so the opening is
     the one the ceiling cut short. **It takes a void over a tower at 2599 too**: read `under` to tell them apart;
  3. `over a full-height body`: a full-height body stands under it;
  4. `other`: expected zero. A non-zero count is what the plan asks to be explained before W1.
- **The large U's wall A** count is the full-height bodies on wall A of a room where `isBackWallBaseOnly` holds: the
  rooms, how many have one, the bodies by build id, and the most in one room.
- **The largest placement count** is `design.placements.length`, with the room that held it.

The tables show per shape: rooms, composed, refused, thrown; the most placements in one room; the full-height bodies, by
build id, and how many have nothing over them; what stands over them, by `buildId y0 height`; the voids by rule and, under
each rule, by `under`; the large U's wall A; and up to four examples per class from each shape (`room`, `wall@along`,
`width`, `y0`, `h`, `under`; the slice file keeps up to eight). A void whose rule is `other`, and a full-height body with
nothing over it, each print examples.

## Beside each corner (M17 W0, `CENSUS_MODE=corner`)

`run-all.sh corner` (or `run.sh <slice> <depth> corner`) measures, for every composed room, each corner seen from each of
its two walls, as ADR 0195 decisions 1 to 6 read it. It also runs a tenth slice, `witness`: the rooms ADR 0195 names (L
3600 x 2400 in both hands, U 3651 / 2653 / 2777, U 2827 / 3540 / 3653) at both depths, with every side's full record
printed, and the catalogue's reach. Each slice writes `<slice>-<depth>[-c<ceiling>].corner.json`;
`aggregate-corner.mjs <outDir>` prints the tables (one column per shape and depth, the U's six slices summed).

**Nothing here runs a jump.** `moveColumn` is called only for **today's** verdict toward the corner. The hood outcome is a
**prediction**: the two columns are re-sited as decision 7 writes them (`wall` and `alongMm` only), and `move-column.ts`'s
own hood predicates are asked about the result (`corner-hood.mjs`). "Offered" is therefore an upper bound that leaves out
the post-write checks (key boundary, column drift, an opening over a body) and the translation guards.

**The unit is a side**: a room's corner seen from one wall (`<corner> <wall>`). An L is always the `left` corner, whatever
`cornerDirection` says (`corner-of.ts`), so L-left and L-right must print identical tallies; the aggregate checks that.

**Definitions** (restated in `corner-geometry.mjs`, because `corner-assembly.ts` does not exist before W1a):

- The **corner's end** of a wall is its lower end for B and C and for the left corner on A, its higher end for the right
  corner on A. Which walls a corner stands on is read off the records' own `corner`.
- The **assembly** on a wall is the columns holding a member of that corner, plus the member-less columns whose span
  overlaps one of them. Its **far edge** is the edge away from the corner; the table gives it as a distance from the corner
  (wall A's higher end is `room.widthMm`).
- The **first column** on a wall is the nearest column past the assembly's far edge that does not overlap it (the widest of
  equals). If it is occupied it is the **selected** column of that side; if it is member-less ("gap") nothing is selected
  there; if it holds another corner's piece (a very short wall) or there is none, the side is counted under that name.
- The **adjacency class** of an occupied first column is a set of flags, joined by `+` so that overlapping classes are
  counted once: `abuts` (a corner piece within 0.5 mm), `separated` (the nearest corner piece is further; its distance is
  tallied in `separationMm`), `via-gap` (an assembly gap abuts it), `blocked` (a column outside the assembly overlaps it,
  decision 6's third column). `verdicts` is today's `moveColumn` code toward the corner, per class.
- The **partner** is the first column past the _other_ wall's assembly: `occupied`, `gap`, `none` or `other corner's piece`.
- **Same width** is the two extents equal to within 0.5 mm; `widthDelta` buckets the difference.
- **Aligned** is decision 6 on both walls (no third column overlapping either span) and each column's members sharing one
  extent.
- **Offered** is same width, aligned, and no predicted hood refusal.
- `farEdge` is tallied per room, split into `approved` rooms (every wall at or above ADR 0125's minima: L 900 x 1000,
  U 2700 / 1000 / 1000) and `outside`, with the first room holding each value.
- `reachMm` is the largest off-wall reach (the distance from the wall to the frame's far face) of any placement of each
  build id in the generated rooms; `catalogueReach` (the `witness` slice) is every catalogue entry placed on wall A of a
  template room and read off its derived frame, without the probe's seat depth.

**Grid.** This is M15's grid, not the architect's: L in steps of 100 from 900 (and 870), and U with wall A 2700 to 6000 and
walls B and C 1000 to 6000, all in steps of 100. Odd-millimetre U rooms, where an unrecorded 1 mm stands beside the right
corner, are **not** in it except the named witnesses, so an absent class there is the grid's property.

## Every move, as a base for AC-J16 (M17 W0, `CENSUS_MODE=move-verdicts`)

`run-all.sh move-verdicts` (or `run.sh <slice> <depth> move-verdicts`) hands **every placement of every composed room, in
both directions**, to the real `moveColumn`, corner pieces and corner sides included (the `moves` mode takes only the
_occupied and aligned_ and _empty column_ classes). Each slice writes `move-verdicts-<slice>-<depth>.jsonl` (not
committed, about a gigabyte over the grid) and `<slice>-<depth>.move-verdicts.json` (its counts); `run-all.sh` then prints
the totals by code. A row is an array: `[room, depth, placement id, direction, isCornerSide, code, design hash, frozen-map
hash]`, where `code` is `accepted` or the refusal's code, and the hashes are the first 16 hex digits of a SHA-256 of the
result's design and of its frozen map, empty on a refusal. `isCornerSide` is 1 when ADR 0195 decision 3 holds, judged from
the design alone (`isCornerSide` in `corner-geometry.mjs`): the nearest column on that side belongs to the assembly of the
corner at that end of the wall.

`node compare-move-verdicts.mjs <base> <after>` takes two such files or two output directories holding the same set, reads
them in lockstep (rows that do not line up are an error) and **exits 1 if any non-corner side changed** (its code, or for an
accepted move its design or frozen map). Corner sides may change and are counted by `<base code> -> <after code>`. With one
argument it prints the totals of one run. It takes the base's corner flag, so run the base at a commit where the flag means
the same as it will after: it is a geometric test, written before `corner-assembly.ts` exists.

## What it needs, and what it does not touch

- It runs under the root `vitest`, because the domain is TypeScript and these scripts are `.mjs`. `run.sh` passes
  `vitest.census.config.mjs`, whose `include` is `scripts/m15-census/**/*.census.mjs`. The package's own
  `vitest.config.ts` includes `tests/**/*.test.ts` only, so `pnpm test` never runs the driver.
- **It must run against any tree that has the generation and `setWidth` of M15's baseline commit** (`4a54fa78`, before
  W1). It imports no symbol W1 added; `OVERLAP_EPSILON_M`'s predicate is restated in `width-growth.mjs` for that reason.
  To take the baseline digest, put this directory on the tree to digest and run `run-all.sh digest`.
- The files are `.mjs` with JSDoc types, not `.ts`: the package lints `.` with type-aware rules, and a `.ts` file
  under `scripts/` is outside every `tsconfig` `include`, which fails `eslint` ("not found by the project service").
  `.mjs` is linted with the type-aware rules off, so the JSDoc types are **not enforced by `pnpm lint` or
  `pnpm typecheck`**. They can be checked on demand with no config change:

  ```sh
  cd packages/configurator-domain && pnpm exec tsc --noEmit --allowJs --checkJs --strict --allowImportingTsExtensions \
    --module esnext --moduleResolution bundler --target es2022 --skipLibCheck --exactOptionalPropertyTypes \
    --noUncheckedIndexedAccess --typeRoots <a directory holding @types/node> --types node scripts/m15-census/*.mjs
  ```

## Runtime

Measured on a 16-core macOS laptop, one slice per process:

| Slice            | Rooms  | Time per depth                                                       |
| ---------------- | ------ | -------------------------------------------------------------------- |
| L-left, L-right  | 3 136  | about 19 s                                                           |
| linear           | 52     | under 1 s                                                            |
| U2700-3200 slice | 15 606 | about 2 min (121 s measured; the others hold 10 404 to 15 606 rooms) |

The G-Q5 growth sweep adds about half to the original census's time (the L-left slice took 12 s before it, 19 s with
it; U2700-3200 took 79 s, now 121 s). `run-all.sh census` runs 18 slice-depth pairs six at a time, so expect on the
order of ten minutes; the digest alone is faster, since it generates and hashes and runs no `setWidth`.

## The baseline digest

`run-all.sh digest` writes two files into `$M15_CENSUS_OUT`:

- `baseline-digest.json`, **the summary, which is the file to commit**: one entry per slice and depth (18), each the
  SHA-256 over that slice's per-room entries in grid order, plus the slice's room count:

  ```json
  { "version": 2, "slices": { "L-left@600": { "rooms": 3136, "sha256": "..." }, "U2700-3200@700": { ... } } }
  ```

- `per-room-digest.json`, **not committed** (about 16 MB): every room's entry, by depth and then room key. Rooms are
  keyed `L 900/1200`, `L-right 900/1200`, `linear 3000/3400`, `U 2700/1000/1000`.

A room's entry is **the SHA-256 of `JSON.stringify` of the generated design's `placements`, the log's `steps` and its
`commands`, as generated**: key order counts, since AC-P3 says byte-identical. A room `generateKitchen` refuses is
`refused:<reason code>:<sha-256 of its reason with params, steps and commands>`, so a room that flips between composed
and refused, or whose reason changes, changes its slice. A room that throws is `thrown:<message>`.

`run-all.sh compare <summary>` runs the digests afresh, exits 1, and names each slice whose hash or room count differs
from `<summary>` (or is missing or new). Two runs of one tree give identical files.

**To localise a mismatch to rooms**, run `run-all.sh digest` at both commits (with a different `M15_CENSUS_OUT` each)
and diff the two `per-room-digest.json` files.

## Per-attempt verdicts (M15 W1b, AC-C4, AC-C6, AC-C7)

`run-all.sh verdicts` is the census plus one file per slice and depth, `verdicts-<slice>-<depth>.jsonl` in
`$M15_CENSUS_OUT` (not committed; roughly a gigabyte over the grid). Each line is one `setWidth` growth attempt:

- **Which attempts.** Every +50 mm growth the column offers (`src: "+50"`), and every width _Extinde_ weighs for a
  body: all the column's chips above its current width that fit the gap beside it (`src: "extinde"`), not only the
  widest one accepted. Because the set does not depend on what `setWidth` accepts, a run before and a run after a fix
  hold the same attempts in the same order. A width both sweeps ask for is two lines.
- **Fields.** `room`, `depth`, `id` and `label` of the target, `src`, `from` and `to` (mm), `verdict` (`accepted` or
  `refused:<code>`). A refusal adds `sides` (`right=absent,left=absent`) and `detail`, a hash of its reason with
  params. An acceptance adds `fundedKey` and `fundedSide` (the empty column spent, and which side it is on), `moved`
  (`[id, width mm, along-wall centre mm]` of every placement the growth moved or resized, so a redirect differs from an
  identical accept), `pairsAdded` (same-wall frame pairs overlapping in the result that did not at the start: the
  collision of G-Q5 and AC-C4), `fatalAdded` (refusal-severity `validateDesignForCatalog` issues absent from the start,
  taken on the design after `reconcileSuccessfulCommandResult`, which the editor saves: AC-C6), and `designSha`.

`node compare-verdicts.mjs <base> <after>` takes two such files, or two output directories holding the same set, reads
them in lockstep (an attempt that does not line up is an error) and puts every attempt in one AC-C4 partition: unchanged;
colliding, now refused; colliding, now redirected (accepted, another funding column, no pair added); colliding, still
accepted; not colliding and accepted, now refused or with a different result (a different `designSha` or funding
column); refused, now accepted; refused, now refused with a different detail. It prints the counts and up to ten
examples of each, the G-Q5 count (accepted +50 growths adding a pair) for the base and the after run, and AC-C6's count,
and **exits 1 if any of the four partitions the plan requires to be empty is not**. Comparing a run with itself
exits 1 when that run holds colliding growths, because they are "still accepted": the U grid does at the base.

## Moves over the whole grid (plan §9, "Move")

`run-all.sh moves` hands every placement-direction the census classes as _occupied and aligned_ or _empty column_
(`spans.mjs`) to the real `moveColumn`, with the room's recorded column map, and tallies accepted moves and refusals by
code, per class. Only `MOVE_HOOD_OVERLAPS` and `NON_INTEGER_MILLIMETRES` may refuse one (`move-allow-list.mjs`).
Every `MOVES_CHECK_EVERY`th accepted move of a slice (a positive whole number, default 20; anything else stops the run)
is sampled: its result must hold no frame-overlap pair the start did not hold, and no refusal-severity
`validateDesignForCatalog` issue the start did not carry, on the design after `reconcileSuccessfulCommandResult` (as the
verdict sweep does).

Each slice writes `<slice>-<depth>.moves.json`; `aggregate-moves.mjs` prints the table, up to ten examples per refusal
code (room, depth, placement, direction), and **exits 1** when a code outside the allow-list appears, when a sampled
move shows a new overlap or validator issue, or when moves were accepted but none was sampled. `run-all.sh moves`
returns that exit code. The total leaves out L-right, which mirrors L-left room for room. **This mode imports
`moveColumn`, which exists only from the commit that added it, so unlike every other mode it cannot run against older
trees** (such as the baseline digest's commit).

## The run-end absorb (plan §6 "W2b" and §9, "Generation run-end absorb")

`run-all.sh absorb` writes `absorb-<slice>-<depth>.jsonl`, one line per room in grid order (not committed; about
220 MB over the grid). A line holds the room's digest entry (as digest mode writes it), its status (composed, refused or
thrown), each wall's free run, every planned base as `[id, buildId, wall, planned width, start, end, built width]`, and
every wall-run end with a bare remainder `0 < r < F` (`F` read from the catalogue, 200 mm). For such an end it lists the
bodies from the free end inward to the nearest counted body or the corner, each with its extent and whether it is
extendable by ADR 0191 d5's discriminator: `columnWidthChoices` says the body resizes, its width is stepped, and the
width plus `r` is inside every column member's range; its headroom is the ceiling less its width. The first such body
with headroom of at least `r` is the **candidate**, the one the absorb must widen. An end is classed by whether a
candidate stood there: absorbable; every extendable body at its ceiling; no extendable body; blocked by a counted
body (the free end's body is counted); no body on the wall.

`node compare-absorb.mjs <base> <after>` takes two such runs (files, or output directories holding the same set) and
checks every room: a room with no bare end at the base has the same digest entry after; where a candidate stood, the end
is gone, the candidate widened by exactly `r`, the bodies between it and the free end moved outward by exactly `r`, no
other body on the wall moved, and the last body ends at the run's end; a wall with nothing to absorb is unchanged; no
wall's free run (slide reserve included) changed; no composed room is refused or throws, and the refused count does
not rise. It prints counts, up to ten examples per violation, the bare ends by availability and by cause before and
after, and **exits 1 on any violation**. Each absorb row also carries the generator's own record of each end
(`generatorAbsorbs`, from `log.runEndAbsorbs`: absorbed, or bare with `NO_BODY_ON_THE_WALL`, `NO_EXTENDABLE_BODY`,
`EVERY_CANDIDATE_AT_ITS_CEILING` or `BLOCKED_BY_A_COUNTED_BODY`); the compare prints those counts by shape and depth, a
cross-tab of this harness's cause against the generator's, and the number of absorbs into a base standing directly
inboard of the fridge whose width is a multiple of 50 above 600. The last is a **heuristic upper bound** on bases the
fridge-end absorb had already grown: the harness cannot see whether the fridge moved. A tree that keeps no such record
gives zeros. At the base itself every absorbable end is, correctly, a violation.

## The §13 additions

**1. Per _Extinde_ offer.** For each accepted offer, the gap column `setWidth` would spend (the widest empty column
abutting the edge, ties by key: `byFundingCapacity`), from the recorded column map `setWidth` is handed:

- `extindeGapRegions`: its `regions`, in millimetres (`0-860` is a base-height gap, `0-2600` is full height);
- `extindeUnderStrip`: the offering body's band, whether any region starts below `FLOOR_SLOT_MAX_Y0_M` (200 mm),
  whether a **base-level frame of another column** lies under the strip the growth takes, and whether **any frame of
  another column** lies there within the body's own heights;
- `floorGapExamples`: offers of 200 mm or more whose gap reaches the floor, which §13's falsification asks for.

**2. G-Q5.** For every placement of every composed room: if its column's current width plus 50 mm is one of the widths
`columnWidthChoices` offers, hand that growth to the real `setWidth`. Tallied: not offered, attempted, refused (by
code), accepted. For each accepted growth, the same-wall frame pairs overlapping along the wall **and** in height (the
predicate of `validate-width-result.ts`: overlapping by more than 1e-6 m, abutting is not overlapping) are compared
with the pairs in the design before; a growth counts when it **adds a pair**. Up to eight witnesses (room, depth,
body, width, pairs) are kept. `pairsOverlappingBeforeAnyGrowth` counts pairs already in the generated designs, so the
answer is not confused with an existing defect. The count is **per placement target**: a column with several members
(a base, its wall cabinet, its hood) is attempted once per member, so it is a count of attempts, not of distinct column
growths. The design's own validator never checks placements against each other
(`validate-design.ts`, `WallSpan`), so this count is the only check of that.

**3. Bare run-end remainders `0 < r < 200`.** The remainder is read from `log.plan.remainderMm` per wall, which
`generateKitchen` stores after its last plan step (`planComposition`: the shape's composer, E6 and O10 inside it, the
fridge-end absorb (C5), then `withTheFreeEndsFilled` for every `r >= F`). A remainder the fill took is already 0
there. `F` is read the way `declaredFreeEndFill` reads it, the larger `minWidthMm` of the door base and the wall
cabinet, and printed (`fillFloorSeen`). The cause is read from what stands at the run's end in the same plan:

| Cause (as printed)                                                                                   | Why it survives, from source                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a planned base on this wall was not placed, so the plan's figure is not the bare floor               | a `not_placed` step names a base of the wall; §13's "refused fill tolerated"                                                                                                                                |
| at or above the fill floor yet still bare (the fill should have taken it)                            | `free-end-fill.ts` fills every `r >= F`; expected 0                                                                                                                                                         |
| no planned base stands on the wall: the whole free run is the remainder (a stub past the corner)     | no body to absorb it; the run is only the corner's reach                                                                                                                                                    |
| beside the fridge, door cabinet inboard: less than one 50 mm step left                               | C5 (`fridge-end-leftover.ts`) takes whole 50 mm steps of a leftover under 300                                                                                                                               |
| beside the fridge, door cabinet inboard: a step or more left because the cabinet reached its ceiling | C5 stops at `headroomBelowTheCeilingMm`                                                                                                                                                                     |
| beside the fridge, inboard body is not a door cabinet (C5 does not apply)                            | C5 acts only when a plain door cabinet stands directly inboard (`DOOR_BASE_BUILD_ID`)                                                                                                                       |
| a tall column ends the run (E6 or O10 left the remainder)                                            | E6's own arithmetic merges `r <= 200` into the door column, so it leaves none below 200; seen on U only, ending in `tall-oven-tower` (the U's tall layout, O10 or RQ17's lone tower), not separated further |
| no absorb rule reaches the end: whole-module leftover under the fill floor                           | `planLeftover` leaves `freeEnd mod 600`; nothing above applies, and `r < F` is not filled                                                                                                                   |

The categories are checked to sum to the total on every aggregate line (`!! causes sum` otherwise). `bareRemainderByEndBody`
names the body standing at the end. `remainderNotInBuiltDesign` counts bare ends with no empty column of that width on the
wall in the **built** design (expected 0). It is a weak check: any empty column of about that width on the wall
satisfies it, not specifically one at the run's end. The first cause row maps a `not_placed` step to a plan base by
id (`step.id` equals the base's `id`; checked on one U room, 11 of 11 bases).
