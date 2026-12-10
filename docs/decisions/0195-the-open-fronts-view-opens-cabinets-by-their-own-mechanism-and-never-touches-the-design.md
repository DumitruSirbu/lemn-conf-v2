# ADR 0195 — The open-fronts view opens cabinets by their own mechanism and never touches the design

Status: **Proposed — 2026-12-10.** Built on branch `feat/open-fronts-mode` at the owner's request in chat; not yet
reviewed under `WORKFLOW.md` (no adversarial QA or review round has run). The owner accepts or overturns it.
Date: 2026-12-10
Type: Decision (owner request, relayed) and built-state record

**Evidence tiers.** **[owner]** the owner's words in chat, 2026-12-10. **[src]** read in this branch's source.
**[inference]** not stated by any record.

## Context

[owner] *"I need to make a feature to open the cabinets and show their inside part with open door … like in reference
but maybe a little different … maybe a toggle that on enabling it instead of opening the menu will open the cabinet door
and will show what's inside, plus door opening to be based on mechanism type chosen."* The reference is the dulap.md
kitchen configurator; the owner asked that the result not copy it one-to-one.

## Decisions

1. **A switch over the scene, not a new step.** *Deschide dulapurile* (`configure.openFronts.toggle`) sits top-right on
   desktop and under the camera chips on the phone. While it is on, a tap on a cabinet opens or closes it and never
   selects it, so the panel does not open; a tap on an empty space or on nothing does nothing. Turning it on clears the
   selection; turning it off closes everything. A second chip, *Deschide tot* / *Închide tot*, opens or closes every
   cabinet. The orbit hint is replaced by `configure.openFronts.hint` while the view is on. [src:
   `apps/web/src/scene/open-fronts-toggle.tsx`, `kitchen-stage.tsx`]
2. **The view is not part of the design.** Which cabinets stand open lives in `scene/open-fronts-store.ts`, beside the
   camera store and for the same reason: never saved, priced, hydrated or shared. Only the editor's mount follows it; the
   review and staff views never show an open door. Leaving the configure screen turns it off. [src]
3. **Each front moves by the mechanism its builder declares**, tagged on the front's group (`front-opening-kind.ts`), never
   inferred from a mesh's shape: a leaf swings 95° on the edge opposite its bar (or, with a top, bottom or no bar, on the
   side away from the body's centre — a pair opens outward from the middle); a drawer runs out on its runner, the top
   drawer 75 % of the carcass depth and each one below 22 % less of that, so a stack opens as a cascade; a wall lift-up
   flap rises 100°; the integrated dishwasher's decor door drops 80°. The tag changes no geometry and nothing priced:
   mechanism counts still come from the catalogue (`hardware-mechanisms.ts`). [src]
4. **The kitchen's hardware choice shapes the motion.** A push-to-open front (its bar hidden, §6.5) first pops 8 mm out of
   its latch, then swings or runs. A damped tier closes slower and creeps for the last quarter of its travel (soft-close);
   the standard tier, and a kitchen with no tier recorded, closes plainly. **Which tiers are damped is a rule of this
   view, not of the price book:** every tier but `hardware.standard` is treated as soft-close, because the sample book's
   standard tier is the one described as having no damper (ADR 0070 decision 3). A tier created later in the dashboard is
   therefore animated as soft-close. [src: `isDampedHardwareTier`; the mapping is an inference from the tier
   descriptions]
5. **A carcass is hollowed only while it is open.** Bodies are built with a solid `carcass_shell`; while a body is open
   the shell and its `front_liner` are hidden and side, top, bottom and back boards stand in their place, with shelves
   (one in a base or wall carcass, one per ~380 mm in a tall one) unless the body has drawers, and a box hung behind
   each drawer front. When the body has shut, the boards are removed and freed and the body is exactly as built
   (`front-opener.test.ts` compares the tree). A body re-mounted while open (a finish, width or handle change) comes back
   open at once. [src]

## Amendment A — 2026-12-10: lift-ups, a slower view, and what stands inside

