# M17 — A move toward a corner jumps over it

Status: **Planned, 2026-12-08 (architect).**
- **Branch:** `m17-move-over-the-corner`, cut from M16's tip `1afde7a3`. M16 is PR #24, not merged.
- **Merge order:** M15's PR, then M16's, then this one.
- **Decision record:** [ADR 0195](../decisions/0195-a-move-toward-a-corner-jumps-over-it-and-swaps-the-column-with-the-same-width-column-past-the-corner.md),
  **Proposed**. It supersedes ADR 0191 d3 in part, and ADR 0191 carries a dated note.
- **What may start now:** W0, the measurement. W1a waits for ADR 0195's acceptance. Owner questions OQ-1 to OQ-3 (§12)
  block nothing before W2.
- **Numbering:** checked against local refs only (`git log --all` over `docs/decisions/0195*` and `docs/milestones/M17*`,
  none found). The coordinator re-checks `origin` before W0 commits.

**Evidence tiers** are as in ADR 0195: *[doc]*, *[src]* (read at `1afde7a3`), *[inf]*, and *[scratch]*. *[scratch]*
means the architect's uncommitted measurement against the built `dist/`, on the architect's own grid. W0 re-measures every
*[scratch]* figure on the committed harness (R4).

## 1. Goal

When the customer presses the *Poziție* move button that points toward a corner, the selected body's whole column swaps
places with the first column past the corner on the other wall, if the two have the same width. Otherwise the button
stays disabled and says why. This holds at the L corner and both U corners, both ways.

The owner's case is the acceptance witness (AC-JU1): a right-hand L, the sink base 600 on wall A beside the corner, and
the dishwasher column 600 first on wall B.

## 2. Scope

**In:**
- the domain command (`moveColumn`) and its verdicts (`positionActionsFor`);
- one new refusal, `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`;
- the panel's confirmation line and its "beside the corner" reading, on both shells;
- the drafted Romanian and Russian copy;
- e2e at 1440 and 390;
- the §11 rows and dated pointers.

**Out:**
- moving or resizing any corner piece;
- a jump at unequal widths, or one that splits a gap (owner ruling 1);
- moving a row without its column (ruling 2);
- *Anulează*;
- a camera re-frame (unless OQ-2 says otherwise);
- drag;
- any change to generation, presets, persistence, pricing or *Extinde*.

**Constraints:**
- ADR 0191's swap on one wall is unchanged byte for byte (AC-J16).
- Generated output is byte-identical (AC-P1).
- `crossesOnScreen` stays the only screen-to-domain mapping (ADR 0191 d4).

## 3. Decisions this plan builds

ADR 0195, decisions 1 to 12. Their short form, for dispatch:

| # | Rule |
| --- | --- |
| d1 | A move whose nearest column on the pressed side belongs to a corner assembly is a **jump**. The whole column goes, hood included. |
| d2 | **Corner assembly** on a wall: the columns holding a structural member of that corner, plus the member-less columns whose span overlaps them. One step, not transitive, and never an occupied non-structural column. |
| d3 | **Beside the corner:** the nearest column on that side, with no column between, belongs to the assembly. Space no column records is ignored, for example the 1 mm on an odd-width U. An assembly member wins a tie. |
| d4 | **Partner:** the nearest column past the assembly's far edge on the corner's other wall, with no column between. The corner stands at the lower end of walls B and C, and at the lower or higher end of wall A for the left or right corner. One function states that. A same-width gap is a valid partner. No partner refuses `MOVE_TOWARD_CORNER`. |
| d5 | **Same width:** integer equality of the extents (`resolveColumnExtent` over non-hood members, `emptyColumnExtent` for a gap). Any difference refuses `MOVE_ACROSS_CORNER_WIDTH_DIFFERS {label, widthMm, partnerWidthMm, isPartnerEmpty}`. |
| d6 | **Alignment on both walls.** A third column overlapping the selected column's span or the partner's span refuses `MOVE_COLUMNS_NOT_ALIGNED`. |
| d7 | **Re-site.** Only `wall` and `alongMm` change, by D = partner's left edge minus the selected column's left edge, in either direction. Frozen entries move under new keys. Their `wall`, `ry` and off-wall coordinate are re-derived through `deriveCabinetWorldTransform`. `regions`, `top`, `d` and `depthFromBuildId` are kept. **Not** through the stored round trip, which collapses `regions`. |
| d8 | **No rebuild.** The price is unchanged, and the overflow mark follows the span. |
| d9 | **ADR 0003's scan stays retired:** spans are exchanged exactly, and a catalogue reach bound plus a world-space property stand guard. |
| d10 | A depth change after a jump slides each body by its own chain. Jump and depth change commute. |
| d11 | `MoveVerdict.available` gains `acrossCorner: boolean`. The screen mapping is unchanged. |
| d12 | **Refusal order:** structural, then no partner, then width, then alignment, then the translation guards, then the post-write checks. |

## 4. Module boundaries, coordinate anchors and structural dependencies

