# Lemnaria Kitchen Configurator — Development Specification

Handoff document for rebuilding this prototype as a production product in **React + three.js (react-three-fiber)**.

This describes a **working** prototype, not a wish list. Every rule below is implemented and was verified by DOM/scene probes. Where a rule looks arbitrary, it is almost always the fix for a specific defect — those are marked **WHY:** and must not be "simplified away". This is the second attempt at this product; the 3D layer is the part that failed before, so it is specified in the most detail.

Source files in this project:

| File | Role in the port |
| --- | --- |
| `kitchen-parts.js` | **Reuse as-is.** Pure geometry library, framework-free ES module. The single source of truth for what a cabinet is. |
| `kitchen-3d.html` | **Port the logic, discard the shell.** Contains the entire domain model (placements, voids, insert/remove/swap/resize). ~700 lines; this document describes all of it. |
| `three-d-stage.js` | **Reference only.** Renderer/lighting/camera/OrbitControls harness — replaced by R3F. Read the camera framing + lighting numbers before discarding. |
| `Lemnaria Configurator Desktop.dc.html` | Desktop UI reference: screens, panel, copy (Romanian), states. |
| `Lemnaria Configurator Mobil.dc.html` | Mobile UI reference: same rules, sheet layout. |
| `cabinets/*.svg` | 18 line-art elevation icons, palette-coloured, thumbnail-weighted. Reuse directly. |
| `SPEC.md` | Per-part geometry spec (anchors, scaling rules, structural dependencies). Still valid. |

---

## 1. Stack mapping

| Concern | Prototype | Production |
| --- | --- | --- |
| Geometry | `makeKit(THREE)` → `{builders, M, make}` | unchanged, imported |
| Renderer | `<three-d-stage>` web component | `<Canvas>` + R3F |
| Scene graph | imperative `THREE.Group`s in a `room` group | `<primitive object={group}/>`, one per placement |
| Domain state | module-scope `items[]`, `voids[]`, `cols` | Zustand store, commands only |
| Host ↔ scene | `postMessage` across an iframe | direct store calls (protocol disappears) |
| Panel | Design Component template | React components |

**The `postMessage` protocol (§8) is an artefact of the iframe.** In production the panel calls store commands directly. Keep the *command names and payloads* — they are a good API — but drop the transport.

**Do not** rewrite geometry as JSX (`<mesh>` trees). The builders are imperative, parameterised and correct; call them in a `useMemo` and mount the resulting group with `<primitive>`. Rewriting them is how you lose the anchor conventions in `SPEC.md`.

---

## 2. World, units, conventions

Metres, Y-up. From `SPEC.md` and `kitchen-parts.js`:

- Every builder returns a `THREE.Group` in **local model space**, origin **on the floor, horizontally centred**, fronts facing **+Z**.
- `box(w,h,d,mat,name,x,y,z)` — `y` is the **bottom** of the box, not the centre.
- Room `kitchen-l`: 3.6 × 2.4 m footprint, wall height **2.6 m**.
- **Wall A** = back wall, plane **z = 0**, fronts face +Z, `rotation.y = 0`.
- **Wall B** = left wall, plane **x = 0**, fronts face +X, `rotation.y = π/2`.
- Rotated bodies: local +Z maps to world +X. ~~Verified: a unit at `position.x = 0.165` with `D = 0.33` spans world x `0 → 0.369`.~~ **SUPERSEDED by ADR 0036** — the 39 mm in front of the declared 330 is the door (18), air (9) and the **bar handle** (12), measured in wave 5F. A declared dimension is now the **finished** cabinet, so that unit seats at 0.1455 and spans `0 → 0.330`. The example is kept because it is what established the 39 mm existed.

Module constants (`kitchen-parts.js`): `PLINTH 0.10`, `CARC_H 0.72`, `CARC_D 0.56`, `CTOP 0.04`, `TH 0.018` (door), `GAP 0.004`.
Worktop top = `PLINTH + CARC_H + CTOP` = **0.86**.

**Worktop depth is `WORKTOP_DEPTH_MM` = 600, and a wall carcass's depth is derived from it, not written down** (owner, 2026-08-27; M5 wave 5A). One declared map — `600 → 330`, `700 → 400` — is the single source for both §7's `nominalDepthMm` on the wall entries and the head-clearance cap §7's builder column applies (`insert-fit.ts`, `WALL_CARCASS_MAX_DEPTH_OVER_WORKTOP_M`; the cap arrived with backlog entry 5 on 2026-08-26 and §5.2's pseudocode has not been amended to show it). The two were independent literals agreeing at **400 mm / 0.4 m** until then. A worktop depth the map does not declare is a programming error and fails loudly: wall cabinets are manufactured sizes, so there is no interpolation, no rounding and no nearest-row fallback. The worked example above — *"a unit at `position.x = 0.165` with `D = 0.33`"* — is this number, and is evidence 330 was the intent all along.

### Module lines (`LEVELS`)

```js
const LEVELS = [[0, 0.86], [1.5, 2.2], [2.2, 2.6]];   // base | wall | top
```

The gap **0.86 → 1.50** is backsplash. It is **never** an opening.
**WHY:** it was once offered as a 640 mm slot with zero valid contents — a dead end the user could click.

### Tolerances

| Name | Value | Use |
| --- | --- | --- |
| `TOL` | 0.012 | fit comparisons (width/height) |
| `MIN_SPAN` | 0.30 | smallest span that becomes a void |
| `MIN_W` | 0.30 | narrowest cabinet; resize floor — **SUPERSEDED by ADR 0035**: it is the **default** floor (ADR 0026), and three rows declare 200 below it. There is no `MAX_W` here, but 800 mm is now a hard per-row ceiling: `CABINETRY_MAX_WIDTH_MM` in `catalog.ts`. |
| level snap | 0.02 | matching a start to a module line |
| neighbour adjacency | 0.03 | edge-to-edge along the wall |
| same row | 0.06 | equal `frame.y0` |
| accessory | `frame.h < 0.3` | worktop appliance detection — **SUPERSEDED by ADR 0038**: `ACCESSORY_MAX_HEIGHT_M` is deleted, no body is classified this way |
| `Line.threshold` | 0.008 | raycaster (see §6.1) |

---

## 3. Domain model

Two collections. **Bodies are authored; voids are derived. Never author a void.**

### 3.1 Placement (a body standing in the room)

```ts
type Placement = {
  id: string;                 // 'p0'… originals, 'n0'… inserted
  obj: THREE.Group;           // the mesh tree
  kind: string;               // group name: base_cabinet | wall_cabinet | open_shelf_unit |
                              // dishwasher_housing | extractor_hood | tall_unit |
                              // fridge_freestanding | induction_cooktop | corner_base_x | corner_base_return
  build?: string;             // catalogue id, set when inserted — GROUND TRUTH for identity
  frame: Frame;               // the OPENING it occupies (not the mesh bounds)
  col: string;                // vertical run key
  rotated: boolean;           // wall B
  wall: 'A' | 'B';
  band: 'base' | 'wall' | 'top' | 'column';
  widthMm: number; heightMm: number;   // nominal, from the carcass
  doors: Mesh[]; handles: Mesh[];
  canFinish: boolean; canHandle: boolean; canReplace: boolean; canDelete: boolean;
  fixedWidth: boolean;
  // accessory: boolean;      // **SUPERSEDED by ADR 0038** — field removed from `PlacementRecord`
  finishKey?: string;         // remembered choice, survives rebuilds
  handleMode?: string;        // remembered choice, survives rebuilds
};

type Frame = { x: number; z: number; ry: number; y0: number; h: number; w: number; d: number };
```

`frame` is the **opening**, and it is authoritative for occupancy:

- `w` from the **carcass** (`bodySize`), never the group bbox — handles and proud fronts must not inflate module pitch.
- `h`, `d` from the **full extent** — a body must clear the ceiling with everything it carries.
- **WHY (occupancy by frame, not mesh):** swapping a sink base for drawers "freed" the 360 mm the faucet occupied and produced a phantom void.

### 3.2 Column (`cols: Map<string, Column>`)

```js
col = (rotated ? 'B|' : 'A|') + (rotated ? frame.z : frame.x).toFixed(2)
```

```ts
type Column = {
  key: string; ry: number;
  x: number; z: number;      // from the DEEPEST member
  w: number;                 // MIN width of members
  d: number;                 // MAX depth of members
  top: number;               // highest reach at load time = the ceiling for this run
  regions: [number, number][]; // every original member's [y0, y0+h]
};
```

