# ADR 0207 — A consumer organization's review needs no price book, and its PDF is made in the browser from a price-free catalogue

Status: **Mixed, by who decided.** **Owner, typed in the M21 session on 2026-12-27 and relayed to the scribe:** Q0 (add jsPDF with
its helper packages, and ship Noto Sans) yes; Q1 (three materials, three hardware tiers, no accessory) yes; Q2 (a consumer's
device without 3D gets the summary and a PDF without pictures) yes; Lemnaria unchanged. **Everything else below is the plan's
own default (Q3 to Q7) or the architect's design, built on and not ruled by the owner. The owner has not yet approved the PDF's
look or its new Romanian sentences** (list: [W7 plan §13.4](../milestones/done/M21-consumer-pdf-plan.md)). While Proposed in those
parts, nothing here says the owner accepted them.
Date: 2026-12-28
Type: Decision (the W7 plan's §3.1 to §3.4, recorded after the wave was built; written by the scribe)
Milestone: M21 W7 ([plan](../milestones/done/M21-consumer-pdf-plan.md))

**Evidence tiers.** **[owner]** typed or relayed as above. **[coordinator]** relayed by the M21 session, not re-run by the
scribe. **[src]** read in the tree by the scribe on 2026-12-28 (the tree has the fix round's edits uncommitted; symbols are cited,
not lines). **[doc]** a named record. The scribe ran no test, no format check and no command that changes state.

## Context

Organization 1 is the consumer platform (ADR 0197 d3). It has no price book (backlog 441), and the owner ruled on 2026-12-27
that consumer organizations show no price in version one and get a simple free PDF in place of the quote request (ADR 0197,
dated amendment of 2026-12-27). ADR 0197's closing section says W7's own record is to narrow ADR 0148 and ADR 0150 for them.
Before W7, a consumer's review was `PRICING_FAILED` for every kitchen and the settings sheet showed no material or hardware.

## Decisions

1. **A price-free catalogue in code, not a seeded book.** `CONSUMER_WHOLE_KITCHEN_CATALOGUE`
   (`packages/configurator-domain/src/consumer/whole-kitchen-catalogue.ts`): the three `MATERIAL_IDS`, and three hardware tiers
   under the book's own ids, shown as *Standard*, *Hettich* and *Blum*, and no accessory [src]. It has no amount field. A stored
   tier id it does not declare is `undeclared` and is never printed as the default's name (`nameOfTier`) [src]. Keeping the book's
   ids keeps a later marketplace send (ADR 0198, Proposed) priceable. *Rejected:* seeding a book for organization 1, which would
   put amounts in every consumer page's payload (backlog 442) and turn the contact path on by accident.
2. **The review's mode is decided on the server from the organization's kind.** `"quote"` for a manufacturer and `"pdf"` for a
   consumer, in the wrapper that already decides the price display; an unknown kind throws [coordinator; the test audit's
   mutation 15 went red on it]. On `"pdf"` the review never calls the pricing hook. The manufacturer path does not move.
3. **The PDF is made in the browser, and the library is loaded only on the press.** jsPDF 4.2.1 and Noto Sans Regular (SIL OFL
   1.1), the one font, served from our own origin. Reasons: the pictures exist only in the browser's WebGL context, a server
   would need them uploaded, and ADR 0161's CSP forbids code evaluation and WebAssembly. No page's first-load JavaScript holds
   jsPDF. Nothing of the design leaves the browser; a build requests only this site's own static files: the font, and the writer's code
   on the first press (or again after it failed to load).
4. **The wall view is fitted to a whole wall, and only for stills.** `wallViewFittedToFrame` (`stage.ts`) puts all corners of the
   wall's run box inside the frame; its depth is `occupiedDepthM`, the deepest body filed on the wall, worktop included [src]. The
   live presets keep their fixed distance (DEVELOPMENT-SPEC §11 row 21).
5. **For a still, an L hides the other wall when the camera stands in or behind that wall's body zone, wherever along it.** This
   follows ADR 0132 A8.1's withdrawal of the run bound for a U (`cutawayWallsForShot`) [src]. The live rule is unchanged. **Known
   limit [coordinator]:** for wall A of about 1,350 to 1,700 mm, a tall unit at B's free end can hide 13 to 25 % of wall A in that
   wall's picture. Not fixed; see backlog 447 and 449.
6. **No organization name in the PDF.** The name a stored settings row holds is internal, and the PDF could be passed to a third
   party. The title is the localized words only. The organization's review mode comes from its kind, never from its name.
7. **Absences this wave must keep, recorded so a source-text census has a decision to point at** (ADR 0152 decision 3 allows such a
   scan only for an absence "a dated decision records"; the test audit of 2026-12-28 found no record naming jsPDF):
   - **(a) jsPDF is imported by the writer module alone, and that module is reached only through `import()`** (plan C-6).
   - **(b) The download button exists only on the consumer review.** The share view, the editor and the done page render none, and
     no route is added (plan C-16).
   - **(c) No price word, amount, offer word or currency sign** in any string, metadata field or file name of the PDF (plan C-4).
   - **(d) A build requests nothing but this site's own static files, the font and the writer's code, and no request
     carries the design** (plan C-7, as corrected by the logic review).
8. **core-js's install script is blocked** (`pnpm.neverBuiltDependencies` in the root `package.json`) [src]. jsPDF lists core-js as
   an optional dependency; W7 calls neither of the code paths that load it.

## Deviations from the plan, and why

- **No organization name.** Plan §4 put the organization's name from its settings in the title metadata; decision 6 removes it.
- **The title.** Plan Q5 proposed *"Bucătăria mea"*; the built title is *"Bucătăria ta"* [src: `ro.json`, `review.document.title`].
  Neither is approved by the owner.
- **The L's cut for stills** (decision 5) is new to this record; plan §3.3 did not name it.

## Consequences

- A consumer's review opens with or without a book, and the PDF is identical in both cases (plan C-3).
- Manufacturer organizations keep their review, call to action, figure and bundle.
- The PDF is free and asks no entitlement; backlog 372's build-pack PDF shares the model, the font, the writer and the fitted
  views, and nothing else.
- Open and recorded: backlog 447 to 456.

## Not proven

A real iPhone's Safari, the e2e suite (CI), `ci:local`'s database part (CI stands in for it), and the owner's approval of the PDF's
look and Romanian [coordinator]. A hostile-test round and a test-audit finding were still being fixed when this was written; see
the W7 plan §13.

## Alternatives considered

Print stylesheet, hand-written PDF objects, `pdf-lib`, `pdfmake` and `@react-pdf/renderer`: each lost on the evidence in plan §3.2.