**Coordinate anchors.** All in integer millimetres on the persisted design, metres in the 3D model
(`best-practices/product-invariants.md`).
- A placement's `alongMm` is its centre along its wall.
- Wall A runs from the left corner, `x` along. Wall B runs from the left corner, `z` along. Wall C runs from the right
  corner, `z` along, with origin `(W, 0, 0)` (`room-transforms.ts` [src]).
- A jumped column is anchored to the **partner's left edge in the receiving wall's own coordinate**, never to a
  coordinate carried across the corner (ADR 0195 d7, *Alternatives*).
- The corner end of each wall is one domain function beside `cornerOf` (`corner-of.ts`). No other module names a wall
  letter for it.

**Scaling rule.** Nothing scales. Width, height, seat depth, finish and handle are untouched (d8).

**Structural dependencies.** Each travels with its body:
- the sink's cut worktop is the body's own `countertop` mesh (`kitchen-parts.ts:98`, `:792` [src]);
- the hob's hood is in its column (ADR 0191 d1);
- the deep body over a freestanding fridge is in the fridge's column (ADR 0183 d4).

The corner pieces' own dependencies are not touched:
- the X-leg seated −0.020 (§11 row 19);
- the hinge *"away from the corner"* (`kitchen-parts.ts:1579` [src]);
- the 30 mm residue between wall B's corner rows at 700 (ADR 0089).

**Module boundaries:**

| Module | Owns | Must not |
| --- | --- | --- |
| `packages/configurator-domain/src/corner-of.ts` | which corner a body belongs to; **new** `cornerEndOf(wall, corner)` | read positions for the end |
| `commands/corner-assembly.ts` (**new**, one leaf) | the assembly per corner and wall, "beside the corner", the partner (d2 to d4) | write anything; decide widths or alignment |
| `commands/move-neighbour.ts` | which move a side is: a swap pair or a jump pair, and the refusals before translation (d5, d6, d12) | re-site or translate |
| `commands/move-column.ts` | translate (swap) or re-site (jump); the frozen-map rewrite; the post-write checks | change any refusal of a same-wall swap |
| `commands/rejection.ts` | the new code and its params | — |
| `queries/position-actions.ts` | `acrossCorner` on an available verdict | decide anything itself; it runs the command |
| `apps/web/src/i18n/content.ts`, `messages/{ro,ru}.json` | sentences | product rules |
| `apps/web/src/panel/panel-model.ts`, `panel/position-actions.ts` | buttons, the "beside the corner" reading, the confirmation | a second screen mapping; re-deriving the corner |

Generation, presets, `setWidth`, *Extinde*, persistence and pricing are not touched. A diff that touches them fails AC-P1's
review.

## 5. How a jump is represented

1. **Resolve.** For the selected column, the command finds the corner assemblies on its wall and asks d3 on the pressed
   side.
   - If the side is not a corner side, M15's `resolveSwapPair` runs unchanged.
   - If it is, the command finds the corner (by `PlacementRecord.corner`), the other wall, the far edge (by
     `cornerEndOf`) and the partner. It then asks width, then alignment on both walls.
2. **Shift.** M15's `ColumnShift { span, column, deltaMm, newCentreMm, newKey }` gains `toWall`. A swap's shift has
   `toWall` equal to its own wall and today's deltas. A jump's two shifts have `deltaMm = ±D` and `toWall` set to the
   other wall. `translatedPlacements` writes `{ ...placement, wall: toWall, alongMm: alongMm + deltaMm }`.
3. **Frozen entries.** `columnsAfterTheMove` deletes both old keys, then writes each entry under
   `deriveColumnKeyAt(toWall, newCentre)`. `wall` is the new wall; `ry` is the yaw and `x` and `z` the position of
   `deriveCabinetWorldTransform({ wall: toWall, alongM: newCentre, y0M: 0, depthM: d, roomWidthM: W })`. The transform
   halves the depth itself (`room-transforms.ts` [src]). `regions`, `top`, `d` and `depthFromBuildId` are spread
   through. The map is then re-merged and `withCurrentFullHeightMembers` re-answered.
4. **Checks.** `hasCollidingKey`, `firstFractional` and `refuseAnUnsoundMove` run unchanged; they are wall-agnostic
   [src: `move-column.ts:231-246`, `:282-289`; `move-hood-overlap.ts:30-40` pairs by wall].
5. **Effect.** `ColumnsMovedEffect` is unchanged. `positionActionsFor` sets `acrossCorner` from whether any moved
   placement's wall differs between the input and the result.
6. **Scene.** No adapter change. A body's signature includes the frame's `x`, `z` and `ry`, so a wall change re-mounts
   it and re-tags its wall (`scene-sync.ts:218-224`, `:305-323` [src]).

## 6. Waves

At most five production files per wave. Paired tests and data files are not counted, and where a wave exceeds this it
says so. Every brief bans `git stash`, `git checkout -- .`, `git reset --hard` and `git clean` by name
(`agent-coordination.md`). QA gates review. The tree is frozen for QA.

