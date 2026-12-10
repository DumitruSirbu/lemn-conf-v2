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

## Open items

- The owner to accept or overturn decision 4's tier mapping, and the copy of the four new Romanian and Russian leaves
  (drafted, not approved).
- No visual pass of the screen was run: the configure route needs a design minted through the database, which the
  sandbox this was built in did not have. The 3D motion was checked by rendering the adapter's bodies headless in
  Chrome; the chips' placement at 390 × 844 and 1440 × 900 is unverified.
- `WORKFLOW.md`'s adversarial QA, review and test audit have not run on this work.
