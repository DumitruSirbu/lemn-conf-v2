# M17 — A move toward a corner jumps over it

Dated status, 2026-12-25: shipped to main (PR #26, 2026-12-11); archived. The status line below is historical.

Status: **Built, audited and gated on the branch, 2026-12-10; the close is pending push and merge (not archived).**
Evidence is coordinator-verified (executed this session, relayed); the scribe ran nothing. The bullets below are the
earlier 2026-12-09 state and are kept as history; §13 is the current close-out.
- **Wave states:**
  - W0: done (§11).
  - W1a: committed, `4c8cdf14`.
  - W1b: committed, `bd6c0696`. Full-grid move-verdict census against the W0 base: 0 non-corner sides changed; corner
    sides 808,206 accepted, 786,168 `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`, 17,436 `MOVE_TOWARD_CORNER`; generation digest
    identical *[relayed, source-verified by the coordinator]*.
  - W2: **in review, uncommitted.**
  - W3: the docs half written 2026-12-09; the test audit, `pnpm check` and `pnpm ci:local` have **not run**.
- **Branch:** `m17-move-over-the-corner`, cut from M16's tip `1afde7a3`. M16 is PR #24, not merged.
- **Merge order:** M15's PR, then M16's, then this one.
- **Decision record:** [ADR 0196](../../decisions/0196-a-move-toward-a-corner-jumps-over-it-and-swaps-the-column-with-the-same-width-column-past-the-corner.md),
  **Proposed**. It supersedes ADR 0191 d3 in part, and ADR 0191 carries a dated note.
- **What may start now:** W0, the measurement. W1a waits for ADR 0196's acceptance. Owner questions OQ-1 to OQ-3 (§12)
  block nothing before W2.
- **W1a adjudication, 2026-12-09:** ADR 0196's dated note (d6a, the exact partner width, three readings confirmed,
  record corrections). It is folded into W1b item (1a) and §8 rows 20–23.
- **W2 plan gap, 2026-12-09:** ADR 0196's second dated note (`towardCorner` on a refused verdict). It is folded into W2
  item (1), AC-JU5 and R5; W2's domain half is reviewed at Full.
- **Numbering:** checked against local refs only (`git log --all` over `docs/decisions/0196*` and `docs/milestones/M17*`,
  none found). The coordinator re-checks `origin` before W0 commits.

**Evidence tiers** are as in ADR 0196: *[doc]*, *[src]* (read at `1afde7a3`), *[inf]*, and *[scratch]*. *[scratch]*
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

ADR 0196, decisions 1 to 12. Their short form, for dispatch:

| # | Rule |
| --- | --- |
| d1 | A move whose nearest column on the pressed side belongs to a corner assembly is a **jump**. The whole column goes, hood included. |
| d2 | **Corner assembly** on a wall: the columns holding a structural member of that corner, plus the member-less columns whose span overlaps them. One step, not transitive, and never an occupied non-structural column. |
| d3 | **Beside the corner:** the nearest column on that side, with no column between, belongs to the assembly. Space no column records is ignored, for example the 1 mm on an odd-width U. An assembly member wins a tie. *2026-12-09 (ruling 5):* a **column over the corner** (outside the assembly, overlapping a member of it) is skipped when ranking, as d4's partner search skips it. It refuses only through d6 or d6a. |
| d4 | **Partner:** the nearest column past the assembly's far edge on the corner's other wall, with no column between. The corner stands at the lower end of walls B and C, and at the lower or higher end of wall A for the left or right corner. One function states that. A same-width gap is a valid partner. No partner refuses `MOVE_TOWARD_CORNER`. |
| d5 | **Same width:** integer equality of the extents (`resolveColumnExtent` over non-hood members, `emptyColumnExtent` for a gap). Any difference refuses `MOVE_ACROSS_CORNER_WIDTH_DIFFERS {label, widthMm, partnerWidthMm, isPartnerEmpty}`. *2026-12-09:* a gap partner `emptyColumnExtent` cannot read exactly refuses `NON_INTEGER_MILLIMETRES` before the comparison; the width refusal never carries a fractional width (ADR 0196 dated note, ruling 2). |
| d6 | **Alignment on both walls.** A third column overlapping the selected column's span or the partner's span refuses `MOVE_COLUMNS_NOT_ALIGNED`. *2026-12-09:* no column is exempt for being in the assembly (ruling 1). |
| d6a | *2026-12-09.* **A column standing over the corner never jumps.** On a corner side, a selected column whose span overlaps a column of that corner's assembly on its own wall (structural or member-less) refuses `MOVE_COLUMNS_NOT_ALIGNED`. ADR 0191 d3's *"a wall-only column over the corner leg"*, never superseded, keeps its verdict. |
| d7 | **Re-site.** Only `wall` and `alongMm` change, by D = partner's left edge minus the selected column's left edge, in either direction. Frozen entries move under new keys. Their `wall`, `ry` and off-wall coordinate are re-derived through `deriveCabinetWorldTransform`. `regions`, `top`, `d` and `depthFromBuildId` are kept. **Not** through the stored round trip, which collapses `regions`. |
| d8 | **No rebuild.** The price is unchanged, and the overflow mark follows the span. |
| d9 | **ADR 0003's scan stays retired:** spans are exchanged exactly, and a catalogue reach bound plus a world-space property stand guard. |
| d10 | A depth change after a jump slides each body by its own chain. Jump and depth change commute. |
| d11 | `MoveVerdict.available` gains `acrossCorner: boolean`. The screen mapping is unchanged. |
| d12 | **Refusal order:** structural, then **standing over the corner (d6a, 2026-12-09)**, then no partner, then width (an inexact partner width first refuses `NON_INTEGER_MILLIMETRES`), then alignment, then the translation guards, then the post-write checks. |

## 4. Module boundaries, coordinate anchors and structural dependencies

**Coordinate anchors.** All in integer millimetres on the persisted design, metres in the 3D model
(`best-practices/product-invariants.md`).
- A placement's `alongMm` is its centre along its wall.
- Wall A runs from the left corner, `x` along. Wall B runs from the left corner, `z` along. Wall C runs from the right
  corner, `z` along, with origin `(W, 0, 0)` (`room-transforms.ts` [src]).