[owner] *"made the opening of push to open cabinet from bottom to top for top cabinets, but for middle it should be from
2 pieces that fold up (slowly)"*, *"make opening and closing also slowly"*, *"for middle cabinet above sink add the plates
dryer"*, *"and the inside of the dishwasher"*. Then, on which middle-row cabinets fold: *"lift up can be used only for top
level cabinets (that have push to open mechanism) … the 2 piece fold is also a lift up mechanism … the one from screenshot
should be 2 pieces even closed and with lift up, here push to open … should be disabled as the lift mechanism keeps the
doors closed. But top ones … need push to open to be kept."* The screenshot is the *Dulap suspendat rabatabil*
(`wall-lift`).

A1. **Only a lift-up cabinet lifts; on the top row it lifts in one piece.** A hinged door swings on its hinges on every
    row, the top row included, push-to-open or not (owner, 2026-12-10: the top-row "Dulap suspendat 2 uși" "should have
    2 doors and regular opening with hinges, only the lift one should lift"). A lift-up that is its column's top cabinet
    (`isTopCabinet`: on the top row, or rising into it as one over a fridge does) lifts as one flap on its top edge and
    shows no joint; below that it is the two-panel fold-up of A2. A view rule only: nothing priced changes. [src:
    `front-opener.ts`, `motionFor`; `scene-sync.ts`, `setFoldJointVisible`]
    The view draws each front's hardware while open (`front-hardware.ts`, `fold-up-hardware.ts`): concealed hinges
    down a door's hinge edge (2, 3 over 900 mm, 4 over 1600 mm), a lift box and arm at each carcass side of a lift-up —
    none where two leaves meet — and a runner each side of a drawer. Not catalogued or priced.
A2. **The rabatabil is a two-panel fold-up flap, open and closed.** Closed, its one slab carries a joint across the middle
    (`fold_joint`), so it reads as a pair; open, the view splits it into two panels and moves them as the owner's fitted
    Blum Aventos HF does (photos, 2026-12-10): the upper turns up on the carcass's top edge while the lower hangs from
    the joint **parallel to the carcass's front the whole way** (owner: the lower segment is "not sticked to cabinets but
    is parallel with it"). It stops where the owner's HF stops at its maximum opening (photo, 2026-12-10): the upper
    panel 50° past level (140° from hanging, the pose matched to the owner's maximum-opening photo; an earlier "40°" mis-described the same pose), the lower hanging well out in front with its foot just under the carcass's top, the opening
    clear (`fold-up-front.ts`). **It stays one
    lift door to the catalogue and the price**: one `door_front`, one band, one lift and the width-ruled hinges of ADR
    0177 A-20. [inference] A bi-fold is one front on one lift mechanism; ADR 0070's amendment kept "the bi-fold pair"
    out of scope, and whether its lift should be priced above a single flap's is the owner's call (open item).
A3. **Below the top row a lift-up never opens by push.** The lift holds the flap shut, so there is no latch: a `push`
    the body records, or follows from the kitchen, gives way to the next handle in line (its own, else the kitchen's,
    else the plain bar). On the top row a lift-up keeps the module line's push, and so does one that **rises into the top row**
    from below it — its top passes the 2200 mm line, as a lift-up over a fridge does (owner, 2026-12-10: the cabinet
    "above the tall cabinets … should act like top cabinets lift"). Nothing stands above it, so it is its column's top
    cabinet: push stands, the view lifts it in one piece like a top-row lift instead of folding it, and its closed front
    shows no joint line (`risesIntoTheTopRow`, `push-to-open.ts`). **Its handle follows the top row's** (owner, 2026-12-10:
    "push to open, like top cabinets"): a lift that rises into the top row and has no handle of its own wears
    `kitchenSettings.topRowHandle ?? TOP_ROW_HANDLE` (push), not the kitchen's `handle`; a handle it chose stands. A hinged
    riser and a lift that stays below the line are unchanged, and follow the kitchen's `handle`
    (`followsTheTopRow`, `kitchen-handle.ts`). One rule, read by price, scene and panel
    alike (`refusesPushToOpen`, `kitchen-handle.ts`): no latch is billed, the bar is drawn, §9's Mâner section offers no
    push chip, and `setHandle` refuses `push` with `PUSH_TO_OPEN_NOT_ON_A_LIFT`. The fact travels as `opensOnALift`,
    read off the row's declared `liftUp` (`front-population.ts`), never a build id. **This refines, and does not
    overturn, ADR 0177 A-20:** A-20 priced the lift and its hinges and did not rule on latches; the latch a wall-row lift
    took in a push kitchen was the general §6.5 rule reaching it, and the tests that asserted it are rewritten. [src]
A4. **Slower.** Opening takes 1.2 s and closing 1.0 s (1.4 s damped); a lift or fold-up flap takes 1.4 times as long, as
    on a gas strut. [src]
A5. **What stands inside.** A wall-row cabinet whose width spans a sink's centre opens on a two-tier plate drainer (a pin
    rack over a bowl basket and drip tray) instead of a shelf. A dropped dishwasher door shows a steel tub, an upper and a
    lower rack and a spray arm in place of the solid machine, and a steel liner on the door's inner face. Built only while
    open and freed on close, like the boards of decision 5. [src: `open-interior-fittings.ts`]
