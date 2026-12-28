# M21 W7 — A free PDF of the kitchen for consumer organizations: dispatch plan

> **Closed 2026-12-28, archived. Do not read this to act.** M21 is merged (PR #42, `b5eaa554`) and live on preview and
> production. Live knowledge: ADR 0204, ADR 0207, ADR 0197 (dated notes of 2026-12-27) and [`STATUS.md`](../../STATUS.md).

> **STATUS (2026-12-28): BUILT ON THE BRANCH `claude/m21-free-limits-aef6a8`, NOT CLOSED, NOT MERGED.** Slices S1 to S7 are
> committed (commits and evidence: §13). The fix round is `57b7a313` (§13.2) and the gate results are in §13.3. The logic
> review found C-1 to C-16 and C-18 met by the code; C-17's captures passed, 18 of 18 in Chromium, again after the fix round. Owner answers of 2026-12-27 (typed in the M21 session): Q0 yes, Q1 yes, Q2 yes;
> Q3 to Q7 stay defaults; the PDF's look and the new Romanian are **not approved** (§13.4). The decisions are recorded in
> [ADR 0207](../../decisions/0207-a-consumer-organizations-review-needs-no-price-book-and-its-pdf-is-made-in-the-browser-from-a-price-free-catalogue.md).
> Two deviations from §4: no organization name in the PDF, and the title is *"Bucătăria ta"*. The older banners below are
> history.
>
> **STATUS (2026-12-27): W7 STARTED, nothing built yet. Q1 is ANSWERED by the owner** (§10; ADR 0197's dated note). Q0 and
> Q2 to Q7 are still recommended defaults, **not** owner approvals. The "planned" and "Q1 is still open" wording below is
> the text as written earlier the same day and is kept for traceability.
>
> **STATUS: PLANNED, 2026-12-27. Nothing built.** Written at `84169a43` on `claude/m21-free-limits-aef6a8`. W5's
> review-fix round is editing `apps/web` concurrently, so this plan cites **symbols, not line numbers**. *W7* is a proposed
> number: W6 is English, and the coordinator may renumber. **Built after W5 closes.** It does not depend on W6. If W6
> lands first, every new key also gets its `en` leaf.
> **Files W5's fix round had uncommitted when this was written** (`git status`, 2026-12-27) include
> `with-active-price-book.tsx`, `review/review-model.ts`, `app/d/[id]/review/review-screen.tsx`,
> `settings/global-settings-model.ts`, `store/whole-kitchen-apply.ts`, `done/done-screen.tsx`,
> `components/webgl-unavailable.tsx`, and a new `tests/support/price-words.ts`. S1, S2a, S3 and S6 re-read them at W5's
> close commit before dispatch, and the coordinator adds what changed to their *Reading* cells as an addition.
> Parent: [the M21 plan](M21-consumer-organization-free-limits-and-premium-cabinet-types.md) §1, §2. W5:
> [`M21-W5-editor-plan.md`](M21-W5-editor-plan.md) §3.a (F1, F2), §4.1, §10 N1–N3.
> **Dated 2026-12-27, W5 closed (`92831032`):** the two owner rulings behind this wave are recorded, relayed by the
> coordinating session, in ADR 0197's dated amendment of 2026-12-27 (no price for consumer organizations in version one, and a
> simple free PDF). The W5 fix round named above is committed (the worktree was clean at HEAD `92831032` when the scribe
> started), and `tests/support/price-words.ts` is in the tree [src: file present]. **This plan is still planned, nothing
> built.** W5's close-out is [`M21-W5-editor-plan.md`](M21-W5-editor-plan.md) §12. Q1 is still the one open owner question.
> **Owner's words (relayed):** *"Yes, simple PDF"*, and earlier *"…Generate PDF that will include all details + renders"*.
> **Recommended tier: Full, plus security and visual review** (§7). **One new dependency: `jspdf` 4.2.1, MIT** (§3.2).
> **One new static asset: Noto Sans Regular, OFL-1.1.** No migration, no environment variable, no new route.

**Evidence tiers.**

- **[src]**: read in this tree at `84169a43`, cited by symbol.
- **[run]**: run by the architect in the scratchpad on 2026-12-27, with output quoted. None of it ran in this repository's
  gates.
- **[doc]**: a repository document, cited by section.
- **[inf]**: reasoning, each with what would falsify it.

Paths are under `apps/web/src/` unless they start with `packages/`, `public/`, `tests/` or `docs/`.

## 1. Goal, and what must not happen

In an organization of kind `consumer` (organization 1, ADR 0197 d3):

- **(1)** The review opens for any kitchen, with or without a price book.
- **(2)** Its call to action is **"Descarcă PDF"** in place of *"Cere oferta"*. It produces a PDF in the browser, which
  holds:
  - the room;
  - the whole-kitchen settings: material, colour, kitchen handle, hardware, depth;
  - every cabinet, by wall and row, with its size, finish and handle;
  - a hardware count;
  - 2 to 4 images of the 3D view.
- **(3)** A failed image capture still yields a PDF. It never yields a blank image.

**Must not happen.**

- **Any change for a manufacturer organization** (Lemnaria and every other). Its review, *"Cere oferta"*, figure,
  contact and done pages, and first-load bundles stay as at `84169a43`. Every existing manufacturer suite passes
  unedited.
- **A price anywhere in the PDF.** That covers the body, the image captions, the metadata (Title, Subject, Author,
  Keywords, Creator) and the file name. It also covers prose that names a price, an offer or a quote (owner: consumer
  organizations show no price in v1, and their pages do not mention one).
- **The customer's design, an image of it, or any part of the PDF sent to anyone.** That includes our own server: the
  PDF is made in the browser. A build requests only the same-origin font file and the writer's own code.
- **A standard PDF font used for any text.** It would drop ă, ș, ț and every Cyrillic letter.
- **A blank or half-drawn image printed.** A frame that fails is left out, and the PDF says that images are missing.
- **A hardware tier, accessory or material named that the customer was never offered.** The same goes for a stored tier
  id the catalogue does not declare: it is never printed as the default's name.
- **A design id, URL or share token in the PDF or its file name.**
- **`judgeSubmissionEligibility` relaxed or changed.** The contact endpoint and the snapshot share it (ADR 0150).
- **The live camera presets changed.** Their fixed distance is DEVELOPMENT-SPEC §11 row 21.
- **The preset-thumbnail capture changed.** That covers its size, its WebP→PNG→JPEG order and its cap (ADR 0112
  Amendment A d6).
- **`jspdf` in any page's first-load JavaScript.**

## 2. Decision sweep

Method: `rtk proxy grep -l -i` over `docs/decisions/` for `pdf`, `window.print`, `@media print` and `jspdf` (no hit),
then the records the touched code cites.

| Record | What it says | How W7 settles it |
| --- | --- | --- |
| — | No ADR mentions a PDF, printing or a download | New. **For the scribe:** one ADR recording §3.1 to §3.4 |
| ADR 0062 seam 1 | The book is read once, in `withActivePriceBook`. No client names a book | The catalogue (§3.1) is not a book: it has no amount. It is handed down by the same wrapper, **beside** `PriceBookRoot` and never as a third root kind. A third kind would fall through every `root.kind === "none"` check [src: `price-book-root.ts`] |
| ADR 0148 d1, d2 | Refusals come in order: past the wall, then nothing Lemnaria supplies, then pricing. *Supplies* is read from the priced line's `suppliedBy` | Without a book there is no supplier to read [src: `holdsNothingLemnariaSupplies`]. The consumer review asks a **separate** pure rule (§3.5): past the wall first, then no placement. The manufacturer rule is untouched |
| **ADR 0148 A3 item 4** | Without WebGL the review is the editor's exit: *"…deci nici preț"* | The reason given is a price. **Proposed dated amendment, consumer organizations only:** the review opens without the scene, and the PDF has no images (Q2, not blocking). Manufacturers keep A3.4 |
| ADR 0150 | One I/O-free submission rule, shared by the review and the snapshot, so a screen cannot offer what the endpoint refuses | Its intent holds: the consumer screen offers no submission at all. The rule is not called on the consumer path and is not edited |
| ADR 0112 Amendment A d6 | The preset thumbnail is one 1280×960 overview capture, capped at 512 KiB | The **draw** step is shared and the encoding is not. The PDF encodes JPEG, because PDF has no WebP filter, and it is never uploaded |
| ADR 0181 | A kitchen-card thumbnail is captured after a save and stored | Unrelated. PDF images are never stored or sent |
| ADR 0106 d1, d2; ADR 0071 | A row's ordinary word is a catalogue leaf. A brand name (*Hettich*, *Blum*) has no key and renders as typed. Material ids are the book's tier ids | The catalogue reuses **the same tier ids** (`material.*`, `hardware.*`), so a later marketplace send (ADR 0198) can still be priced. Names come from the existing keys, and brands are typed (§3.1) |
| ADR 0161 | The CSP is enforced: no `unsafe-eval` and no `wasm-unsafe-eval` in production; `connect-src 'self'`; `font-src 'self'` [src: `lib/security-headers.ts`] | It rules out any library that evaluates code or needs WASM (§3.2). The font is fetched from our own origin. **No CSP change** |
| ADR 0197 d3, d6 | Organization 1 is consumer and *"initially empty"*. The kind is resolved from the host, never from a literal | The mode is decided on the server from `organization.kind`, in the wrapper that already decides `PriceDisplay` [src: `priceDisplayOf`] |
| ADR 0198 (Proposed) | A marketplace send copies the design into a manufacturer's organization | Not built. The PDF prejudges nothing, and keeping the tier ids keeps a send priceable |
| ADR 0172, notes of 2026-12-27 on D8 and D9 | A consumer mint needs a signed-in, confirmed client and stores that account | Who may download is whoever `loadOwnedDesign` already admits (§3.6). No new access rule |
| ADR 0095, 0188 | Romanian is the source and Russian a draft. The overlay merges over deployed keys | The new keys go into `ro.json`, `ru.json`, `ro.d.json.ts` and the golden hashes in one commit |
| ADR 0118 | A problem that has not occurred is recorded with its trigger | Font pre-subsetting and server-side rendering are not built. Each is recorded with its trigger (§9) |
| W5 plan F1, F2, N1, N3 | Organization 1 has no book, so its review is `PRICING_FAILED` and its sheet offers no tiers. The book would travel in the payload | W7 settles N1 for the review and the PDF (§3.1). W5's `PriceFreeReview`, which needs `priced`, is **replaced** on the consumer path by a review built without pricing (§3.5). It is stated here, not silently re-decided |
| Roadmap P6; backlog 372 | Photoreal renders are paid and later. The build-pack PDF (P9) is priced in credits | Out of scope. What is shared and what is not: §3.7 |

## 3. Settled questions

### 3.1 What a consumer needs without a price book (question 1)

**Today [src].**

- `usePricedDesign` calls `priceAgainstBook`, which answers `INVALID_PRICE_BOOK` with no book. `describeReview` then
  returns `unavailable` with `PRICING_FAILED`, for every kitchen.
- The settings sheet shows `optionsUnavailable` in place of the material and hardware groups (`toUnavailableGroupView`).
  Colour, depth and handle do not depend on a book (`GlobalSettingsView`).
- The contact API refuses a design target with no book (`requiredVersionId` throws `no-price-book`).

**Where each name comes from without a book [src].**

| Item | Source without a book | Can the PDF state it honestly? |
| --- | --- | --- |
| Material | `materialOfDesign`: no stored id means PAL (`DEFAULT_MATERIAL_ID`). Name from `priceBook.material.*.name` | **Yes**, but every consumer kitchen is PAL today: nothing else can be chosen |
| Colour, kitchen handle, per-cabinet finish and handle, depth | The domain palette (`materials.ts`), `finish.*`, `panel.handleLabels`, `cabinetDepthMmOf` | **Yes** |
| Hardware **tier** | Only the book's `hardware.tiers`. *Standard* has a key; *Hettich* and *Blum* exist only as typed book rows. There is no default outside the book | **No.** Naming *Standard* would invent a choice nobody offered |
| Hardware **count** (hinges, drawers, lifts, push-to-open) | `countHardwareMechanisms`, documented as book-free | **Yes** |
| Built-in accessories (sink cover, dish rack) | `earnedAccessoryQuantities`, with names in `priceBook.accessory.*` | Countable, but nobody offers them in organization 1. **No**, unless Q1 says so |
| Linked accessories | Book rows only | **No** |

**Options.**

| Option | What it is | Why it wins or loses |
| --- | --- | --- |
| **B. Seed a book for organization 1** (M23 Q5's template, `SAMPLE_PRICE_BOOK`) | One owner-run data write | **Loses.** It puts amounts in every consumer page's RSC payload (W5 §3.a #12; N3 was accepted only because there is no book to ship). It also turns the contact API's design path on for consumers, and makes Hettich and Blum consumer choices by accident rather than by ruling |
| **C. A review that needs no pricing, with no catalogue** | Built from the design and the domain alone | **Partial.** The review opens and rows, sizes, colour and the hardware count are honest. But hardware can never be named, and material is always PAL, because the sheet still offers nothing |
| **A. A price-free whole-kitchen catalogue, plus C** | A declared, I/O-free value listing the tiers a consumer organization offers: ids and names, **no amount field** | **Recommended.** The sheet can offer choices, the review and the PDF name what was chosen, and the ids are the book's, so a later send can be priced |

**Shape of option A.**

- The catalogue is a domain constant: `CONSUMER_WHOLE_KITCHEN_CATALOGUE`, in `packages/configurator-domain`.
  - Material: the three `MATERIAL_IDS` with their keys.
  - Hardware: three tiers, *Standard*, *Hettich*, *Blum* (Q1, answered 2026-12-27).
  - Accessories: none. Neither built-in accessory is listed in version one (Q1, answered 2026-12-27).
- There is one consumer organization (a partial unique index, ADR 0197 d3), so no table is built. Trigger for a table: a
  second consumer organization.
- The wrapper passes it in a context beside the book, only for `kind === "consumer"`.
- `useWholeKitchenTierOffer` answers from the catalogue there, with no deltas. The whole-kitchen commands take its ids as
  `availableTierIds`, which they already accept from any caller [src: `WholeKitchenTierInput`].
- On a consumer path the book is never read for names, so **the review and the PDF are identical with and without a
  book** (criterion C-3).

**Plain answer.** Without option A, the PDF can honestly list:

- the material, which is always PAL;
- colour, handles, sizes and the hardware count.

It **cannot** name a hardware tier or any accessory. With option A it names exactly what the catalogue offered and the
customer chose. **Q1, which tiers to offer, was the one truly blocking owner question; answered 2026-12-27 (§10).**

### 3.2 Where the PDF is made, and with what (question 2)

**In the browser.**

- The images exist only in the browser's WebGL context. A server would need them uploaded, which means a new public
  endpoint, a body limit and a rate limit.
- The browser path adds no endpoint and sends nothing.
- The library is loaded by `import()` on the tap, so no page's first load changes.

**Alternatives.**

| Option | Verdict |
| --- | --- |
| **Print stylesheet** (`window.print`) | **Loses.** The browser's print header and footer can print the page title and the private `/d/{id}/review` URL. The file name and metadata cannot be controlled. On an iPhone it is *Share → Print → pinch*, not a download. WebGL canvases print unreliably [inf] |
| **Hand-written PDF objects** | **Loses.** A Type0 / CIDFontType2 font with a ToUnicode map and glyph subsetting is the hard part, and writing it by hand is a font parser of our own |
| **`pdf-lib` 1.17.1 + `@pdf-lib/fontkit` 1.1.1** (MIT) | **Loses.** The registry's `time.modified` for both is 2022, and 1.17.1 / 1.1.1 are the latest versions. Bundle 1,371,193 B minified, **545,755 B gzip**. Holds a `Function(…)` constructor call, which the CSP would block if reached [run] |
| **`pdfmake` 0.3.16** (MIT) | **Loses.** **328,021 B gzip**, 2.4 times jsPDF. Holds `new Function("return this")`, behind a `globalThis` guard [run]. Its table layout is not worth the size for one simple list |
| **`@react-pdf/renderer` 4.9.2** (MIT) | **Loses.** Its layout engine, Yoga, is WebAssembly [inf: Yoga 2+ ships as WASM; falsified by a WASM-free build], which this CSP refuses |
| **`jspdf` 4.2.1** (MIT; published 2026-03-17) | **Recommended.** **134,490 B gzip** (418,704 B minified), with no `eval`, `new Function`, `Function(` or `WebAssembly` in the bundle [run]. `npm audit` over the whole installed tree, optional packages included, found 0 vulnerabilities [run, 2026-12-27]. It embeds a TTF as Identity-H with a subset: a one-character PDF is 46,014 B, the Romanian alphabet 52,073 B, Romanian plus Russian 57,401 B [run]. A JPEG passed as `Uint8Array` is embedded as `/DCTDecode`, without re-encoding [run] |

**What jsPDF brings in.** 23 packages as npm resolved them on 2026-12-27 [run, lockfile]. pnpm may resolve differently,
and the lockfile diff is the reviewer's record.

- Dependencies: `fflate` 0.8.4 (MIT), `fast-png` 6.4.0 (MIT), `@babel/runtime` 7.29.20 (MIT).
- **Optional dependencies:** `html2canvas` 1.4.1 (MIT), `dompurify` 3.5.2 (MPL-2.0 OR Apache-2.0), `canvg` 3.0.11 (MIT)
  and `core-js` 3.52.0 (MIT). pnpm installs these by default.
- Their transitive packages are MIT, except `pako` 2.2.0 (MIT AND Zlib) and `rgbcolor` 1.0.1 ("MIT OR SEE LICENSE IN
  FEEL-FREE.md", for the security reviewer to read).
  - jsPDF's ES build reaches them only by `import()` inside `.html()` and SVG [run: one `import("…")` of each].
  - W7 calls neither, so they may become lazy chunks that are never loaded [inf; falsified by any of them in a page's
    network log].
  - **The security reviewer checks this.**

**Font: Noto Sans Regular, version 2.015, SIL OFL 1.1.**

- Copyright *"2022 The Noto Project Authors"*, with **no Reserved Font Name**, so subsetting is allowed [run: the
  licence's first line].
- File size: 629,024 B raw, 295,692 B gzip [run]. Bold is 630,968 B. **Regular only** (Q6).
- Coverage: every code point checked is in the cmap [run: fontkit reports none missing], namely
  - ă, â, î, **ș, ț (comma-below, U+0219 and U+021B)**;
  - the cedilla forms ş and ţ;
  - А–я, Ё and ё;
  - ×, ·, en and em dashes, NBSP, U+202F, …, „, ”, «, ».
- Committed to `public/fonts/NotoSans-Regular.ttf`, with `public/fonts/OFL.txt` beside it. The implementer takes it from
  the upstream notofonts release and quotes its SHA-256.
- The architect measured a copy from the `@expo-google-fonts/noto-sans` 0.4.2 package, licensed "MIT AND OFL-1.1".
- **Never fetched from a CDN.**

**Run evidence.**

- jsPDF and pdf-lib each wrote *"Bucătărie Șurub țâță Î â ă × · – — Кухня шкаф Ёё 600 × 720 мм"*. macOS PDFKit extracted
  it back **byte-identical** from both [run]. That proves the ToUnicode map.
- A second jsPDF file with Romanian and Russian lines and a JPEG image was rendered to PNG (`sips`) and inspected. The
  glyphs are drawn correctly, ș and ț with the comma below, and so is the image [run].
- **Finding:** jsPDF writes font dictionaries for all 14 standard fonts into every file, even unused ones [run:
  `/BaseFont /Helvetica` and others present]. So "no standard font" is tested at the text calls (C-5), not by grepping
  the bytes.
- The calls exercised are `addFileToVFS`, `addFont`, `setFont`, `setFontSize`, `text`, `addImage` (with `Uint8Array`),
  `setProperties` and `output`, on 4.2.1's **Node** build only.
- **Not run:** the browser build, iOS Safari, Android Chrome, the repository's bundler (Turbopack), or Context7 (no
  Context7 tool was available in this session).

### 3.3 The images (question 3)

**Views.**

- The **fitted overview** (`overviewFittedToFrame`, which exists today).
- Then **one fitted view per wall the room has**: straight A; L A, B; U A, B, C.
- So 2 to 4 images, each captioned with `configure.cameraPresets[id]`.

**Why a new fitted wall view.** `cameraPresetsForRoom` stands at the fixed `PRESET_DISTANCE_M`, derived from the kitchen's
height. At 4:3 that frames roughly 4.7 m [inf, from `KITCHEN_TOP_M`, `FRAMING_HEADROOM` and the vertical field of view;
falsified by a 6 m wall whose end cabinets project inside the frame], so a longer wall loses cabinets.

**`wallViewFittedToFrame(id, room, aspect)`**, in `packages/three-adapter/src/stage.ts`:

- **Anchor.** The eye direction is that of `cameraPresetsForRoom(room)`'s preset of the same id: mirrored for a
  right-hand room (ADR 0129 d6), with wall C derived from wall B (ADR 0132 d8). The target is the centre of the wall's
  **run box**, which spans:
  - along the wall, its entered length;
  - vertically, from the floor to `max(room height, KITCHEN_TOP_M)`;
  - out from the wall plane, the **deepest extent any placement on that wall reaches**, worktop included. That is the
    design bounds' depth for the wall (`design-bounds.ts`), never a literal. **Corrected 2026-12-28 [src]:** the helper is
    `occupiedDepthM` (imported in `packages/three-adapter/src/stage.ts`, used by `wallViewFittedToFrame`), the deepest body filed
    on the wall, worktop included; `design-bounds.ts` is not the source.

  The implementer names the exact helper. If none answers per wall, it is added beside `roomBoundsM`.
- **Scaling rule.** The distance is the least that puts all 8 corners inside the frame less `FRAME_FIT_MARGIN`, by the
  existing `distanceFittingCorners`. It grows linearly with wall length. **The live presets keep their fixed distance**
  (§11 row 21), and only the capture uses the fitted one.
- **Structural dependencies.** The cutaway is recomputed from the shot camera's eye and restored afterwards, as
  `snapshotOverview` already does. Outlines, void roots and overflow marks are hidden for the shot (`hideOutlines`).
  Metres and the reference axes are unchanged (product invariants).

**Capture on a phone.**

- `SceneCaptureRegistration` is mounted only in the editor's canvas, and the registry holds one snapshotter [src]. W7 adds
  an explicit `isCapturable` prop to `ViewOnlyKitchenCanvas`. Only the consumer review passes it. The done page and the
  share view do not.
- The draw step of `snapshotOverview` is generalised to take the shot camera. `captureSceneImage`, the preset path, keeps
  its encoding unchanged.
- **Size.** Each image is drawn at 1280×960 at pixel ratio 1, encoded as **JPEG at quality 0.85**. If it exceeds 600 KB
  it is re-encoded at 0.7, and if it still exceeds it, it is omitted.
- **Memory.** Images are captured **one at a time**. Each copy canvas is released (`width = height = 0`) after encoding,
  and the bytes go to jsPDF as `Uint8Array`, never as a data URL. Peak use is one 1280×960 RGBA copy (about 4.9 MB)
  plus the live buffer [inf]. WebKit's total canvas-memory ceiling on iOS was not measured. It is a risk, and the
  real-device check is owed (§9).
- **Settling.**
  - `KitchenStage` calls `onSettled` in its frame loop when the camera reaches its goal. The loop calls `invalidate()`
    every frame while a goal is pending, so the signal fires on the `demand` frame loop too: the editor relies on it
    (`configure-screen.tsx` passes `arrival.onSceneSettled`) [src].
  - `ReviewScene` and `KitchenPicture` **do not pass `onSettled` today** [src]. S4 wires it through.
  - Capture waits for `onSettled`, then `FRAMES_BEFORE_READY` (5) further frames, the margin the capture routes share
    (`app/internal/capture-settle.ts`) [src]. The frames are driven by `invalidate()`, because a `demand` loop draws
    none unasked.
  - Until then the button shows *"Se pregătește…"*. If the scene has not settled after 5 s, the images are omitted. C-17
    makes "omitted every time" a red test.
- **Failure.** Each of these omits the image:
  - no snapshotter;
  - `isContextLost()`;
  - a throw;
  - `toBlob` answering `null`;
  - a **uniform frame**: a sample grid of the copy, every point within tolerance of `STAGE_BACKGROUND`.

  If every image fails, the PDF is still made, with one sentence saying the images could not be generated.
- **No WebGL** (Q2 default). The consumer review renders without the scene and the PDF has no images. The editor itself
  still cannot be used without WebGL, so this only matters for an account opening on a second device.
- **Opening on an iPhone.**
  - A programmatic `a.click()` after several seconds of asynchronous work may have lost the tap's user activation [inf].
    So the build ends in a **visible link**, *"Deschide PDF-ul"*, with a `download` attribute and a `blob:` URL, which
    the customer taps.
  - The programmatic download is also tried, once.
  - The URL is revoked when the page unmounts or the PDF is rebuilt.
  - Top-level navigation to a `blob:` URL is not governed by this CSP's directives [inf], and `object-src 'none'` is not
    involved because nothing is embedded.
  - **A real iPhone check is owed** (§8).

### 3.4 Contact and done for a consumer organization (question 4)

Facts [src]:

- After W7, nothing in a consumer review links to `/d/{id}/contact`.
- Both pages **stay reachable by address**, because `loadOwnedDesign` admits the owner.
- The contact page opens. Its send is refused because the design-target ports need a book version
  (`requiredVersionId`). The done page shows whatever `readSentReference` finds, which is nothing.
- **The refusal is incidental.** Any book for organization 1 would make the contact path work by address.
- `/configurator/contact`, the callback form with no design, is linked from `WebGLUnavailable`. It needs no book, so it
  **works in a consumer organization today** and sends to that organization's shop.

**W7 removes nothing.** Q4 asks the owner whether a follow-up should:

- redirect the consumer's contact and done pages to the review;
- have the API refuse a design-target request **by kind**;
- say who receives a consumer's callback form.

### 3.5 The consumer review without pricing

`useReview` branches on the **mode** the server decided, `"quote" | "pdf"`, from `organization.kind` in the wrapper,
beside `PriceDisplay`. On `"pdf"` it never calls `usePricedDesign`, and builds `describeKitchenSpecification` from:

- the design and `projectDesignForDisplay`'s groups;
- the catalogue;
- `describeGroupHeading`, `describePlacementName` and `describeRowDetails`, which are book-free [src]. `describeRowDetails`
  gives width, finish and handle only;
- **each cabinet's size as `W × H mm`**, from `DisplayEntry.widthMm` and `heightMm`;
- `countHardwareMechanisms`;
- `cabinetDepthMmOf`.

**Depth.** `DisplayEntry` has no depth [src], and some bodies differ from the kitchen's setting: a cabinet over the
freestanding fridge is 700 mm deep at every setting (ADR 0183). So the PDF prints **the kitchen's depth setting once**,
in the sheet's own depth wording, and no per-cabinet depth. This is a named limit of v1. Its trigger is backlog 372 or
an owner request.

Eligibility is a new pure rule, `judgeDocumentEligibility(design, overflowingIds)`, in the domain:

- **`BODIES_PAST_WALL`**, with the bodies in display order, when the fit query names any (Q3 default);
- otherwise **`NO_CABINET`** when the design has no placement;
- otherwise allowed.

An appliance-only kitchen is allowed: the PDF describes it and supplies nothing.

**A withdrawn option (question 6).**

- **With no book**, `useCatalogueAvailability` answers `NOTHING_SWITCHED_OFF` [src: `use-priced-design.ts`]. A cabinet
  type or finish a manufacturer withdrew cannot be detected, because organization 1 has no availability of its own.
  Every body prints as chosen. That is correct while nothing is switched off for organization 1.
- **With a book** (if one is ever seeded), the editor hides its review link while a replacement is owed
  (`replacementSheet.isPending`) [src], but the review still opens by address. On the consumer path the review and the
  PDF read no availability, so they print the stored choice (C-3 forces that equality).
- **A stored tier id the catalogue does not declare** prints the catalogue's *unavailable* wording (C-14).
- **A premium body** already in the design prints like any other. Locks govern adding, not describing (parent §6.3).
- **A body the load seam refuses** makes the design `invalid`, and the review never opens (`loadOwnedDesign`).

### 3.6 Who may download, limits, unsaved edits (question 5)

- **Who.** Whoever the review admits: the owner, by session or by the browser's visitor cookie (`loadOwnedDesign`). A
  share-link visitor sees `/s/{token}`. Its `SharedDesignView` is given no design id, and the editor's review link renders
  only with one [src: `configure-screen.tsx`, `typeof designId === "string"`], so there is no review and no button there
  (Q7). A signed-out visitor
  reaches it only if the browser's cookie owns the design [inf].
- **Limits.** None. Nothing reaches the server but the static font, and the daily allowance counts mints only (ADR 0147
  amendment).
- **Unsaved edit.**
  - The PDF prints the store's design, which is the one on screen. It is read **once, at the press**, so the rows and
    every image come from one design.
  - `useSaveWait`'s *"must not go out for a design the server does not have"* is about a request, not a local file. So
    across the whole `SaveStatus` union (`idle`, `saving`, `error`, `stopped`, `unauthorized`, `conflict`, `premium-locked`,
    plus the paused form of `error`), every status **except** `premium-locked` leaves the button on.
  - `conflict` is included deliberately. ADR 0158 forbids offering an *edit* on an older copy, and a PDF is not an edit:
    it prints what the screen shows.
  - **Exception: `premium-locked`.** The server refused that design. The button is off and carries that status's
    sentence, so a PDF cannot document a premium cabinet the account may not add.

### 3.7 Backlog 372 (the build-pack PDF)

**Shared, and built here once:**

- the document model's room, settings and cabinet sections;
- the font asset;
- the jsPDF writer;
- the fitted capture views.

**Not shared:**

- 372's dimensioned plan and elevations, drawn as vectors;
- its cut list (no panel-level decomposition exists in the domain [inf]);
- its price in credits, an entitlement subject (M22).

The W7 PDF is free in v1 and asks no entitlement.

## 4. Design, in one place

```
server  withActivePriceBook ── kind → PriceDisplay, ReviewMode ("quote" | "pdf"), WholeKitchenCatalogue (consumer only)
client  ReviewScreen(mode "pdf") ── useReview → describeKitchenSpecification (no pricing)
                                └─ DownloadPdfButton → useKitchenPdf:
                                     read design once → captureDocumentImages (sequential JPEG, fitted views)
                                     → describeKitchenDocument (pure: strings only)
                                     → import("@/document/write-kitchen-pdf") → jsPDF + fetch("/fonts/NotoSans-Regular.ttf")
                                     → Blob → "Deschide PDF-ul" link (download = file name)
```

- **File name.** `bucatarie-YYYY-MM-DD.pdf` (ro) and `kuhnya-YYYY-MM-DD.pdf` (ru), in ASCII, with the local date (Q5).
- **Title metadata.** The localized title, plus the organization's name from its settings (ADR 0202). Author, Subject and
  Keywords are empty.
- **Layout.** A4 portrait. Page 1 holds the title, the room, the settings, the hardware count and the overview. Then
  the cabinet list. Then the wall views. The look goes to the owner **with a picture** (Q6; WORKFLOW, *Owner questions
  about look or layout carry a picture*).

## 5. Slices

- One implementer, in order. Freeze the tree between slices (R1). Paired tests under `tests/` do not count.
- Every slice that adds a string also edits `ro.json`, `ru.json`, `ro.d.json.ts` and the golden hashes. That excess is
  declared once, here.
- **Dated 2026-12-27, Q1 answered: the "waits for Q1" conditions below are lifted.** S1 lands the hardware entries
  (*Standard*, *Hettich*, *Blum*) together with the materials, in the same slice. S2a renders the hardware group from the
  catalogue. S5 prints the hardware tier line. **No accessory appears anywhere** (catalogue, sheet or PDF). The
  "one-file follow-up to S1" is therefore not needed. The original text follows as written.
- **Only the catalogue's hardware and accessory entries wait for Q1.** S1 proceeds with the mode, the contexts and the
  three materials. Until Q1 is answered:
  - S2a's hardware group keeps today's single `optionsUnavailable` line;
  - S5 prints the hardware count but no hardware tier line, and no accessory.

  When Q1 is answered, its data lands as a one-file follow-up to S1 with its test. No other slice waits.
- Mini-reviews follow S2b (geometry) and S4 (dependency).
- **Dated 2026-12-27, amendments to the slices (the text above and in the table is kept as written):**
  - **(a) S1.** W5 left **two** wrappers, `withActivePriceBook` and `withPriceDisplay`. Display, review mode and catalogue are
    derived from the organization kind in **one** function, and the provider props are **required**, not defaulted to
    `"quote"`: this replaces S1 item 4's defaults, so a forgotten wrapper fails to compile. `useWholeKitchenTierOffer` has
    three callers: `global-settings`, `use-top-bar-fit` and `replacement-sheet`.
  - **(b) Mini-reviews.** The dependency mini-review comes **after S6**, where `jspdf` arrives, not after S4. After S4 there
    is a short review of the live-renderer restore.
  - **(c) S3** deletes `PriceFreeReview`, `priceFreeWholeKitchenRows` and `review.pricingFailedWithoutPrice` if no live
    caller is left.
  - **(d) Spike.** Before S5's font and S6: a throwaway production-build spike of jsPDF's browser build (dynamic import,
    embedded font, one JPEG, enforced CSP, no optional chunk loaded).
  - **(e) Gate on Q0 and Q2** (§10): S5's font, S6 and S3's no-WebGL part wait for the owner's explicit yes to both.

| Slice | Items (max 5) | Production files | Paired tests | Reading |
| --- | --- | --- | --- | --- |
| **S1 Catalogue and mode** | (1) `CONSUMER_WHOLE_KITCHEN_CATALOGUE`: ids, keys and typed brand names, no numeric field; (2) `nameOfTier(catalogue, kind, id)` → declared or `undeclared`; (3) the wrapper passes `ReviewMode` and the catalogue from the kind, throwing on an unknown kind; (4) their contexts, defaulting to `"quote"` and no catalogue; (5) `useWholeKitchenTierOffer` answers from the catalogue without deltas | `packages/configurator-domain/src/consumer/whole-kitchen-catalogue.ts` (new); `…/src/index.ts`; `lib/server/with-active-price-book.tsx`; `price/price-book-provider.tsx`; `price/use-priced-design.ts` | `packages/configurator-domain/tests/consumer/whole-kitchen-catalogue.test.ts`; `tests/lib/server/with-active-price-book.mode.test.tsx`; `tests/price/catalogue-tier-offer.test.ts` | §1, §3.1; ADR 0062 seam 1; ADR 0106 d1, d2; ADR 0071; ADR 0197 d3, d6; W5 plan §4.1; `price/{price-book-root,whole-kitchen-tiers,use-priced-design,price-book-provider}.ts(x)`; `materials.ts`; `pricing/sample-price-book.ts` (`hardware`, `material`, accessories: ids only); `commands/set-whole-kitchen-settings.ts` (`WholeKitchenTierInput`) |
| **S2a Settings sheet from the catalogue** | (1) tier groups built from the catalogue offer: options, no delta, no figure; (2) `optionsUnavailable` only with neither book nor catalogue; (3) *Aplică* passes the catalogue's ids | `settings/global-settings-model.ts`; `settings/global-settings.tsx`; `store/whole-kitchen-apply.ts` | `tests/settings/consumer-catalogue-settings.test.ts` | §3.1; W5 plan §3.a row 5; `settings/global-settings-model.ts` (`toUnavailableGroupView`, `toGroupView`, `GlobalSettingsView`); `store/whole-kitchen-apply.ts` (`preflightWholeKitchenSettings`) |
| **S2b Fitted wall view** (geometry) | (1) `wallViewFittedToFrame(id, room, aspect)`; (2) its export; (3) the run box per wall, mirrored and with wall C | `packages/three-adapter/src/stage.ts`; `packages/three-adapter/src/index.ts` | `packages/three-adapter/tests/wall-view-fitted-to-frame.property.test.ts` (fast-check) | §3.3; `docs/skills/lemnaria-3d-reference/SKILL.md`; `best-practices/product-invariants.md`; DEVELOPMENT-SPEC §6.4, §11 row 21; ADR 0129 d6, 0130 d7, 0132 d8; `stage.ts` (`cameraPresetsForRoom`, `overviewFittedToFrame`, `distanceFittingCorners`, `roomBoundsM`, `targetInRoom`) |
| **S3 Consumer review without pricing** | (1) `judgeDocumentEligibility` (pure); (2) `describeKitchenSpecification`; (3) `useReview`'s `"pdf"` branch never calls `usePricedDesign`; (4) the review screen renders it, and without WebGL renders it without the scene (Q2); (5) the bottom region's slot for the button, with the refusal sentence | `packages/configurator-domain/src/queries/document-eligibility.ts` (new; index export declared); `review/review-model.ts`; `review/use-review.ts`; `app/d/[id]/review/review-screen.tsx` | `packages/configurator-domain/tests/queries/document-eligibility.test.ts`; `tests/review/kitchen-specification.test.ts`; `tests/review/kitchen-specification.book-independence.property.test.ts`; `tests/app/d/review/consumer-review-without-book.dom.test.tsx` | §3.1, §3.5, §3.6; ADR 0148 d1, d2, A3 item 4; ADR 0150; W5 plan §3.a rows 8–9 and the S3 slice; `review/{review-model,use-review,review-groups,review-scene,use-save-wait}.ts(x)`; `price/price-breakdown-model.ts` (`describeGroupHeading`, `describePlacementName`, `describePlacementLabel`); `contact/submission-eligibility.ts` (read, do not edit) |
| **S4 Capture** | (1) the shared draw step taking a shot camera; (2) the `isCapturable` prop on the view-only canvas; (3) `onSettled` threaded through `ReviewScene` and `KitchenPicture`, then `FRAMES_BEFORE_READY` frames driven by `invalidate()`; (4) `captureDocumentImages`: sequential, JPEG, size budget, release, blank and lost-context checks, settle timeout; (5) the preset path's encoding unchanged | `scene/scene-capture-registration.ts`; `scene/capture-scene-image.ts`; `scene/kitchen-canvas.tsx`; `review/review-scene.tsx`; `document/capture-document-images.ts` (new) | `tests/document/capture-document-images.test.ts`; `tests/scene/snapshot-restores-live-view.test.ts` (extend if one exists) | §3.3; ADR 0112 Amendment A d6; ADR 0148 A3; `scene/{capture-scene-image,scene-capture-registration,kitchen-canvas,kitchen-stage}.ts(x)` (`onSettled` in the frame loop); `review/review-scene.tsx`; `app/internal/capture-settle.ts`; `preset/capture-or-nothing.ts`; `packages/three-adapter/src/stage.ts` (`RENDERER_PARAMETERS`, `STAGE_BACKGROUND`) |
| **S5 Document model and font** | (1) `describeKitchenDocument`, pure, strings only, from the specification and the image list; (2) `documentFileName(locale, date)`; (3) the font asset and `OFL.txt`; (4) the strings | `document/kitchen-document-model.ts` (new); `document/document-file-name.ts` (new); `public/fonts/NotoSans-Regular.ttf`, `public/fonts/OFL.txt` (assets) | `tests/document/kitchen-document-model.test.ts`; `tests/document/kitchen-document-no-price.property.test.ts`; `tests/document/font-covers-document.test.ts` | §1, §3.1, §3.2 (font), §4; engineering-conventions *Localised copy* 1–7; `messages/ro.json` (`review`, `panel.handleLabels`, `configure.cameraPresets`, `priceBook.material`, `finish`) |
| **S6 Writer, button, dependency** | (1) `jspdf@4.2.1` pinned exactly, with the lockfile; (2) `writeKitchenPdf`, the **only** importer of `jspdf`, reached only by `import()`; (3) `useKitchenPdf`: one build at a time, then *ready* (URL) or *failed*, revoking the URL; (4) `DownloadPdfButton` and the *"Deschide PDF-ul"* link; (5) the strings | `apps/web/package.json` (+ `pnpm-lock.yaml`); `document/write-kitchen-pdf.ts` (new); `document/use-kitchen-pdf.ts` (new); `review/download-pdf-button.tsx` (new); `app/d/[id]/review/review-screen.tsx` | `tests/document/write-kitchen-pdf.test.ts` (Node jsPDF: font list, metadata, no standard font); `tests/document/use-kitchen-pdf.test.ts`; `tests/document/jspdf-import-census.test.ts`; `tests/review/download-pdf-button.dom.test.tsx` | §3.2, §3.3 (iPhone), §3.6, §4; ADR 0161; `lib/security-headers.ts`; `best-practices/ci-and-local-gates.md` (lockfile); `best-practices/environments-and-resources.md` |
| **S7 Captures** (test-only) | (1) a 390×844 capture of the consumer review with the button, and one with the button off for an overflowing kitchen; (2) a run that downloads the PDF in Chromium and asserts that every request is same-origin and the file name matches; (3) the PDF's first page, rendered to PNG, for the visual reviewer | none | `apps/web/tests/e2e-captures/consumer-pdf.capture.ts` under the W5 capture config | §3.3; W5 plan §3.f (the harness, the exactly-once rewrite, `lemn_conf_m21_test` only); `best-practices/browser-and-visual-qa.md` |

**Conditional slice, only if Q4 is answered yes.** S8 redirects the consumer's contact and done pages to the review, and
has the contact API refuse a design target by kind. Files:
`app/[locale]/d/[id]/{contact,done}/page.tsx` and `lib/server/contact/submit-contact.ts`. Full tier with security review.

**Declared fixture edits.**

- Any `resolveRequestOrganization` mock rendered through the wrapper already carries `kind` (W5 S1).
- W5's `PriceFreeReview` tests change where the consumer path moves to `describeKitchenSpecification`. Each changed
  assertion is listed in S3's report.

## 6. Acceptance criteria

Each criterion names its falsifier: the change that must turn it red.

| # | Criterion | Falsifier |
| --- | --- | --- |
| **C-1** | Under a manufacturer organization, the review's DOM (CTA *"Cere oferta"* linking to `/d/{id}/contact`, the figure, the sections), the contact and done pages, and the settings sheet are unchanged. No `DownloadPdfButton` renders. Existing suites pass **unedited** | `ReviewMode` defaulting to `"pdf"`, or the wrapper mapping `manufacturer` to `"pdf"` |
| **C-2** | Under a consumer organization with `NO_PRICE_BOOK`, a fitting kitchen with at least one placement opens a review that is not `unavailable`, lists every placement once, and shows the button enabled | Routing the `"pdf"` branch through `usePricedDesign` (it becomes `PRICING_FAILED`) |
| **C-3** (property) | For generated designs, the consumer specification and the document model are **deep-equal** under `NO_PRICE_BOOK` and under an active `SAMPLE_PRICE_BOOK` root | Reading a tier name or a row from `priced` anywhere on the consumer path |
| **C-4** (property) | No string of the document model, no metadata field and no file name holds any of these, for ro and ru: a price word by W5's sweep helper `priceWordsIn` (`tests/support/price-words.ts`, uncommitted W5 fix-round work at the time of writing; reuse it, do not fork it); an offer word (`ofert…` / `предложени…`, which that helper leaves to this wave, matched at a word start); `₽`, `€` or `$`; or any amount `priceDesign` computes for that design under `SAMPLE_PRICE_BOOK`, formatted as the app formats it | Adding `describeStartingPrice`'s text, or `review.refusalReasons.NO_CABINET` (*"…ceri oferta"*), to the model |
| **C-5** | Every code point of every string the model can emit is in the committed font's cmap, for each locale and every catalogue, finish, handle and caption key. At every `text` call the writer makes, `doc.getFont().fontName` is the embedded font. The bytes' standard-font dictionaries, which jsPDF always writes (§3.2), are not the test | A test string holding U+4E2D; a `setFont("helvetica")` in the writer |
| **C-6** | `jspdf` is imported by `document/write-kitchen-pdf.ts` alone, and that module is reached only by `import()`. No page's initial chunks contain jsPDF (§8) | A static `import` of the writer in `review-screen.tsx` |
| **C-7** | During a build, every request is same-origin and is a static file: `GET /fonts/NotoSans-Regular.ttf` and, on the first press, the writer's code. No request body carries the design | The font URL pointed at a CDN; an upload added |
| **C-8** (property, adapter) | For every room shape and corner direction, over each wall's length from `APPROVED_ROOM_POLICY`'s minimum to its maximum (6,000 mm, ADR 0120 B2) and up to `MAX_ROOM_WIDTH_MM` for a stored document, all 8 corners of each wall's run box project inside the 4:3 frame less `FRAME_FIT_MARGIN`. The views are ordered overview, A, B, C, as the room has them. `cameraPresetsForRoom`'s output is unchanged (its existing tests pass unedited) | Using `findCameraPresetForRoom` for the shot: a 6 m wall's ends fall outside |
| **C-9** | Each of these omits its image and never draws an empty one: no snapshotter, a lost context, a throw, a `null` blob, a uniform frame, or an unsettled scene after 5 s. A PDF is still produced. With no image at all it carries the one *"images could not be generated"* sentence | Removing the uniform-frame check, with a test snapshotter returning a background-only canvas |
| **C-10** | After capture, the live renderer's size, pixel ratio, camera, cutaway and outline visibility equal their values before it. `captureSceneImage`'s preset tests pass unedited | Skipping the `finally` that restores the live frame |
| **C-11** | One image is captured at a time, and at most one copy canvas is unreleased at any moment. Each image is at most 600 KB, or it is omitted | Capturing views with `Promise.all` |
| **C-12** | With no placement, the button is `aria-disabled` and carries a reason. With the fit query non-empty, it is off with the bodies named, each a link to the editor with that body selected, and the fit takes precedence over the empty check. With save status `premium-locked` it is off with that sentence. **Both refusal sentences are new consumer keys.** Today's `NO_CABINET` and `BODIES_PAST_WALL` both end *"…înainte să ceri oferta"*, and C-4's offer check holds over these sentences too | Each case alone, inverted; reusing `review.refusalReasons.*` |
| **C-13** | For every member of `SaveStatus` other than `premium-locked`, with or without an unsaved edit or a pause, the button is on, and the document holds the store's design as read at the press: rows and image views from one design | Gating the button on `useSaveWait().kind === "saved"`, or omitting `conflict` |
| **C-14** | A stored tier id the catalogue does not declare is printed as the catalogue's *unavailable* wording, never as the default tier's name | `nameOfTier` falling back to the default id |
| **C-15** | A second press while building does nothing. When the build ends, a visible link with `download` and the file name appears. The URL is revoked on unmount and on rebuild. The file name matches `^(bucatarie\|kuhnya)-\d{4}-\d{2}-\d{2}\.pdf$`. Neither the metadata nor the bytes' Info dictionary holds the design id or `/d/` | A double press starting two builds; the design id added to the name |
| **C-16** | The button exists only on the review. `/s/{token}`, the editor and the done page render none, and no route is added (a census of `app/**/route.ts` against the base) | Mounting the button in the share view |
| **C-18** (QA; S1, S2a, S3, S5), added 2026-12-27 | **The consumer's choices are the catalogue's.** Under a consumer organization with `NO_PRICE_BOOK`, the settings sheet offers exactly the three materials and the three hardware tiers, with no amount or delta. Applying a non-default of each is saved and survives a reload. The review and the PDF then name both. With neither stored, they name the catalogue's declared defaults | `useWholeKitchenTierOffer` still answering `NO_TIER_OFFER` for the consumer; the apply sending the book's (empty) id list |
| **C-17** (S7, real Chromium) | **The PDF has content.** With a settled scene, a produced PDF holds exactly 1 + (the room's wall count) image objects, none uniform. Its extracted text holds every placement once, with its `W × H mm`, finish and handle, plus the material, colour, depth and hardware lines. A kitchen long enough to need a second page loses and cuts no row. Text extraction in the test uses whatever QA chooses (a dev-only parser is a declared addition) | A snapshotter that always throws; the settle wait never resolving; the writer dropping rows past page 1 |

**Owed outside CI.** The coordinator extracts a QA-produced ro and ru sample with macOS PDFKit, as in §3.2, and quotes
the text. A **real iPhone (Safari)** opens and saves the PDF. That one is owner-run or coordinator-run, and is otherwise
recorded as not done.

## 7. Review tier and reading lines

**Tier: Full, plus security and visual review.** WORKFLOW names *dependency changes* and *customer data* for the Full
tier, and *generated documents* and *dependency changes* for a security review. S2b is geometry.

- **QA.** This plan §1, §3, §6; engineering-conventions *Coverage an adversarial pass owes*, *Three guards that look
  thorough and cannot fail* and *Localised copy* 4–7; W5 plan §3.f; `tests/support/vitest.setup.ts`; the slices' diffs
  and paired tests. QA writes C-3, C-4 and C-8 as fast-check properties itself.
- **Logic reviewer.** §3.1, §3.3 (geometry), §3.5, §3.6; ADR 0148 d1, d2, A3; ADR 0150; ADR 0062 seam 1; DEVELOPMENT-SPEC
  §6.4, §11 row 21; `contact/submission-eligibility.ts`; `stage.ts`; the diff. Ask:
  - whether any consumer string can come from `priced`;
  - whether a fitted view can crop a cabinet;
  - whether the manufacturer path moved.
- **Clean-code reviewer.** `best-practices/engineering-conventions.md`; the diff; S3's report on replaced `PriceFreeReview`
  assertions.
- **Security reviewer.** §1 *must not*, §3.2, §3.4, §3.6; ADR 0161 and `lib/security-headers.ts`; ADR 0019 (title);
  `package.json` and the lockfile diff; the built chunks. Ask:
  - whether anything leaves the origin;
  - whether the optional dependencies are ever loaded;
  - whether the PDF or its name leaks an id;
  - whether `premium-locked` can be printed.
- **Visual reviewer.** `best-practices/browser-and-visual-qa.md`; milestones README *Mobile gate*; S7's captures and the
  PDF page render. Check:
  - the button at 390×844 within the bottom region;
  - the link's tap size;
  - images not cropped;
  - ș and ț as comma-below in the render.

## 8. Verification

QA, then the coordinator, run these with `rtk proxy` and quote each output:

```sh
pnpm install --frozen-lockfile && git diff --stat <base> -- pnpm-lock.yaml apps/web/package.json   # one added package tree
pnpm --filter @lemnaria/configurator-domain run build && pnpm --filter @lemnaria/three-adapter run build
pnpm --filter @lemnaria/configurator-domain exec vitest run --config vitest.config.ts tests/consumer tests/queries
pnpm --filter @lemnaria/three-adapter exec vitest run --config vitest.config.ts
pnpm --filter @lemnaria/web exec vitest run --config vitest.config.ts tests/document tests/review tests/settings \
  tests/price tests/scene tests/lib/server tests/app tests/i18n
pnpm --filter @lemnaria/web run typecheck && pnpm --filter @lemnaria/web run lint && pnpm format:check
pnpm --filter @lemnaria/web run build   # then: grep the emitted chunks for "jsPDF" and confirm none is a page's initial script
pnpm --filter @lemnaria/web exec playwright test --config playwright.w5-captures.config.ts tests/e2e-captures/consumer-pdf.capture.ts
```

- No live database run is owed: W7 adds no statement.
- `pnpm ci:local`, e2e and the test audit wait for M21's close.

## 9. Risks

- **iOS Safari download.** The behaviour after an asynchronous gap is unmeasured. The ready link is the mitigation, and
  the real-device check is owed.
- **Font weight on a phone.** The font is 629 KB raw and about 296 KB gzip, if the host compresses `.ttf` [inf]. It is
  fetched only on the tap and cached. **Trigger to pre-subset** (fontTools, Latin, Latin Extended and Cyrillic): a
  measured download over 3 s on 3G, or an owner complaint.
- **iOS canvas memory** when the drawing buffer is resized to 1280×960. Captures are sequential, and failure omits the
  image (C-9). It is unmeasured.
- **jsPDF's optional dependencies** are installed and may become lazy chunks. If Turbopack refuses one at build time, it
  is a build failure, not a silent one. They are never loaded (security reviewer).
- **A second review model** (`"pdf"` beside `"quote"`). The manufacturer path must not move (C-1). W5's `PriceFreeReview`
  tests change (declared).
- **Server-side PDF trigger:** a need for PDFs without a browser (mail, staff). Not built (ADR 0118).
- **Copy.** Every Romanian sentence is a proposal awaiting the owner's approval, and the Russian stays a draft.

## 10. Owner questions

**Only Q1 is an owner answer. Q0 and Q2 to Q7 below are recommended defaults, not owner approvals.**

**Dated 2026-12-27: Q0 (library and font download) and Q2 (it changes ADR 0148 A3 item 4) need the owner's explicit yes**
before S5's font, S6 and S3's no-WebGL part. Without a yes on Q2, consumers keep `WebGLUnavailable`. The "not blocking"
heading below is the earlier text for these two.

**Q1 answered, 2026-12-27.** Typed by the owner in the M21 session. Asked: *"Should the PDF leave out the sink
cover and the drying rack, and offer the three materials and three hardware levels (Standard, Hettich, Blum)?"* Owner:
*"Yes, leave them out, start the PDF wave"* [relayed to the scribe by the coordinator; ADR 0197's dated note carries it].
Result: material is the three `MATERIAL_IDS` (PAL, painted MDF, natural veneer); hardware is three tiers, *Standard*,
*Hettich*, *Blum*; **neither built-in accessory (sink cover, dish drying rack) is listed in the PDF in version one.** They
are derived by the configurator and never chosen by a customer, so the row's phrasing of accessories as something a consumer
"may choose" was wrong for them; the question below is kept as asked.

**Blocking (as written before the answer; Q1 no longer blocks)**

| # | Question, in plain words | Recommended default | Blocks |
| --- | --- | --- | --- |
| **Q1** | What may a consumer choose for the whole kitchen, so the PDF can name it: the three materials (PAL, painted MDF, natural veneer)? Hardware as *Standard*, *Hettich*, *Blum*? The sink cover and the dish rack? | All three materials. Hardware: the three tiers under their current names, since a manufacturer quotes by them. Accessories: **not** listed in v1 | S1's hardware and accessory entries, and the PDF's hardware and accessory lines. Not S2b, S3 (without those lines), S4, S5's font, or S6 |

**Not blocking (the wave proceeds on the default)**

| # | Question, in plain words | Recommended default |
| --- | --- | --- |
| Q0 | May we add one library, **jsPDF 4.2.1 (MIT, about 134 KB, loaded only on the tap)**, and ship the **Noto Sans** font (free, OFL) with the site? No record requires the owner's approval for a dependency (a grep of `docs/decisions/`, `WORKFLOW.md` and `best-practices/`). The security review covers it | Yes |
| Q2 | On a device without 3D, should a consumer still see the review and get a PDF without pictures? Today the review is replaced by the "no 3D" screen | Yes, for consumer organizations only. The scribe records the dated note on ADR 0148 A3 item 4 |
| Q3 | If cabinets stick out past a wall, should the PDF be refused until fixed (as the review does now), or downloaded with a warning naming them? | Refused, with the cabinets named and linked, as today. The PDF should not describe a kitchen that does not fit |
| Q4 | Consumer kitchens' contact and confirmation pages stay reachable by typing their address, and the callback form (from the "no 3D" screen) sends to organization 1's shop. Redirect, refuse, or leave them? | Leave them in W7. A follow-up (S8) redirects both pages to the review and has the API refuse by kind. The owner names who reads a consumer's callback |
| Q5 | The file name and title: `bucatarie-2026-12-27.pdf`, titled *"Bucătăria mea"* with the platform's name? | Yes. Russian: `kuhnya-…`, *"Моя кухня"* (draft) |
| Q6 | How should the PDF look? It is shown **with a picture** of page 1 and the list page. One font weight, or two (adds about 300 KB)? | A4 portrait as §4. Regular weight only |
| Q7 | Should a person viewing a shared link get the PDF too? | Not in v1 |

**Answers, 2026-12-28.** Q0, Q1 and Q2: **yes**, typed by the owner in the M21 session on 2026-12-27 and relayed to the scribe (Q0:
jsPDF with its helper packages, and Noto Sans; Q2: a consumer's device without 3D gets the summary and a PDF without pictures).
Lemnaria unchanged. Q3 to Q7: the defaults above, built on, **not ruled**. The PDF's look (Q6) and the new Romanian are not
approved.

## 13. Close-out, 2026-12-28 (the scribe; HEAD `058f7fad` plus the fix round's uncommitted edits)

**Evidence tiers.** **[git]** the commit list, from the coordinator's `git log`. **[coordinator]** run by the M21 session and
relayed; **the scribe ran nothing (no test, no format check) and copied each figure as relayed.** **[src]** read in the tree.
**[doc]** a repository document.

### 13.1 Shipped scope, by commit [git, coordinator]

| Commit | Slice |
| --- | --- |
| `7ccde98d` | S1 and S2a, the catalogue and the settings sheet |
| `a7399cb3` | S2b, the fitted wall view |
| `0d2b6271` | S3, the price-free review |
| `54e38f4b` | the still cutaway |
| `cff7ea9e` | S4, capture |
| `3ca37f48` | S5, the words, the file name and the font |
| `253cb618` | S6, the PDF, the button, jspdf 4.2.1 |
| `08b60307` | fixes: a narrow L's picture hides the wall beside its camera, and a still restores the live view step by step |
| `f362a3d0` | "S7": the PDF waits for the 3D, can be made again, and carries no internal name (security fixes, browser captures) |
| `7f5d59da` | merge of `main` (M23, pull request 40, `f6c8bd60`) |
| `058f7fad` | the censuses of M21 and M23 know each other's tables, pages and jobs |

Built decisions: [ADR 0207](../../decisions/0207-a-consumer-organizations-review-needs-no-price-book-and-its-pdf-is-made-in-the-browser-from-a-price-free-catalogue.md).
`core-js`'s install script is blocked by `pnpm.neverBuiltDependencies` in the root `package.json` [src].

### 13.2 Fix round [coordinator]

Commit `57b7a313` [git]. It fixes the three defects the 273 hostile tests found (a refusal during or after a build still
offered the file; a copy canvas kept after a failed draw; a build that ends after a language change), gives the font request a 30 s
limit, takes six clean-ups from the code-quality review, and closes the test audit's rows C-1 and U-1 and its abort survivor.

### 13.3 Verification [coordinator, relayed]

- **Unit, on `7f5d59da`, before the fixes:** 20 failures where M21 and M23 meet. All were fixed in `058f7fad` **but the two caused
  by the temporary test-database guard.**
- **Live tests on `lemn_conf_m21_test`, at `058f7fad`:** exclusive, 41 files, 1,546 passed, 1 skipped; shared, 16,269 passed, 408
  skipped, 2 failed (the guard pair); application role, 305 passed.
- **Browser captures:** 18 of 18 in Chromium at 390 and 1440, on `f362a3d0` and again on `9a90c8e7`, after the fix round.
- **Security review:** approve, its fixes made. **Code quality review:** no blocker. **Hostile tests (QA):** 273, three defects
  found, fixed in `57b7a313`.
- **Logic review:** no blocker; C-1 to C-16 and C-18 match the code. It corrected C-7's wording (the writer's code is also
  fetched) and gave backlog 455 and 456. **Visual review:** the coordinator read the captures and the sample PDFs. **PDFKit text extraction of a ro and a
  ru sample (§6, owed outside CI):** done 2026-12-28 on the merged code, by the M21 session: one kitchen (U, 42 cabinets, 6 pages) written in
  each language by the real writer; every text of the document model was found in PDFKit's extracted text, in both.
- **Test audit:** [`../test-audits/2026-12-28-m21-close.md`](../../test-audits/2026-12-28-m21-close.md): one "cannot fail" row, **C-1**
  (`jspdf-import-census.test.ts`, "is pinned to 4.2.1 exactly, in the web package alone" reads only `apps/web/package.json`); by ADR
  0152 Amendment A it kept the milestone open; **fixed in `57b7a313`** (every workspace manifest is read, seen red). **U-1**
  (`download-pdf-button-census.test.ts`, a regex stops at `=>`): fixed there too (read through the TypeScript parser, seen red). The
  second `stopIfAborted` in `build-kitchen-pdf.ts` survived removal; `build-kitchen-pdf-abort-after-capture.test.ts` now catches it. The audit's own limits (a sample, not 336 files; the uncommitted edits
  not audited; no whole-web-suite result) stand. Its question whether the two census tests have a licence is answered by ADR 0207
  decision 7.
- **Gates on `57b7a313`, 2026-12-28, the parts of `pnpm check` run side by side:** format, boundary, lint and typecheck of the four
  packages exit 0. Domain 16,654 passed, 1 skipped; three-adapter 4,720 passed; web 52,262 passed, 2 skipped; persistence 14,762
  passed, 3,462 skipped (live), **2 failed: the test-database guard's pair**, which its removal ends. `pnpm check` on the
  branch's last commit is reported with the pull request, since no commit can quote its own run.
- **Not run:** Safari or an iPhone; the e2e suite (CI); `ci:local`'s database part (CI stands in for it, recorded here);
  [scribe] any command at all.

### 13.4 Romanian sentences that wait for the owner

Copied from `apps/web/src/messages/ro.json` as read in the worktree on 2026-12-28 (the fix round may change them). **None is
approved**; the Russian is a draft (ADR 0095 d2) and was not read. Which wave a key belongs to is the scribe's inference from the plans.

W7 (`review.*`):

- `document.title`: "Bucătăria ta"
- `document.cabinetsHeading`: "Dulapurile bucătăriei"
- `document.imagesNone`: "Imaginile bucătăriei nu au putut fi generate."
- `document.imagesSome`: "Unele imagini ale bucătăriei nu au putut fi generate."
- `document.download`: "Descarcă PDF"
- `document.preparing`: "Se pregătește…"
- `document.open`: "Deschide PDF-ul"
- `document.failed`: "Nu am putut crea PDF-ul. Apasă din nou ca să încerci încă o dată."
- `documentRefusalReasons.NO_CABINET`: "Adaugă cel puțin un dulap în bucătărie înainte să descarci PDF-ul."
- `documentRefusalReasons.BODIES_PAST_WALL`: "Unele dulapuri depășesc lungimea peretelui. Modifică lățimile sau elimină un dulap înainte să descarci PDF-ul."
- `tierUnavailable`: "Indisponibil"
- `hardwareCountHeading`: "Mecanisme de feronerie"
- `hardwareCounts.hinges`: "{count, plural, one {# balama} few {# balamale} other {# de balamale}}"
- `hardwareCounts.drawers`: "{count, plural, one {# pereche de glisiere} few {# perechi de glisiere} other {# de perechi de glisiere}}"
- `hardwareCounts.pushRunners`: "{count, plural, one {# glisieră push-to-open} few {# glisiere push-to-open} other {# de glisiere push-to-open}}"
- `hardwareCounts.pushToOpen`: "{count, plural, one {# mecanism push-to-open} few {# mecanisme push-to-open} other {# de mecanisme push-to-open}}"
- `hardwareCounts.lifts`: "{count, plural, one {# mecanism rabatabil} few {# mecanisme rabatabile} other {# de mecanisme rabatabile}}"

W5, still unapproved ([`M21-W5-editor-plan.md`](M21-W5-editor-plan.md) §12.5; keys beside them in `ro.json`; plan §3.e has the rest):

- `lockedBodyNote`: "Dacă elimini sau înlocuiești acest dulap premium, nu îl vei mai putea adăuga la loc."
- `premiumLockedNotice`: "Modificările nu se mai salvează: un dulap premium adăugat nu este disponibil în contul tău. Reîncarcă pagina ca să revii la ultima versiune salvată."
- `offerLocked`: "Dulap premium, indisponibil în contul tău"
- `review.pricingFailedWithoutPrice`: "Bucătăria nu poate fi trimisă acum. Încearcă din nou mai târziu." (plan §5(c) said to delete it if no live caller remained; `review/review-model.ts` still reads it [src], so it was not deleted)

Two existing texts that look wrong are backlog 454, not a request for approval.

### 13.5 Deviations, with rationale

- **No organization name in the PDF** (plan §4 had it): the stored name is internal. **Title "Bucătăria ta"** against Q5's "Bucătăria
  mea".
- **`PriceFreeReview` deletion (§5(c))**: not confirmed by the scribe; `pricingFailedWithoutPrice` is still used (above).
- **W6 left M21's close criteria** (see the parent plan), by the owner's 12-hour delegation, relayed.

### 13.6 Deferred, with an owner or a wave

| Item | Where |
| --- | --- |
| Live narrow-L wall-A view hidden by B's cabinets | backlog 447 |
| A painted kitchen's colour printed as a code | backlog 448 |
| Neighbouring cabinets cropped at a wall picture's edge | backlog 449 |
| An overflowing kitchen's 3D box still loading when captured (not investigated) | backlog 450 |
| The deploy job exposes the production migration credential to the install step | backlog 451, owner decides |
| A price word typed into a translation override reaches the PDF | backlog 452 |
| A real iPhone check of the PDF | backlog 453 |
| Two Romanian texts that look wrong | backlog 454 |
| Contact and done pages of a consumer (Q4, S8) | not built; no wave |
| Font pre-subsetting, server-side rendering | triggers in §9 |

### 13.7 Documentation updated

ADR 0207 and its index row; dated notes on ADR 0132, 0148, 0150 and 0202; `decisions/SUPERSESSIONS.md`; this plan; the parent M21
plan; the W5 plan (pointer); the W6 plan (header); `BACKLOG.md` and `backlog/open.md` (447 to 456; 441 to `resolved.md`; a
dated line on 89); `docs/STATUS.md`.