| Wave | Items (≤ 5) | Production files | Depends | Tier | Reading |
| --- | --- | --- | --- | --- | --- |
| **W0** Measure, baseline, pointers | (1) A **generation digest** at `1afde7a3`, ceiling 2600, depths 600 and 700 (`run-all.sh digest`). Its summary is committed as `packages/configurator-domain/scripts/m15-census/m17-w0-baselines/baseline-digest.json`. M15's committed digests predate M16's generation change (ADR 0193) and are not the baseline. (2) **Base verdict files** (`run-all.sh verdicts`) at `1afde7a3`, kept in the coordinator's scratchpad (recorded in §11, regenerable from the base commit). (3) A **`corner` census mode** in the M15 harness, per shape (L left, L right, U), corner, wall and depth: (a) the selected side's adjacency class: abuts; unrecorded separation, with its width; via an assembly gap; blocked; (b) **today's verdict code per adjacency class**, so the *[scratch]* classes are tied to verdicts, and their overlap is counted rather than added; (c) the partner class: occupied, gap or none; (d) same or different width; (e) the hood refusal rate. The figures go in §11 and feed OQ-3. (4) The **reach table**: the maximum off-wall frame reach per catalogue body at 600 and 700, and the narrowest assembly far edge on each wall at the approved room minima (ADR 0125), both feeding ADR 0195 d9's disjunction. (5) **Docs, by the scribe, only after ADR 0195 is accepted:** dated pointers on DEVELOPMENT-SPEC §11 row 29 and §13.1's M15 note, ADR 0003 §2, M15 AC-M6 and M15 §2's non-goal *"Moving across a corner or between walls"*, and a `SUPERSESSIONS.md` entry. | none (harness and data only) | — | Coordinator-only (a measurement; R4 binds the figures); the docs item is the scribe's | This plan §11; ADR 0195 *Context* and d9; `scripts/m15-census/README.md`; `docs/best-practices/ci-and-local-gates.md` (*The `rtk` proxy*) |
| **W1a** Corner side and partner | (1) `cornerEndOf(wall, corner)` (d4). (2) `corner-assembly.ts`: the assembly (d2), "beside the corner" (d3) and the partner (d4). (3) `move-neighbour.ts`: resolve a side to a swap pair or a jump pair; refuse `MOVE_TOWARD_CORNER` (no partner), `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` (d5) and `MOVE_COLUMNS_NOT_ALIGNED` on either wall (d6), in d12's order. (4) `rejection.ts`: the new code. `content.ts` and `messages/{ro,ru}.json` get its sentence, because the web's exhaustive switch (`assertNever`, `content.ts`) fails to compile without it. The Romanian and Russian are the §12 drafts. (5) **Interim, named:** `resolveSwapPair` keeps its signature in W1a. When it resolves a jump that passes every W1a refusal, it still refuses `MOVE_TOWARD_CORNER`, so every corner side stays disabled until W1b and `move-column.ts` is untouched in W1a. **Tests W1a updates, by design:** (a) the M15 domain tests and oracle that assert `MOVE_TOWARD_CORNER` on a side that now refuses for width or alignment: `tests/support/move-oracle.ts`, `move-refusal-witnesses.ts`, `commands/move-column.test.ts`, `move-column.property.test.ts`, `rejection-totality.test.ts`; (b) the web tests the new code reaches: `apps/web/tests/i18n/golden-output-fixtures.ts` (`:1243`, and the code list at `:1392`), `golden-output-hashes.ts`, and the code list in `apps/web/tests/panel/position-row.adversarial.dom.test.ts:467-474`. | `corner-of.ts`, `commands/corner-assembly.ts` (new), `commands/move-neighbour.ts`, `commands/rejection.ts`, `apps/web/src/i18n/content.ts` (5, plus the message files `ro.json`, `ru.json` and `ro.d.json.ts`, kept in step as the repository does) | W0, ADR 0195 accepted | **Full** | ADR 0195 d1–d6, d12 and *Context*; ADR 0191 d1–d3 and its 2026-12-08 note; ADR 0121; ADR 0166 d6; DEVELOPMENT-SPEC §11 rows 16, 18, 29, 31; `move-neighbour.ts`, `corner-of.ts`, `room-transforms.ts`, `resolve-column-width.ts:28`, `plan-width-funding.ts:244`; this plan §5 steps 1, §7 AC-J1–J3, J13, J18, §8 |
| **W1b** Re-site the pair | (1) `move-neighbour.ts` returns a swap pair or a jump pair, and the interim refusal is removed. `move-column.ts` gains `ColumnShift.toWall`; `translatedPlacements` writes `wall`; `columnsAfterTheMove` re-derives `wall`, `ry`, `x` and `z` through `deriveCabinetWorldTransform` (d7). (2) `queries/position-actions.ts`: `acrossCorner` on the `available` verdict (d11). (3) The catalogue reach-bound test (d9) and the commutation property with `setCabinetDepth` (d10, AC-J11), both test-only. (4) The world-space intersection property (AC-J9), test-only, with its oracle in `tests/support/`. (5) **Tests W1b updates, by design:** (a) the M15 domain tests the interim kept green, which now assert acceptance on corner sides; (b) the web fixtures that build `{ status: "available" }`, which gain the required `acrossCorner`: `apps/web/tests/panel/position-section.test.ts:41`, `apps/web/tests/scene/selection-handles-layout.test.ts`, `selection-width-label-layout.test.ts`. Their `isBesideCorner` assertions (`position-section.test.ts:189`, `:411`) stay W2's. | `commands/move-neighbour.ts`, `commands/move-column.ts`, `queries/position-actions.ts` (3). `room-transforms.ts` is read, not edited. `command-result.ts` is not edited (§5 step 5). | W1a | **Full** | ADR 0195 d7–d11 and *Alternatives*; ADR 0191 d2 and its dated notes; ADR 0011 Gap D; ADR 0089; ADR 0183 d4; ADR 0166 d1; `move-column.ts`, `move-hood-overlap.ts`, `void-engine.ts:333-359`, `:418-427`, `:672-696`, `along-wall-chain-shift.ts`, `module-grid.ts`; DEVELOPMENT-SPEC §11 rows 28, 30, 32, 33; this plan §5 steps 2–5, §7 AC-J4–J12, J14–J17, J19, AC-P1 |
| **W2** Panel, copy, e2e | (1) `panel-model.ts`: `isBesideCorner` becomes true when the side's verdict is an available jump, or is refused with `MOVE_TOWARD_CORNER` or `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`. (2) A jump's confirmation: `panel/position-actions.ts`'s `PositionOutcome` move arm gains `acrossCorner`, read off the pressed button's verdict at click, and `describeConfirmation` picks *confirmMoved{Left,Right}AcrossCorner*. **`acrossCorner` is checked before `isBesideCorner`**: after a jump, the pressed screen side may no longer face the corner, so the post-move section cannot say what the click did. (3) The messages for (2), in §12's drafts. (4) An e2e spec, `cabinet-move-across-corner`, at 1440 and 390: the owner's case, a width refusal, and the jump back. It is added to the shard budget (`e2e-shard-budget` gate; the drift check reads the configured desktop count). (5) The visual pass (`browser-and-visual-qa.md`). | `apps/web/src/panel/panel-model.ts`, `apps/web/src/panel/position-actions.ts` (2, plus two message files) | W1b | **Light + visual**: a recorded choice. W2 changes no §11 row's required behaviour. QA re-checks the mapping, focus and read-only rows 37–42 but does not alter them, and the button verdicts come from the domain (d11). It assembles UI against a settled contract. The coordinator raises the tier to Full if the diff touches the screen mapping or keyboard handling. | ADR 0195 d11 and *Consequences*; ADR 0191 d4; ADR 0129; DEVELOPMENT-SPEC §9 *2a*, §11 rows 37, 39, 40, 42; `panel-model.ts:1160-1310`, `i18n/content.ts:290-330` and `:600-640`, `panel/position-actions.ts`, `scene/selection-handles.tsx` (read only); `tests/e2e/cabinet-move-extend*.e2e.spec.ts`; this plan §7 AC-JU1–JU7, §12 |
| **W3** Docs and close | DEVELOPMENT-SPEC §11 new rows 50 onward (AC-J1, J3, J4, J8, J9, J12, J14, JU3) and §9 *2a*'s bullet; STATUS; then the test audit (ADR 0152), `pnpm check` and `pnpm ci:local` | docs | W2 | Scribe; audit by `configurator-test-auditor` | ADR 0195; this plan; `WORKFLOW.md` step 7 |