~~Columns are computed **once at load** and never change.~~ **SUPERSEDED, in two steps.** By **ADR 0011 Gap D**: a column's *extent* is frozen at load, while its live predicates (`hasFullHeightUnder`) are re-answered on every derivation. By **ADR 0031** and **[ADR 0046](../decisions/0046-adjacent-empty-columns-merge-under-a-cap-and-an-insert-splits-its-column.md)** (2026-09-01): a resize moves two extents, ~~a merge joins two~~ **a merge joins any number, uncapped** ([ADR 0166](../decisions/0166-adjacent-empty-spaces-merge-whatever-their-total-and-800-mm-caps-the-cabinet-not-the-space.md), 2026-10-17; in the editor — generation's composition still merges at 800), and an insert splits one — each written by the command that caused it, never by a global re-derivation. And by **[ADR 0044](../decisions/0044-an-empty-space-is-recorded-in-the-design-document.md)** (2026-09-01): the map is derived at load from the placements **and** from the document's stored `emptyColumns`, because a column with no member is the one kind nothing else can reconstruct. And by **[ADR 0053](../decisions/0053-the-design-document-records-the-whole-frozen-map.md)** (2026-09-02): the map is now derived from the placements, the stored `emptyColumns` **and** the stored `columnExtents` — the frozen extent of a column that still holds a member, restored over what the placements would otherwise imply, and made safe by monotone vertical containment plus a cross-column overlap sweep rather than by disjointness.
~~Accessories contribute nothing.~~ **SUPERSEDED by ADR 0038** — `groupByColumn` is unconditional; every placement contributes.
**WHY (stability):** every void, level and merge keys off the column. The reorder feature was removed precisely so nothing can move horizontally and invalidate it. **That reason no longer holds as written** — ADR 0031 and ADR 0046 both move columns horizontally. What the void model actually needs is that column identity is stable *within* a command, which it is.

### 3.3 Void (derived, transient)

```ts
type Void = {
  id: string;                 // 'v0'… regenerated every recompute
  isVoid: true; col: string;
  x: number; z: number; ry: number; w: number; d: number;
  y0: number; h: number;      // THIS LEVEL
  spanY0: number; spanH: number;  // the whole contiguous free span it belongs to
  mesh: THREE.Mesh;           // translucent box + dashed edges
  wall: 'A' | 'B';
};
```

A void is **free vertical space**, not the hole a cabinet left.
**WHY:** deleting a fridge used to leave a fridge-shaped hole only a fridge could fill — and since the fridge was flagged unreplaceable, the list came out empty.

---

## 4. `recomputeVoids()` — the core algorithm

Run after **every** mutation (remove, insert, swap, resize). Cheap: it is O(bodies).

```
dispose all void meshes
for each column c:
  taken   = bodies in c → [frame.y0, frame.y0 + frame.h], sorted
  y       = min(c.regions[].start)          # a wall-only column owns no floor space
  free    = []
  for [lo,hi] of taken:
      if lo - y > MIN_SPAN: free.push([y, lo])
      y = max(y, hi)
  if c.top - y > MIN_SPAN: free.push([y, c.top])

  for [lo,hi] of free:
      levels = LEVELS
        .map(([a,b]) => [max(lo,a), min(hi,b), a])
        .filter(([a,b]) => b - a > MIN_SPAN)
        .sorted by start
      if levels.length > 1 and levels[0].start > levels[0].levelStart + 0.02:
          levels = [[levels[0].start, last.end]]      # single opening
      for [a,b] of levels:
          emit Void { y0:a, h:b-a, spanY0:lo, spanH:hi-lo, geometry from c }
```

Four rules, each earned:

1. **Start at the column's own lowest module.**
   **WHY:** deleting the wall unit at x=0.30 offered a 2200 mm opening down to the floor — where the corner base actually stands. Overlapping columns.
2. **Subdivide by `LEVELS`, not by the column's history.**
   **WHY:** the fridge column's original modules were fridge(0–1.85) + top(1.85–2.6), so clearing it produced two odd slots instead of base/middle/top.
3. **No fallback.** An interval intersecting no level produces **no void**.
   **WHY:** the backsplash gap became a selectable slot with zero valid contents.
4. **A span starting mid-level stays ONE opening** (rule in the pseudocode).
   **WHY:** the 750 mm above an 1850 mm fridge was being cut by the 1500/2200 lines into two useless stubs. The kitchen wants one tall unit there.

Result set for a cleared standard column: `0.00→0.86`, `1.50→2.20`, `2.20→2.60` — three independently selectable slots that all still know `spanH = 2.6`.

**§4 has no horizontal half, and that is fixed outside it — [ADR 0046](../decisions/0046-adjacent-empty-columns-merge-under-a-cap-and-an-insert-splits-its-column.md), 2026-09-01.** The pseudocode above subtracts the **height** a member occupies and never its **width**, so a body narrower than its column closes the level and the remainder is stranded — no void, no column, no second insert. Reachable in four taps with no resize: clear `A|2.60`, insert a 300 mm bottle cargo into the 600 mm opening. The pseudocode is **unchanged**; what changes is that an insert now **splits** its column first, so no column is ever wider than its members by the time this runs. ADR 0037's withdrawal is the record of what happens when a merge widens a column without that split.

**Amended 2026-10-17 — [ADR 0166](../decisions/0166-adjacent-empty-spaces-merge-whatever-their-total-and-800-mm-caps-the-cabinet-not-the-space.md).** A merged member-less column may now be **wider than 800 mm** (800 caps the cabinet, §7, not the space). The insert split still runs first, so the pseudocode still never meets a column wider than its members. The merge stays whole-column: bases cleared under standing uppers stay separate voids (row 27; per-level columns are ADR 0122 decision 4's model change).

---

## 5. Operations

### 5.1 `remove()`

Refuse if: void selected · ~~`accessory`~~ · `!canDelete` (corners). The middle arm is **SUPERSEDED by ADR 0038**.
Otherwise: remove `obj` from the scene, splice out of `items`, `recomputeVoids()`, then select the void that covers the vacated frame.

**Deletion is final. There is no undo.**
**WHY:** with merging voids there is no single state to revert to — a void may have merged with neighbours since. Undo and the span model contradicted each other; the span model is worth more.

### 5.2 `insert(buildId)` — into a void

```
b = BODIES[buildId]                             → else reject "not in library"
target band = void.h >= 1.9 ? 'column' : void.y0 < 0.2 ? 'base' : 'wall'
if b.band != 'column' and target != 'column' and b.band != target → reject (band message)
w = b.w === 'fit' ? min(void.w, b.maxW) : b.w   → if w > void.w + TOL reject (width message)
                                                  # amended 2026-10-17, ADR 0166 d2: a 'fit' body in a wider
                                                  # opening is built at its maximum, flush left; the remainder
                                                  # is one empty column on its right
h = b.hFlex ? (void.h <= 0.9 ? void.h : b.h) : b.h
takesSpan = h > void.h + TOL
if takesSpan and b.band != 'column' → reject "does not fit this level"
room4 = spanY0 + spanH - (takesSpan ? spanY0 : void.y0)
if h > room4 + TOL → reject (height message)
g = b.mk(w, h, void.d)
gs = CARCASS box of g                            → re-check width & height, reject on mismatch
y0 = lowest of (LEVELS starts ∪ column region starts ∪ minY) that fits, where
     minY = takesSpan ? spanY0 : void.y0
place at (void.x, y0, void.z), rotation.y = void.ry
add to scene, then SEAT against the wall (§6.2)
push Placement { build: buildId, frame:{…, y0, h: gs.y, w, d: void.d} }
describe(); if band==='top' and no handleMode → hide handle meshes
recomputeVoids(); select the new body
```

Five things that matter:

- **Band gate.** A wall carcass has no plinth and no worktop; it cannot stand on the floor. A base cabinet cannot hang. Enforced in the *engine*, not only the UI.
  **WHY:** the base slot offered wall bodies and produced a floating box resting on the floor.
- **Only `band === 'column'` may exceed its level** — not a height threshold.
  **WHY:** a 1800 mm freestanding fridge is full-height but was refused by a `h >= 1.9` test.
- **hFlex fills cabinet-sized openings** (`≤ 0.9`), else builds nominal.
  **WHY:** the 750 mm over-fridge slot got a 700 mm unit with a 50 mm strip of air; a 2600 mm cleared column must not build a 2600 mm wall cabinet.
- **Snap to module lines.** A wall unit dropped into a cleared column lands at **1500**, not flush on the worktop.
- **Fit is judged on the CARCASS**, matching `/carcass_shell|side_left|side_right|panel_bottom|plinth|counter|fridge_body|hood_canopy|dw_body/`.
  **WHY:** the sink base measured 1220 mm because of the faucet and was refused from an 860 mm opening it fits perfectly. Faucets and hood chimneys rise into free air.

### 5.3 `insert(buildId)` — swap in place (occupied selection)

Identical path; the current body's `frame` **is** the target opening. Then remove the old `obj`, splice it out, and keep `frame.h` **unchanged** (an opening's size does not change because its contents did).
**WHY (one code path):** the void rewrite dropped the swap branch and every "Înlocuiește" row silently did nothing. One path also keeps the fit guards from drifting apart.

### 5.4 `setWidth(target)` — resize as a boundary move