A6. **The integrated fridge is a fridge over a freezer, hinged at its wall's end.** Owner, 2026-12-10, from fitted
    kitchens: the housing's tall door is the fridge's, on top, and the short door under it the freezer's, opening on its
    own (`tall-fridge-housing` builds them in that order; the declared band heights are unchanged, so hinges and price
    are too). Open, the housing shows a white fridge with glass shelves, crispers and a light unit over a divider and
    frosted freezer drawers, the appliance's door panels on the doors (bins on the fridge's). Every door of the housing,
    its top flap included, hinges on the side nearer its wall's end — "if on the right end, opening from left to right"
    — read from each same-wall body's declared width (never its live box, which an open door moves), the bar on the other edge, closed and open alike; the top flap's horizontal bar stays centred (pending the owner's confirmation). A fridge held open keeps its side until shut. [src:
    `fridge-door-side.ts`, run by `scene-sync.ts` after every sync; `open-interior-fittings.ts`]
A7. **The oven and the microwave open.** Their solid fronts give way, while open, to a door the view moves: the oven's
    drops on its bottom edge under a fixed control strip, onto an enamel cavity with two racks, the fan and a lamp; the
    microwave's swings on its left edge beside its fixed panel, onto a steel cavity with a turntable. No cabinet hinges
    are drawn on them. [src: `appliance-doors.ts`]
A8. **The view draws the hardware that moves each front** — concealed hinges (2, 3 over 900 mm, 4 over 1600 mm), a lift
    box and arm at each carcass side of a lift-up, a runner each side of a drawer, the rabatabil's HF boxes and arms —
    not catalogued or priced. [src: `front-hardware.ts`, `fold-up-hardware.ts`]
A9. **On a phone the switch shares the camera chips' row.** Below 900 px the switch sits at the right end of the row
    (owner: "hard to click and navigate" on a row of their own over the top cabinets). Amended 2026-12-10 (owner:
    "colapse to left and opning to right", and show the switch's text): the row folds to the chip of the view shown and
    a chevron, which opens it to the right onto every view in the switch's place; choosing a view folds it again. Folded,
    the switch shows its words; switched on, the open-all chip shows its words instead. Desktop draws the whole row.
    [src: `camera-preset-row.tsx`, `configure.module.css`, `open-fronts-toggle.module.css`]

## Open items

- The owner to accept or overturn decision 4's tier mapping, and the copy of the four new Romanian and Russian leaves
  (drafted, not approved), and Amendment A's refusal copy `rejection.PUSH_TO_OPEN_NOT_ON_A_LIFT` (drafted).
- Amendment A2: whether a fold-up lift is priced above a single flap's (today one `perLiftMinor`, as ADR 0177 A-20).
- Visual pass, 2026-12-10: every opening checked on the dev server at desktop width and at 375 × 812; a phone narrower
  than 375 px (360 px Android) is unverified and may push the chip row a few pixels past the edge.
- The freestanding fridge (`fridge-free`) does not open; the oven door stops at the dishwasher's 80°, short of flat.
- `WORKFLOW.md`'s adversarial QA, review and test audit have not run on this work.