**QA dispatches.**

- **W1a QA Reading:** ADR 0195 d1–d6, d12 and *Context*; this plan §7 AC-J1–J3, J13, J18, §8 rows 1–12; DEVELOPMENT-SPEC
  §11 rows 16, 18, 29, 31; the W1a diff and its tests; `tests/support/move-room-worlds.ts`, `move-fixtures.ts`,
  `move-oracle.ts`. The oracle for d2–d4 must be **independent**: computed from placements and the frozen map in the
  test, never by calling `corner-assembly.ts`. Both sides fed by one source cannot fail
  (`engineering-conventions.md`, *Three guards*).
- **W1b QA Reading:** ADR 0195 d7–d11; this plan §7 AC-J4–J12, J14–J17, J19, AC-P1, §8 (all rows); DEVELOPMENT-SPEC §11
  rows 28, 30, 32, 33; the W1b diff; `tests/support/move-properties.ts`, `move-world.ts`; `scripts/m15-census/README.md`
  (`verdicts`, `compare-verdicts.mjs`, `digest`).
- **W2 QA Reading:** this plan §7 AC-JU1–JU7, §12; DEVELOPMENT-SPEC §9 *2a* and §11 rows 37–42; the W2 diff;
  `apps/web/tests/panel/position-section.test.ts`, `position-row.adversarial.dom.test.ts`;
  `best-practices/browser-and-visual-qa.md`.

**Reviewer dispatches.**