```
own sizes? (dishwasher_housing [0.45,0.6] · ~~extractor_hood [0.6,0.9]~~ **SUPERSEDED by ADR 0035** — the hood is `fit`, bounded 600-800, and has no 900) → reject if not one of them
d = target - frame.w
nb = neighbours(it)                    # same wall, same row (|Δy0| < 0.06), edge-adjacent (< 0.03)
donor = d > 0 ? first of [right,left] that canGive AND (w - d) >= MIN_W
              : first of [right,left] that canGive
if !donor → reject with the reason
dir = donor === right ? +1 : -1
it:    outer edge AWAY from the donor holds  → new centre = itEdge + dir*target/2
donor: its far edge holds                    → new width = donorW - d, centre accordingly
rebuild(it, target, …); rebuild(donor, donorW, …)
recomputeVoids(); reselect it
```

`canGive(m)` = exists · ~~not accessory~~ · not `fixedWidth` · not a corner · has a resolvable catalogue id. The struck clause is **SUPERSEDED by ADR 0038**. (The whole donor rule is superseded by ADR 0031 — see §5.4's banner.)

- **The run total is conserved**, so overlap is unrepresentable and shrinking cannot leave a gap. Only `remove` creates voids.
- **`rebuild()` re-applies `finishKey` and `handleMode`.**
  **WHY:** resizing silently reset a sage door with black bars to default white with steel. Choice beats default; default (top-row push-open) beats nothing.
- **`buildIdOf(placement)`** maps an original body to a catalogue entry by inspection: `faucet|bowl_floor` → sink; ≥3 `drawer_front` → 3-drawer; 2 → pan bank; else door count. Inserted bodies use `build` directly.

### 5.5 Finish / handle

`setFinish(key)` recolours `doors` (`white | clay | sage | graphite | oak`) and records `finishKey`.
`setHandle(mode)` sets `handles` (`steel | black | push`); `push` hides them; records `handleMode`.
Both are per placement, never global. Material and hardware *brand* are global settings elsewhere in the flow.

---

## 6. 3D specifics that cost the most time

### 6.1 Picking

```
hits = raycast(bodies)                  // solids FIRST
if none: hits = raycast(void meshes)    // voids only where nothing solid is behind
climb parents to the owning placement/void
resolve accessories → host cabinet          // **SUPERSEDED by ADR 0038** — pass deleted
```

- **Solids beat voids.** **WHY:** a deleted wall unit's void swallowed clicks aimed at the base cabinet below it.
- **Void outlines must not be raycast targets.** Set `edges.raycast = () => {}` and `raycaster.params.Line.threshold = 0.008`.
  **WHY (worst bug of the session):** three.js raycasts lines with a **1-metre** default threshold, so every dashed outline stole clicks from its neighbours — clicking the base slot selected the middle one. Symptom looked like "levels are wrong"; cause was picking.
- Void meshes are **inset 14 mm** so they never overhang a neighbour's face.
- Drag vs click: on `pointerup`, ignore if the pointer moved > 7 px (that was an orbit).
- ~~Accessories (`frame.h < 0.3`, e.g. the hob) resolve to the cabinet they sit in, get no swap set and cannot be deleted.~~ **SUPERSEDED by ADR 0038**. ADR 0027 made the hob part of the cabinet body, so it is a mesh inside its cabinet's group rather than a placement: a click climbs to the cabinet with no resolution pass, and there is no hob placement to delete. **The WHY below still stands — it is why row 15 exists.**
  **WHY:** a 20 mm hob modelled as a module offered 6 rows it could never satisfy, and deleting it destroyed it permanently.

### 6.2 Seating a body against the wall

```js
const plane = rotated ? WALL_B_X : WALL_A_Z;   // read from wall_left / wall_back meshes
room.add(g); g.updateWorldMatrix(true, true);
const bb = new THREE.Box3().setFromObject(g);
const shift = plane - (rotated ? bb.min.x : bb.min.z);
if (rotated) g.position.x += shift; else g.position.z += shift;
```

Measure **after** placing; never derive the plane from the previous occupant.
**WHY (two failed attempts):** centring a 330 mm wall unit in a 600 mm fridge opening left it floating 135 mm off the wall; then deriving the plane from the occupant's bbox buried inserts 10–31 mm *inside* the wall, because bboxes are asymmetric about the group origin (recessed plinths, proud appliance doors) and one body's chamfer overshoot poisoned the whole column.

### 6.3 Identity

`describe(placement)` re-derives `kind`, `label`, `band`, `widthMm`, `heightMm`, doors/handles, `canFinish/canHandle`, `fixedWidth`, `canReplace`, `canDelete` from the mesh tree — **except** that a `build` id's catalogue label always wins.
**WHY:** picking *Nișă frigider integrat* (+7 600) produced a body labelled *Coloană cămară* (+9 400), because the housing has no `fridge_body` mesh to detect. Never infer identity from geometry when the user's choice is in hand.

### 6.4 Camera

Three presets; all must frame **floor to ceiling** or the top row becomes unclickable.

```js
overview: pos [4.3, 3.0, 5.3] target [1.6, 1.35, 0.85]
wallA:    pos [1.9, 2.1, 5.6] target [1.7, 1.35, 0.45]
wallB:    pos [5.4, 2.2, 2.3] target [0.5, 1.35, 1.75]
```

**WHY:** with the target at 1.05 the 2.2–2.6 m row projected to y≈37 px in a 540 px viewport — there was nothing left to click.

**Known unsolved:** a few placements are hard to hit from any fixed camera (the unit above the fridge; wall-B columns seen edge-on). Deliberately left open. Do **not** solve it with a "list of cabinets" side panel — that was built and rejected as scope creep. Candidate solutions: click-to-cycle through overlapping candidates, or per-band camera presets.

### 6.5 Handles

Overhead doors carry the bar on the **bottom** edge (`doorSlab(..., 'bottom')`, 40 mm inset) — the edge a hand can reach. Applies to short upper doors, the lift-up, the oven tower's upper door, the over-fridge door. Drawers keep top bars; tall wall doors keep vertical bars.

Top row ships **push-to-open**: handles are **built and hidden**, not omitted.
**WHY:** built without handles, `canHandle` was false and the panel hid the whole *Mâner* section — the user could never turn them on.

---

## 7. Catalogue (`BODIES`)

`w: 'fit'` = parameterised, builds to the opening. `hFlex` = height parameterised (capped at nominal).

**The four full-height rows are "fixed 600 and refuse other openings with a reason" — except `tall-pantry`.** [ADR 0048](../decisions/0048-the-pantry-column-is-the-one-resizable-column.md) (2026-09-01) makes *Coloană cămară* resizable 400–800 mm with its door count following the width through the threshold ADR 0035 decision 4 already set at 500. `tall-oven-tower`, `tall-fridge-housing` and `fridge-free` are unchanged.

| id | label | band | w | h | flex | builder |
| --- | --- | --- | --- | --- | --- | --- |
| `base-2door` | Corp bază 2 uși | base | fit | 0.86 | — | `make.baseCabinet(w,{doors:2})` |
| `base-1door` | Corp bază 1 ușă | base | fit | 0.86 | — | `{doors:1}` |
| `base-3drawer` | Corp bază 3 sertare | base | fit | 0.86 | — | `{drawers:3}` |
| `base-panbank` | Sertare pentru oale | base | fit | 0.86 | — | `{drawers:2}` |
| `base-sink` | Corp spălător | base | fit | 0.86 | — | `{doors:2,sink:true}` |
| `base-dishwasher` | Nișă mașină de spălat vase | base | 0.45 / 0.60 | 0.86 | — | `make.dishwasherHousing(w)` |
| `wall-2door` | Corp suspendat 2 uși | wall | fit | 0.70 | ✓ | `make.wallCabinet(w, w>0.45?2:1, h, min(d,0.33))` |
| `wall-1door` | Corp suspendat 1 ușă | wall | fit | 0.70 | ✓ | `make.wallCabinet(w,1,h,…)` |
| `wall-lift` | Corp suspendat rabatabil | wall | fit | 0.70 | ✓ | `…(…, pushOpen=true)` |
| `open-shelf` | Etajeră deschisă | wall | fit | 0.70 | ✓ | `make.openShelf(w, min(d,0.33), 2, h)` |
| `hood` | Hotă | wall | fit | 0.71 | — | `make.hood(w)` — sizes 600/900 |
| `tall-pantry` | Coloană cămară | column | 0.60 | 2.20 | — | `builders['tall-pantry']()` |
| `tall-oven-tower` | Coloană cuptor + microunde | column | 0.60 | 2.20 | — | fixed |
| `tall-fridge-housing` | Nișă frigider integrat | column | 0.60 | 2.20 | — | fixed |
| `fridge-free` | Frigider, liber | column | 0.70 | 1.80 | — | fixed |

Width chip sets per body: ~~dishwasher `[450,600]` · hood `[600,900]` · everything else `[400,600,800]`~~ **SUPERSEDED by ADR 0035** — cabinetry declares a floor/ceiling stepped at 50 mm; only genuinely-set rows (the dishwasher, the bottle cargo, the hob and column rows) stay discrete. The hood is 600-800..
**1000 mm was removed** — two doors top out at 800.

**The `0.33` in the four wall rows is derived, not a literal** (M5 wave 5A): it is the worktop → wall depth map's row for the shipped 600 mm worktop (§2), and the same row supplies these entries' `nominalDepthMm`. It read `0.4` until 2026-08-27, against a kitchen authored at 330. The cap is a *head-clearance* rule and applies only where something is leaned over: over a full-height column it is lifted and the carcass is as deep as the column, which is why `hood` (a canopy, 500) and the two deliberately deep top cabinets are untouched by it. **Narrowed 2026-11-15 by [ADR 0183](../decisions/0183-generation-hangs-a-cabinet-over-the-freestanding-fridge-and-a-cabinet-over-that-fridge-is-built-700-mm-deep-at-every-cabinet-depth.md) decision 4:** "as deep as the column" holds for cabinetry columns (the cabinet-depth line, ADR 0101); over the freestanding fridge (a 742 mm machine) a wall body is built to the deepest declared cabinet depth, 700 mm, at every setting — not the column's 742.

**Not yet parameterised** (production work): the hob (`induction_cooktop`) is fixed 590; corner units are fixed by design; columns are fixed 600 and refuse other openings with a reason.

---

## 8. Scene ↔ panel protocol

Keep the commands, drop the transport.

**Panel → scene**

| Message | Effect |
| --- | --- |
| `{t:'select', id, focus?}` | select body or void; `focus` reframes the camera |
| `{t:'deselect'}` | clear |
| `{t:'remove'}` | §5.1 |
| `{t:'insert', value:buildId}` | §5.2 / §5.3 |
| `{t:'width', value:mm}` | §5.4 |
| `{t:'move', side}` | **Added 2026-12-05 (M15, [ADR 0191](../decisions/0191-a-selected-cabinet-moves-by-swapping-its-column-with-the-neighbour-and-extends-into-an-adjacent-empty-space.md)).** Swap the selected body's whole column with the neighbouring column on `side`. `side` is a **domain** side, `'lower'` or `'higher'` along the wall, never a screen side (the panel row maps a screen side onto it through `crossesOnScreen`, once). Translation only, nothing rebuilt; corners never move; a refusal carries the engine's code |
| `{t:'extend', side}` | **Added 2026-12-05 (M15, ADR 0191 d5, d6).** Grow the selected body's column into the empty column abutting on `side`, to the widest width `setWidth` accepts (`setWidth` with an editor-only `fundFrom: side`). Offered if and only if the command accepts it. In the store these two messages are `moveSelected(side)` and `extendSelected(side)` |
| `{t:'finish', value}` / `{t:'handle', value}` | §5.5 |
| `{t:'view', value:'overview'\|'wallA'\|'wallB'}` | camera preset |
| `{t:'hint', value:bool}` | gesture hint overlay |

**Scene → panel** (`src: 'lemnaria-scene'`)

| Message | Payload |
| --- | --- |
| `{t:'ready', items:[meta]}` | initial inventory |
| `{t:'sel', item:meta}` | selection changed |
| `{t:'desel'}` | nothing selected |
| `{t:'rejected', msg}` | an operation was refused, with a human reason |

### `meta` — the panel's entire input

```ts
{
  id, label, empty, kind, band, bandLabel, wall,
  widthMm, heightMm,
  openWmm, openHmm,        // this level
  spanHmm,                 // the free span it belongs to (voids)
  minMm, growMm,           // resize slack
  donorSide: 'dreapta'|'stânga'|'', donorMm,
  sizes: number[],         // legal widths for THIS body
  fixedWidth, canFinish, canHandle, canReplace, canDelete, ~~accessory~~ (**SUPERSEDED by ADR 0038** — removed from `SelectionMeta`)
}
```

Everything the panel disables, it disables from these numbers — never by trying and catching a refusal.

---

## 9. Panel behaviour

Sections render only when their flag is true, in this order:

1. **Header** — label + `Perete X · band · W × H mm`, close button.
   - *Dated note, 2026-12-12 (M19, [ADR 0199](../decisions/0199-the-phone-cabinet-sheet-has-no-footer-price-remove-and-done-move-to-its-header-and-the-sections-become-a-bottom-dock.md) decision 2).* The text above, *"close button"*, no longer holds: the × is removed. The header carries the label, the details, the price line (phone only) and two round buttons, a red bin (*Elimină dulapul*) and a green ✓ (*Gata*, the dismiss control), on both shells. Item 7 below moves there with them. Original text kept.
2. **Rejection banner** — `rejected`, at the **top of the body**, above every section.
   **WHY:** authored inside the width section it was invisible on exactly the fixed-width bodies that refuse most.

**2a. Poziție** — *added 2026-12-05 (M15, [ADR 0191](../decisions/0191-a-selected-cabinet-moves-by-swapping-its-column-with-the-neighbour-and-extends-into-an-adjacent-empty-space.md)); numbered 2a so no later number moves.* Sits **above** *Înlocuiește*, on both shells. It is a function of the selection and `positionActionsFor` only, with no viewport input.

- *‹ Mută la stânga*, *Mută la dreapta ›*, and an *Extinde · +N mm* between them where an empty column abuts (*+N din G* when the gap G exceeds N). The screen side of each move button is mapped to a domain side through `crossesOnScreen`, the only mapping.
- A refused move renders **disabled** (`aria-disabled`, never the `disabled` attribute, which would drop it from the tab order), with the engine's sentence in its accessible name. *Extinde* with no offer is **absent**, not disabled. A selected hood is offered no *Extinde* (M15 AC-E4).
- *Added 2026-12-09 (M17, [ADR 0196](../decisions/0196-a-move-toward-a-corner-jumps-over-it-and-swaps-the-column-with-the-same-width-column-past-the-corner.md)):* a move toward a corner jumps over it to the same-width column past it. Unequal widths disable the button with the reason in its accessible name. The confirmation reads *Mutat la stânga, peste colț.* / *Mutat la dreapta, peste colț.*, and the camera stays still. Rows 50 to 57.
- *Dated note, 2026-12-12 (M19, ADR 0199 decisions 6 and 7; owner answers OQ-1 (a), OQ-2 (ii), OQ-4).* The first bullet's *"an *Extinde · +N mm* between them"* no longer holds as to **placement**: the row's order is *Mută la stânga*, *Mută la dreapta*, then the extensions (screen-left first), wrapping and never scrolling, so the two moves always share a line, on both shells. Below 900 px the arrow sits inline with the label and the extension pill shows the ↔ icon and `+N mm` without the word *Extinde* (its accessible name still starts with it). Every other rule in this item stands. On the phone a refused move's reason is a full-width line under the row, up to two lines, and the pills stay 44 px. Original text kept.
- ←/→ move the cabinet only while focus is inside this row, never in a text field, the RAL picker, a menu or a dialog.
- After an action the existing `role="status"` notice confirms it (*Mutat la stânga.*, *Extins la 800 mm.*). There is no *Anulează*; undo stays removed (§13.1).
- The desktop canvas handles read the same verdicts. Where the browser cannot write (read-only, share view) the controls here are disabled with the editability reason and the canvas handles are absent. A paused save is not a gate, as it is not for the width stepper (M15 AC-U7).

3. **Înlocuiește / Pune un corp aici** — `canReplace`.
   - occupied → the band's swap set, current row badged **ACTUAL**
   - void → catalogue filtered by fit: `group === slotBand`, plus `group === 'column'` when `spanH` allows; `hFlex` needs `openH ≥ 400`
   - count line derived (`"5 corpuri bază de 600"`, `"10 corpuri intră în 700 × 860 mm"`), never a literal
   - zero results → a sentence saying what to clear, never a bare "0"
4. **Finisaj** — `canFinish` (body has doors).
5. **Mâner** — `canHandle` (body has handle meshes, visible or hidden).
6. **Lățime** — **SUPERSEDED by ADR 0035** **and by ADR 0034.** `fixedWidth` is NOT the discriminator — it is `false` on both discrete rows, the dishwasher included; ask the shape of `widthRangesMm` instead. Chips are the column's, not the body's, and each is judged by running `setWidth`. **And by [ADR 0049](../decisions/0049-a-fixed-width-cabinet-shows-its-width-section-disabled.md)** (2026-09-01): `fixedWidth` no longer decides whether the section *exists* — a fixed-width cabinet renders one `active` chip at its single width, disabled, carrying the engine's `NOT_RESIZABLE` sentence, per §13.1 and ADR 0032. The section is still omitted where the body resolves **no** width set at all, which is missing catalogue data and must keep failing loudly (finding R2.7). Original text follows. — `canWidth` = selected · not empty · not `fixedWidth`. Chips from `sizes`, each **active / free / blocked(dashed, unclickable)**, plus the consequence line: *"Lățimea se ia de la vecinul din dreapta (600 mm). Maxim 800 mm; sub 300 mm nu se coboară."*
7. **Footer** — price · **Șterge corpul** (`canDelete`) · **Gata**.
   - *Dated note, 2026-12-12 (M19, ADR 0199 decisions 2 to 4).* There is no footer row on either shell. The same three things, with the same rules (`canDelete`, disabled with a reason, price absent rather than zero), now sit in the header: the price line under the details (phone; hidden at ≥ 900 px, where the top bar shows it), the red bin and the green ✓ on its right, and the remove-disabled reason under them. Original text kept.

Rules that must survive the port:

- **Never offer what cannot be satisfied.** Disabled-with-reason beats warn-after-click. Every remaining refusal is a bug in a list, not a feature.
- **Swap sets are band-scoped.** A wall body must never appear in a base list (this shipped broken once: *Etajeră bază deschisă* in the base set).
- **Unknown `kind` renders no replace section** — no fallback set. **WHY:** a fallback produced six guaranteed-refused rows for the hob.
- Empty voids hide Finisaj, Mâner, Lățime — there is nothing to finish.

---

## 10. Screens and flow

Desktop 1920×1080; mobile 390×844. Same rules, same copy, different chrome.

```
1 Cameră  → 1A shape → 1B dimensions → 1C validation → 1D presets (loading)
          → 1E preset list → 1F no-preset → bespoke generation
2 Configurare (the 3D editor; everything above happens once)
3 Verificare → 4 Contact → 5 Success
```

### Step 2 — the editor loop

```
nothing selected ──tap body──→ body selected
                                 ├─ swap row      → body replaced, stays selected
                                 ├─ finish/handle → applied live
                                 ├─ width chip    → boundary moves, neighbour resized
                                 └─ Șterge        → void(s) appear, the vacated one selected
nothing selected ──tap void──→ void selected
                                 └─ catalogue row → body inserted, becomes selected
```

Mobile: the panel is a bottom sheet (~560 px of an 844 px screen), scrolling, footer pinned. Rows are 76–86 px. Chips scroll horizontally. **Both** embedded scenes are interactive and edits are routed back to whichever scene reported the selection.
**WHY:** with a single hard-coded target, taps in the first scene selected in a scene no panel was listening to — it looked unimplemented.

**Dated note, 2026-12-05 (M15 W5, frames M1 and M3 of `mockups/Configurare actiuni dulap.dc.html`).** The "~560 px" sheet above is no longer what a pick opens. On a pick of a body the phone sheet now opens **collapsed**: content-sized, capped at 78 dvh, with the scene visible above it. It shows *Poziție* and the section buttons (*Secțiuni*), and *Elimină* and *Gata* stay pinned below. A section button opens the sheet to a fixed 78 dvh at that section only, with the button marked. The *Poziție* row and the buttons keep their places when the section changes, and pressing the marked button does nothing; the way back to collapsed is the next pick. A void opens expanded at its single section. **Below 640 px of height** (320×568, or a phone held sideways) the row and the buttons are not sticky and scroll with the open section, and the footer stays pinned. **Below 900 px of width** a refused move's visible reason is clamped to one line; the full sentence stays in the button's accessible name, and the desktop rail shows it whole. No swipe gesture was added. The original text is kept above.

**Dated note, 2026-12-12 (M19, [ADR 0199](../decisions/0199-the-phone-cabinet-sheet-has-no-footer-price-remove-and-done-move-to-its-header-and-the-sections-become-a-bottom-dock.md) decisions 2, 7, 8; owner chose layout C and answered OQ-1 to OQ-4, relayed).** The two notes above are amended in three places. (1) *"Footer pinned"* and *"*Elimină* and *Gata* stay pinned below"*: there is no footer. What stays pinned is the sheet **header**, which carries the bin and the ✓, and a **bottom dock** of the section buttons (64 px, equal columns, one per offered section). (2) *"Below 900 px of width a refused move's visible reason is clamped to one line"*: on the phone the reason is a full-width line under the *Poziție* row, up to two lines, and the pills stay 44 px; the desktop rail still shows it whole. (3) *"It shows *Poziție* and the section buttons"*: the buttons are the dock, below the content. Unchanged: the two states, the 78 dvh, *"pressing the marked button does nothing"*, the void rule, and the 640 px rule for *Poziție*. Original text kept.

### The signature flow (must work end to end)

1. Select the fridge → **Șterge** → 700 × 1850 opening.
2. Select the unit above it → **Șterge** → the two merge into **one 700 × 2600 opening**, subdivided into three level slots.
3. Base slot → 14 bodies offered (base + full-height). Pick *Corp bază 2 uși* → placed at floor; the space above becomes the next void.
4. Middle slot → wall bodies, snapped to **1500**.
5. Top slot → 400 mm bodies, push-to-open by default.
6. Clear all three → one full-height opening again → *Frigider, liber* → placed at 0, **one** 750 mm slot above it (not two stubs).

### 10.1 Desktop and mobile are ONE implementation

In this prototype they are two files (`…Desktop.dc.html`, `…Mobil.dc.html`) only because each mockup draws its own fixed-viewport device chrome. **Do not carry that split into production.**

A parity audit of the two prototype files found the swap sets, the catalogue, the fit rules and the width-chip logic to be **character-for-character identical** — the only real differences were chip heights, row heights, font sizes and rail-vs-sheet. Everything that differed was layout; nothing that differed was a rule.

So:

| Layer | Structure |
| --- | --- |
| Domain (model, voids, insert/remove/swap/resize, guards, catalogue) | **one module**, no viewport awareness whatsoever |
| Store + commands | **one store** |
| Scene (R3F canvas, camera presets, picking) | **one component**; only the camera framing and canvas size differ |
| Panel sections (replace list, finish, handle, width chips, footer) | **one set of components**, driven by `meta` |
| Layout shell | **the only branch**: desktop → 420 px right rail, always visible; mobile → bottom sheet (~70–83 vh), scrolling, footer pinned |

Practical rules:

- Branch on layout, not on logic. A container component picks rail vs sheet; the section components inside are identical.
- Touch sizing is a token, not a fork: rows 76–86 px and chips ≥ 44 px on mobile, 52–70 px on desktop — same components, different spacing scale.
- Mobile-only affordances that are still shared logic: horizontally scrolling chip rows, and the sheet's pinned footer carrying price + Șterge + Gata.
- If a rule ever needs to differ between viewports, that is a signal the rule is wrong. In the whole prototype there was **no** such case.
- **Dated note, 2026-12-05 (M15 W5).** The "~70–83 vh" sheet in the layout table is now two states of one shell, switched by CSS and a hook, not by a second component: collapsed on a pick, and 78 dvh once a section button is pressed (see the note under §10). The section buttons exist only below 900 px; the desktop rail hides them and renders every section, so the rules and the components are the same on both shells. Touch targets stay the one token (`--touch-target`), and every *Poziție* control meets it. The refused move's reason is clamped to one line below 900 px as chrome, not as a rule. Known departures from the frames are recorded in `docs/BACKLOG.md` (324 to 330).
- **Dated note, 2026-12-12 (M19, ADR 0199 decisions 8, 11, 12).** Three phrases above are amended; the principle stands and is the reason the desktop rail changed with the phone. *"Panel sections (replace list, finish, handle, width chips, footer)"* and *"mobile → bottom sheet …, footer pinned"*: the footer is gone; the header carries price (phone), remove and done, and the phone sheet pins a dock of section buttons. Practical rule 3, *"the sheet's pinned footer carrying price + Șterge + Gata"*: it is now the header's actions, and the rail shows the same two round buttons (OQ-1 (a)). The 2026-12-05 note's *"a refused move's reason is clamped to one line below 900 px"*: on the phone it is a full-width line under the row, up to two lines (OQ-2 (ii)). One DOM still serves both shells and the layout shell is the only branch. Original text kept.
- **Route edits to the scene that reported the selection**, not to a hard-coded canvas id. The prototype embeds two scenes on mobile; a fixed target made taps in the first one appear dead. In production this is one canvas, so the rule reduces to: the selection owns the target.

---

## 11. Edge cases (regression suite)

Every row is a bug that shipped and was fixed. Treat as acceptance tests.

**Rows 28 onward (added 2026-12-05, M15)** are drawn from the acceptance criteria in §9 of
[`milestones/done/M15-cabinet-move-and-extend.md`](../milestones/done/M15-cabinet-move-and-extend.md), not from a bug
that shipped; row 36 is the one that names a defect found by measurement (ADR 0192). Each row names its criterion.

**Rows 44 onward (added 2026-12-07, M16)** are drawn from the acceptance criteria in §9 of
[`milestones/done/M16-selection-restyle-and-tops-over-tall-columns.md`](../milestones/done/M16-selection-restyle-and-tops-over-tall-columns.md)
(AC-T1, T2, T5, H2, H5 and L1), not from a bug that shipped. Each row names its criterion.

Rows marked **SUPERSEDED** state behaviour a later product decision replaced. The original
text is kept so the history reads, but the ADR named beside it is what the code must do.

| # | Case | Required behaviour |
| --- | --- | --- |
| 1 | Delete fridge, refill 3 levels, clear, re-insert fridge | one 750 mm slot above, never two stubs |
| 2 | Click the base slot of a cleared column | selects the base slot (not middle) |
| 3 | Wall body into a floor slot | refused: no plinth/worktop |
| 4 | Base cabinet into the top slot | refused (only `band:'column'` may exceed a level) |
| 5 | Column into a 300 mm opening | refused with mm in the message |
| 6 | Hood into the 400 mm top slot | never offered *and* refused (fixed **700** mm — [ADR 0039](../decisions/0039-the-hood-is-a-standard-depth-hung-at-the-front.md) decision 5; this row said 710, and wave 5F measured a built hood's carcass at 700.000 mm with the real probe) |
| 7 | Sink base into an 860 mm opening | **SUPERSEDED by ADR 0035** — the sink base is bounded 560-800 (ADR 0033's amendment), so an 860 mm opening is refused on width before the carcass fit is judged. **The row's real subject — the faucet is excluded from fit — still holds** and is demonstrable at a width inside the bound. |
| 8 | Swap sink → drawers | no phantom void from the freed faucet height |
| 9 | Resize 600 → 800 with a 600 neighbour | **SUPERSEDED by ADR 0031** — stated: neighbour becomes 400, outer edges hold. A resize now moves a whole column, funded by an adjacent empty column; no neighbour is shrunk. |
| 10 | Resize 600 → 1000 | **SUPERSEDED by [ADR 0031](../decisions/0031-a-resize-moves-a-whole-column-into-adjacent-empty-space.md) and [ADR 0043](../decisions/0043-an-empty-space-of-any-width-is-a-legal-state.md)** — stated: not offered, because it would push the neighbour under 300. **The outcome still holds and both of its reasons are gone**: no neighbour is pushed (ADR 0031 — a resize is funded by empty space, and there is no donor), and no floor exists to push anything under (ADR 0043 — a gap of any width is legal). 1000 mm is refused because it is above §7's 800 mm ceiling and in no chip set, which is a different rule from the one this row names. |
| 11 | Resize next to a corner / appliance | **SUPERSEDED by [ADR 0035](../decisions/0035-width-is-a-bounded-stepper-not-a-menu-of-sizes.md) decision 7** — stated: all chips blocked; corners and appliances never donate. The second half is vacuous under ADR 0031 (nothing donates at all), and the first half is **false**: a shrink funds itself out of the space it vacates, so a body beside a corner steps down today. What still holds is that a corner or an appliance is never a *source* of width. |
| 12 | Resize after choosing finish + handle | both preserved |
| 13 | Resize a top-row unit | stays push-to-open unless a handle was chosen |
| 14 | Dishwasher niche | only 450 / 600; both build a real carcass |
| 15 | Click the hob | selects its host cabinet; hob cannot be deleted. **Still required; mechanism restated by ADR 0027, confirmed by ADR 0038** — satisfied by mesh structure (the hob is a child of its cabinet's group) rather than by §6.1's host-resolution pass. |
| 16 | Corner base | no swap list, no delete, refusal explains why |
| 17 | Backsplash zone (860–1500) | never an opening |
| 18 | Wall-only column | no floor space invented under it |
| 19 | Insert on wall A and wall B | back face exactly on the wall plane (0.000), with **two named exceptions**: the corner base X-leg at −0.020 ([ADR 0025](../decisions/0025-the-corner-base-legs-seat-on-the-l-joint.md)) and the front-hung hood at +0.100 ([ADR 0039](../decisions/0039-the-hood-is-a-standard-depth-hung-at-the-front.md) decision 3). Both are declared and measured, never a tolerance |
| 20 | Insert into a 570 mm opening | body builds to 570, door count follows width |
| 21 | Top row reachable from all 3 camera presets | projects well inside the viewport |
| 22 | Delete, then click another cabinet | selects it (voids never swallow clicks) |
| 23 | Pick *Nișă frigider integrat* | stays that product and price |
| 24 | Any unknown `kind` | no replace section at all |
| 25 | Clear two adjacent 600 mm columns mid-run, top to bottom (added 2026-10-17, [ADR 0166](../decisions/0166-adjacent-empty-spaces-merge-whatever-their-total-and-800-mm-caps-the-cabinet-not-the-space.md)) | one 1200 mm space at each level; the neighbours do not move |
| 26 | Insert a `'fit'` body into a space wider than its maximum (added 2026-10-17, ADR 0166) | built at its maximum, flush left; the remainder is one space on its right |
| 27 | Clear only the bases of two adjacent columns (added 2026-10-17, ADR 0166) | two base voids; per-level merging is ADR 0122 decision 4's model change |
| 28 | Move a body one place (added 2026-12-05, M15 §9 AC-M1, M2, M4, [ADR 0191](../decisions/0191-a-selected-cabinet-moves-by-swapping-its-column-with-the-neighbour-and-extends-into-an-adjacent-empty-space.md)) | the whole column swaps with its neighbour by translation: only `alongMm` of the two columns' members changes, every price line is equal, nothing is rebuilt or re-centred, also on walls B and C at depth 700 |
| 29 | Move beside a corner, or move a corner (AC-M5, M6) | refused, with the reason in the button's name: *Dulapul de colț nu se mută*; never a move across a corner, and none past a wall's end. **Dated pointer, 2026-12-08 (M17, [ADR 0196](../decisions/0196-a-move-toward-a-corner-jumps-over-it-and-swaps-the-column-with-the-same-width-column-past-the-corner.md), owner-accepted): the clause *"never a move across a corner"* is superseded on a corner side.** A move toward a corner jumps over it and swaps with the same-width column past it; a wall's end with no corner is still refused, and a corner's own column still does not move. The struck clause is left in place as the record. This pointer records the supersession and is not the as-built contract: M17's W3 writes the new rows (plan §13) |
| 30 | Move a body whose neighbour is a gap, including a merged one over 800 mm (AC-M10, ADR 0166) | accepted; the gap's extent moves with its frozen facts and stays selectable as a void of the same width |
| 31 | Move where a third column stands across the pair: backlog 4's 800 mm base under two 400 mm uppers, a wall-row strip over the pair (AC-M7) | refused (`MOVE_COLUMNS_NOT_ALIGNED`), design unchanged; no opening is ever derived over a body (AC-M8) |
| 32 | Move a hood's column (AC-M15) | the hood travels with its column. Refused if its result would put the hood's frame into a neighbour's frame it was not already overlapping, over an empty column it was not already over, or past the wall's end; an overlap that already existed neither refuses nor is cured |
| 33 | Move a body, then move it back, after a merge (AC-M9) | where no merge fired the move back restores the design; where one fired it is **not** an inverse, and that is pinned, not fixed. There is no *Anulează* |
| 34 | *Extinde* into the gap beside the body (AC-E1 to E3) | offered if and only if `setWidth(…, fundFrom: side)` accepts it, and applied by that call. Gap 300 at 600 gives 800 and leaves 100; gap 130 at 600 gives 700; a gap under the first accepted step, or a body at its ceiling, gives no offer; with no gap the button is absent, not disabled |
| 35 | *Extinde* on a dishwasher niche, bottle cargo, oven tower, fridge housing, free fridge, corner piece or selected hood (Q9, AC-E1, E4) | no offer. A sink base and a pantry column are offered one when a gap abuts |
| 36 | Grow a base into a wall-row-only empty column that stands over another base (large U, wall A; [ADR 0192](../decisions/0192-a-width-growth-may-not-spend-an-empty-column-whose-strip-puts-a-cabinet-into-another-and-adr-0122s-growths-stay.md), AC-C1) | refused; no accepted growth leaves two frames overlapping that did not before. A growth into a column that collides with nothing (ADR 0122's cleared sink column) stays accepted |
| 37 | *Mută la stânga* and *Mută la dreapta* on walls A and B of a left-hand and a right-hand L, and wall C of a U (AC-U3) | the body's projected screen x decreases for *stânga* and increases for *dreapta*, measured in the browser; the one mapping is `crossesOnScreen` |
| 38 | ←/→ with focus in a text field, the RAL picker, the locale menu, a dialog or the width stepper (AC-U5) | the cabinet does not move. Only focus inside the *Poziție* row moves it |
| 39 | After a move or an extend (AC-U4, U8, S6) | the same placement stays selected and the panel stays open; the status line confirms it; the camera does not re-frame |
| 40 | Hover or focus a handle, or tap an action (AC-S2 to S5) | desktop shows the dotted predicted frames and the new width's label; outlines are never raycast hits, so a click on the base slot or a neighbour still selects what rows 2 and 22 require; a pointer down on a handle starts no orbit; after an applied action both shells show the new outline briefly |
| 41 | Select a body on the phone (AC-U9, U10, W5 rulings) | the sheet opens collapsed with the scene visible; a section button opens that section only, marked, with the row and the buttons in the same places; *Elimină* and *Gata* stay pinned; a swipe on the sheet never reaches the camera and never moves a cabinet. *Dated note, 2026-12-12 (M19, ADR 0199 decision 2): "Elimină and Gata stay pinned" now means pinned in the sheet header (the bin and the ✓); the section buttons are a pinned bottom dock. Every other clause stands.* |
| 42 | Paused, locked or read-only editing (AC-U7) | the *Poziție* controls are disabled with the editability reason where the browser cannot write, and the canvas handles are absent there; a paused save alone is not a gate |
| 43 | Generate a room whose run end is left under the fill floor (AC-G1 to G5, [ADR 0167](../decisions/0167-generation-fills-every-free-wall-run-end-that-the-narrowest-catalogue-cabinet-fits-at-every-level-its-column-carries-and-a-narrower-end-stays-bare.md) Amendment C) | the nearest extendable body on that run widens by exactly the remainder in whole millimetres and the bodies outboard of it move out by the same amount; the run ends flush; rooms with no such end are byte-identical to the baseline |
| 44 | Generate a room at any whole-millimetre ceiling from 2600 to 3900 (AC-T1, [ADR 0193](../decisions/0193-generation-hangs-a-top-cabinet-over-every-tall-column-up-to-the-2600-line-and-the-u-back-wall-keeps-its-exception.md)) | every placed `tall-pantry`, `tall-oven-tower` and `tall-fridge-housing` that is not on wall A of a large U has exactly one body over it: a `wall-cabinet` on the same wall, the column's own span (0 mm difference), y0 2200, 400 high, step `over-body:<planned id>`, role `over-body`. Never a second body, a body over a corner piece, or a different span |
| 45 | The same room at a ceiling of 2599, 2600, and at or below 2200 (AC-T2) | at 2599 no body over any column, the step logged `not_placed` with `OPENING_TOO_SHORT`, and the design is the baseline's; at 2600 the body is placed; at or below 2200 `NO_OPENING`, nothing attempted. The switch is at the same millimetre as the top row (`hasRoomForATopRow`) |
| 46 | A tall body on wall A of a large U, and the same at 9 999 mm (AC-T5, ADR 0193 decision 5) | at 10 000 mm and over (`isBackWallBaseOnly`) nothing is owed over it and wall A's wall and top rows carry only what generation carries today (the hood and its top); at 9 999 mm it is owed one. The guard covers the fridge too. A U under 10 m keeps the uppers and tops it has on wall A |
| 47 | Select any body, including a sink base with its tap, or a body with a proud front or handle (AC-H2, [ADR 0194](../decisions/0194-the-selected-cabinet-is-shown-by-four-amber-corner-marks-outside-it-and-its-width-stands-under-it.md)) | four amber corner marks stand at the frame's front-face corners plus a fixed offset, outside the front rectangle; they are anchored to the frame, never the mounted mesh, so the sink's top marks stand at the carcass top, not the tap, and a handle or a proud front does not move them. Nothing else is drawn on the body |
| 48 | With a body selected, click the base slot of a cleared column, then a neighbour (also where a mark is drawn over it), then a handle (AC-H5) | the base slot is selected (row 2), the neighbour is selected (row 22) and the handle works (row 40): the marks and a selected void's dashes are never raycast targets |
| 49 | Select a body or an empty space, on desktop and below 900 px (AC-L1, ADR 0194) | a pill reading its width and "mm" stands on a dimension line at the foot of its front: 32 px below it on desktop, with end ticks, and 17 px below it on the phone, with none. It is hidden whole when the pill is not wholly on the canvas or the pill or the drawn line meets chrome marked `data-over-scene`; chrome beside the canvas never hides it. A body too narrow for the line to clear the pill by 8 px a side shows the pill alone. It takes no pointer events, is `aria-hidden`, and draws under the handles, so a handle stays clickable |
| 50 | A move toward a corner, from a column whose nearest neighbour on that side belongs to the corner's assembly: the L corner and both U corners, from either wall (AC-J1, [ADR 0196](../decisions/0196-a-move-toward-a-corner-jumps-over-it-and-swaps-the-column-with-the-same-width-column-past-the-corner.md) decisions 1 to 4; supersedes row 29's *"never a move across a corner"*) | the side is a corner side, judged by what the neighbour is, never by a coordinate. Space no column records (the 1 mm beside an odd-width U's right corner) is ignored, and the member-less upper-row columns over the X-leg belong to the assembly. The structural column is offered only `MOVE_CORNER_IS_STRUCTURAL`. A non-corner side keeps the verdict it had (ADR 0191 d3) |
| 51 | A corner side whose column and the first column past the corner (on the corner's other wall) differ by any whole number of millimetres, or whose partner width cannot be read exactly (AC-J3, AC-J17) | refused: `MOVE_ACROSS_CORNER_WIDTH_DIFFERS` carrying both widths and whether the partner is empty, the design unchanged. An inexact partner width refuses `NON_INTEGER_MILLIMETRES` first, and the width refusal never carries a fractional width. A same-width gap is a valid partner. A hood wider than its column does not change the verdict |
| 52 | A jump is accepted (AC-J4, AC-J7) | the whole column goes, hood included, and the two columns exchange places across the corner. Only `wall` and `alongMm` change; each member keeps its offset from its column's lower edge. The two frozen entries are re-anchored through `deriveCabinetWorldTransform` for the receiving wall, with `regions`, `top`, `d` and `depthFromBuildId` kept. Every placement outside the two columns, and every corner piece, is unchanged |
| 53 | A jump, then the price (AC-J8, d8) | no rebuild: build id, width, height, finish and handle of every moved body are unchanged, and every price line equals its value before. The overflow mark follows the span, so the count and the total are equal and the mark is on the body now standing at the wall's end |
| 54 | A jump, then the geometry (AC-J9) | no accepted move creates a world-space intersection between two placement frames on any pair of walls, nor an along-wall frame overlap in a shared band, on either wall. The catalogue's largest off-wall reach is bounded by the corner's far edge at every declared depth |
| 55 | A jump with a hood (AC-J12) | a 600 hood over a 600 hob beside the corner jumps with its hob and stands centred over it on the other wall. An 800 hood over a 600 hob is refused `MOVE_HOOD_OVERLAPS`, the design unchanged, because it would meet the receiving wall's wall-row corner piece. Selecting the hood moves the same column |
| 56 | A jump, then the opposite jump from the new position (AC-J14) | where no merge fires, the design is restored deep-equal except `updatedAt`. Where a merge fires (a gap partner arriving beside another gap) the jump back is **not** an inverse, and that is pinned rather than fixed. For every accepted jump of S with partner P, P's move toward the same corner is accepted with partner S |
| 57 | A jump on each of a left-hand L, a right-hand L, a U's left corner and a U's right corner, from each of the corner's walls, in the default camera preset (AC-JU3) | the body's projected screen x moves in the pressed direction. The screen side still maps through `crossesOnScreen`, the only mapping; a failure is a finding for the architect, never a second mapping (ADR 0191 d4) |

---

## 12. Production model (recommended)

```ts
const CabinetBody = z.object({
  buildId: z.string(),                 // catalogue key
  widthMm: z.number().int(),
  heightMm: z.number().int(),
  finish: z.enum(['white','clay','sage','graphite','oak']).optional(),
  handle: z.enum(['steel','black','push']).optional(),
});

const Placement = z.object({
  id: z.string(),
  wall: z.enum(['A','B']),
  alongMm: z.number().int(),           // centre along the wall
  y0Mm: z.number().int(),
  body: CabinetBody,
});

const Design = z.object({
  room: z.object({ shape: z.enum(['L','linear']), widthMm: z.number(), depthMm: z.number(), heightMm: z.number() }),
  presetId: z.string().nullable(),
  placements: z.array(Placement),
});
```

- **`Design` is the persisted truth.** Geometry is derived from it on load — never serialise meshes. The shape above is narrower than the shipped one: `seatDepthMm` (ADR 0011 Gap B), an optional `emptyColumns` array (2026-09-01, [ADR 0044](../decisions/0044-an-empty-space-is-recorded-in-the-design-document.md)) and, from 2026-09-02, an optional `columnExtents` array ([ADR 0053](../decisions/0053-the-design-document-records-the-whole-frozen-map.md)) are all part of the document. An empty column is the one piece of derived state that is **not** derivable — nothing in the placements says how tall a fully cleared column was; `columnExtents` carries the same fact for a column that still holds a member, whose own frozen extent the placements no longer imply once a partial delete or a clear-then-refill has happened.
- Store commands mirror §8: `select`, `remove`, `insert`, `setWidth`, `setFinish`, `setHandle`. Each returns `{ok} | {ok:false, reason}`; the panel renders `reason` in the banner. **No product logic in components.**
- Recompute voids inside the store after every command; expose `voids` as derived state.
- `dynamic(..., { ssr: false })` for the 3D subtree — three.js cannot render on the server.
- Price: derive from `placements`, never store a total.

### Build order

1. `kitchen-parts.js` in, rendered via `<primitive>`, camera presets ported. No editing.
2. Placement/column/void model + `recomputeVoids`. Unit-test §11 rows 1, 17, 18 with no UI.
3. Picking (§6.1) — solids-before-voids, lines excluded. Test row 2 and 22 first; this is where the time went.
4. Insert / remove / swap with all guards. Rows 3–8, 15, 16, 19, 20, 23.
5. Panel from `meta`. Rows 24, plus the "never offer the impossible" rule.
6. Resize. Rows 9–14.
7. Then presets, verification, contact — plain forms by comparison.

**Not built, designed:** run **re-split** — a run's total (e.g. 1400 mm) offered as valid module combinations (800+600, 600+400+400), never as free-form arithmetic. This is how a user gets three cabinets where two stood, and it is the only remaining piece of the width story.

---

## 13. Decisions, rejected directions, open questions

Conclusions reached in the design session. The rejected ones matter most: each was built or specified, then dropped for a reason — re-proposing them costs a cycle.

### 13.1 Decided

| Decision | Rationale |
| --- | --- |
| **Filtered list, never pagination**, for choosing a cabinet | The slot knows its width and band, so 20 catalogue items reduce to ~6 valid ones — there is nothing left to paginate. Pagination hid the right answer 75% of the time and, on mobile, its 44 px pager ate 82 px of sheet height. Three layouts were mocked (paginated grid / filtered list / full catalogue with sticky band tabs); the paginated one was deleted at the user's request. |
| **Row list, not a grid, on mobile** | At 390 px a row gives the name full width and makes the whole 86 px strip the tap target; a 2-up grid gives 165 px cards and truncated names. |
| **Replace is same-band; delete makes space; insert offers what fits** | Cross-band replacement needs compatibility maths that never terminates cleanly. These three verbs cover every rearrangement, each single-purpose. |
| **Reorder (Mută la stânga/dreapta) removed** | Only well-defined when both cabinets share a width; otherwise it breaks vertical alignment or drags in the whole neighbour-slack calculation. Select-then-replace expresses the same intent in two explicit taps. Bonus: nothing can move horizontally any more, so column identity is permanently stable — which is what keeps the void model honest. **The rule stands; its stated bonus does not — superseded by ADR 0031 and [ADR 0046](../decisions/0046-adjacent-empty-columns-merge-under-a-cap-and-an-insert-splits-its-column.md) (2026-09-01).** A resize moves columns horizontally, a merge joins them and an insert splits one. Identity is stable *within* a command, which is what the void model needs; permanence was never it. **SUPERSEDED 2026-12-04 by [ADR 0191](../decisions/0191-a-selected-cabinet-moves-by-swapping-its-column-with-the-neighbour-and-extends-into-an-adjacent-empty-space.md)** (owner ruling): *Mută la stânga/dreapta* returns as an explicit one-step move. It swaps the selected body's **whole column** (base, middle and top rows) with the neighbouring column on the side pressed. It works at any width and keeps vertical alignment, because the column is the unit that moves. Bodies are translated, never rebuilt. Corners never move. Drag-to-reorder stays removed. The text above is kept as the record of why it was first removed. **Dated note, 2026-12-05 (M15 close-out, checked against the code at `fb92485b`):** the supersession shipped as written, with these qualifications. "Works at any width" holds for every ordinary neighbour (an occupied column, or a gap of any width); the command still **refuses**, with the design unchanged, when a third column stands across the pair (`MOVE_COLUMNS_NOT_ALIGNED`), when a hood's frame would meet a neighbour's, an empty column or the wall's end (`MOVE_HOOD_OVERLAPS`), or when a column's members would file under two keys (`MOVE_KEY_COLLISION`); a move is also refused toward or from a corner and where no neighbour exists. The frames' *Anulează* was **not** built: *Undo removed* below stands, and a move back is not an inverse after a merge (M15 §9 AC-M9). The frames' wall cabinets staying put while the base moves was not built either; the whole column moves (owner ruling Q2). **Dated pointer, 2026-12-08 (M17, [ADR 0196](../decisions/0196-a-move-toward-a-corner-jumps-over-it-and-swaps-the-column-with-the-same-width-column-past-the-corner.md), owner-accepted):** the note's *"a move is also refused toward or from a corner"* is superseded on a corner side. A move toward a corner now jumps over it to the same-width column past it. A move from a corner's own column is still refused, and so is a move past a wall's end with no corner. |
| **Work column by column** (base → middle → top, then the next column) | Preserves vertical alignment by construction rather than by checks. |
| **Undo removed** | See §5.1 — irreconcilable with merging spans. |
| **Corners are structural** | No replace, no delete, never a width donor. A sink-in-corner request is a custom product, not a loosened rule. |
| **Top row ships push-to-open** | Overhead doors read cleaner without hardware; handles exist but hidden so the choice stays available. |
| **1000 mm dropped** | Two doors top out at 800; nobody specifies a 1000 mm cabinet. |
| **Disable, don't warn** | Any size ~~or body~~ that cannot be satisfied is greyed and unclickable, with the reason and an unlock action. A refusal reaching the user means a list offered something it shouldn't. **Half superseded 2026-09-10 by the owner's ruling in [ADR 0032](../decisions/0032-an-entry-that-does-not-fit-is-shown-disabled-with-its-reason.md)'s *Superseded* section ([ADR 0107](../decisions/0107-appliances-are-drawn-and-not-sold-and-a-language-is-named-in-its-own-language.md) decision 3):** a **body** the engine cannot satisfy is **removed from the offer list**, not greyed — *"it's hard to understand why on base cabinet I see hood"*. **Sizes still disable** (ADR 0035's bounded stepper, ADR 0049's fixed-width section); the change is to the list of entries, and the reason a customer no longer sees is the cost the owner weighed and accepted. **Dated note, 2026-12-27 (owner, relayed by the coordinator):** one narrow later exception. A premium cabinet the account may not use is **shown locked**, with a lock icon and its reason, **ordered at the end of the list** (*"Show it locked"*, *"and order them at the end of the list"*), and only where the engine already offers the row; a body that cannot be placed stays removed. No type is premium at launch. Notes on [ADR 0032](../decisions/0032-an-entry-that-does-not-fit-is-shown-disabled-with-its-reason.md) and [ADR 0107](../decisions/0107-appliances-are-drawn-and-not-sold-and-a-language-is-named-in-its-own-language.md). |

### 13.2 Rejected

| Rejected | Why |
| --- | --- |
| **"Corpuri în scenă" navigator** — band chips + a cell per placement in the panel, selecting and flying the camera to it | Built, then removed as scope creep: it answered a bug report (unreachable top-row units) with a new feature. The underlying reachability problem is still open (§6.4) and should be solved in the scene, not by a side list. |
| **Auto-shifting a whole run** to make room when resizing | Positions carry meaning — sink under the window, hob under the hood, dishwasher beside the sink. Silently sliding a run breaks those relationships and the user cannot see what moved. If wanted, it must be an explicit named action ("Aliniază la stânga/dreapta"). |
| **Free-form width entry** | Only module values exist; a numeric field invites invalid states and arithmetic the user shouldn't do. |
| **Deriving the wall plane from the previous occupant's bbox** | Two failed attempts (§6.2). Read the room's wall meshes. |
| **Inferring a body's identity from its mesh tree when a catalogue choice exists** | Produced a fridge housing labelled and priced as a pantry (§6.3). |

### 13.3 Open questions for production

1. **Unify the occupied swap sets with the fit-filtered catalogue?** Today an occupied cabinet uses a hand-authored per-kind set (5–6 rows) while a void uses the catalogue filtered by fit (10–15). The dishwasher niche has 3, which looks broken beside its neighbours. Unifying gives one source of truth; the cost is losing the implicit discouragement of swapping a plumbed niche for plain storage — that consequence would move into the note or a confirmation.
2. **Run re-split** — the last piece of the width story (§12). **Half closed 2026-09-01 by [ADR 0046](../decisions/0046-adjacent-empty-columns-merge-under-a-cap-and-an-insert-splits-its-column.md):** the *mechanism* — one span yielding several columns — ships as an insert-time split plus a capped merge. The *offer* does not: nothing shows a customer `800+600` versus `600+400+400` for a run. `docs/BACKLOG.md` entry 2 stays open for that half. **Still open after 2026-10-17:** [ADR 0166](../decisions/0166-adjacent-empty-spaces-merge-whatever-their-total-and-800-mm-caps-the-cabinet-not-the-space.md) uncapped the merge; the *offer* half is untouched and stays open.
3. **Click reachability** of placements occluded from every fixed camera (§6.4).
4. **Arbitrary room shapes.** `LEVELS` and the two wall planes are constants for this 3.6 × 2.4 m L-shaped room. The concepts (column, span, level, run) generalise, but they must become per-wall data.
5. **Presets have no per-preset geometry.** All four presets load the same `kitchen-l` scene and differ only by door finish and camera angle; their thumbnails in `shots/presets/` were rendered from that scene by `preset-shots.html` (keep that rig — re-run it whenever geometry or finishes change, so thumbnails cannot drift from the model). Real presets need a recipe per preset.
6. **Hob and corner widths** are still fixed in geometry; parameterising them is the remaining builder work.

### 13.4 Asset provenance

- `cabinets/*.svg` — 18 front-elevation line drawings, sourced from a reference library, recoloured to the palette ink (#1c1814) and re-weighted for thumbnail size (carcass outlines heavy, handle/detail lines at half weight). They are rendered as CSS `background-image` on the thumb tile, **not** as `<img>`: an unresolved value then paints nothing instead of firing a failed request.
- `shots/presets/*.png` — real renders of the 3D scene, not illustrations.
