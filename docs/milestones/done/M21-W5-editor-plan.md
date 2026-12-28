# M21 W5 — The editor: dispatch plan

> **Closed 2026-12-28, archived. Do not read this to act.** M21 is merged (PR #42, `b5eaa554`) and live on preview and
> production. Live knowledge: ADR 0204, ADR 0207, ADR 0197 (dated notes of 2026-12-27) and [`STATUS.md`](../../STATUS.md).

> **STATUS: BUILT AND CLOSED ON THE BRANCH, 2026-12-27. Not pushed, not merged, no migration applied.** S1 to S11 are
> committed on `claude/m21-free-limits-aef6a8`: `51225d86` (S1), `29baf991` (S2, S3), `b26460bf` (S4 to S6), `4eb933fb` (the
> owner's locked-row ruling, docs), `4ce9ae7e` (S7, S8), `59509d2c` (S9, S10), `84169a43` (QA's tests, the S11 captures, and
> a premium refusal of a preset copy is final), `92831032` (review fixes: a consumer organization's pages mention no price)
> [git: the worktree's `logs/HEAD`, read by the scribe]. **Results, deviations and what was not run: §12.** The status and the
> history below are kept as written; where they say *planned* or *not built*, §12 supersedes them.
>
> *As written, 2026-12-27 (history, superseded by the block above):*
> **STATUS: PLANNED, 2026-12-27. Nothing built.** Written at `3150997c` on `claude/m21-free-limits-aef6a8`. The
> coordinator was editing the parent plan, the W4 plan, ADR 0147 and `STATUS.md` while this was written (default free
> figure 1 → 5, owner decision 2026-12-27). So those documents are cited by section, not by line.
> Parent: [the M21 plan](M21-consumer-organization-free-limits-and-premium-cabinet-types.md) §2, §6.1–§6.4, §6.6, §7 W5
> row, §8 W5, §9 Q5–Q9, §10, §12.2 R11. Model: [`M21-W4-server-checks-plan.md`](M21-W4-server-checks-plan.md).
> **B1 is answered (owner, 2026-12-27): a locked row is shown, ordered at the end of the list (§2, §10 B1). S7 and the
> locked-offer half of S11 and W5-4 are no longer blocked by it.** *(Replaces the line that named an ADR conflict as
> blocking them.)*
> **Dated status, 2026-12-27 (from `git log`; supersedes "Nothing built" above):** S1 is committed as `51225d86`, S2 and
> S3 as `29baf991`, S4 to S6 as `b26460bf` (the newest feat commit on the branch). S7 to S11 are not built.
> **Tier: Light + visual, as the parent sets it. Recommended addition: a logic reviewer for S5 and S10 (§7).**
> **No migration. No new environment variable. No production flag, parameter or variable that makes a type premium.**

**Evidence tiers.**
- **[src]**: read in this tree at `3150997c`, cited `file:line`.
- **[doc]**: a repository document, cited by section.
- **[inf]**: reasoning, each with what would falsify it.

Paths are under `apps/web/src/` unless they start with `packages/`, `tests/` or `docs/`. Nothing here was run: no test
count is claimed. Q-W4-4 and Q-W4-5 are settled (owner, 2026-12-27) and are not listed again.

## 1. Goal, and what must not happen

In organizations of kind `consumer` only (organization 1, ADR 0197 d3):

- **(1)** Insert and swap offers of a premium type the account cannot use are shown, disabled, with a reason.
- **(2)** A preset holding such a type shows a lock, and its Select is disabled with its reason.
- **(3)** No price figure, currency, total, delta or price percentage renders on the editor, the review or the contact
  page. §3.a extends this to the share view and the account's kitchen cards.
- **(4)** A daily-allowance refusal says so in its own words, with no number. The mint's 401 `SIGN_IN_REQUIRED` and
  403 `VERIFIED_CLIENT_ACCOUNT_REQUIRED` each get a usable prompt.
- **(5)** Captures at 390×844 of the locked offer and the locked preset.

**Must not happen.**

- **Any change for a manufacturer organization (Lemnaria, id 2).** Its offer rows, preset cards, price surfaces, Step 1
  notices, save statuses and markup stay as at `3150997c`. Its page renders make no session read, pass read or allowance
  read for entitlements. Every existing suite passes with no edit.
- **The kind, the lock list or the price display decided from anything the client sends.** They come from the
  organization the host resolves and from the server's session.
- **A locked row appearing where `offersFor` offers nothing.** A lock marks a row the fit gate already admits. It never
  adds a row and never removes one (ADR 0107 d3; §2). *Corrected 2026-12-27 (owner, B1):* it does reorder. Usable rows
  keep `offersFor`'s order, then the locked rows follow in `offersFor`'s order (§3.e, §4.4).
- **A client path that adds a locked type.** This covers a press, a keyboard activation, a programmatic `store.insert`,
  any other command, and a preset copy.
- **A locked preset's Select reaching the mint.** A copy is a mint followed by a `PUT`, so a slip would spend an
  allowance unit and leave an orphan row before the server's 422.
- **Opening a design broken by a failed session, pass or figure read.** A failure means "locked", and the page opens.
- **A premium body already in a design removed, refused on open, or made uneditable** (parent §6.3, Q8).
- **Copy that promises a way to buy, or that carries a number of kitchens** (owner, 2026-12-27: the default is now 5).
- **A client module reading the tier map itself.** The client learns which types are locked only from the server's
  list. Otherwise it bypasses the one test seam, `cabinetTieringOf`.
- **A new string outside `messages/ro.json` and `ru.json`.** English is W6.
- **Anything imported from `design-source/`.**

## 2. Decision sweep

Method: an `rtk proxy grep -l -i` over `docs/decisions/` for *price* and *hide*, *disabled* / *greyed* /
*aria-disabled*, *preset … listed / hidden / mark*, and *premium* / *lock* / *entitlement*. Each hit was then read at
its decision. "Title only" means only the title and status were read.

| Record | What it says | How W5 settles it |
| --- | --- | --- |
| **ADR 0032, *Superseded* section (2026-09-10)** | An entry the engine cannot satisfy is removed from the list, not greyed. *"A future wave proposing to show unavailable entries in the replace list is contradicting an owner ruling made against shipped behaviour, not reopening an undecided question."* [doc] | **Answered 2026-12-27 (§10 B1): show the locked row, ordered last; misfits stay absent.** *Was: conflict, reported and not decided.* The parent's §4 sweep and §6.3 do not cite it. The parent's §6.3 cites DEVELOPMENT-SPEC §13.1 for *"disabled with its reason"*, yet §13.1's *Disable, don't warn* row records this very supersession. *S7 waited for a ruling; it is given.* |
| **ADR 0107 d3 (2026-09-10)** | *"No greyed offers … Show only what is possible to insert."* Same ruling; full text in ADR 0032 [doc] | Same record, same answer (B1, 2026-12-27): a narrow later exception for an entitlement lock. `queries/offers.ts:1-7` quotes it in the domain's own header [src] |
| Owner, 2026-12-11 (roadmap §0 line 26, row L4; backlog 382) | Additional cabinet types are *"shown to everyone but usable only with credits or a subscription"*; roadmap L4: *"premium cabinet types shown locked"* [doc, relayed] | Later and specific, but recorded as roadmap and backlog prose, not as an ADR. **The narrow reading proposed for the ruling:** the 2026-09-10 ruling governs **fit** refusals (a category error in the owner's words); the 2026-12-11 ruling governs **entitlement** locks of rows the engine would place. A locked row therefore appears only where `offersFor` already offers it, and a misfit stays absent. **Ruled 2026-12-27 (owner, B1):** this reading holds, and the locked rows are ordered at the end of the list. The dated notes are on ADR 0032, ADR 0107 and DEVELOPMENT-SPEC §13.1 |
| ADR 0109 d3, d4, d6 | A preset is listed iff its instantiated design has no finding of either severity; the list and the application are one evaluation; availability is a catalogue predicate, and a recipe naming an unavailable body does not fit [doc] | A **mark** is a validation finding, and a lock is not one. Availability (d6) is the manufacturer switching a type off; a lock is the account's entitlement. **No conflict.** Q7's recommendation (show locked) stands. The lock is judged on the same adapted `offer.design` that Select writes (d4) |
| ADR 0049; ADR 0191 (DEVELOPMENT-SPEC §9 item 2a) | A disabled control carries the engine's reason; a refused move is `aria-disabled`, never the `disabled` attribute, with the reason in its accessible name [doc] | The locked row follows 2a's pattern (§3.e). Today's read-only and probe rows keep native `disabled`, so organization 2's markup is unchanged |
| ADR 0062 seam 1 | A page reads the price book once (`withActivePriceBook`); no client names a book [doc; `lib/server/with-active-price-book.tsx:10-26`, src] | The price display is decided in that same wrapper (§4.1). No second book read and no client-side book choice |
| ADR 0133 | The first server-rendered frame is the loaded design; no module store is written on the server (title, plus `hydrate-and-configure.tsx:19-23` [src]) | The lock list enters the store in the browser during render, as `hydrateSessionStoreInBrowser` does. It is never written on the server (§4.3) |
| ADR 0150; ADR 0154 | A contact request holds no price; the shop's notice prints the stored review (titles; `contact-form-model.ts:416` [src]) | The request wire is unchanged. The notice goes to the organization's shop, not the visitor (§3.a, out) |
| ADR 0147, amendment 2026-12-27; ADR 0155 d9, note 2026-12-27 | A consumer mint 429 `DAILY_ALLOWANCE_REACHED`; the client reads the day's limit for either code [doc, headings read] | W5 keeps W4's mapping and tells the two codes apart (§4.6). The coordinator is changing the default figure from 1 to 5; the copy carries no figure |
| ADR 0172 D8, D9 notes (W4) | A consumer mint stores its account; a save is judged by the signed-in saver's pass (W4 plan §10 Q-W4-3) [doc] | The page derives locks by the same rule (§3.b) |
| ADR 0187 §1 | Staff exemption covers rate limits only (W4 plan §2.2) [doc] | Staff are not touched (§3.d) |
| ADR 0095; ADR 0188 | Romanian is the source and Russian a drafted translation; the overlay merges over deployed keys only (title; `0188:157-161`, `:621` [doc]) | New keys land in `ro.json`, `ru.json`, `ro.d.json.ts` and the golden hashes in one commit (engineering-conventions, *Localised copy* 4–5) |
| ADR 0197 d3, d4, d6 | Organization 1 is consumer and **"initially empty"**; code finds an organization by host or kind, never by a numeric literal; one organization per account [doc, `0197:70-89`] | Branch on `kind`. **Organization 1 has no price book** (§3.a, finding F1) |
| ADR 0198 (Proposed) | A marketplace send keeps only an estimate for the consumer (title) | Not built. Hiding prices now does not prejudge it |
| ADR 0071, 0092 | Hardware tier ids include `premium` [doc; `messages/ro.json:627`, src] | The copy word "premium" can collide with the hardware tier's name (§10 N4) |
| ADR 0104 | The shipped mockups are the chrome specification; `mockups/platform/` drafts are not (`platform/README.md`) [doc] | No frame draws a lock. The look goes to the owner with a picture (§10 N7) |
| ADR 0118 | A mechanism with no subject is tested with an injected subject | Every lock test injects `wall-lift` through `cabinetTieringOf` (W4 plan §2.8) |

## 3. Settled questions

### 3.a Census: every place a price reaches a consumer visitor

**Method.** Start from the price book's readers, then from the money formatters. That means every caller of
`usePriceBookRoot`, `withActivePriceBook`, `readActivePriceBook`, and `describeStartingPrice`, `describeLineAmount`,
`describeAddedAmount`, `describeFlaggedTotalWarning` and `describeSignedDifference`. Then add every catalogue string
matching `MDL|lei|preț|{amount}` [src greps, `3150997c`].

**F1, a finding that changes the test design.**
- Every price-dashboard row is Lemnaria's: `0040_add_organization_to_price_dashboard.sql:5-9` assigns existing rows to
  `2`. No migration inserts a book for `1` [src].
- ADR 0197 d3 calls organization 1 *"initially empty"* [doc].
- So in organization 1 the root is `NO_PRICE_BOOK` today [inf; falsified by a published version for organization 1 on
  any database]. Three consequences follow:
  - The settings sheet shows `globalSettings.pricesUnavailable` in place of material and hardware options
    (`settings/global-settings-model.ts:189-192`, `:871-883`).
  - The review is `unavailable` with `PRICING_FAILED` (`review/review-model.ts:193-199`; `ro.json`
    `review.refusalReasons.PRICING_FAILED`).
  - Contact is unreachable from that review.
- **Therefore W5-3 must be proved in a consumer organization with an active book** (a fixture, e.g. `SAMPLE_PRICE_BOOK`).
  Otherwise it passes vacuously. A separate no-book case covers today's organization 1.
- Whether organization 1 should have a book is §10 N1. It does not block W5.

**F2.** Handing a consumer `NO_PRICE_BOOK` is not a way to hide prices. It would remove the tier choices, refuse the
review and drop contact's `bookVersion` (`contact/use-contact-submission.ts:180`, `:416-423`). Zeroing amounts is worse:
any missed surface would print *"0 MDL"*. **W5 hides at render time, by a display value decided on the server (§4.1).
The book still ships.**

| # | Surface | Where [src] | Consumer, W5 |
| --- | --- | --- | --- |
| 1 | Price bar (figure, the empty-kitchen prompt, the pending-replacement prompt) | `price/price-bar.tsx:29-96`; mounted `app/configurator/configure/configure-screen.tsx:367-379` | **Hidden**: the price row is not rendered (precedent: update mode already omits it, `:363`) |
| 2 | Breakdown popover (lines, total) | `price/price-breakdown.tsx`; `configure-screen.tsx:376` | **Hidden** with the row |
| 3 | Flagged-total sentence over the scene | `price/flagged-total-warning.tsx:22-26`; `configure-screen.tsx:352` | **Hidden.** `OverflowWarning` (not a price) stays |
| 4 | Panel header price and its flagged line (phone header, ADR 0199) | `panel/panel-model.ts:461-476`; `panel/use-panel-view.ts:51`, `:76`, `:94` | **Hidden**: `pricing` is not passed. The model already reads an absent one as "no price" (`panel-model.ts:389-391`) |
| 5 | Settings sheet: tier deltas, the figure, the deep-depth percentage, the "prices unavailable" line | `settings/global-settings-model.ts:633-637`, `:648-658`, `:882`, `:946`; `settings/global-settings.tsx:87-90` | **Hidden**: no delta, no figure, no percentage note. With no book, a neutral line replaces `pricesUnavailable` (new key, §3.e) |
| 6 | Price-notice banner: the prices sentence (`customerPriceNotice.body`) **and** the removed-accessories line | `price/use-price-notice.ts:437-441` returns `{ pricesChanged, accessoryNames }`; `price/price-notice-banner.tsx:35` draws the price sentence only when `pricesChanged`; `configure-screen.tsx:320` | **Only the price sentence is hidden.** The accessory line stays: it says a chosen item was withdrawn, not a price. A banner left with nothing to say is not drawn. `SentKitchenNote` (`:334`) and the `GET` behind both stay |
| 7 | Replacement sheet: tier rows' deltas; `replacementSheet.bodyOne` / `bodyMany` (*"… ca să vezi prețul actualizat"*, *"prețul apare când …"*); `priceAfterChoosing` / `priceAfterApplying` (the price bar's pending prompt); `changed*` (*"… Prețul a fost actualizat"*); `customerPriceNotice.alsoUpdated` merged into the confirmation | `price/replacement-sheet.tsx:118`; `price/replacement-sheet-model.ts:122`, `:147-175`, `:271`, `:277`, `:593`, `:659`, `:754-776` | **Deltas hidden.** `changed*` takes the existing `withoutPriceSentence` form (`:122`). `bodyOne` / `bodyMany` take two new price-free keys (§3.e). `alsoUpdated` is omitted. The pending prompt goes with the hidden price row. The sheet itself stays: it is about a withdrawn material, not a price |
| 8 | Review: figure, row amounts, whole-kitchen rows' amounts, rounding note | `review/review-model.ts:236-263`; `review/use-review.ts:19-34`; `review/review-groups.tsx:167-168`; `app/d/[id]/review/review-screen.tsx:175-178`, `:324-327` | **Hidden** in the model, which takes the display as a **required** input (no figure, no amounts, no rounding note). Rows, names, facts and the CTA stay. The shop's notice builds the same review (`lib/server/mail/lead-notification.ts:299-304`, `:379-396`) and passes `"shown"` explicitly, so the notice keeps its figure |
| 9 | Contact card figure | `contact/contact-design-card.tsx:22-24` | **Hidden** |
| 10 | Share view `/[locale]/s/[token]` (also the frozen sent-kitchen view) | `app/[locale]/s/[token]/page.tsx:71`; it mounts `ConfigureScreen` | **In, at no extra cost**: it goes through `withActivePriceBook` and `ConfigureScreen` |
| 11 | Account kitchen cards | `account/kitchens/kitchen-card.tsx:68-72`, `:88`; `app/[locale]/account/kitchens/page.tsx:44` | **In**: a consumer-visible figure; one file |
| 12 | The book in the RSC payload of every page wrapped by `withActivePriceBook` | `lib/server/with-active-price-book.tsx:22` passes the whole root as a client prop | **Not hidden in W5** (F2). Today organization 1 has no book to ship (F1). Recorded as §10 N3 |
| 13 | Contact submission's book version | `contact/use-contact-submission.ts:180` | Not drawn; unchanged |
| 14 | Prose that names price with no figure: `price.overflowingTotalWarning` (with #3), `priceBreakdown.disclaimer`/`.note`, `review.roundedUpNote`, `review.refusalReasons.PRICING_FAILED`, `globalSettings.depthWarning`, `.colourNote`, `contact.subheading`, `submissionResult.nextStepFinalPrice` (done page), `webglUnavailable.noFakePreview` | `messages/ro.json` | **Out of W5, except** where the sentence sits in a surface W5 hides (#3, #8 rounding). The rest is listed for §10 N2 |
| 15 | WhatsApp / share text, done page | `done/send-on-whatsapp.tsx`, `done/done-screen.tsx:228-245`: no figure (grep) | Nothing to hide |
| 16 | Metadata, analytics | `meta.title`/`.description` hold no price; no analytics module exists (grep) | Nothing to hide |
| 17 | Routes returning prices to a visitor | `GET /api/designs/[id]/price-notice` returns stamps and flags, no amount (`price-dashboard/price-dashboard-wire-contract.ts:543-582`). `/api/presets`, `/api/account/kitchens` and `/api/account/export` return no price field (grep) | Nothing to hide |
| 18 | The shop's notice mail (priced) | `lib/server/mail/lead-notification.ts:302`, `:373-389` | **Out**: addressed to the organization's shop, never to the visitor (`lib/server/mail/customer-mail.ts:14-18`) |
| 19 | Staff kitchen pages (estimates, 3D) | `app/[locale]/staff/kitchens/[id]/page.tsx:54`, `…/3d/page.tsx:55`; `staff/kitchen-estimates.tsx` | **Out**: staff, not visitors. [inf] The 3D view mounts the editor screen through `withActivePriceBook`, so in organization 1 it would inherit the hidden display. That is accepted (§10 N10) |
| 20 | Price dashboard | `price-dashboard/*` | **Out**: staff only |

### 3.b How the kind and the locks reach the page

**The pages are dynamic.**
- The editor, review and contact pages await `params` and run `loadOwnedDesign` (`app/[locale]/d/[id]/page.tsx:22-43`,
  `…/review/page.tsx:10-31`, `…/contact/page.tsx:17-45`).
- The room page calls `connection()` (`app/[locale]/configurator/room/page.tsx:32`).
- `generateStaticParams` in the layout only lists the locales.
- So nothing W5 adds is cached across requests [src]. **Falsifier:** `next build`'s route table showing any of these as
  static.

**The price display.** `withActivePriceBook` resolves the request's `Organization` (`resolveRequestOrganization`,
`lib/server/organization/request-organization.ts:25-27`, which carries `kind`). It then hands `display: "hidden"` for
`consumer` and `"shown"` for `manufacturer` to the provider, deciding exhaustively and throwing on anything else (parent
§12.2 R5). No read beyond the resolution is made.

**The lock list**, server-side only: `cabinetLocksOf({ organization, cookies, nowMs, tiering })` → `readonly string[]`
(insertable type ids), new file `lib/server/entitlement/page-cabinet-locks.ts`.

1. `kind === "manufacturer"`: `[]`. No session read, no pass read, no figure read.
2. `consumer`, and no insertable type is premium under `tiering.tierOf`: `[]`, with no session or pass read. This is
   launch day (Q5).
3. `consumer` with premium types:
   - read the session with **`readCurrentSession`**, which never writes and reads a failure as anonymous
     (`lib/server/account/current-session.ts:47-66`);
   - if the account holds `design.edit.own` (`isCapabilityHeld`), read its pass with `passExpiryOf`
     (`lib/server/entitlement/request-entitlements.ts:78-84`) inside a guard: a throw is logged and read as "no pass";
   - resolve **tier-only** entitlements: `resolveEntitlements({ organizationKind: "consumer", nowMs,
     premiumPassExpiresAtMs, freeNewKitchensPerDay: 0 })`;
   - **the figure is never read on this path.** It does not bear on tiers, and a misconfigured
     `CONSUMER_FREE_NEW_KITCHENS_PER_DAY` must not break opening a design. The `0` is a named constant with a one-line
     reason;
   - answer `tieredBuildIds().filter((id) => !canUseTier(entitlements, tiering.tierOf(id)))`.

The tiering is `cabinetTieringOf(design)` (`lib/server/entitlement/cabinet-tiering.ts:12-17`), the seam W4's tests
replace. The room page has no design yet, so it passes the mint's seeded fixture design. A tier does not depend on
depth (W2-1), so any design gives the same answer. **Falsifier:** a test that mocks only `cabinetTieringOf` and finds
either surface unlocked.

**Whose pass.** This is W4's save rule (W4 plan §2.7 step 4): the signed-in saver's, if a client.
- An anonymous visitor, staff, an operator and an unconfirmed account all get basic only.
- A design opened by its write token, in a signed-out browser, is judged exactly as the server will judge its save:
  free.

**Pass expiry in an open editor: not re-evaluated in W5.**
- The list is fixed when the page renders. The client reads no clock for locks.
- No pass can exist before M22 W5 writes one, and no type is premium at launch (Q5).
- The two ways a list can go stale:
  - a pass expiring while the editor is open;
  - a pass holder signing out, since the editor stays on screen (`account/session/account-control.tsx:76-80`).

  Both end in the server's 422, which §4.7 words.
- A pass holder signing **in** while the editor is open sees stale locks, which fails closed.
- Hand-over to M22 (§11).

**On a 422 `PREMIUM_CABINET_LOCKED` save:** §4.7.

### 3.c Every way a body is added or changed in the editor

| Path [src] | Can it change a resolved type? | W5 |
| --- | --- | --- |
| `store.insert` (insert into a void **and** swap; one path, DEVELOPMENT-SPEC §5.3) `store/configurator-store.ts:608-630` | **Yes**: the only one | Guarded |
| `setWidth`, *Extinde* (`extendSelected`), a chip, the stepper | No: a rebuild writes the catalogue equivalent's id, the same resolved type (parent §12.2 R2; `commands/rebuild-resized-bodies.ts:113-115`) | Covered by the generic guard |
| `setCabinetDepth`, `applyWholeKitchenSettings` | No: same rebuild (R2, `set-cabinet-depth.ts:177,196`) | Covered |
| `moveSelected` | No: bodies are translated, never rebuilt (DEVELOPMENT-SPEC §13.1, ADR 0191) | Covered |
| `remove` | Lowers a count; never adds | Not locked; R11's note precedes it (§4.4) |
| `setFinish`, `setHandle`, `clear*`, `setMaterialTier`, `setHardwareTier` | No body changes type | Covered |
| `hydrate`, `applyWriteAccess(stored)`, `overwriteConflict` | Replace the design with a **stored** one, or write the screen over a newer revision | Not judged: a stored premium body stays (Q8). An overwrite that adds premium is the server's 422 (§9) |
| Step 1 generation | No: the generator is basic-only (W2-5) | None |
| Step 1 preset copy | **Yes** | Guarded before the mint (§4.5) |
| Save as preset, staff working copy | Staff paths (W4 plan §2.1) | Not touched |

**The guard is generic, not a check inside `insert`.**
- Every command result reaches one funnel, `applyResult` (`store/configurator-store.ts:468-494`).
- There, when the store's lock list is non-empty, the result is compared with the design before it:
  `addedGatedPlacements({ stored: before, candidate: after }, clientTiering)`, where `clientTiering.tierOf(id)` is
  `premium` iff `id` is in the list.
- A premium or unresolved addition replaces the result with a refusal, `CABINET_TYPE_LOCKED` (a new domain rejection
  code, §4.3), naming the first added type. The design is unchanged.
- With an empty list the funnel does nothing new, so organization 2 and launch-day consumers pay nothing.
- So the client refuses even a programmatic `useConfiguratorStore.getState().insert("wall-lift")`.

**The client is stricter than the server, and only in one direction** [inf].
- The client judges each command against the one before it, so a locked type's count never rises above the count at
  load.
- The server judges against the stored revision.
- So anything the client allows, the server allows. The exceptions are a second tab, or an overwrite after a conflict,
  both of which end in the server's 422.
- **Falsifier:** a command sequence the client accepts and the server's `lockedAdditionsOf` refuses, in the S5
  property.
- **Consequence:** a premium body removed or swapped out cannot be put back in this session. That is R11a's message,
  shown before both actions (§4.4).

### 3.d How a preset's bodies are known, and staff

- Step 1 reads `GET /api/presets` once and adapts each candidate in the browser. The adapted `Design` is in every
  `ListedPresetOffer` (`room/preset-offers.ts:26-27`, `:48-80`; ADR 0109 d4). **The lock costs no new read.**
- The lock is judged on the **adapted** design, by resolved type (`placementTierOf`). Adaptation can drop a body, and a
  preset whose locked body was dropped is not locked [inf; falsified by a card locked over a design that holds no locked
  type].
- Select lives in the carousel (`room/preset-carousel-dialog.tsx:284-287`); the list has only *Previzualizează*
  (`room/preset-list.tsx:6-7`, `:257-270`). Both show the lock.
- **Staff surfaces are not affected.** The staff preset screens author and order presets. They do not copy them for a
  customer, and staff cannot mint in organization 1 (W4 plan §10 Q-W4-2).

### 3.e Wording, and the accessible pattern

**The pattern.**
- Today's offer rows use the native `disabled` attribute for read-only and for a probe still attaching, with the reason
  in the secondary line (`panel/editor-panel.tsx:698-726`; `panel/panel-model.ts:737-763`). That stays, so organization
  2's markup does not move.
- **A locked row uses the *Poziție* and carousel pattern** (DEVELOPMENT-SPEC §9 item 2a; `editor-panel.tsx:525-600`;
  `preset-carousel-dialog.tsx:114-116`, `:284-287`):
  - `aria-disabled="true"`, never `disabled`, so Tab reaches it;
  - a click or Enter does nothing (a guarded handler);
  - the reason is the visible secondary line, inside the button, so it is part of its accessible name;
  - a lock glyph, `aria-hidden`.
- **Precedence of reasons:**
  1. read-only, keeping native `disabled` and the editability reason;
  2. the probe still attaching, keeping native `disabled`;
  3. locked.
- **The current row** (`isCurrent`, badged ACTUAL) is never locked. Swapping a body for its own type adds nothing.
- **The count line counts locked rows**: they fit, and the line says what fits.
- **Order (owner, B1, 2026-12-27; the ordering is the coordinator's reading):** usable rows in `offersFor`'s order, then
  locked rows in `offersFor`'s order among themselves. The current row is never locked and keeps its place among the
  usable rows. With nothing locked (organization 2, launch day) the list is `offersFor`'s order unchanged.
- On the phone a row is 76–86 px and the whole strip is the target (§13.1), so touch needs nothing new.
- Locked preset: the card carries the lock glyph and a short line. Select in the carousel is `aria-disabled`, with the
  reason in the carousel's status area, as today's limit already is (`preset-carousel-dialog.tsx:328-345`).

**Strings.** Tone: informal *tu* / *ты*, quotes „…” / «…», no figure, no promise to buy. Romanian is proposed for owner
approval and Russian is drafted (ADR 0095).

| Key (proposed) | ro | ru |
| --- | --- | --- |
| `panel.offerLocked` | Dulap premium, indisponibil în contul tău | Премиум-шкаф, недоступен в твоём аккаунте |
| `rejection.CABINET_TYPE_LOCKED` (`{label}`) | „{label}” este un dulap premium și nu poate fi adăugat din contul tău. | «{label}» — премиум-шкаф, его нельзя добавить с твоего аккаунта. |
| `panel.lockedBodyNote` (R11a) | Dacă elimini sau înlocuiești acest dulap premium, nu îl vei mai putea adăuga la loc. | Если удалишь или заменишь этот премиум-шкаф, вернуть его уже не получится. |
| `panel.premiumLockedNotice` (422) | Modificările nu se mai salvează: un dulap premium adăugat nu este disponibil în contul tău. Reîncarcă pagina ca să revii la ultima versiune salvată. | Изменения больше не сохраняются: добавленный премиум-шкаф недоступен в твоём аккаунте. Обнови страницу, чтобы вернуться к последней сохранённой версии. |
| `presetChooser.lockedCard` | Conține dulapuri premium | Есть премиум-шкафы |
| `presetChooser.selectLocked` | Acest preset are dulapuri premium, indisponibile în contul tău, așa că nu îl poți alege. | В этом пресете есть премиум-шкафы, недоступные в твоём аккаунте, поэтому выбрать его нельзя. |
| `room.compose.allowanceReached` | Bucătăriile noi gratuite de azi s-au terminat. Poți crea altele după miezul nopții (UTC), iar camera ta rămâne aici. | Бесплатные новые кухни на сегодня закончились. Новые можно создать после полуночи по UTC, а твоя комната останется здесь. |
| `presetChooser.selectAllowanceReached` | Bucătăriile noi gratuite de azi s-au terminat. Poți crea altele după miezul nopții (UTC). | Бесплатные новые кухни на сегодня закончились. Новые можно создать после полуночи по UTC. |
| `room.compose.signInRequired` | Ca să creezi o bucătărie, intră în contul tău. | Чтобы создать кухню, войди в свой аккаунт. |
| `presetChooser.selectSignInRequired` | Ca să alegi un preset, intră în contul tău. | Чтобы выбрать пресет, войди в свой аккаунт. |
| `room.compose.signInLink` | Intră în cont | Войти |
| `room.compose.clientAccountRequired` | Bucătăriile se creează doar dintr-un cont de client cu adresa de e-mail confirmată. | Кухни можно создавать только с клиентского аккаунта с подтверждённым адресом почты. |
| `presetChooser.selectClientAccountRequired` | Presetele se aleg doar dintr-un cont de client cu adresa de e-mail confirmată. | Пресеты можно выбирать только с клиентского аккаунта с подтверждённым адресом почты. |
| `globalSettings.optionsUnavailable` (consumer, no book) | Opțiunile nu pot fi afișate acum | Сейчас варианты показать нельзя |
| `replacementSheet.bodyOneUnpriced` (`{items}`) | Producătorul nu mai oferă: {items}. Alege o opțiune dintre cele disponibile. | Производитель больше не предлагает: {items}. Выбери один из доступных вариантов. |
| `replacementSheet.bodyManyUnpriced` (`{items}`) | Producătorul nu mai oferă: {items}. Alege câte o opțiune pentru fiecare. | Производитель больше не предлагает: {items}. Выбери вариант для каждого. |

**Notes on the strings.**
- **"After midnight (UTC)" rather than "tomorrow".** The allowance's day is UTC (Q2), which falls at 02:00 or 03:00 in
  Chișinău, so "mâine" (tomorrow) is wrong for part of the night [inf]. §10 N5 offers the alternative: the local time,
  computed from `Retry-After`.
- **The 403 wording names no single cause.** The code covers an unconfirmed client **and** staff (W4 plan §2.2), so
  *"confirm your e-mail"* alone would be false for staff. It carries no link.
- **The 401 link goes to the login page** (`account/account-paths.ts:19-21`). `returnTo` accepts only
  `/{locale}/d/{id}` (`account/return-path.ts:1-8`, `:33-45`), and Step 1 has no design yet. So the sign-in lands at the
  start of the configurator, and the copy promises no return to the room (§10 N6).

### 3.f Captures

**What blocks a real-server capture.**
- A type can be premium only through `cabinetTieringOf`. A route test replaces it with `vi.mock`, but no running
  server can, and adding a flag is ruled out.
- Organization 1 is reachable only through a mapped host, behind the host gate.
- The capture may not touch the shared, preview or production databases.

**Recommended: a test-only Playwright capture spec on the e2e dev server**, under its own config,
`apps/web/playwright.w5-captures.config.ts`, beside `playwright.translations-overrides.config.ts`. The spec is
`apps/web/tests/e2e-captures/consumer-locks.capture.ts`. Neither file is under `src/`, so neither is bundled, and the
spec is not in the default e2e projects.
- The database is **`lemn_conf_m21_test` only**. On this branch the test-database guard allows nothing else
  (`packages/persistence/src/test-database-url.ts:21-28`; `tests/e2e/support/e2e-server-database-url.ts:19-30`)
  [src]. Running a dev server against it needs the coordinator's or owner's yes (§10 B2).
- The host is Lemnaria's, organization 2. The spec rewrites, with `page.route`, the response the lock list travels
  in:
  - the server-serialized `cabinetLocks` prop of `/ro/d/{id}` and `/ro/configurator/room`;
  - the `/api/presets` listing, served from a fixture recipe that holds `wall-lift`.
- **Nothing server-rendered depends on the locks.** The panel and the preset cards render only after a tap or the
  listing fetch. So the rewrite causes no hydration mismatch [inf; falsified by a hydration warning in the capture's
  console].
- **The spec fails unless each rewrite matched exactly once** (R5: a rewrite that matched nothing is a capture of the
  unlocked page).
- Viewport 390×844, set before load. Evidence is written outside the watched tree (`browser-and-visual-qa.md`, *A trap
  …*).

**Fallback, if B2 is refused:** a `tests/preview/`-style harness. `vitest.preview.config.ts` already collects
`*.preview.ts` outside every gate (`vitest.preview.config.ts:5-15`). It would render `EditorPanel` and the carousel
from fixture views to static HTML, with their CSS modules inlined, and screenshot that in Playwright's Chromium at
390×844. It shows the rows' own layout but none of the sheet around them.

**What a capture cannot prove.**
- That the server derives the list for a real consumer host, or derives `[]` for a manufacturer. Route and page tests
  prove that.
- That a forged client is refused. That is W4.
- The first server-rendered frame, the host resolution, the price display in a consumer organization (W5-3 is a DOM
  test), the scene's occlusion under the real sheet in the fallback, or any locale but the one captured.
- Keyboard and screen-reader behaviour. DOM tests assert those.

## 4. Design

### 4.1 Price display

- `price/price-book-provider.tsx` gains a second context, `PriceDisplay = "shown" | "hidden"`, and
  `usePriceDisplay()`.
- **The context's default is `"shown"`, and that is not a leak.** With no provider there is also no book
  (`price-book-provider.tsx:7-9`), so no figure can render. This keeps every existing organization-2 test that mounts a
  provider without the new prop unchanged (for example `tests/price/price-wiring.adversarial.test.ts`).
- `withActivePriceBook` always passes the value explicitly, from the kind (§3.b). A source census holds it as the only
  production mount of `PriceBookProvider`.
- **Each surface reads the display in its model** ("no product logic in components"; models publish descriptors). The
  view renders what the model publishes:
  - the price bar, the breakdown and the flagged-total sentence are not mounted;
  - `describePanel` gets no `pricing`;
  - the settings model omits deltas, the figure and the percentage;
  - the notice banner drops its price sentence and keeps the accessory line;
  - the review model takes the display as a required input and omits the figure, the amounts and the rounding note.
    `useReview` passes the context's value; the shop's notice passes `"shown"`;
  - the contact card renders no figure;
  - the replacement-sheet model takes the price-free sentences;
  - the kitchen card shows no price line.
- **Review and submission eligibility stay on `usePricedDesign`, untouched.** Hiding is display-only.
- **An organization without a kind.** The wrapper throws on a kind outside the union. Any test mock of
  `resolveRequestOrganization` that answers without `kind` and renders through the wrapper gains `kind` as a declared
  fixture edit. `tests/support/vitest.setup.ts:100-110` spreads the real module and is unaffected. The throw is not
  weakened.

### 4.2 Server lock list

- New file `lib/server/entitlement/page-cabinet-locks.ts` (§3.b).
- The pages that call it:
  - `app/[locale]/d/[id]/page.tsx`, with the loaded design's tiering;
  - `app/[locale]/configurator/room/page.tsx`, with the seeded fixture's tiering.
- Review, contact, share and staff pages do not call it. They edit nothing, and the store keeps the editor's list
  (§4.3).

### 4.3 Client lock state and guard

- The store gains `lockedCabinetTypes: readonly string[]` (default `[]`) and `applyCabinetLocks(list)`.
- **`hydrate` does not reset it.** The review and contact pages hydrate the same session store
  (`app/d/[id]/hydrate-stored-design.tsx:39`), and a client navigation back to the editor skips the editor's hydrate
  when the session already holds the design (`hydrate-and-configure.tsx:40-43`). A list carried in
  `LoadedDesignState` would go stale there.
- `HydrateAndConfigure` takes `cabinetLocks` from the page and writes it **in the browser during render**, every
  render, beside `hydrateSessionStoreInBrowser` (ADR 0133). Writing an equal list is a no-op.
- The server renders nothing from it.
- The guard (§3.c) lives in a new pure module, `store/cabinet-lock-guard.ts`, called from `applyResult`.
- The shared judge, `lockedTypeAddedBy({ before, after }, lockedTypes, catalog)`, lives in new
  `entitlement/cabinet-locks.ts` under `src/`, client-safe. The presets reuse it. It wraps the domain's
  `addedGatedPlacements` and builds the tiering from the list; it never calls `cabinetTierOf`.
- **The empty-list short-circuit is inside the judge**, not only in the guard. With an empty list it answers "nothing
  added" without calling `addedGatedPlacements`. Otherwise an unresolved body could lock a preset card in organization
  2.
- The domain gains one rejection code, `CABINET_TYPE_LOCKED` with `{ label }`
  (`packages/configurator-domain/src/commands/rejection.ts`), rendered in `i18n/content.ts`'s rejection switch.

### 4.4 Offers

- `describeReplaceSection` maps each `CatalogOffer` to a row as today. In `describeOfferRow`
  (`panel/panel-model.ts:737-763`), a row whose `buildId` is in the list and is not `isCurrent` becomes
  `{ isLocked: true }`, with the secondary line `panel.offerLocked`. Precedence as in §3.e.
- **Order (B1, 2026-12-27):** the model then places the locked rows after the usable ones, each group in `offersFor`'s
  order (§3.e). It is a stable partition of the offered rows; it adds and removes none.
- `use-panel-view.ts` passes the store's list.
- `editor-panel.tsx` renders a locked row as `aria-disabled` with a guarded `onClick`, plus the glyph.
- The **R11a note** (`panel.lockedBodyNote`) shows when the selected body's resolved type is in the list. It sits
  above *Înlocuiește* and is the same for remove and swap.

### 4.5 Presets

- `room/page.tsx` passes `cabinetLocks` to `RoomScreen`, which passes it to the preset list and the carousel.
- A card is locked iff `lockedTypeAddedBy({ before: emptyOf(design), after: offer.design }, …)` names a type.
- `usePresetCopy.select` (`room/use-generation.ts:355-378`) refuses a locked selection **before** `attemptFor` and
  `attempt.run()`. Nothing is minted, and the status shows `presetChooser.selectLocked`.

### 4.6 Mint refusals

`persistence/design-request-errors.ts` gains three classes:
- `DailyAllowanceReachedError extends MintLimitReachedError`, so every existing `instanceof` still answers "limited";
- `SignInRequiredError` and `ClientAccountRequiredError`, both `extends WriteNotRetryableError`.

`fetch-configuration-repository.ts` reads a refused mint's body **once** and compares the code exactly:
- 429 with `DAILY_ALLOWANCE_REACHED` or `MINT_LIMIT_REACHED`;
- 401 with `SIGN_IN_REQUIRED`;
- 403 with `VERIFIED_CLIENT_ACCOUNT_REQUIRED`.

Any other body is today's failure. A cross-site 403 from the guard is not this code (`saveFailureFor`'s comment,
`:156-160`).

`HandoffStatus` and `PresetCopyStatus` (`use-generation.ts:55`, `:266`) gain `allowance-spent`, `sign-in-required` and
`client-account-required`. `generation-steps.tsx` and the carousel's `statusOf` word them (§3.e), offer no retry, and
add the login link for `sign-in-required`.

### 4.7 A 422 on save

- `PremiumCabinetLockedError extends WriteNotRetryableError`, mapped from 422 with the code read once.
- `save-coalescer.ts` adds a terminal status, `premium-locked`, beside `stopped`
  (`persistence/save-coalescer.ts:14-33`, `:49-53` `RefusedStatus`, `:552-558`).
- **Every consumer of `SaveStatus` was swept** (`rtk proxy grep` of `"stopped"`, `"unauthorized"`, `SaveStatus` over
  `src/`):
  - `panel/panel-model.ts:494`: `describeNotice` shows `panel.premiumLockedNotice`;
  - `review/use-save-wait.ts:51-67`: an exhaustive `switch`, so the compiler forces a case. It answers the same notice
    and reports it as failed;
  - `app/configurator/configure/use-save-as-preset.ts:51-52`: treats `premium-locked` as it treats `stopped`;
  - `store/editability.ts:44` and `account/session/use-session-expiry.ts:80` test `unauthorized` only. They are
    unchanged, because a premium refusal neither makes the design read-only nor ends a session.
  
  A new member is chosen over a cause carried beside `stopped`: the exhaustive switch catches a missed consumer at
  compile time, and a side field would not.
- **Removing the body does not resume saving in W5.** The latch is per identity by design (`save-coalescer.ts:50-53`).
  Until M22 the only ways to reach it are a forged or stale client, a second tab, or an overwrite. The recovery is a
  reload, and the wording says so. Revisit in M22 (§11).

## 5. Slices

- **One implementer, one tree, in order.** Freeze the tree between slices (R1). Never use `git stash`,
  `git checkout -- .`, `git reset --hard` or `git clean` (R2).
- Paired tests sit under `tests/` and do not count toward the limit.
- Every slice that adds a string also edits `messages/ro.json`, `messages/ru.json`, `messages/ro.d.json.ts` and
  `tests/i18n/golden-output-hashes.ts` with the counts in `golden-output.test.ts`. That excess is declared here,
  once.
- **S5 is the riskiest slice.** A mini-review follows it before QA.
- **S7 and the locked-offer half of S11 waited for B1, which is answered (2026-12-27).** S11 also waits for B2. S4 to S6
  are committed (`b26460bf`), and S1 to S3 before them.
- **Declared fixture edits:**
  - S5 adds the new rejection code's fixture to `tests/i18n/golden-output-fixtures.ts`, which lists every code
    (`:957-988`, `:1388`);
  - S1 adds `kind` to any `resolveRequestOrganization` mock that lacks it and renders through the wrapper (§4.1).

**Built, 2026-12-27** [git: `logs/HEAD`]. The slice table below is the plan as written and is not edited.

| Slice | Commit |
| --- | --- |
| S1 | `51225d86` |
| S2, S3 | `29baf991` |
| S4, S5, S6 | `b26460bf` |
| S7, S8 | `4ce9ae7e` (after B1, `4eb933fb`) |
| S9, S10 | `59509d2c` |
| S11 captures | `84169a43` |
| Review fixes (all slices) | `92831032` |

| Slice | Items (max 5) | Production files | Paired tests (new unless marked) | Reading |
| --- | --- | --- | --- | --- |
| **S1 Price display: decision and editor chrome** | (1) display from kind in `withActivePriceBook`, throwing on an unknown kind; (2) `PriceDisplay` context and hook, default `"shown"`; (3) price row, breakdown and flagged total not rendered when hidden; (4) panel header price absent; (5) kitchen card price line absent | `lib/server/with-active-price-book.tsx`; `price/price-book-provider.tsx`; `app/configurator/configure/configure-screen.tsx`; `panel/use-panel-view.ts`; `account/kitchens/kitchen-card.tsx` | `tests/lib/server/with-active-price-book.display.test.tsx`; `tests/price/price-display-context.test.tsx`; `tests/app/configurator/configure/consumer-price-chrome.dom.test.tsx`; `tests/panel/consumer-panel-price.test.ts`; `tests/account/kitchens/consumer-kitchen-card.test.tsx` | This plan §1, §3.a, §3.b (display), §4.1; parent §6.6; ADR 0062 seam 1; ADR 0199 d2–d4; ADR 0197 d3, d6; DEVELOPMENT-SPEC §9 item 7 and its 2026-12-12 note; `with-active-price-book.tsx`; `price/{price-book-provider,price-book-root,use-priced-design,price-bar,flagged-total-warning}.ts(x)`; `configure-screen.tsx:100-140,300-400`; `panel/panel-model.ts:385-476`; `lib/server/organization/request-organization.ts`; `tests/support/vitest.setup.ts:95-112`; `tests/price/price-wiring.adversarial.test.ts` (must stay green unchanged) |
| **S2 Price display: settings, replacement sheet, notice banner** | (1) settings: no delta, figure or percentage; `optionsUnavailable` with no book; (2) sheet: no deltas, the unpriced `body*` keys, `withoutPriceSentence`, no `alsoUpdated`; (3) banner: price sentence dropped, accessory line kept; (4) the strings | `settings/global-settings-model.ts`; `settings/global-settings.tsx`; `price/replacement-sheet-model.ts`; `price/replacement-sheet.tsx`; `price/price-notice-banner.tsx` | `tests/settings/consumer-global-settings.test.ts`; `tests/price/consumer-replacement-sheet.test.ts`; `tests/price/consumer-price-notice-banner.dom.test.tsx` | §3.a rows 5–7, 14, F1, F2; §3.e last three rows; §4.1; `settings/global-settings-model.ts:180-260,600-660,860-950`; `price/replacement-sheet-model.ts:100-180,265-280,585-665,750-780`; `price/{use-price-notice,price-notice-banner}.ts(x)`; engineering-conventions *Localised copy* 1–7 |
| **S3 Price display: review, contact, the shop's notice** | (1) `describeReview` takes the display as a required input: no figure, no amounts, no rounding note; (2) `useReview` passes the context's value; (3) the review screen and its groups render what the model publishes; (4) contact card without figure; (5) the shop's notice passes `"shown"` | `review/review-model.ts`; `review/use-review.ts`; `review/review-groups.tsx`; `app/d/[id]/review/review-screen.tsx`; `contact/contact-design-card.tsx`; `lib/server/mail/lead-notification.ts` (one argument; declared as the sixth) | `tests/review/consumer-review-model.test.ts`; `tests/app/d/review/consumer-review-screen.dom.test.tsx`; `tests/contact/consumer-contact-card.test.tsx`; `tests/lib/server/mail/lead-notice-keeps-figure.test.ts` | §3.a rows 8–9, F1; §4.1; ADR 0148 (title); ADR 0150; ADR 0154 (title: the notice prints the stored review); `review/{review-model,use-review,review-groups}.ts(x)`; `app/d/[id]/review/review-screen.tsx:160-330`; `contact/{contact-design-card,contact-screen}.tsx`; `lib/server/mail/lead-notification.ts:290-400` |
| **S4 Server lock list and client state** | (1) `cabinetLocksOf` (§3.b, all three arms, failures read as locked, no figure read); (2) the editor page passes it; (3) `HydrateAndConfigure` writes it to the store in the browser; (4) store field and `applyCabinetLocks`, not reset by `hydrate`; (5) the room page passes it to `RoomScreen` (prop only) | `lib/server/entitlement/page-cabinet-locks.ts`; `app/[locale]/d/[id]/page.tsx`; `app/d/[id]/hydrate-and-configure.tsx`; `store/configurator-store.ts`; `app/[locale]/configurator/room/page.tsx` (+ the `RoomScreen` prop type in `room/room-screen.tsx`, declared as the sixth) | `tests/lib/server/entitlement/page-cabinet-locks.test.ts`; `tests/app/d/consumer-editor-locks.page.test.tsx`; `tests/store/cabinet-locks-state.test.ts`; `tests/app/configurator/room/consumer-room-locks.page.test.tsx` | §3.b, §4.2, §4.3; W4 plan §2.2, §2.7 step 4, §2.8, §2.10 (the throwing getters); ADR 0133; ADR 0172 D9 note; ADR 0197 d3, d6; `lib/server/entitlement/{cabinet-tiering,request-entitlements,premium-pass-store-instance}.ts`; `lib/server/account/{current-session,require-capability}.ts`; `packages/configurator-domain/src/entitlement/*`; `app/d/[id]/{hydrate-and-configure,hydrate-stored-design}.tsx`; `store/configurator-snapshot.tsx`; `store/configurator-store.ts:240-300,450-500,780-800`; `tests/support/vitest.setup.ts` |
| **S5 The guard** | (1) `lockedTypeAddedBy`, the shared judge, short-circuiting an empty list; (2) the guard in `applyResult`; (3) `CABINET_TYPE_LOCKED` in the domain; (4) its rendering and golden fixture; (5) the step-wise property | `entitlement/cabinet-locks.ts`; `store/cabinet-lock-guard.ts`; `store/configurator-store.ts` (the `applyResult` call); `packages/configurator-domain/src/commands/rejection.ts`; `i18n/content.ts` | `tests/entitlement/cabinet-locks.test.ts`; `tests/store/cabinet-lock-guard.test.ts`; `tests/store/cabinet-lock-guard.property.test.ts` (fast-check); `tests/i18n/golden-output-fixtures.ts` (declared: one fixture) | §3.c, §4.3; parent §6.3 (with corrections), §12.2 R2–R4, R11; `packages/configurator-domain/src/entitlement/{added-gated-placements,placement-tier}.ts`; `commands/rejection.ts:1-160,285`; `store/configurator-store.ts:455-640`; `store/apply-command-result.ts`; `i18n/content.ts:400-440`; `tests/i18n/golden-output-fixtures.ts:950-990,1380-1395`; DEVELOPMENT-SPEC §5.2, §5.3 |
| **S6 The R11a note** | (1) the note when the selected body's resolved type is locked; (2) its place above *Înlociește*, for remove and swap alike; (3) `use-panel-view` passes the store's list; (4) the string | `panel/panel-model.ts`; `panel/editor-panel.tsx`; `panel/use-panel-view.ts` | `tests/panel/locked-body-note.test.ts`; `tests/panel/locked-body-note.dom.test.tsx` | §3.c (last paragraph), §4.4 (last bullet); parent §12.2 R11a and the W5 note; DEVELOPMENT-SPEC §9 items 1–3; `panel/panel-model.ts:400-476,680-700`; `panel/use-panel-view.ts`; `store/configurator-store.ts` (S4's field) |
| **S7 Locked offers** *(B1 answered 2026-12-27)* | (1) locked row in `describeOfferRow`, precedence, `isCurrent` never locked, count unchanged, locked rows ordered after the usable ones (each group in `offersFor`'s order); (2) `aria-disabled` row with a guarded handler and the glyph; (3) the glyph's style; (4) the string | `panel/panel-model.ts`; `panel/editor-panel.tsx`; `panel/editor-panel.module.css` | `tests/panel/locked-offers.test.ts`; `tests/panel/locked-offers.property.test.ts`; `tests/panel/locked-offer-row.dom.test.tsx` | §2 rows 1–3, §3.e, §4.4; DEVELOPMENT-SPEC §9 (items 2a and 3, *Rules that must survive*), §10.1, §13.1 *Disable, don't warn*; ADR 0032 *Superseded*; ADR 0107 d3; ADR 0049; ADR 0191; B1's dated note; `packages/configurator-domain/src/queries/offers.ts:1-122`; `panel/panel-model.ts:48-120,680-770`; `panel/editor-panel.tsx:440-730` |
| **S8 Locked presets** | (1) card lock and line; (2) carousel Select `aria-disabled` with its reason; (3) `usePresetCopy.select` refuses before the mint; (4) `RoomScreen` threads the list; (5) the strings | `room/room-screen.tsx`; `room/preset-list.tsx`; `room/preset-carousel-dialog.tsx`; `room/use-generation.ts` | `tests/room/locked-preset-card.dom.test.tsx`; `tests/room/locked-preset-carousel.dom.test.tsx`; `tests/room/preset-copy-refuses-locked.test.ts` | §3.d, §3.e, §4.5; parent §6.4, Q7; ADR 0109 d3, d4, d6; ADR 0112 (title); ADR 0186 (title: hiding is the administrator's, and a lock is not hiding); `room/{preset-offers,preset-list,preset-carousel-dialog,use-generation,use-presets}.ts(x)`; `use-generation.ts:1-13,260-380`; `entitlement/cabinet-locks.ts` (S5) |
| **S9 Mint refusals, and the 422's error** | (1) four error classes (`DailyAllowanceReachedError`, `SignInRequiredError`, `ClientAccountRequiredError`, `PremiumCabinetLockedError`); (2) each body read once, with exact codes on the mint's 429, 401 and 403 and the save's 422; (3) the new hand-off and copy statuses; (4) wording and the login link in the compose band; (5) wording in the carousel | `persistence/design-request-errors.ts`; `persistence/fetch-configuration-repository.ts`; `room/use-generation.ts`; `room/generation-steps.tsx`; `room/preset-carousel-dialog.tsx` | `tests/persistence/consumer-mint-refusals.test.ts`; `tests/persistence/premium-locked-save-error.test.ts`; `tests/persistence/qa-8f-mint-limit-code.adversarial.test.ts` (extended: near misses of the four codes); `tests/room/consumer-handoff-statuses.dom.test.tsx`; `tests/room/consumer-preset-copy-statuses.dom.test.tsx` | §3.e, §4.6, §4.7 (first bullet); W4 plan §2.9 (the refusal table); ADR 0147 amendment 2026-12-27; ADR 0155 d9 note 2026-12-27; `persistence/design-request-errors.ts`; `fetch-configuration-repository.ts:100-260`; `lib/server/entitlement/entitlement-responses.ts`; `room/use-generation.ts:40-260,355-380`; `room/generation-steps.tsx:140-320`; `account/{return-path,account-paths}.ts` |
| **S10 The 422's status** | (1) coalescer status `premium-locked`, terminal per identity; (2) the panel notice; (3) the review's unsaved-edit sentence; (4) save-as-preset treats it as `stopped` | `persistence/save-coalescer.ts`; `panel/panel-model.ts`; `review/use-save-wait.ts`; `app/configurator/configure/use-save-as-preset.ts` | `tests/persistence/save-coalescer.premium-locked.test.ts`; `tests/panel/premium-locked-notice.test.ts`; `tests/review/use-save-wait.premium-locked.test.ts` | §4.7; W4 plan §2.7, §2.9; parent W5 note (2026-12-25); `persistence/save-coalescer.ts:1-60,480-610`; `panel/panel-model.ts:476-530`; `review/use-save-wait.ts`; `use-save-as-preset.ts:40-60`; `store/editability.ts`; `account/session/use-session-expiry.ts:70-85`; ADR 0158 (title) |
| **S11 Captures** (test-only) | (1) the capture config; (2) the capture spec with exactly-once rewrites; (3) the locked preset at 390×844 (after B2); (4) the locked offer at 390×844 (after B1 and B2) | none | `apps/web/playwright.w5-captures.config.ts`; `apps/web/tests/e2e-captures/consumer-locks.capture.ts` | §3.f; `browser-and-visual-qa.md`; milestones README *Mobile gate*; `playwright.config.ts`; `playwright.translations-overrides.config.ts`; `tests/e2e/support/{e2e-server-database-url,creation-flow,panel}.ts` |

## 6. Acceptance criteria (refining parent W5-1…W5-4)

Every lock case injects `wall-lift` as premium by `vi.mock` of `lib/server/entitlement/cabinet-tiering.ts` (W4 plan
§2.8). The client is handed the server's list; no client test mocks the tier map. A sabotage is run on a green suite,
in both directions (R6).

- **W5-1 (locked offers, organization 1, free account).** B1 is answered (2026-12-27), so the row cases no longer
  wait.
  - The rows offered are exactly `offersFor`'s set: usable rows first in `offersFor`'s order, then locked rows in
    `offersFor`'s order (owner, B1). `wall-lift`'s row, where offered, has
    `aria-disabled="true"`, no `disabled` attribute, the secondary line `panel.offerLocked`, and the lock glyph.
  - Click, Enter, Space and a touch tap leave the design, the selection and the save queue unchanged.
  - `store.insert("wall-lift")` called directly is refused with `CABINET_TYPE_LOCKED`, and the design is unchanged.
  - A design that already holds `wall-lift` opens, renders and saves. Its row is ACTUAL and not locked. Moving or
    resizing it is accepted. Removing it or swapping it out is accepted, after the R11a note was on screen. Inserting
    `wall-lift` afterwards is refused.
  - **Property (fast-check):**
    - over random openings of random approved rooms, `rows.map(r => r.buildId)` with the list is the same set as
      without it, with the usable rows first in `offersFor`'s order and then the locked rows in `offersFor`'s order
      (replaces "equals the same without it", 2026-12-27). Floor: at least one opening per shape where `wall-lift` is offered;
    - over random sequences of store actions (insert of any insertable id, remove, width, move, extend, depth), **no
      locked type's resolved count rises at any step**. "Never above the count at load" is too weak: it passes for
      remove, then re-insert, which the server refuses after a save in between;
    - equivalently, `lockedAdditionsOf(addedGatedPlacements({ stored: earlier, candidate: later }, serverTiering),
      free)` is empty for **every** pair of an earlier and a later state in the sequence.
  - **Sabotage, behaviour removed:** drop the `applyResult` guard, and the direct-insert and property cases go red.
    Map locked rows through `isDisabled` (native `disabled`), and the keyboard-reach case goes red.
  - **Sabotage, correlate moved:** inject `tall-fridge-housing` instead of `wall-lift`; every case stays green with the
    type renamed.
  - **Organization 2:** with `wall-lift` injected, the rows, their attributes and their text are identical to a run
    without injection, and no session or pass getter is called. That proof is non-vacuous only with the injection.
    Sabotage: drop the kind branch in `cabinetLocksOf`, and this case goes red.
- **W5-2 (locked presets).**
  - A listed offer whose **adapted** design holds `wall-lift` shows the lock and `presetChooser.lockedCard` on its
    card. Select is `aria-disabled` with `presetChooser.selectLocked`.
  - Activating Select makes **no request to `POST /api/designs`** (a spied fetch).
  - An offer whose adaptation dropped the `wall-lift` body is not locked.
  - Organization 2: cards unchanged, and no getter called.
  - Sabotage: remove the guard in `usePresetCopy.select`, keeping the disabled button, and a programmatic `select`
    mints (red). Correlate moved: place `wall-lift` on the other wall of the recipe, and it stays green.
- **W5-3 (no price, organization 1, with an active book).**
  - Every price-bearing state of the editor, review and contact pages renders no element matching the price testids
    (`price-row`, `price-bar`, `price-bar-total`, the breakdown, `data-section="figure"`, `review-row-amount`). The
    states are: empty kitchen, priced, flagged total, replacement pending, price notice changed, settings open, panel
    open on the phone shell.
  - The notice banner, with prices changed **and** an accessory withdrawn, shows the accessory line and not
    `customerPriceNotice.body`. With prices changed alone it is not drawn.
  - No text node contains the rendered suffix of `price.amountWithCurrency`, read by key from both catalogues.
  - No text node contains a `tierDelta` or a `depthNotePriced` sentence.
  - Organization 2: every one renders as today.
  - The same DOM sweep with no book in organization 1 shows `optionsUnavailable`, never `pricesUnavailable`.
  - Share view and kitchen cards: the same sweep.
  - The shop's notice composed from a consumer organization's snapshot still carries `leadNotice.figure`. It is
    built with `"shown"`, whatever the organization's display.
  - Sabotage: make the wrapper answer `"shown"` for every kind, and the sweep goes red. Make `useReview` pass
    `"shown"`, and the review case goes red while the notice case stays green. Correlate moved: run the consumer case
    with no book, and the figure sweep stays green.
- **W5-4 (mobile evidence).** Captures at 390×844 of the locked offer row in the phone sheet and of the locked preset
  in the carousel, inspected, with what they show stated and §3.f's limits quoted. Each rewrite matched exactly once.
  Tests alone do not close this criterion.
- **W5-5 (refusal wording).**
  - A mint answered 429 `DAILY_ALLOWANCE_REACHED` shows `room.compose.allowanceReached`, or
    `presetChooser.selectAllowanceReached` in the carousel. `MINT_LIMIT_REACHED` still shows `limitReached` and
    `selectLimitReached`.
  - 401 `SIGN_IN_REQUIRED` shows the sign-in sentence and a link to `/{locale}/account/login`.
  - 403 `VERIFIED_CLIENT_ACCOUNT_REQUIRED` shows the client-account sentence.
  - None offers a retry, and none contains a digit.
  - A 401, 403 or 429 whose body carries another code, or no code, is today's failure. The near-miss cases
    (`qa-8f-mint-limit-code` style) cover each code.
  - The body is read once: a `Response` whose second `json()` throws still classifies.
  - Sabotage: map 403 by status alone, and the cross-site 403 case goes red.
- **W5-6 (the 422).**
  - A save answered 422 `PREMIUM_CABINET_LOCKED` sets `premium-locked`, shows `panel.premiumLockedNotice` in the
    editor and the same sentence on the review's unsaved-edit line, and sends no further save for that design until
    reload. Save as preset is not offered, as for `stopped`.
  - The design stays editable (`store/editability.ts` is unchanged), and no session-expired sheet opens.
  - A 422 with another code, or none, stays `stopped`.
  - Sabotage: drop the `premium-locked` case from `use-save-wait.ts`, and the typecheck fails.
- **W5-7 (server decides; no client say).**
  - The display and the list depend only on the host's organization, the session cookie and the server's clock.
  - **Property:** extra headers, cookies, query strings and the fixed dictionary of W4 plan §2.10 (`x-organization-kind`,
    `unlockedTiers`, `premiumPassExpiresAt`, `accountId`, …) change neither.
  - A session or pass store that throws, or a misconfigured `CONSUMER_FREE_NEW_KITCHENS_PER_DAY`, still opens the
    page, with every premium type locked.
- **W5-8 (censuses).**
  - `PriceBookProvider` is mounted only by `withActivePriceBook`.
  - No module under `src/` outside `lib/server/` imports `cabinetTierOf` or `tieredBuildIds`.
  - `cabinetLocksOf` is called by exactly the two pages of §4.2.
  - No customer string outside the catalogues.
  - The existing censuses of W4 plan §2.11 stay green.
  - Every suite listed there under *Must pass unchanged*, plus `tests/price`, `tests/panel`, `tests/room`,
    `tests/settings`, `tests/review`, `tests/contact` and `tests/store`, passes with no edit except the declared
    golden hashes and the fixture edits declared in §5.

## 7. Reading lines for QA and reviewers

- **Tier.** Light + visual, as the parent sets it. **Recommended addition: a logic reviewer for S5 and S10.** S5 is the
  only client rule that must agree with the server's algebra, and S10 changes the save coalescer. WORKFLOW's Full-tier
  triggers name persistence and auth.
- **No security reviewer.** The census and the data flow add no endpoint, no credential path and no client input. The
  RSC payload is unchanged (§3.a #12), and `returnTo` is not widened. Add one if B1's answer or N3 changes the payload,
  or if N6 widens `returnTo`.
- **QA.** This plan §1, §3, §6; parent §2 *Must not happen*, §6.3, §6.4, §12.2 R11;
  `best-practices/engineering-conventions.md`, *Localised copy* 4–7, *Coverage an adversarial pass owes* and *Three
  guards that look thorough and cannot fail*; W4 plan §2.8, §2.10; `tests/support/vitest.setup.ts`;
  `tests/persistence/qa-8f-mint-limit-code.adversarial.test.ts`; the slices' diffs and paired tests. QA writes W5-1's
  command-sequence property and W5-3's state sweep itself.
- **Combined reviewer.** Parent §6.3–§6.6; this plan §2, §3.c, §3.e, §4; DEVELOPMENT-SPEC §9 (items 2a, 3 and *Rules
  that must survive*), §13.1; ADR 0032 *Superseded*, 0107 d3 and B1's note; ADR 0109 d3, d4; ADR 0062 seam 1;
  ADR 0133; the diff. Ask:
  - whether any locked row appears where `offersFor` offers none;
  - whether any surface still prints a figure in organization 1;
  - whether organization 2's markup moved;
  - whether a page render can fail on a store read.
- **Logic reviewer (S5, S10, if added).** §3.c, §4.3, §4.7; parent §12.2 R2–R4; W4 plan §2.7;
  `packages/configurator-domain/src/entitlement/*`; `store/configurator-store.ts:455-640`;
  `persistence/save-coalescer.ts`; the diff. Ask whether the client can accept what the server refuses, outside §3.c's
  two named cases.
- **Visual reviewer.** `best-practices/browser-and-visual-qa.md`; milestones README *Mobile gate*; DEVELOPMENT-SPEC §10
  and §10.1; this plan §3.e, §3.f; the S11 captures. Check:
  - the row's 76–86 px and the glyph's contrast;
  - the reason line clamped or wrapped without overflow at 390 px;
  - the carousel's status area not occluded;
  - console free of hydration warnings.

## 8. Verification

QA, then the coordinator, run these with `rtk proxy`, each with its output quoted:

```sh
pnpm --filter @lemnaria/configurator-domain run build
pnpm --filter @lemnaria/persistence run build
pnpm --filter @lemnaria/web exec vitest run --config vitest.config.ts tests/price tests/panel tests/room tests/settings \
  tests/review tests/contact tests/store tests/account tests/app tests/lib/server/entitlement tests/persistence \
  tests/i18n tests/entitlement
pnpm --filter @lemnaria/configurator-domain exec vitest run --config vitest.config.ts tests/commands tests/entitlement
pnpm --filter @lemnaria/web run typecheck && pnpm --filter @lemnaria/web run lint
pnpm --filter @lemnaria/configurator-domain run typecheck
pnpm format:check
# S11 only, after B2: pnpm --filter @lemnaria/web exec playwright test --config playwright.w5-captures.config.ts
```

- The sabotage pairs of §6 are run on a green suite.
- No live database run is owed: W5 adds no statement.
- `pnpm ci:local`, e2e and the test audit wait for the milestone's close.

## 9. Risks

- **(Answered 2026-12-27: B1 ruled for showing locked offers, so this risk is spent.)** *Was:* B1 rules against showing locked offers. S7 then becomes "remove locked rows" with the reason elsewhere, or the
  parent's W5-1 changes. Every other slice stands.
- **Organization 1 has no book (F1),** so the price slices hide what organization 1 cannot show today. The settings sheet
  offers no materials there, and the review refuses. This is a launch blocker for L4, not for W5 (N1).
- **The book still ships in the payload** (§3.a #12). Accepted (N3).
- **Stale locks after a pass expires, or after a pass holder signs out with the editor open.** The result is a 422 and
  a reload. Unreachable before M22.
- **The client is stricter than the server** (§3.c). A removed premium body cannot be re-added in-session, even before
  a save. The R11a note says so first.
- **The flight-payload rewrite in S11 is brittle** against a Next upgrade. The exactly-once assertion turns a silent miss
  into a red capture.
- **Hiding by display can miss a surface reading `usePricedDesign` directly.** The W5-3 state sweep is the guard; the
  census (§3.a) is the reviewer's list.
- **"premium" shares a word with the hardware tier's name** (N4).
- **A Romanian sentence here is a proposal.** Each needs the owner's approval, and the Russian stays drafted.

## 10. Owner and coordinator questions

**Blocking**

| # | Question | Recommendation | Blocks |
| --- | --- | --- | --- |
| **B1** | ADR 0032 *Superseded* and ADR 0107 d3 (2026-09-10) forbid showing unavailable entries in the replace list. The owner's 2026-12-11 words say premium types are *"shown to everyone"*. Does the later ruling allow a **locked** row? | **Yes, narrowly:** only rows `offersFor` already offers (they fit), disabled because the account lacks the tier. Misfits stay absent. The scribe records a dated note on ADR 0032, 0107 and DEVELOPMENT-SPEC §13.1 before S7. Put it to the owner **with a picture** of a locked row beside today's list (WORKFLOW, *Owner questions about look or layout carry a picture*) | S7, and the locked-offer half of S11 and W5-4. **ANSWERED, owner, 2026-12-27, after seeing a drawing of both options (A: a row shown locked with a lock icon and its reason; B: the row left out): "Show it locked", then "and order them at the end of the list".** A locked cabinet appears only where it fits, so the 2026-09-10 ruling stands for misfits. No type is premium at launch. *Coordinator's reading:* usable rows keep today's order, then locked rows in today's order; ACTUAL is never locked; with nothing locked the list is unchanged; the count line counts locked rows. Dated notes recorded on ADR 0032, 0107 and DEVELOPMENT-SPEC §13.1 |
| **B2** | May the visual QA run the e2e dev server against `lemn_conf_m21_test`, with Playwright response rewriting (§3.f)? | **Yes.** It is the only database this branch's guard allows, and nothing is rewritten on the server. **Answered yes, 2026-12-27 (coordinator):** the owner approved this database for M21's own testing. If no, use the preview harness fallback and record what it cannot show | S11 / W5-4 only |

**Non-blocking (the wave proceeds on each recommendation)**

| # | Question | Recommendation |
| --- | --- | --- |
| N1 | Organization 1 has no price book (F1), so it shows no material or hardware choice and its review is refused. Seed a book (L3's template), or build a price-free tier offer? | Decide with L3 before launch. W5 hides prices correctly in both cases |
| N2 | The prose that mentions price without a figure (§3.a #14), including contact's *"revine cu prețul final"*. What does a consumer's review and contact do at all? | Out of W5. A copy pass once the owner rules on organization 1's review and contact (marketplace, ADR 0198). ***Closed 2026-12-27 by the owner's ruling, relayed:*** no prices for consumer organizations in version one, and their pages mention none (ADR 0197, dated amendment 2026-12-27). This default is replaced. *"ofertă"* and *"Cere oferta"* remain until the PDF wave (M21 W7, planned) replaces the call to action |
| N3 | The active book still travels in the page payload for a consumer. | Accept until the marketplace. Today organization 1 has none to ship |
| N4 | "premium" for the cabinet tier, beside the hardware tier named Premium | Keep it for now. The owner may name it otherwise; the key does not change |
| N5 | Allowance wording: "after midnight (UTC)", or the local time computed from `Retry-After` | UTC wording: it is exact, and needs no clock read |
| N6 | Sign-in from Step 1 cannot return to the room (`returnTo` accepts a design only) | Accept. Widening `returnTo` is a separate item with a security review |
| N7 | The locked row's look: glyph, line, colour (no frame draws it) | Lock glyph plus the reason line in the existing disabled tone, with a picture |
| N8 | Recovery from a 422 is a reload | Accept until M22, which makes it reachable |
| N9 | The account copy route's allowance refusal reads as a generic rate limit (`rate-limited`, W4 plan §2.9) | Out of W5. A follow-up adds a code to that wire |
| N10 | Organization 1's staff 3D view inherits the hidden display [inf] | Accept |

## 11. For the scribe after W5 commits

- **ADR 0032, 0107 and DEVELOPMENT-SPEC §13.1:** the B1 ruling as a dated note. The earlier text is not edited.
  *Done 2026-12-27, with a line in `SUPERSESSIONS.md`.*
- **Parent plan:**
  - §7 W5 row: files and slices as §5 here;
  - §8 W5: point to §6 here;
  - §6.3: the client guard of §3.c;
  - §10: F1.
- **M22 hand-over** (recorded in the parent, not in M22's file):
  - re-evaluate locks when a pass is bought or expires in an open editor;
  - refresh locks on sign-in and sign-out;
  - let a 422 recover without a reload.
- **Backlog:**
  - N1 (organization 1's book);
  - N2 (price prose);
  - N6 (`returnTo` from Step 1);
  - N9 (the copy route's code).

*Done 2026-12-27 (the scribe), in the order listed above:*
- **ADR 0032, 0107 and DEVELOPMENT-SPEC §13.1:** done earlier, with the B1 line in `SUPERSESSIONS.md`.
- **Parent plan:** §7 W5 row, §8 W5, §6.3 and §10 now point here (dated notes, text not edited).
- **M22 hand-over:** recorded in the parent plan's W5 section, corrected for what was built (§12.4).
- **Backlog:** N1 is 441, N3 is 442 (added: the plan's §11 list omitted it), N6 is 443, N9 is 444. **N2 has no entry: it is
  closed** by the owner's ruling (§10 N2). The labelled estimate is 445; backlog 372 points at the PDF wave.
- **ADR 0197:** a dated amendment, 2026-12-27, for the two owner rulings (§12.3).

## 12. Close-out, 2026-12-27 (the scribe, at `92831032`)

**Evidence tiers.** **[git]** the commit list, read from the worktree's `logs/HEAD` by the scribe. **[run, relayed]** run by
the coordinating session on the tree that became `92831032` and handed to the scribe; **the scribe re-ran nothing and
copied each number as relayed**. **[src]** read in this tree by the scribe. **[doc]** a repository document.

### 12.1 Shipped scope

All of §1's five goals are built on the branch, in organization kind `consumer` only: locked insert and swap offers, ordered
last (owner, B1); locked presets with Select disabled and no mint; no price on the editor, review, contact, share view and
kitchen cards; the allowance, sign-in and confirmed-account refusals worded without a number; the 422 `premium-locked`
status; captures at 390 x 844 [git; commit list in the header and §5]. **Not pushed, not merged, no migration applied.**
No production flag makes any type premium, so **no type is premium today** (§1, Q5).

### 12.2 Verification actually performed [run, relayed]

On the tree that became `92831032`:

- Domain and persistence builds, both typechecks, the whole-tree format check and the web lint: exit 0.
- Domain tests: 573 files, 16,355 passed, 1 skipped. Web tests: 1,721 files, 41,225 passed, 3 skipped.
- The commit hook ran and passed.
- Captures: 7 of 7, against `lemn_conf_m21_test` (§3.f, B2).

**Reviews.** The combined, logic and visual reviews all approved with fixes, and the fixes are in `92831032`. QA found one
defect, **D1**, fixed in `84169a43`. [coordinator, relayed; the review reports were not read by the scribe]

### 12.3 Decisions of 2026-12-27 recorded after the build

Both are **relayed by the coordinating session**, not typed in a repository session. Full words and provenance: ADR 0197,
dated amendment 2026-12-27.

1. **No prices for consumer organizations in version one, and their pages mention none.** The owner's *"now prices can be
   show"* is read as "cannot" (the coordinator's reading and the scribe's, not the owner's words). Replaces this plan's N2
   default; `92831032` removed the price prose from the pages it reached.
2. **A simple free PDF for consumer organizations.** *"Yes, simple PDF"* to *"Build a simple consumer PDF right after W5?"*.
   *"Descarcă PDF"* replaces the quote request on the consumer review, with no prices. Planned as **W7**, not built:
   [`M21-consumer-pdf-plan.md`](M21-consumer-pdf-plan.md). One owner question is open: what a consumer may choose for
   materials, hardware and accessories (default: three materials, three hardware tiers under current names, no accessories).

### 12.4 Deviations, with rationale

- **The locked row is shown, ordered after the usable rows** (owner, B1). The plan as first written said a lock never reorders
  the list; §1 and §3.e carry the correction. Rationale: the owner's ruling, after seeing a drawing.
- **N2 is closed, not deferred** (§12.3, item 1). Rationale: the owner's ruling.
- **A refused preset blocks only itself.** The commit subject of `84169a43` reads *"a premium refusal of a preset copy is
  final"*. The source's own comment says the refusal *"is that preset's alone (`refusedPresetIds`), so any other preset is
  still copied"* [src: `room/use-generation.ts`, `PresetCopyStatus`], and the coordinator relays the same. **The subject line
  is the looser wording**; the code is the record.
- **The latch on a 422 is wider than §4.7 planned.** §4.7 said recovery is a reload. Built: the `premium-locked` latch also
  clears when a load shows the stored copy again, not only on reload (`releasePremiumLock`, [src: `persistence/save-coalescer.ts`]).
  A refusal other than `premium-locked` stays. The coordinator also relays that statuses clear on Back; the scribe read only
  that the copy and compose state has a "pure state clear" on leaving composition [src: `room/use-generation.ts`], and did
  not verify the Back path itself.

### 12.5 What was not done

- **`pnpm check` and `pnpm ci:local`, the default e2e suite, CI and the test audit.** Owed at M21's close.
- **A consumer organization's own price-free pages in a browser.** The captures run on Lemnaria's host (organization 2),
  rewriting the server's list with `page.route` (§3.f), so what they show is the locked row and the locked preset, not a
  price-free consumer page. [inference] The price-free claim therefore rests on the tests and the review rounds, not on a browser view; falsified by
  a price visible on a consumer host.
- **iPhone Safari.** Not tried.
- **Romanian wording of the new messages** has not been approved by the owner (every Romanian sentence in §3.e is a
  proposal; the Russian stays a draft, ADR 0095).

### 12.6 Accepted as is

One Russian locked row measured **87.7 px**, over the **76 to 86 px** band (§3.e), because its name and its reason take two
lines each [coordinator, relayed: "accepted as is"; who accepted it was not stated]. It was not changed.

### 12.7 Deferred, with an owner or a wave

| Item | Where it goes |
| --- | --- |
| Organization 1 has no price book (N1) | Backlog 441; planned fix in W7 (plan §3.1) |
| The whole book in a consumer page's data (N3), to be settled **before any consumer organization gets a price book** | Backlog 442 |
| Sign-in from Step 1 cannot return to the room (N6) | Backlog 443, with a security review |
| The copy route's allowance refusal reads as a generic rate limit (N9) | Backlog 444 |
| A labelled price estimate, "maybe later", not to be built now | Backlog 445 |
| Re-evaluating locks on a pass bought or expired in an open editor, on sign-in and sign-out; recovery from a 422 | M22, in the parent plan's W5 section (hand-over notes) |
| The simple consumer PDF and the book-free consumer review | W7, planned: [`M21-consumer-pdf-plan.md`](M21-consumer-pdf-plan.md) |
| English | W6 |

**Dated 2026-12-28 (pointers only; the table above is as written on 2026-12-27):** backlog 441 is fixed on the branch by W7 and
moved to `resolved.md` (not merged); W7 is built on the branch, not closed: [`M21-consumer-pdf-plan.md`](M21-consumer-pdf-plan.md)
§13, [ADR 0207](../../decisions/0207-a-consumer-organizations-review-needs-no-price-book-and-its-pdf-is-made-in-the-browser-from-a-price-free-catalogue.md);
W6 (English) is no longer part of M21, see [`M21-W6-english-plan.md`](../M21-W6-english-plan.md).

### 12.8 Documentation updated

ADR 0197 (dated amendment, with the owner's words and provenance); `decisions/SUPERSESSIONS.md` (one line, N2's default);
this plan; the parent M21 plan; `M21-consumer-pdf-plan.md` (a status note only); `BACKLOG.md` and `backlog/open.md` (441 to
445, and a note on 372); `docs/STATUS.md`.