- **W1a logic reviewer:** ADR 0195 d1–d6 and d12; ADR 0191 d3 and its 2026-12-08 note; ADR 0166 d6; DEVELOPMENT-SPEC
  §11 rows 16 and 18; the diff. The question to answer: does any non-corner side's verdict change, and is the corner
  found by what a body is (ADR 0121), never by a coordinate?
- **W1a clean-code reviewer:** `engineering-conventions.md`; the diff; `move-neighbour.ts` before and after.
- **W1b logic reviewer:** ADR 0195 d7–d10; ADR 0191 d2; ADR 0011 Gap D; ADR 0089; `void-engine.ts:333-359` and
  `:672-696`; the diff. The questions to answer: could a frozen entry keep its old wall's `ry`, `x` or `z`, or lose
  `regions`? Can any field other than `wall` and `alongMm` change?
- **W1b clean-code reviewer:** `engineering-conventions.md`; the diff; `move-column.ts` before and after.
- **W2 combined reviewer (Light):** DEVELOPMENT-SPEC §9 *2a*, §11 rows 37–42; ADR 0191 d4; this plan §7 AC-JU1–JU7;
  the diff.
- **W2 visual reviewer:** `best-practices/browser-and-visual-qa.md`; this plan AC-JU1, JU3, JU4, OQ-2; captures at
  390 × 844 and 1440 × 900.

**QA's green, every wave:**
- `apps/web` typecheck and vitest, as well as the domain suite. A domain wave can turn the web red through types, copy
  or golden hashes.
- `pnpm format:check` whole-tree, last.

## 7. Acceptance criteria

"Generated rooms" means the M15 census grid (L left, L right, linear, U), at depths 600 and 700 and ceiling 2600. A
*property* runs under `fast-check` over that grid's room arbitraries × every non-structural placement × both sides,
with fixed seeds. **A property owes its per-arm floor**: it reports how many corner sides, accepted jumps and refusals
per code it saw, and fails if an arm saw none (`engineering-conventions.md`, *a sweep with no floor per arm*).

### Domain (W1a, W1b)

- **AC-J1 (corner sides).** *Property:* a side is treated as a jump iff the nearest column on it, with no column
  between, belongs to a corner assembly (d2, d3). This is judged by an independent oracle.
  - **Witnesses:**
    - L 3600 × 2400: `n1` (sink, wall A 900..1500) lower, and `n6` (dishwasher, wall B 900..1500) lower;
    - U 3651 / 2653 / 2777: `n1` (sink, wall A 2100..2750) higher, across 1 mm of unrecorded space to the X-leg at 2751;
    - U 2827 / 3540 / 3653: `n9` (wall A 1500..1926) higher, through the member-less `A|2.33` (1926..2726) standing
      over the X-leg.

    (All *[scratch]*; W0 confirms them.)
  - **Must not:** a non-corner side treated as a jump; a structural column offered anything but
    `MOVE_CORNER_IS_STRUCTURAL`; an occupied non-structural column taken into the assembly.
- **AC-J2 (partner).** The partner is the nearest column past the assembly's far edge on the corner's other wall: A↔B
  at an L and at a U's left corner, A↔C at a U's right corner.
  - **Witness:** at depth 700, wall B's partner starts at 1000, not 970. The wall-row corner piece ends at 970 and the
    base return at 1000 *[scratch]*.
  - **Must not:** a partner on the selected column's own wall; a partner with another column between; a partner that
    holds a structural member.
- **AC-J3 (same width).** A jump is accepted only if the two extents are equal in whole millimetres. It is refused with
  `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`, and the design is unchanged, for:
  - partner widths of selected ± 1, ± 2 and ± 50;
  - a merged gap of 1200 against a 600 column.

  The params carry both widths and `isPartnerEmpty` correctly. A hood wider than its column does not change the verdict.
- **AC-J4 (only `wall` and `alongMm`).** For an accepted jump:
  - every placement outside the two columns is deep-equal before and after;
  - inside them, only `wall` and `alongMm` differ;
  - each member keeps its offset from its column's lower edge, to the millimetre;
  - the selected column's members now carry the partner's old wall, and the partner's members the selected column's.
- **AC-J5 (corner untouched).** Every structural placement, and every frozen entry of every assembly column, is
  deep-equal before and after every accepted or refused move.
- **AC-J6 (spans exchanged).** Before the re-merge, the frozen map holds the partner's old span, on the partner's
  wall, under the selected column's moved entry, and the reverse. Every other entry is unchanged. After it, the map
  equals `mergeAdjacentEmptyColumns` of itself (ADR 0166 criteria 1 and 2).
- **AC-J7 (frozen entries re-anchored).** For each moved entry:
  - `key = deriveColumnKeyAt(toWall, centre)`;
  - `ry`, `x` and `z` equal `deriveCabinetWorldTransform` for that wall, centre and `d / 2`;
  - `regions`, `top`, `d` and `depthFromBuildId` are deep-equal to the entry before.

  Saving and reloading the result (`projectFrozenMap`, `withFrozenMap`, `loadedWorld`) yields the same voids
  (`recomputeVoids`) as the in-memory result. **Must not:** a moved entry whose `regions` collapsed to `[y0, top]`.