- A jumped column is anchored to the **partner's left edge in the receiving wall's own coordinate**, never to a
  coordinate carried across the corner (ADR 0196 d7, *Alternatives*).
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
| **W0** Measure, baseline, pointers | (1) A **generation digest** at `1afde7a3`, ceiling 2600, depths 600 and 700 (`run-all.sh digest`). Its summary is committed as `packages/configurator-domain/scripts/m15-census/m17-w0-baselines/baseline-digest.json`. M15's committed digests predate M16's generation change (ADR 0193) and are not the baseline. (2) **Base verdict files** (`run-all.sh verdicts`) at `1afde7a3`, kept in the coordinator's scratchpad (recorded in §11, regenerable from the base commit). (3) A **`corner` census mode** in the M15 harness, per shape (L left, L right, U), corner, wall and depth: (a) the selected side's adjacency class: abuts; unrecorded separation, with its width; via an assembly gap; blocked; (b) **today's verdict code per adjacency class**, so the *[scratch]* classes are tied to verdicts, and their overlap is counted rather than added; (c) the partner class: occupied, gap or none; (d) same or different width; (e) the hood refusal rate. The figures go in §11 and feed OQ-3. (4) The **reach table**: the maximum off-wall frame reach per catalogue body at 600 and 700, and the narrowest assembly far edge on each wall at the approved room minima (ADR 0125), both feeding ADR 0196 d9's disjunction. (5) **Docs, by the scribe, only after ADR 0196 is accepted:** dated pointers on DEVELOPMENT-SPEC §11 row 29 and §13.1's M15 note, ADR 0003 §2, M15 AC-M6 and M15 §2's non-goal *"Moving across a corner or between walls"*, and a `SUPERSESSIONS.md` entry. | none (harness and data only) | — | Coordinator-only (a measurement; R4 binds the figures); the docs item is the scribe's | This plan §11; ADR 0196 *Context* and d9; `scripts/m15-census/README.md`; `docs/best-practices/ci-and-local-gates.md` (*The `rtk` proxy*) |
| **W1a** Corner side and partner | (1) `cornerEndOf(wall, corner)` (d4). (2) `corner-assembly.ts`: the assembly (d2), "beside the corner" (d3) and the partner (d4). (3) `move-neighbour.ts`: resolve a side to a swap pair or a jump pair; refuse `MOVE_TOWARD_CORNER` (no partner), `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` (d5) and `MOVE_COLUMNS_NOT_ALIGNED` on either wall (d6), in d12's order. (4) `rejection.ts`: the new code. `content.ts` and `messages/{ro,ru}.json` get its sentence, because the web's exhaustive switch (`assertNever`, `content.ts`) fails to compile without it. The Romanian and Russian are the §12 drafts. (5) **Interim, named:** `resolveSwapPair` keeps its signature in W1a. When it resolves a jump that passes every W1a refusal, it still refuses `MOVE_TOWARD_CORNER`, so every corner side stays disabled until W1b and `move-column.ts` is untouched in W1a. **Tests W1a updates, by design:** (a) the M15 domain tests and oracle that assert `MOVE_TOWARD_CORNER` on a side that now refuses for width or alignment: `tests/support/move-oracle.ts`, `move-refusal-witnesses.ts`, `commands/move-column.test.ts`, `move-column.property.test.ts`, `rejection-totality.test.ts`; (b) the web tests the new code reaches: `apps/web/tests/i18n/golden-output-fixtures.ts` (`:1243`, and the code list at `:1392`), `golden-output-hashes.ts`, and the code list in `apps/web/tests/panel/position-row.adversarial.dom.test.ts:467-474`. | `corner-of.ts`, `commands/corner-assembly.ts` (new), `commands/move-neighbour.ts`, `commands/rejection.ts`, `apps/web/src/i18n/content.ts` (5, plus the message files `ro.json`, `ru.json` and `ro.d.json.ts`, kept in step as the repository does) | W0, ADR 0196 accepted | **Full** | ADR 0196 d1–d6, d12 and *Context*; ADR 0191 d1–d3 and its 2026-12-08 note; ADR 0121; ADR 0166 d6; DEVELOPMENT-SPEC §11 rows 16, 18, 29, 31; `move-neighbour.ts`, `corner-of.ts`, `room-transforms.ts`, `resolve-column-width.ts:28`, `plan-width-funding.ts:244`; this plan §5 steps 1, §7 AC-J1–J3, J13, J18, §8 |
| **W1b** Re-site the pair | (1a) **ADR 0196 dated note 2026-12-09, in `move-neighbour.ts` (no new production file):** (i) d6a as d12 step 2a: after `MOVE_CORNER_IS_STRUCTURAL` and before the partner is looked up, a selected span overlapping any column of `cornerAssemblyOn(side.spans, corner)` refuses `MOVE_COLUMNS_NOT_ALIGNED`; (ii) `overlapsAThirdColumn` loses its assembly exemption on both walls; (iii) the partner's width is the exact read (`emptyColumnExtent` for a gap); `undefined` refuses `NON_INTEGER_MILLIMETRES` {`field`: `"widthMm"` if the width is off-grid else `"centreMm"`, `valueMm`: the loose figure} before the width comparison. `extentOfGap`'s loose fallback is **not** changed (it screens third columns and swaps; AC-J16). (iv) In tests: the oracle (`tests/support/corner-jump-oracle.ts`) gains the d6a judgement after `structural`, still computed without `corner-assembly.ts`; its `hasAThirdColumnAcross` loses the exemption; its width reads exactly or judges non-integer. The sweep (`move-across-corner.property.test.ts`) gains a world that reaches d6a (floor ≥ 1, arm `not-aligned:over-the-corner`) and a whole-millimetre arm; the test *"never meets a corner assembly that overlaps a span the jump exchanges"* is narrowed to the partner's span (impossible by construction) and renamed to say so. The witnesses are §8 rows 20–23. (v) **Ruling 5, in `commands/corner-assembly.ts`** (a fourth production file for W1b): `cornerBesideSelected` ranks the nearest column **per corner**, after dropping every column over that corner (a span that is not in `cornerAssemblyOn(spans, corner)` and `spansOverlap`s a member of it). The swap path's ranking is untouched. Also reword the comment on `partnerPastTheCorner` (`:77-79`), which is false (F2), to: *"A column that starts inside the assembly stands over the corner: it is never a candidate and never moves. It refuses the move only where it overlaps the partner's span (decision 6)."* The oracle's `cornerBesideOn` gains the same skip, computed independently. The census `isCornerSide` (`scripts/m15-census/corner-geometry.mjs`) is brought to the amended d3, and the number of grid sides on which the old and new readings differ is reported; expected 0 [inf]. The witnesses are §8 rows 24–26. (1b) `move-neighbour.ts` returns a swap pair or a jump pair, and the interim refusal is removed. `move-column.ts` gains `ColumnShift.toWall`; `translatedPlacements` writes `wall`; `columnsAfterTheMove` re-derives `wall`, `ry`, `x` and `z` through `deriveCabinetWorldTransform` (d7). (2) `queries/position-actions.ts`: `acrossCorner` on the `available` verdict (d11). (3) The catalogue reach-bound test (d9) and the commutation property with `setCabinetDepth` (d10, AC-J11), both test-only. (4) The world-space intersection property (AC-J9), test-only, with its oracle in `tests/support/`. (5) **Tests W1b updates, by design:** (a) the M15 domain tests the interim kept green, which now assert acceptance on corner sides; (b) the web fixtures that build `{ status: "available" }`, which gain the required `acrossCorner`: `apps/web/tests/panel/position-section.test.ts:41`, `apps/web/tests/scene/selection-handles-layout.test.ts`, `selection-width-label-layout.test.ts`. Their `isBesideCorner` assertions (`position-section.test.ts:189`, `:411`) stay W2's. | `commands/move-neighbour.ts`, `commands/move-column.ts`, `queries/position-actions.ts`, `commands/corner-assembly.ts` (4; the last added 2026-12-09 for ruling 5). `room-transforms.ts` is read, not edited. `command-result.ts` is not edited (§5 step 5). | W1a | **Full** | ADR 0196 d7–d11, *Alternatives* and its **dated note of 2026-12-09** (rulings 1–4); ADR 0191 d2, d3 (*Columns not aligned*) and its dated notes; `fixtures/kitchen-l-design.ts` (`p8`, `p10`, `p15`, `p16`, `p25`); `commands/corner-assembly.ts`; `tests/support/corner-jump-oracle.ts`; ADR 0011 Gap D; ADR 0089; ADR 0183 d4; ADR 0166 d1; `move-column.ts`, `move-hood-overlap.ts`, `void-engine.ts:333-359`, `:418-427`, `:672-696`, `along-wall-chain-shift.ts`, `module-grid.ts`; DEVELOPMENT-SPEC §11 rows 28, 30, 32, 33; this plan §5 steps 2–5, §7 AC-J4–J12, J14–J17, J19, AC-P1 |
| **W2** Panel, copy, e2e | (1) `panel-model.ts`: `isBesideCorner` becomes true when the side's verdict is an available jump, or is refused with `MOVE_TOWARD_CORNER` or `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`. **Amended 2026-12-09 (ADR 0196, dated note *a refused verdict says whether its side faces a corner*):** `isBesideCorner` is `acrossCorner` on an available verdict and the new required `towardCorner` on a refused one, with no code list; the domain answers `towardCorner` in `commands/move-neighbour.ts` (one exported predicate sharing `resolveMovePlan`'s branch) and `queries/position-actions.ts`. (2) A jump's confirmation: `panel/position-actions.ts`'s `PositionOutcome` move arm gains `acrossCorner`, read off the pressed button's verdict at click, and `describeConfirmation` picks *confirmMoved{Left,Right}AcrossCorner*. **`acrossCorner` is checked before `isBesideCorner`**: after a jump, the pressed screen side may no longer face the corner, so the post-move section cannot say what the click did. (3) The messages for (2), in §12's drafts. (4) An e2e spec, `cabinet-move-across-corner`, at 1440 and 390: the owner's case, a width refusal, and the jump back. It is added to the shard budget (`e2e-shard-budget` gate; the drift check reads the configured desktop count). (5) The visual pass (`browser-and-visual-qa.md`). | `apps/web/src/panel/panel-model.ts`, `apps/web/src/panel/position-actions.ts` (2, plus two message files); **2026-12-09:** `packages/configurator-domain/src/commands/move-neighbour.ts`, `packages/configurator-domain/src/queries/position-actions.ts` (item (1)'s domain half) | W1b | **Light + visual** for the app half: a recorded choice. **2026-12-09: Full for item (1)'s domain half** (logic reviewer on the two domain files, Reading: ADR 0196 d3, d11, d12 and the dated note *a refused verdict says whether its side faces a corner*; `move-neighbour.ts` before and after). W2 changes no §11 row's required behaviour. QA re-checks the mapping, focus and read-only rows 37–42 but does not alter them, and the button verdicts come from the domain (d11). It assembles UI against a settled contract. The coordinator raises the tier to Full if the diff touches the screen mapping or keyboard handling. | ADR 0196 d11 and *Consequences*, and its dated note *a refused verdict says whether its side faces a corner* (2026-12-09); `commands/move-neighbour.ts` (`resolveMovePlan`, `resolveSwapWithNeighbour`, `spansAbuttingOn`), `commands/corner-assembly.ts` (`cornerBesideSelected`, read only), `queries/position-actions.ts`, `tests/support/corner-jump-oracle.ts` (`judgeMoveTowardCorner`); ADR 0191 d4; ADR 0129; DEVELOPMENT-SPEC §9 *2a*, §11 rows 37, 39, 40, 42; `panel-model.ts:1160-1310`, `i18n/content.ts:290-330` and `:600-640`, `panel/position-actions.ts`, `scene/selection-handles.tsx` (read only); `tests/e2e/cabinet-move-extend*.e2e.spec.ts`; this plan §7 AC-JU1–JU7, §12 |
| **W3** Docs and close (*state 2026-12-09: docs half written; audit and gates not run. W2, as relayed: `isBesideCorner` reads the domain's `acrossCorner` / `towardCorner`; the confirmation "Mutat la stânga/dreapta, peste colț." (RO approved, RU an unapproved draft); the outcome's `acrossCorner` is stamped in `applyPositionAction` from the domain verdict before the move, not read off the button, which review judged correct (a deviation from item (2)'s "read off the pressed button's verdict"); e2e `cabinet-move-across-corner` at 1440 and 390, 12 passed; dom tests for screen direction (24 jumps over 8 corner-side cells, all in the pressed direction) and preview; visual pass: the owner's case confirmed at both viewports, the camera still, handles pointing the right way*) | DEVELOPMENT-SPEC §11 new rows 50 onward (AC-J1, J3, J4, J8, J9, J12, J14, JU3) and §9 *2a*'s bullet; STATUS; then the test audit (ADR 0152), `pnpm check` and `pnpm ci:local` | docs | W2 | Scribe; audit by `configurator-test-auditor` | ADR 0196; this plan; `WORKFLOW.md` step 7 |

**QA dispatches.**

- **W1a QA Reading:** ADR 0196 d1–d6, d12 and *Context*; this plan §7 AC-J1–J3, J13, J18, §8 rows 1–12; DEVELOPMENT-SPEC
  §11 rows 16, 18, 29, 31; the W1a diff and its tests; `tests/support/move-room-worlds.ts`, `move-fixtures.ts`,
  `move-oracle.ts`. The oracle for d2–d4 must be **independent**: computed from placements and the frozen map in the
  test, never by calling `corner-assembly.ts`. Both sides fed by one source cannot fail
  (`engineering-conventions.md`, *Three guards*).
- **W1b QA Reading:** ADR 0196 d7–d11 and its dated note of 2026-12-09; ADR 0191 d3 (*Columns not aligned*);
  `fixtures/kitchen-l-design.ts`; `tests/support/corner-jump-oracle.ts`; this plan §7 AC-J4–J12, J14–J17, J19, AC-P1, §8 (all rows); DEVELOPMENT-SPEC §11
  rows 28, 30, 32, 33; the W1b diff; `tests/support/move-properties.ts`, `move-world.ts`; `scripts/m15-census/README.md`
  (`verdicts`, `compare-verdicts.mjs`, `digest`).
- **W2 QA Reading:** this plan §7 AC-JU1–JU7, §12; ADR 0196 d11 and its dated note *a refused verdict says whether its
  side faces a corner* (2026-12-09); `tests/support/corner-jump-oracle.ts`; DEVELOPMENT-SPEC §9 *2a* and §11 rows 37–42; the W2 diff;
  `apps/web/tests/panel/position-section.test.ts`, `position-row.adversarial.dom.test.ts`;
  `best-practices/browser-and-visual-qa.md`.

**Reviewer dispatches.**

- **W1a logic reviewer:** ADR 0196 d1–d6 and d12; ADR 0191 d3 and its 2026-12-08 note; ADR 0166 d6; DEVELOPMENT-SPEC
  §11 rows 16 and 18; the diff. The question to answer: does any non-corner side's verdict change, and is the corner
  found by what a body is (ADR 0121), never by a coordinate?
- **W1a clean-code reviewer:** `engineering-conventions.md`; the diff; `move-neighbour.ts` before and after.
- **W1b logic reviewer:** ADR 0196 d7–d10 and its dated note of 2026-12-09 (d6a, the exact partner width); ADR 0191 d2
  and d3; ADR 0011 Gap D; ADR 0089; `void-engine.ts:333-359` and
  `:672-696`; the diff. The questions to answer: could a frozen entry keep its old wall's `ry`, `x` or `z`, or lose
  `regions`? Can any field other than `wall` and `alongMm` change?
- **W1b clean-code reviewer:** `engineering-conventions.md`; the diff; `move-column.ts` before and after.
- **W2 domain logic reviewer (Full, added 2026-12-09):** ADR 0196 d3, d11, d12 and its dated note *a refused verdict
  says whether its side faces a corner*; this plan AC-JU5; `move-neighbour.ts` and `queries/position-actions.ts` before
  and after; `corner-assembly.ts` (read only). The question to answer: can `towardCorner` and `resolveMovePlan`'s branch
  ever disagree, and does any `moveColumn` verdict, design or frozen map change?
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
  - *2026-12-09 (ADR 0196 dated note, ruling 4):* the stored form keeps one interval per column, so a crafted
    multi-region entry collapses on reload legitimately. The reload half compares the **document and the voids**, never
    the frozen map. It is asserted on worlds whose start survives its own round trip with equal voids; the rest are
    counted and reported. The `regions` must-not is asserted **in memory** on the command's output.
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
  ADR 0196 d9's disjunction holds:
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
  - an occupied column over the corner leg overlaps the partner's span;
  - *2026-12-09 (d6a):* the **selected** column's span overlaps a column of the corner's assembly on its own wall,
    structural or member-less. This holds at any partner width, before `MOVE_TOWARD_CORNER` and the width. The seeded
    witness is §8 row 20.

  *Property (2026-12-09):* for every accepted jump, no column other than the pair's own overlaps the selected span on
  its wall or the partner's span on its wall by more than `EDGE_TOLERANCE_MM`. It is judged by the independent oracle.

  **Not refused:** the U's member-less upper-row columns over the corner (ADR 0166 d6). They are the assembly.
- **AC-J14 (back again).** *Property:* where no merge fires, a jump followed by the opposite jump from the new position
  restores the design deep-equal except `updatedAt`.
  - **Witness:** where a merge fires (a gap partner arriving beside another gap), the test pins that the jump back is
    **not** an inverse (ADR 0191 *Consequences*). It must not be "fixed".
  - *2026-12-09 (ruling 5), property, both walls agree.* For every accepted jump of S with partner P, the move of P
    toward the same corner on P's wall, judged on the **start**, is accepted with partner S. The sweep includes worlds
    with a column over the corner, on an odd and an even wall A, with a floor ≥ 1 per parity. **Must not:** a verdict
    that changes with wall A's parity alone (§8 rows 24–25).
- **AC-J15 (offered iff accepted).** *Property:* each verdict of `positionActionsFor` equals `moveColumn`'s result.
  `acrossCorner` is true iff the accepted result changed some placement's `wall`.
- **AC-J16 (nothing else changes).** On the whole grid at both depths, every placement-direction that is **not** a
  corner side has the same verdict code as W0's base verdict files, and each accepted one the same design
  (`compare-verdicts.mjs`). Corner sides are counted by outcome code and reported in §11.
  - *2026-12-09:* corner sides refused at d6a's step 2a are reported as their own count. The expected count on the
    generated grid is 0 [inf: in generated shells the row over the leg is the structural wall unit or member-less].
    A non-zero count goes to the architect before W1b closes.
- **AC-J17 (whole millimetres).** Every written `alongMm` and frozen centre is an integer. A crafted document with an
  odd-millimetre extent beside a corner is refused with `NON_INTEGER_MILLIMETRES`, never rounded.
  - *2026-12-09 (ruling 2):* this includes a member-less partner whose centre or width is off the grid. It is refused
    `NON_INTEGER_MILLIMETRES` before the width comparison. Every `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` emitted carries an
    integer `widthMm` and `partnerWidthMm` (a property over the sweep).
- **AC-J18 (refusal order, d12).** Each witness has two reasons, and the first one listed wins:
  - width differs and not aligned: `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`;
  - no partner and not aligned on the selected column's wall: `MOVE_TOWARD_CORNER`;
  - a structural selected column: `MOVE_CORNER_IS_STRUCTURAL`;
  - *2026-12-09:* standing over the corner and width differs: `MOVE_COLUMNS_NOT_ALIGNED` (d6a precedes the width;
    §8 row 20).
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
  **Amended 2026-12-09** (ADR 0196, dated note *a refused verdict says whether its side faces a corner*): read off
  `acrossCorner` or the refused arm's `towardCorner`, never a code.
  - *Domain property*, over the sweep in `move-across-corner.property.test.ts`. Let the oracle's corner side be
    `judgeMoveTowardCorner`'s kind being neither `structural` nor `not-a-corner-side`. Then:
    - on every refused side, `towardCorner` equals (oracle corner side ∨ code `MOVE_TOWARD_CORNER`);
    - on every available side, `acrossCorner` equals the oracle corner side.
  - *Witness*: the crafted 800 hood over a 600 hob at A 900..1500 (`move-across-corner.resite.adversarial.test.ts`)
    reads `{refused, MOVE_HOOD_OVERLAPS, towardCorner: true}` toward lower.
  - *Must not*: `towardCorner` is `false` for `MOVE_NO_NEIGHBOUR`, for `MOVE_CORNER_IS_STRUCTURAL`, and for a non-corner
    `MOVE_HOOD_OVERLAPS` (`move-column.test.ts`, *"refuses to carry a 800 mm hood over 600 mm bodies beside a wall
    cabinet"*).
  - *App*: a refused verdict flagged `towardCorner: true` adds the clause whatever its code, including one W2 never
    listed. One flagged `false` does not, even `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`.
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
| 9 | Receiving wall not aligned: backlog 4's 800 base under 2 × 400 as the partner, **selected column 800** (2026-12-09: a tie between partners goes to the widest, ruling 3; with a 600 selection the verdict is the width refusal {600, 800}) | `MOVE_COLUMNS_NOT_ALIGNED` |
| 10 | 1 mm unrecorded space on a U's wall A at the right corner (U 3651 / 2653 / 2777) | corner side; the partner on C is judged |
| 11 | The U's upper-row gaps straddling the X-leg (U 2827 / 3540 / 3653) | assembly, not a refusal |
| 12 | A customer's 800 wall cabinet in the upper-row space over a U's X-leg | not part of the assembly; refuses only if it overlaps a pair span. *2026-12-09:* when it is itself the selection, it never jumps (d6a): toward the corner with an assembly column ahead, `MOVE_COLUMNS_NOT_ALIGNED`; away from it, not a corner side (ruling 3.2: `MOVE_COLUMNS_NOT_ALIGNED` toward higher, `MOVE_NO_NEIGHBOUR` at the wall end, as pinned) |
| 13 | A tall oven tower or a freestanding fridge with its 700-deep body over it, as selected or partner | accepted at equal width; `hasDeepWallBodyUnder` follows (AC-J19); AC-J9 holds |
| 14 | A large U (**A + B + C ≥ 10 000 mm**, `LARGE_U_TOTAL_MM`, `generation/run-layout.ts:127`; corrected 2026-12-09, it is not wall A alone): a column with uppers jumps onto wall A | accepted (ADR 0196 sweep, ADR 0193 d5) |
| 15 | A wall-only selected column (its base deleted) | judged on its extent; accepted at equal width |
| 16 | A crafted document: an odd-mm extent beside a corner; a frozen key collision on the receiving wall | `NON_INTEGER_MILLIMETRES`; `MOVE_KEY_COLLISION` |
| 17 | ~~A preset adapted into a small room~~ *2026-12-09 (ruling 4): no adaptation of 504 overflows [relayed from QA].* A crafted L whose wall B ends 1 mm inside the **partner** (the column abutting the far-wall assembly's far edge, nothing recorded between; not a column reached across unrecorded space, such as 2000..2600) | AC-J8's overflow clause, in both directions |
| 18 | No column past the corner (the other wall's run ends at the assembly) | `MOVE_TOWARD_CORNER` |
| 19 | Sabotage: drop the `wall` write, then the `ry`/`x`/`z` re-derivation, then the width check, one at a time. *2026-12-09:* also delete d6a's step 2a (*corrected 2026-12-09 from QA's run on the real code:* row 21 stays `MOVE_COLUMNS_NOT_ALIGNED`, because without the assembly exemption the X-leg is a third column across the selection; step 2a alone is observable only by ordering — the seeded L (p10, p16) and a cabinet over the leg pressed toward the corner read the width sentence, and a selection over the leg with no partner reads `MOVE_TOWARD_CORNER`; rows 21 and 22 die only under step 2a deleted **and** the exemption restored), move step 2a after the width (row 20 turns to the width refusal), drop ruling 5's skip (row 24's `n9` turns back to `MOVE_COLUMNS_NOT_ALIGNED`, and row 26's 1 mm case to refused), and restore the loose partner width (row 23 (a) turns to the width refusal, so it is killed by code; row 23 (b) reaches `firstFractional`'s `NON_INTEGER_MILLIMETRES` with another `field`, so it is killed by params) | each must turn a named test red (R6) |
| 20 | *2026-12-09, ruling 1, the reachable witness.* `KITCHEN_L_DESIGN`, remove `p8` then `p15` through `removePlacement` + `advancedBy`. Select `p10`, then `p16` (one column, `A|0.75`, 600..900, over the X-leg `A|0.45`), and move toward the corner (lower). | `MOVE_COLUMNS_NOT_ALIGNED`, design returned unchanged; **never** `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` (W1a gives {300, 600}). Toward higher: `MOVE_COLUMNS_NOT_ALIGNED`. All four equal `1afde7a3`'s verdicts *[scratch]* |
| 21 | *Ruling 1, equal width.* Crafted (`craftedWorld`/`columnFrom`): a wall-only 300 column at A 600..900 over the left X-leg, an empty wall-row assembly column at A 0..600, and a **wall-only** 300 partner abutting wall B's far edge. The partner must be wall-only: moved to A 600..900 it stands where the selected one stood, so no post-write check can refuse it with the same code, and without step 2a the jump is accepted. Prefer an editor-reached construction if one exists, and say which was used. | `MOVE_COLUMNS_NOT_ALIGNED`, design unchanged. This is the load-bearing witness: without step 2a, W1b accepts it |
| 22 | *Ruling 1, member-less.* Crafted: a wall-row gap overlapping both the selected base column and the X-leg. Plus the non-regression: U 2827 / 3540 / 3653 `n9`, whose `A|2.33` only touches it | the first refuses `MOVE_COLUMNS_NOT_ALIGNED`; the second is still judged on its partner (AC-J1 witness, `move-across-corner.adversarial.test.ts` *"belong to the corner…"* unchanged) |
| 23 | *Ruling 2.* Crafted gap partner past the corner with a 600 column selected: (a) width off the grid (e.g. `w` = 0.600003 m, with `z` shifted by half the difference so the lower edge stays on the far edge; 0.6000004 m is inside `toExactMillimetres`'s 1e-3 mm tolerance and reads as exact); (b) whole width, centre off the grid | `NON_INTEGER_MILLIMETRES` with the full params asserted, `{field: "widthMm", valueMm}` / `{field: "centreMm", valueMm}` (the loose figure), design unchanged; never `MOVE_ACROSS_CORNER_WIDTH_DIFFERS`, never accepted |
| 24 | *2026-12-09, ruling 5, odd wall A (reachable).* Generated U 2827 / 3540 / 3653 at 600. Insert `wall-cabinet` into the 800 mm member-less column over wall A's right X-leg; it stands at 1926..2726, y0 1500. Then `n9` (A 1500..1926) moves toward higher, and `n4` (C 900..1500) toward lower. | both are corner sides with each other as partner. `n9`: `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` {426, 600}, where W1a gives `MOVE_COLUMNS_NOT_ALIGNED` *[scratch]*. `n4`: {600, 426}. The cabinet is unchanged |
| 25 | *Ruling 5, even control.* The same with wall A = 2828; the cabinet stands at 1928..2728. | `n9` {428, 600}, `n4` {600, 428}, as W1a already gives *[scratch]*. Rows 24 and 25 differ only in the widths |
| 26 | *Ruling 5, equal widths (W1b).* Crafted (`craftedWorld`, `STRADDLING_U_ROOM`): a 600 base S on A ending 1 mm short of the right X-leg; a wall-only cabinet over the X-leg abutting S's right edge, overlapping neither S nor the partner; and a 600 partner P on C at the far edge. Then the same with S abutting the X-leg (0 mm). | at both separations: S toward higher is **accepted**, P toward lower is **accepted**, each with the other as partner; the jump back restores the design (AC-J14); the cabinet over the leg is deep-equal before and after |

## 9. Risks

| # | Risk | Mitigation |
| --- | --- | --- |
| R1 | A frozen entry keeps its old wall's `ry`, `x` or `z`, or loses `regions` through the stored round trip | AC-J7; d7 names the transform and bans the round trip; sabotage row 19 |
| R2 | The jump changes a non-corner verdict (the resolver is shared) | AC-J16 against W0's base verdicts |
| R3 | Cross-wall intersection with zero margin on wall A's side at 700 (hood reach 900 = far edge 900, *[scratch]*) | AC-J9 bound and property; d9 names the remedy (a check in the jump) |
| R4 | The jump at a U's right corner is almost never offered under "same width only" (15 / 966 *[scratch]*) | W0 re-measures; OQ-3 |
| R5 | `isBesideCorner` silently goes false after M17, dropping a confirmation the owner approved | AC-JU5. **2026-12-09:** a late decision 12 refusal on a corner side (`MOVE_HOOD_OVERLAPS`, `MOVE_COLUMNS_NOT_ALIGNED`, `NON_INTEGER_MILLIMETRES`, `MOVE_KEY_COLLISION`, …) shares its code with non-corner sides, so a code list cannot catch it; closed by `towardCorner` on the refused verdict (ADR 0196 dated note) and AC-JU5's domain property (refused: `towardCorner` = oracle corner side ∨ `MOVE_TOWARD_CORNER`; available: `acrossCorner` = oracle corner side). Generated rooms: 0 such refusals on 1,611,810 corner sides *[scratch]*; edited rooms: not measured |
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

## 11. W0 measurements

Run 2026-12-08, evidence tier **[run]** (a command executed in this worktree; its exit code is quoted). The base is
`1afde7a3`. HEAD during W0 was `48a046d4`, whose diff from `1afde7a3` is docs only: `git diff --stat 1afde7a3 HEAD --
packages apps` printed nothing (exit 0). The harness changes (§11.3) were uncommitted when these ran. Scratch files are in
`/private/tmp/claude-501/s/725396806589/scratchpad/m17-w0/`.

### 11.1 The generation digest (W0 item 1)

| | |
| --- | --- |
| Command | `M15_CENSUS_OUT=<scratch>/digest JOBS=6 run-all.sh digest` (ceiling unset, so 2600; depths 600 and 700), exit **0**, 3 min 39 s |
| File | `packages/configurator-domain/scripts/m15-census/m17-w0-baselines/baseline-digest.json` |
| Entries | 18 slice-depth pairs, no `ceilingMm` field |
| SHA-256 of the file | `9793305b2c262f9999370897041231c11ea5c70e0f58bea6f732f948547117cf` |
| Reproduced | `run-all.sh compare m17-w0-baselines/baseline-digest.json`, run on the tree with the §11.3 harness changes: `compared 18 slice-depth entries … 0 differ`, exit **0** |

It differs from M15's committed `baseline-digest.json` (for example `L-left@600`: `b5a1571a…` there, `23b55b37…` here), as the
plan expected: M15's predates ADR 0193. The file is left in the tree, not committed.

### 11.2 The base verdict files (W0 item 2)

`M15_CENSUS_OUT=<scratch>/verdicts JOBS=6 run-all.sh verdicts`, exit **0**, 8 min 56 s. Kept in
`/private/tmp/claude-501/s/725396806589/scratchpad/m17-w0/verdicts/`: 18 files `verdicts-<slice>-<depth>.jsonl`, 1.1 GB,
plus the census tables. Their SHA-256 list is `/private/tmp/claude-501/s/725396806589/scratchpad/m17-w0/verdicts.sha256` (its own SHA-256 is `4eaa15bbbd33a02af956a194d858916bac0c44016633496d343272629b328d76`). The scratchpad may be cleared; regenerate at any commit whose `packages/` equals `1afde7a3`'s with `M15_CENSUS_OUT=<dir> packages/configurator-domain/scripts/m15-census/run-all.sh verdicts`, and compare the hashes. No harness code file was edited while the run was going; new files were added to the folder but nothing imported them, and only the README, which no script reads, changed. So the files are the base's.

**These growth-sweep files are not AC-J16's base.** Each line is one `setWidth` growth attempt (`src: "+50"` or `"extinde"`,
fields `from`, `to`, `verdict`, `fundedKey`, `pairsAdded`, …; README, *Per-attempt verdicts*), while AC-J16 compares every
placement-direction *move* verdict. They stay as the *Extinde* and growth base (`compare-verdicts.mjs`). The AC-J16 base is
11.2b.

### 11.2b The AC-J16 base: every move verdict (added after the W0 report)

A new mode, `CENSUS_MODE=move-verdicts` (`move-verdicts-census.mjs`; README section *Every move, as a base for AC-J16*), hands
**every placement of every composed room, both directions** to the real `moveColumn`, corner pieces and corner sides
included. Each row is `[room, depth, placement id, direction, isCornerSide, code, design hash, frozen-map hash]`, the hashes
the first 16 hex digits of a SHA-256 of the result's design and of its frozen map (empty on a refusal). `isCornerSide` is ADR
0196 d3 judged from the design alone (`isCornerSide`, `corner-geometry.mjs`), so the base carries its own split of "corner
side" and "not". `compare-move-verdicts.mjs <base> <after>` reads two runs in lockstep and **exits 1 if any non-corner side
changed** (code, design hash or frozen-map hash); corner sides are counted by `<base code> -> <after code>`, which is what
AC-J16 asks to report. `run-all.sh move-verdicts` is wired in.

| | |
| --- | --- |
| Tree | code identical to `1afde7a3`: `git diff --stat 1afde7a3 HEAD -- packages apps` printed nothing (exit 0); HEAD `48a046d4` |
| Command | `M15_CENSUS_OUT=<scratch>/move-verdicts JOBS=8 run-all.sh move-verdicts`, exit **0**, 9 min 10 s |
| Grid | the whole M15 grid at both depths (nothing was cut): 185,476 composed rooms, **14,432,300 placement-directions**, L-right included, 1.2 GB over 18 files |
| Where | `/private/tmp/claude-501/s/725396806589/scratchpad/m17-w0/move-verdicts/` (`move-verdicts-<slice>-<depth>.jsonl`, `<slice>-<depth>.move-verdicts.json`); SHA-256 list `…/m17-w0/move-verdicts.sha256` (its own SHA-256 `b8eb80f07bbc0132758d9a2ded3efad788f4a4fce16eb5227db8d06454b47107`); regenerable at any commit whose `packages/` equals `1afde7a3`'s |

Totals at the base:

| Side | Code | Placement-directions |
| --- | --- | --- |
| non-corner | `accepted` | 8,766,430 |
| non-corner | `MOVE_CORNER_IS_STRUCTURAL` | 3,289,808 |
| non-corner | `MOVE_NO_NEIGHBOUR` | 764,252 |
| corner side | `MOVE_TOWARD_CORNER` | 1,611,810 |

Every corner side is refused `MOVE_TOWARD_CORNER` today; no other refusal code occurs on this grid. Checks run on the tool:
- a run compared with itself: exit **0**, "non-corner sides changed: 0";
- a second run of `L-left` at 600 is byte-identical to the full run's file (`cmp`, exit 0), so the base is deterministic;
- a copy of `L-left@600` with one non-corner design hash altered: exit **1**, naming the row;
- a copy with one corner side altered (`MOVE_TOWARD_CORNER` to `accepted`): exit **0**, counted as `MOVE_TOWARD_CORNER -> accepted: 1`.

Two limits. The grid's 100 mm steps hide the odd-width U's 1 mm separation (11.3), so its corner-side verdicts
(`MOVE_NO_NEIGHBOUR`, `MOVE_COLUMNS_NOT_ALIGNED`) are not in this base; AC-J16 should add the rooms U 3651 / 2653 / 2777
and U 2827 / 3540 / 3653, and a slice of arbitrary-millimetre U rooms, at both runs. And `isCornerSide` is a geometric test
written before `corner-assembly.ts`; W1a's QA should check the two agree before AC-J16 relies on the split.

### 11.3 The `corner` census mode (W0 item 3)

`run-all.sh corner` (README section *Beside each corner*), exit **0**, 3 min 51 s, over M15's grid at both depths plus a
`witness` slice. Files: `corner-census.mjs`, `corner-geometry.mjs`, `corner-hood.mjs`, `corner-accumulator.mjs`,
`reach-table.mjs`, `aggregate-corner.mjs`, and (11.2b) `move-verdicts-census.mjs` and `compare-move-verdicts.mjs`, and edits to `run.census.mjs`, `run-all.sh`, `run.sh`, `spans.mjs` (a JSDoc type)
and the README. `eslint` on the folder, `prettier --check` and the README's `tsc --checkJs` command: exit 0 each.

**Definitions it applies** (restated from ADR 0196 d2 to d6 in `corner-geometry.mjs`; written before `corner-assembly.ts`
exists): the assembly, the far edge, the first column past it, the partner (the other wall's first column), same width to
0.5 mm, alignment on both walls. One deviation from d5: a gap's width is read from the published `Column.w` (`spans.mjs`, `emptySpanOf`), not from `emptyColumnExtent`. The smallest width difference seen between a gap partner and its column is in the 100 to 299 bucket, so the "0 of 3,247" below does not depend on it. The unit is a **side**: a room's corner seen from one wall. `L-right` printed every tally
identical to `L-left` at both depths (the domain mirrors them, as `corner-of.ts` says), so it is not tabled.

**Adjacency class.** A set of flags joined by `+`, so overlapping classes are counted once: `abuts`, `separated`, `via-gap`
(an assembly gap abuts the column), `blocked` (a column outside the assembly overlaps it). The plan's "blocked" is read as
decision 6's third column; the plan did not define it.

| Shape, corner, wall (both depths alike) | Sides | First column: occupied / gap / none | Adjacency class of the occupied ones | Today's verdict | Partner of the occupied: occupied / gap / none | Same width / different (occupied partner); gap partner |
| --- | --- | --- | --- | --- | --- | --- |
| L, left, A | 2990 | 2864 / 42 / 84 | `abuts` 2864 | `MOVE_TOWARD_CORNER` 2864 | 2692 / 43 / 129 | 1803 / 889; gap 43 differ |
| L, left, B | 2990 | 2818 / 43 / 129 | `abuts` 2818 | `MOVE_TOWARD_CORNER` 2818 | 2692 / 42 / 84 | 1803 / 889; gap 42 differ |
| U, left, A | 86706 | 86706 / 0 / 0 | `abuts` 23231; `abuts+via-gap` 63475 | `MOVE_TOWARD_CORNER` 86706 | 83544 / 1581 / 1581 | 66575 / 16969; gap 1581 differ |
| U, left, B | 86706 | 83544 / 1581 / 1581 | `abuts` 83544 | `MOVE_TOWARD_CORNER` 83544 | 83544 / 0 / 0 | 66575 / 16969 |
| U, right, A | 86706 | 86706 / 0 / 0 | `abuts` 23231; `abuts+via-gap` 63475 | `MOVE_TOWARD_CORNER` 86706 | 83544 / 1581 / 1581 | 19337 / 64207; gap 1581 differ |
| U, right, C | 86706 | 83544 / 1581 / 1581 | `abuts` 83544 | `MOVE_TOWARD_CORNER` 83544 | 83544 / 0 / 0 | 19337 / 64207 |

Composed rooms: L 2990 of 3136, U 86706 of 88434, at each depth. In **every** generated room on this grid each occupied first column abuts the assembly (no `separated`, no `blocked`), and today's verdict on every one is `MOVE_TOWARD_CORNER`; so of the plan's classes only `abuts` and `via-gap` occur here, and the `via-gap` ones also abut. A gap past the corner is never the same width as the column beside it (0 of 3,247
gap partners per depth). Every same-width pair is aligned on both walls. The predicted hood outcome of every same-width pair is `clear`
(L: 16 + 11 hood-bearing pairs per wall; U left 8181 + 2367; U right 1290 + 1652): **0 predicted refusals**, and no generated
hood is wider than its column. This is a **prediction** by `move-column.ts`'s own three hood predicates over the re-sited
records (`corner-hood.mjs`), because no jump command exists; it is not a refusal rate. Generated rooms hold no hood wider than
its hob, so AC-J12's 800 mm case is not reachable from this grid.

**The grid hides the unrecorded space.** M15's grid steps walls by 100 mm, so the 1 mm that an odd-width U leaves beside its
right corner never occurs in it. Two further runs, **not committed** (a throw-away driver in the scratch folder over the same
`runCornerSlice`, same code):
- U rooms of arbitrary whole millimetres, 20,000 drawn uniformly (A 2700 to 6000, B and C 1000 to 6000, seed 20261208),
  19,604 composed, both depths alike: right-corner side A: `separated` (1 mm) 2621, `separated+via-gap` (1 mm) 7051,
  `abuts+via-gap` 7303, `abuts` 2629. Today's verdict: `separated` gives `MOVE_NO_NEIGHBOUR`, `separated+via-gap` gives
  `MOVE_COLUMNS_NOT_ALIGNED`, the `abuts` classes `MOVE_TOWARD_CORNER`. The separation is 1 mm in 9,672 of 19,604 rooms
  (every room with an odd wall A), 0 in the rest.
- The architect's offset, C = B + 113 (A 2700 to 6000 in steps of 100, B 1000 to 5800), 1,648 composed: see 11.4.

**ADR 0196 d3's falsifier (a separation of 200 mm or more beside a corner): not observed.** The largest separation on the
M15 grid is 0 mm, and in the uniform sample 1 mm. The sample is not exhaustive, so this is an absence in 19,604 rooms, not a
proof.

**The three AC-J1 witnesses reproduce on committed code** (the `witness` slice, both depths): L 3600 x 2400, both hands: A and
B `abuts`, `MOVE_TOWARD_CORNER`, same width, aligned. U 3651 / 2653 / 2777: right A `separated` by 1 mm,
`MOVE_NO_NEIGHBOUR`, partner on C a different width. U 2827 / 3540 / 3653: left A `abuts+via-gap`; right A
`separated+via-gap` (1 mm), `MOVE_COLUMNS_NOT_ALIGNED`. Their ADR *[scratch]* status can move to *[run]*. AC-J2's witness too: the assembly's far edge on wall B is 1000 at depth 700 and 900 at 600 (11.5), so the partner starts at 1000, not 970. The approved
minimum rooms do not compose: **L 900 x 1000 and U 2700 / 1000 / 1000 are refused `MINIMUM_NOT_MET` at 600 and 700** (as the
ADR 0125 pointer says of L 900 x 1000).

### 11.4 OQ-3 (a): how often the jump would be offered

"Offered" here is: a same-width partner exists, aligned on both walls, no predicted hood refusal, from at least one wall of
the corner. It leaves out the post-write checks and the translation guards (key boundary, column drift, an opening over a
body, whole millimetres), so it is an upper bound. A room counts once per corner; depth 600 and 700 are identical.

| Grid | Corner | Composed rooms | Offered |
| --- | --- | --- | --- |
| M15, L (3136 per depth) | left | 2990 | 1803 (60.30%) |
| M15, U (88434 per depth) | left | 86706 | 66575 (76.78%) |
| M15, U | **right** | 86706 | **19337 (22.30%)** |
| U, C = B + 113, A and B in steps of 100 (uncommitted driver) | left | 1648 | 1242 (75.36%) |
| same | **right** | 1648 | **266 (16.14%)** |
| U, arbitrary whole millimetres, uniform draw (uncommitted driver) | left | 19604 | 14150 (72.18%) |
| same | **right** | 19604 | **690 (3.52%)** |

Every same-width pair was aligned and hood-clear, so "offered" equals "same width" in all three grids.

**Figure of record for OQ-3 (a):** on the plan's own grid (§7: the M15 census grid), the jump would be offered at the U's right corner in **19,337 of 86,706 composed U rooms (22.30%)**, at each depth, against 66,575 (76.78%) at the left corner and 1,803 of 2,990 (60.30%) at the L. The other two rows are supplementary, uncommitted and *[inf]*. On the plan's grid the ADR's premise that the jump is "almost never offered" at the right corner is **not supported**; it is offered about one room in five.

**Reading for the owner.**
- The ADR's *[scratch]* "15 of 966" (1.6%) at the U's right corner **does not reproduce on the committed harness**: the architect's grid is not recorded,
  and the nearest committed approximations give 16.14% and 22.30%. What does reproduce is the claim's direction: the right
  corner is offered far less often than the left (22% against 77%, on M15's grid; 3.5% against 72% on arbitrary
  millimetres).
- The figure depends on the room's widths, not on the corner alone. On M15's 100 mm grid it is about one room in five. On
  uniformly drawn whole-millimetre rooms it is about one in 28. Customers enter whole millimetres, so the second may be the nearer
  model of use; that is **[inf]**, and a uniform draw is not a measure of what customers enter. Either way the right corner is the one offered least.
- The ADR's other *[scratch]* counts (same width at L 2567 / 4002, U left 645 / 966, separation 483 / 966) are not
  reproduced either, except the last in kind: the separation is 1 mm in 49% of the uniform sample (every odd wall A).
  The 132-of-966 "straddling gap" was not re-measured: `via-gap` counts an assembly gap that abuts the column (73% of the
  uniform sample's right-A sides), which is a different quantity.
- OQ-3 (b) matters little to generated rooms: a gap past the corner was never the same width as the column beside it (0 of
  3,247 per depth). The owner's ruling (yes, a same-width gap is a valid partner) costs nothing there and applies only to edited rooms.

### 11.5 The reach table (W0 item 4)

Reach is the distance from the wall to the frame's far face, read off the frame `derivePlacementRecords` derives. The
catalogue column places every catalogue entry flush on wall A of a generated room at the cabinet depth, without the probe's
seat depth; the generated-room column is the largest seen over all L-left and U rooms (seat depth as the probe measured it).
The two agree for every body but one: the build id `wall-cabinet` is declared 291 / 361 deep, and 661 where a generated room stands it over the fridge (ADR 0183 d4's deep body, seat 661 as measured). The catalogue column alone would miss that, so the bound test (AC-J9) must read the seat depth a body is placed with, not only the declared one. It does not change the maximum.

| Body | Depth 600 | Depth 700 |
| --- | --- | --- |
| Hood (`hood`, `hood-600`; front-hung) | 700 | 900 |
| Freestanding fridge (`fridge-free`, `fridge-free-700`) | 680 | 680 |
| Wall cabinet over the fridge (`wall-2door-700-over-fridge`; in generated rooms the build id `wall-cabinet` stands there) | 661 | 661 |
| Base row (every `base-*`, dishwasher housing included) | 580 | 680 |
| Tall units (oven tower, pantry, fridge housing) | 560 | 660 |
| Open shelf | 330 | 400 |
| Other wall cabinets, 291 at 600 and 361 at 700 (`wall-2door-*`, `wall-1door-*`, `wall-lift`, tops) | 291 | 361 |
| *Structural, listed apart:* `base-corner-return-320` | 570 | 670 |
| *Structural:* `base-corner-x-900` | 550 | 650 |
| *Structural:* `wall-corner-return-570`, `wall-corner-x-900` and their tops | 291 | 361 |

The maximum over the non-structural catalogue is the hood, **700 / 900**; without it, the fridge at 680 and, at 700, the base
row at 680. These match ADR 0196 d9's *[scratch]* table (700 / 900, 680 / 680, 580 / 680).

**The narrowest assembly far edge**, as a distance from the corner, over composed rooms inside the approved minima (L 900 x
1000, U 2700 / 1000 / 1000; the first room in grid order that attains each is named):

| Wall | Depth 600 | Depth 700 | Room |
| --- | --- | --- | --- |
| A (left corner, and the U's right corner) | 900 | 900 | `L 900/2200`; `U 2700/1600/1600` |
| B (the corner's other wall) | 900 | 1000 | `L 900/2200`; `U 2700/1600/1600` |
| C (U) | 900 | 1000 | `U 2700/1600/1600` |

Each is also the widest on the grid, so the far edge is constant on it. The minimum rooms themselves do not compose (11.3),
so the narrowest composed rooms inside the approved bounds stand in. Outside them, composed rooms reach 870 on A (L 870 x 2200) and on B (L 2100 x 870), the engine floor.

**ADR 0196 d9's disjunction at the approved minima**, with the hood as the widest reach:

| Branch | Depth 600 | Depth 700 |
| --- | --- | --- |
| A's maximum reach (hood) <= B or C's far edge | 700 <= 900, margin 200 | 900 <= 1000, margin 100 |
| B or C's maximum reach (hood) <= A's far edge | 700 <= 900, margin 200 | 900 <= 900, **margin 0, touching** |

Both branches hold at both depths. At depth 700 the second holds only by touching, so the bound test's name must say so
(AC-J9). The engine floor is outside AC-J9's assertion. Whether one room holds both far edges at 870 was not measured (the far edges are tallied per wall, not per room pair).

### 11.6 What W0 could not measure as written

- **Item 2 as AC-J16's base**: the `verdicts` files are the growth sweep's, not the move verdicts' (11.2). The move base was built afterwards (11.2b).
- **Item 3(e), the hood refusal rate**: there is no jump command before W1b, so only a prediction exists (11.3). It is 0 on
  every generated pair because generated hoods are as wide as their hobs; it says nothing about an 800 mm hood over a
  600 mm hob. W1b measures the real rate.
- **Item 3(a)'s architect classes**: "blocked" was undefined and is read as decision 6's third column (0 occurrences on the
  grid). The plan's "via an assembly gap" is read as an assembly gap abutting the column.
- **The ADR's *[scratch]* grid**: not recorded, so its counts cannot be reproduced exactly (11.4).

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

*2026-12-09 (ADR 0196 dated note, ruling 4):* the shipped message chooses its form with `select` on a string argument,
`partnerKind`, which the web maps from `isPartnerEmpty`. This matches `BAND_MISMATCH`. The note at `content.ts:324`
concerns a select-only message, and this one also interpolates `label`, `widthMm` and `partnerWidthMm`. The owner
approved the wording, not the ICU form.

**Default:** as drafted. The move buttons' labels stay *Mută la stânga* / *Mută la dreapta*. **Owner, 2026-12-08: as
drafted** (the Russian stays an unapproved draft).

**OQ-2 — After a jump, does the camera stay still?** This is a look question, so the coordinator asks it with a picture
of the before and after (`WORKFLOW.md`, *Owner questions about look or layout carry a picture*).
- **Default: it stays still** (§11 row 39). The selected body keeps its amber marks on the other wall, and the status
  line names the jump.
- **Alternative:** re-frame onto the receiving wall.
- **Owner, 2026-12-08 (asked with a picture): the camera stays still.**
- **Consequence, noted 2026-12-09 (W2 visual pass):** after a jump the selected body can sit outside a wall preset's
  framing, because the camera does not follow it. This follows from the owner's ruling and is not a defect. Moving the
  camera would reopen the ruling.

**OQ-3 — Asked only after W0, with its figure.**
- **(a) Same width only, as ruled, given the U's right corner?** In generated U rooms the jump is offered there in
  about 15 of 966 rooms *[scratch]*, because wall A's last column absorbs the leftover. **Default: keep** (ruling 1). **Owner, 2026-12-08, asked with W0's figure (§11: L 60.3 %, U left 76.8 %, U right
  22.3 % of composed rooms; the *[scratch]* "15 of 966" did not reproduce): keep same width only.**
- **(b) Is an empty space of the same width past the corner a valid partner?** ADR 0196 d4 says yes, an architect
  decision for parity with ADR 0191 d1. **Default: yes.** **Owner, 2026-12-08: yes** (accepted with ADR 0196).

This puts the rule back to the owner in the form it is about to be built (`documentation.md`, *A rule the owner
described…*).

**OQ-4 — A canvas handle under the room card (found by the close `ci:local`, 2026-12-09).** At the *Perete B* preset of
a right-hand L, the selected wall-A body's corner-side handle stood wholly under the *Camera ta* card (handle 44 × 44
at x 45, y 731; card x 24, y 720, 300 × 156, measured), so a click hit the card. The handle stood there before M17
too, but disabled; the jump made it live. Options shown to the owner as a drawing: lift the handle clear, draw it over
the card, hide it there, or leave it. **Owner, 2026-12-09: keep it clear — a handle that would fall under the room
card is lifted to just above it, same side, same label and direction; the card is unchanged.**

## 13. Close-out owed (W3)

- [x] DEVELOPMENT-SPEC §11 rows 50 to 57 (AC-J1, J3, J4, J8, J9, J12, J14, JU3). Written 2026-12-09 from the plan's
  acceptance criteria. The §9 *2a* bullet is in.
- [x] STATUS phase row, updated 2026-12-09: W2 in review; the close pending the audit and the gates.
- [x] BACKLOG entries 333 and 334 (the clamped refusal reason on a phone; float noise on reloading the seeded L).
- [x] W2's commit: `32798061` (panel confirmation and `towardCorner`). *(The review verdict is not recorded here.)*
- [x] The test audit (ADR 0152), report [`docs/test-audits/2026-12-09-m17-close.md`](../../test-audits/2026-12-09-m17-close.md)
  with its Resolution section. All "cannot fail" findings (C1 to C10) fixed in `8e96deeb`. **Deferred:** near-duplicates
  D1 to D4.
- [x] `pnpm ci:local` on HEAD `a02b968c`, 2026-12-10 *[coordinator-verified, executed]*: exit 0, every gate PASS (format,
  lint, typecheck, test, e2e-shard-budget, e2e, build, boundary, lockfile, sca). Unit: domain 15,497 passed; three-adapter
  9,771 passed / 82 skipped; persistence 4,521 passed; web 37,647 passed / 2 skipped. e2e: 1,614 passed; the three ✘
  lines are `test.fail` tests (two qa-8d-review-arrival framing deferrals, the seeded-design.qa teardown scenario).
  (`pnpm check` is not separately recorded; the ci:local gates above are the evidence.)
- [ ] The plan archived only after merge. **Close pending push and merge**: the owner pushes and opens the PR (a
  `--no-verify` push is owner-only); it waits on M16's PR #24 merging.

**Commits after W2, and why** *[coordinator-verified]*
- `8e96deeb`: the audit's fixes; the corner-jump tests now fail for the reason their titles give, and the oracle never
  takes a corner piece as the partner.
- `de76f57e`: the move-extend e2e picks a body whose two moves both stay on its wall.
- `b7337c3e`: a canvas handle that would fall under the room card is lifted just above it (owner ruling 2026-12-09, OQ-4
  in §12). A deviation from the plan's scope, found by the close `ci:local`.
- `a02b968c`: the room-card e2e polls its insets until the canvas has its laid-out size. A pre-existing race; it failed
  in two full runs and never alone.

**Deferred work and owners:** BACKLOG 333 (the phone refusal text is clamped to one line; owner decision) and 334
(seeded-L reload float noise); near-duplicates D1 to D4 (a later test-audit pass); archive the M16 plan after its merge.