- **AC-J8 (price).** The build id, width, height, finish and handle of every moved body are unchanged, and every price
  line, not only the total, is equal before and after.
  - If no span stood past a wall's end before, none does after.
  - If one did, the number of overflowing spans and the total are equal, and the mark is on the body now standing there
    (d8).
  - The run-end panel carries no price line, so a jump that moves it changes no line. The evidence: a grep of
    `packages/configurator-domain/src/pricing/` for `run-end`, `runEnd` and `RUN_END` found nothing [src]. Were it
    ever priced, this criterion would need a carve-out.
- **AC-J9 (nothing inside anything).** *Property:* no accepted move creates either:
  - a world-space intersection between two placement frames on **any pair of walls**, touching within 1e-6 m excluded,
    a pair that intersected before excluded; or
  - an along-wall frame overlap in a shared band (M15 AC-M15, on both walls).

  **Catalogue bound (test).** At every declared cabinet depth, for the corners of the approved room minima (ADR 0125),
  ADR 0195 d9's disjunction holds:
  - the maximum off-wall frame reach on wall A ≤ the B/C assembly's far edge; **or**
  - the maximum on B/C ≤ wall A's assembly far edge.

  It is not asserted at the engine floor (870, ADR 0135). A branch that holds only by touching says so in the test's
  name. A future deeper body must fail this test, not slip through it.
- **AC-J10 (no opening over a body; the validator).** After every accepted jump, `opensAnOpeningOverABody` is false, no
  derived void intersects a frame, and `validateDesignForCatalog` adds no issue its start lacked. Issues are compared as
  M15 compares them (`move-properties.ts:328-339`), except that `PLACEMENT_PAST_WALL_END` is compared by span, not by
  id (d8).
- **AC-J11 (depth commutes).** *Property:* for an accepted jump J and a depth change S (600 ↔ 700), where both orders
  are accepted, `S(J(w))` and `J(S(w))` have equal placements by id in `wall` and `alongMm`. Every column's non-hood
  members share one extent in both.
  - **Catalogue test:** only `structuralReason: "corner"` entries declare the `wall-map` chain.
- **AC-J12 (hood).**
  - A 600 hood over a 600 hob beside the corner jumps with its hob and stands centred over it on the other wall.
  - An 800 hood over a 600 hob beside the corner is refused with `MOVE_HOOD_OVERLAPS`, and the design is unchanged. It
    would meet the receiving wall's wall-row corner piece, for example wall B's 330..900 at depth 600.
  - Selecting the hood moves the same column, judged on the hob column's width.
- **AC-J13 (alignment on both walls).** Refused with `MOVE_COLUMNS_NOT_ALIGNED`, design unchanged:
  - the partner is backlog 4's 800 base under two 400 uppers (built in a fixture on wall B);
  - an occupied column overlaps the selected column's span;
  - an occupied column over the corner leg overlaps the partner's span.

  **Not refused:** the U's member-less upper-row columns over the corner (ADR 0166 d6). They are the assembly.
- **AC-J14 (back again).** *Property:* where no merge fires, a jump followed by the opposite jump from the new position
  restores the design deep-equal except `updatedAt`.
  - **Witness:** where a merge fires (a gap partner arriving beside another gap), the test pins that the jump back is
    **not** an inverse (ADR 0191 *Consequences*). It must not be "fixed".
- **AC-J15 (offered iff accepted).** *Property:* each verdict of `positionActionsFor` equals `moveColumn`'s result.
  `acrossCorner` is true iff the accepted result changed some placement's `wall`.
- **AC-J16 (nothing else changes).** On the whole grid at both depths, every placement-direction that is **not** a
  corner side has the same verdict code as W0's base verdict files, and each accepted one the same design
  (`compare-verdicts.mjs`). Corner sides are counted by outcome code and reported in §11.
- **AC-J17 (whole millimetres).** Every written `alongMm` and frozen centre is an integer. A crafted document with an
  odd-millimetre extent beside a corner is refused with `NON_INTEGER_MILLIMETRES`, never rounded.
- **AC-J18 (refusal order, d12).** Each witness has two reasons, and the first one listed wins:
  - width differs and not aligned: `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`;
  - no partner and not aligned on the selected column's wall: `MOVE_TOWARD_CORNER`;
  - a structural selected column: `MOVE_CORNER_IS_STRUCTURAL`.
- **AC-J19 (derived facts follow).** After a jump, each of these equals a fresh derivation over the result:
  - the run-end panel (ADR 0045);
  - `hasFullHeightUnder` and `hasDeepWallBodyUnder`;
  - overflow marks (ADR 0065).

### Generation (W1b, re-run at close)

- **AC-P1.** The generation digest at M17's tip equals W0's `m17-w0-baselines/baseline-digest.json` byte for byte (`run-all.sh
  compare`). No file under `generation/` or `preset/` is in the milestone's diff.

### App (W2)

- **AC-JU1 (the owner's case).** Right-hand L, 3600 × 2400, generated at depth 600. Select the sink base (wall A,
  900..1500); *Mută la dreapta* is enabled. Pressing it:
  - puts the sink column on wall B at 900..1500 and the dishwasher column on wall A at 900..1500, each with its wall
    and top cabinets;
  - keeps the panel open on the sink, its header reading *Perete B*;
  - makes the status line read the jump confirmation (§12 draft);
  - leaves the camera still (OQ-2's default).

  Measured in the browser at 1440 × 900 and 390 × 844.
- **AC-JU2 (refused).** At unequal widths the corner-side button is `aria-disabled`, focusable, and carries the new
  sentence in its accessible name. It is never the `disabled` attribute.
- **AC-JU3 (direction on screen).** On each of four corner sides — a left-hand L, a right-hand L, a U's left corner and
  a U's right corner — and from each of the corner's two walls, the selected body's projected screen x moves in the
  pressed direction in the default camera preset.
  - A failure is a **finding for the architect**. The fix is never a second mapping (ADR 0191 d4).
  - The button that jumps back is recorded per side.
- **AC-JU4 (preview).** On desktop, hovering or focusing an enabled jump shows the dotted predicted frames of both
  columns on both walls, and after the action both shells show the applied outline. A click on a neighbour or a base
  slot still selects it (§11 rows 2, 22, 40).
- **AC-JU5 (beside the corner).** After an ordinary move that ends beside the corner, the confirmation still reads *…,
  lângă dulapul de colț.*, now read off a jump verdict or a corner refusal on that side.
- **AC-JU6 (read-only).** In the share view and when read-only, the corner-side button is disabled with the
  editability reason, and the canvas handles are absent (§11 row 42).
- **AC-JU7 (keyboard).** ←/→ with focus inside the *Poziție* row perform the same jump as the button. Nowhere else does
  (§11 row 38).

## 8. QA counterexamples owed (named; each is a test that fails if the rule is broken)

| # | Case | Expected |
| --- | --- | --- |
| 1 | Partner 601 against 600, and 599 against 600 (built by `setWidth` or a fixture) | `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`, unchanged |
| 2 | Partner is a 600 gap (dishwasher column deleted) | accepted; the cabinet column goes to the other wall, the space comes back; `isPartnerEmpty` irrelevant |
| 3 | Partner is a gap merged to 1200 | width refused, `isPartnerEmpty: true` |
| 4 | A gap between the selected column and the corner (the column between deleted) | an ordinary swap with the gap (ADR 0191), not a jump |
| 5 | U, left corner and right corner, each from both walls (A→B, B→A, A→C, C→A) | AC-J1, J2, J4 |
| 6 | Left-hand L and right-hand L, same room | domain verdicts identical; screen buttons mirrored (AC-JU3) |
| 7 | Hob with a 600 hood, and with an 800 hood | AC-J12 |
| 8 | Depth 700: wall B's partner at 1000..1600; jump, then depth 600 | AC-J2, AC-J11; the 30 mm row residue on wall B unchanged |
| 9 | Receiving wall not aligned: backlog 4's 800 base under 2 × 400 as the partner | `MOVE_COLUMNS_NOT_ALIGNED` |
| 10 | 1 mm unrecorded space on a U's wall A at the right corner (U 3651 / 2653 / 2777) | corner side; the partner on C is judged |
| 11 | The U's upper-row gaps straddling the X-leg (U 2827 / 3540 / 3653) | assembly, not a refusal |
| 12 | A customer's 800 wall cabinet in the upper-row space over a U's X-leg | not part of the assembly; refuses only if it overlaps a pair span |
| 13 | A tall oven tower or a freestanding fridge with its 700-deep body over it, as selected or partner | accepted at equal width; `hasDeepWallBodyUnder` follows (AC-J19); AC-J9 holds |
| 14 | A large U (wall A of 10 000 mm and over): a column with uppers jumps onto wall A | accepted (ADR 0195 sweep, ADR 0193 d5) |
| 15 | A wall-only selected column (its base deleted) | judged on its extent; accepted at equal width |
| 16 | A crafted document: an odd-mm extent beside a corner; a frozen key collision on the receiving wall | `NON_INTEGER_MILLIMETRES`; `MOVE_KEY_COLLISION` |
| 17 | A preset adapted into a small room with a span past wall B's end beside the corner | AC-J8's overflow clause |
| 18 | No column past the corner (the other wall's run ends at the assembly) | `MOVE_TOWARD_CORNER` |
| 19 | Sabotage: drop the `wall` write, then the `ry`/`x`/`z` re-derivation, then the width check, one at a time | each must turn a named test red (R6) |

## 9. Risks

| # | Risk | Mitigation |
| --- | --- | --- |
| R1 | A frozen entry keeps its old wall's `ry`, `x` or `z`, or loses `regions` through the stored round trip | AC-J7; d7 names the transform and bans the round trip; sabotage row 19 |
| R2 | The jump changes a non-corner verdict (the resolver is shared) | AC-J16 against W0's base verdicts |
| R3 | Cross-wall intersection with zero margin on wall A's side at 700 (hood reach 900 = far edge 900, *[scratch]*) | AC-J9 bound and property; d9 names the remedy (a check in the jump) |
| R4 | The jump at a U's right corner is almost never offered under "same width only" (15 / 966 *[scratch]*) | W0 re-measures; OQ-3 |
| R5 | `isBesideCorner` silently goes false after M17, dropping a confirmation the owner approved | AC-JU5 |
| R6 | The interim W1a state disables corner sides with a wrong reason | named in W1a, closed by W1b; nothing ships mid-milestone |
| R7 | The direction on screen is not monotonic for a jump in some preset | AC-JU3 measured; a finding, not a second mapping |
| R8 | Selection is lost because the body's `col` key changes wall | §11 row 39's AC holds; e2e AC-JU1 checks the panel stays on the same id |
| R9 | e2e shard budget | W2 item 4 |

## 10. Verification method

- **Domain:**
  - paired unit tests, plus the properties above with per-arm floors;
  - R6 sabotage both ways for each of d2, d3, d5 and d7;
  - `compare-verdicts.mjs` against W0's base;
  - `run-all.sh compare` against W0's digest.
- **App:**
  - DOM tests for the buttons and the confirmation;
  - the e2e spec at both viewports;
  - a visual pass with captures (`browser-and-visual-qa.md`). A capture is the evidence, never a projection
    (`WORKFLOW.md`, *Working conventions*).
- **Gates:** `pnpm format:check` whole-tree last in each wave; `pnpm check` at close; `pnpm ci:local` before any push,
  on a clean tree (R8).

## 11. W0 measurements (to fill)

*Empty until W0 runs.* Record:
- the digest's commit and hash;
- where the base verdict files are kept;
- the corner census table, by shape, corner, wall and depth: adjacency class, partner class, same or different width,
  hood refusals;
- the reach table;
- any separation of 200 mm or more beside a corner (ADR 0195 d3's falsifier).

## 12. Owner questions

Three questions, each with a recommended default. None blocks W0 or W1. OQ-1 and OQ-2 block W2's close.

**OQ-1 — Copy (approve as drafted?).** The Russian is an agent draft and unapproved under ADR 0095 decision 2.
- `rejection.MOVE_ACROSS_CORNER_WIDTH_DIFFERS`. The choice between the two forms uses `selectordinal`, per
  `content.ts:325`'s note.
  - RO, occupied partner: *„{label}” poate trece peste colț doar în locul unei coloane de aceeași lățime: aici sunt
    {widthMm} mm, dincolo de colț {partnerWidthMm} mm.*
  - RO, empty partner: *„{label}” poate trece peste colț doar într-un spațiu liber de aceeași lățime: aici sunt
    {widthMm} mm, dincolo de colț spațiul are {partnerWidthMm} mm.*
  - RU, occupied partner: *«{label}» можно перенести через угол только на место колонки той же ширины: здесь
    {widthMm} мм, за углом {partnerWidthMm} мм.*
  - RU, empty partner: *«{label}» можно перенести через угол только в свободное место той же ширины: здесь {widthMm}
    мм, за углом {partnerWidthMm} мм.*
- `panel.position.confirmMovedLeftAcrossCorner` / `…RightAcrossCorner`:
  - RO: *Mutat la stânga, peste colț.* / *Mutat la dreapta, peste colț.*
  - RU: *Сдвинуто влево, через угол.* / *Сдвинуто вправо, через угол.*

**Default:** as drafted. The move buttons' labels stay *Mută la stânga* / *Mută la dreapta*. **Owner, 2026-12-08: as
drafted** (the Russian stays an unapproved draft).

**OQ-2 — After a jump, does the camera stay still?** This is a look question, so the coordinator asks it with a picture
of the before and after (`WORKFLOW.md`, *Owner questions about look or layout carry a picture*).
- **Default: it stays still** (§11 row 39). The selected body keeps its amber marks on the other wall, and the status
  line names the jump.
- **Alternative:** re-frame onto the receiving wall.
- **Owner, 2026-12-08 (asked with a picture): the camera stays still.**

**OQ-3 — Asked only after W0, with its figure.**
- **(a) Same width only, as ruled, given the U's right corner?** In generated U rooms the jump is offered there in
  about 15 of 966 rooms *[scratch]*, because wall A's last column absorbs the leftover. **Default: keep** (ruling 1).
- **(b) Is an empty space of the same width past the corner a valid partner?** ADR 0195 d4 says yes, an architect
  decision for parity with ADR 0191 d1. **Default: yes.** **Owner, 2026-12-08: yes** (accepted with ADR 0195).

This puts the rule back to the owner in the form it is about to be built (`documentation.md`, *A rule the owner
described…*).

## 13. Close-out owed (W3)

- DEVELOPMENT-SPEC §11 rows 50 onward. The §9 *2a* bullet: *"a move toward a corner jumps over it to the same-width
  column past it"*.
- STATUS phase row.
- The test audit report in `docs/test-audits/`.
- The plan archived only after merge.
