# ADR 0202 — An organization's languages, name and phone come from its own settings, and settings that cannot be read enforce no language and hide the phone

Status: **Proposed — 2026-12-23.** **The owner has not ruled on any decision below, and the code is already built on
them** (M23 W2, branch `claude/m23-organization-sign-up-1e51ff`, unpushed, unmerged; database checks pending). While it
is Proposed it amends no record. Nothing here says the owner accepted anything.
Date: 2026-12-23
Type: Decision (the architect's design, recorded after it was built; written by the scribe from the wave's plan)
Milestone: M23 W2 ([plan](../milestones/M23-W2-settings-and-languages-plan.md); parent
[§5.2](../milestones/M23-organization-sign-up.md))

**Evidence tiers.** **[plan]** a claim of the W2 plan, read in this tree. **[src]** read in the tree by the scribe on
2026-12-23. **[doc]** a named record. **[inf]** the architect's reasoning, with what would falsify it. The scribe ran
nothing.

## Context

W2 gives each organization a settings row (`organization_settings`: languages, default language, display name, the
deployment-fallback flags) and makes three things follow from it: which languages the organization serves, what the
interface calls the organization, and whether Lemnaria's telephone number is shown. The plan holding the reasons will be
archived when M23 closes, and several of them are about what happens when the row cannot be read, which is exactly the
case a later reader will not think to ask about. This record keeps them. Two milestone rules frame every decision:
**M-1** (Lemnaria, with no host source, sees exactly what it saw before) and **M-3** (Lemnaria's phone, or the word
"Lemnaria" from a message file, is never shown under another organization) [plan §2]. Where they conflict, M-3 wins.

## Decisions

Numbers in square brackets are the plan's own decision numbers.

### 1. Settings that cannot be read enforce no language and hide the phone [plan D4, D7]

- **Languages.** Unreadable means the platform's list (`routing.locales`) is offered and nothing is enforced.
  A row also counts as unreadable when it holds no element of `routing.locales` after the rest are dropped, or its
  default language is not among those that remain.
- **Phone.** Unreadable means hidden. The phone renders only where settings were read **and** the row's
  `uses_deployment_shop_phone` is true. The default presentation holds `isShopPhoneShown: false` [src:
  `apps/web/src/organization/organization-presentation.tsx:28`].
- **A directory outage counts as unreadable** where the layout or a handler resolves the organization only to read
  settings (`isDirectoryOutage`). `notFound()`, a suspended organization and an `unexpected-answer` are rethrown, as
  `i18n/request.ts` does [plan D4; ADR 0188 R2].

*Why.* An outage must never fail a page: `i18n/request.ts` already survives a directory outage (ADR 0188 R2) and the
layout must not turn that into an error. Enforcing nothing is the safe side for languages, because the proxy and the page
would otherwise refuse real visitors for a fault. For the phone the choice is not symmetric: showing the number "when
unreadable" would show Lemnaria's number on another organization's host, which M-3 forbids.
*Cost, stated plainly.* During an outage Lemnaria's own phone is hidden too, a departure from M-1 that lasts only as long
as the outage (open question Qc).
*Rejected.* A settings outage that answers `404`, redirects or fails the page. Showing the phone when unreadable.
Finding Lemnaria by its slug or id to keep its phone in an outage (ADR 0197 d3 forbids a literal).

### 2. The proxy owns the one redirect, and the backstop is `notFound()`, never a second redirect [plan D5, D6]

- A page path whose first segment is in `routing.locales` (not `/api`, `/internal`, cron) and whose language the
  organization does not offer gets one `307`, from the proxy, to the same path and query in the organization's default
  language. Only then does next-intl run, narrowed to the organization's own list. With no host source the proxy enforces
  nothing.
- The backstop is `notFound()` in `[locale]/layout.tsx` and in `visitor-resume.ts` (both `[locale]` handlers re-export
  it). It applies only when settings were read and the locale is not offered [src: `layout.tsx:35,59`;
  `visitor-resume.ts:58`; the redirect itself is `redirectToDefaultLocale` in `organization-locale-rule.ts`, called from
  `proxy.ts`].

*Why.* A layout sees neither the path nor the query, and the two `[locale]` route handlers skip layouts, so the layout
cannot redirect faithfully [plan §3; research report 02 §2b]. next-intl, narrowed before our redirect, turns
`/ro/plain` into `/ru/ro/plain` (report 02 §2a, measured by W0). Two processes may hold different snapshots for up to the
reader's lifetime; if both could redirect, a visitor could be sent back and forth. With only the proxy redirecting, the
worst case is a `404` for a just-changed language, never a loop [plan §14].
*Rejected.* A redirect from the layout. A second redirect as the backstop. Narrowing next-intl before the redirect.
Narrowing it also stops its alternates `Link` header advertising languages the organization does not offer.
*Known gap, from the plan.* With no host source the proxy enforces no language but the layout does, so a fallback
organization offering fewer languages than the platform would answer `404` where the proxy should redirect. Harmless
while `0057` seeds Lemnaria with both languages; anyone who narrows that row sets a host source first [plan §15].

### 3. The reader's lifetime is 30 s, its read deadline is 1,000 ms, and the proxy shares its 300 ms [plan D2, D3]

- One reader per organization, plain data on `globalThis[Symbol.for("lemnaria.organizationSettingsSnapshot")]`, keys
  are ids the directory minted. A reading is answered as held for **30 s**; a failed read is not kept; a newer read wins.
  One line per organization and cause for the life of the process, so a missing grant cannot hide Lemnaria's phone with
  no trace.
- Outside the proxy a read waits **1,000 ms** before the settings count as unreadable.
- Inside the proxy the read shares the existing **300 ms** budget with the directory (parent §5.2: one deadline for both).
  The read goes on and fills the slot if it answers late.

[src: `organization-settings-reader.ts:18` (`SETTINGS_LIFETIME_MS = 30_000`), `:25` (`SETTINGS_READ_DEADLINE_MS = 1_000`),
`:31-33` (the key); `proxy.ts:126` (`COUNTED_READ_DEADLINE_MS = 300`). That the proxy's 300 ms is the budget shared with
the directory is [plan D3]; the scribe did not trace it.]
*Why.* 30 s is as long as the host snapshot's, so a changed list of languages takes effect within the minute and a
suspension is not later than a language. 1,000 ms is the architect's figure [inf; QA times it]. The proxy and the pages
share `globalThis`, not module scope (report 02 §2e).
*Rejected.* W1's 5,000 ms deadline, because a page would wait that long only to show less. Module-scope state, which the
proxy and the pages do not share.

### 4. A language is judged after the shape and the limiter [plan §15, as built in S5; D11]

For registration and the contact request: a body the every-request bucket refuses, or whose text does not parse, reads no
settings; a body refused for its language reads no price book. A settings fault refuses nothing: the platform's languages
judge the body. A body in a language the organization does not offer is refused with the **same code and shape** an
out-of-list language gets today, so a client has nothing new to tell apart. A retry of a stored contact request after its
language was dropped is refused, because the language is judged before the store is asked, as ADR 0157 d2 and d3 refuse a
retry across a change of book. The two client pre-checks stay: they validate the page's own language, which is offered
whenever the page rendered [plan §3] [src: `contact-production-ports.ts:142-171`].

*Why.* The plan cites ADR 0157 d1 (judge first) and states the order as built; it gives no reason of its own for the order
and records no rejected alternative for it. The scribe's reading, **[inf]**, is that a settings read is a database read
and should not be spent on a request that is already refused; the order of the reads in `contact-production-ports.ts`
is consistent with that and does not prove it.
*Rejected.* Inventing a new refusal shape; refusing a body when settings are unreadable.

### 5. The organization's display name stands in for `brand`, and a published override of `brand` wins [plan D8, D9, D10]

- `brand` keeps its file text, "Lemnaria". On the request path one function substitutes the resolved organization's
  `displayName`, **escaped so that it is never read as ICU**, and only where the loaded `brand` is still the file's text, so
  a published override of `brand` is left as it is [src: `effective-messages.ts:634-648`, `withOrganizationBrand`;
  `brandMessageOf` escapes].
- Three interface keys take `{brand}` in place of the word: `submissionResult.whatsappMessageToShop`,
  `accountKitchens.hideBody`, `accountRegister.legal`.
- **No stale override is rebased.** ADR 0188's rule stays: an override whose `base` differs from the file text is stale
  and the file text renders. The owner lists Lemnaria's published overrides of the three keys, and of `brand`, **before
  the S6 slice merges**; a non-empty list stops the wave, and its remedy is the owner re-publishing each one through the
  translations panel on the day W2 deploys [plan D10, §12 item 1].
- Mail and jobs read `loadEffectiveMessages` and keep the files' `brand` until W2b applies the same function [src:
  `effective-messages.ts:607-608`].

*Why.* `organizations.display_name` reaches the code on every resolved organization and is `Lemnaria` for organization 2
(`0036:45`), so no new read is needed; `brand` is already a message read at about 25 call sites, and every `metaTitle`
already takes `{brand}` [plan §3]. Applied after the overlay and guarded by "still the file's text", an override of
`brand` wins and a stale one shows the organization's name.
*Rejected.* Changing the about 25 `translate("brand")` sites. Reading `organization_settings.display_name`, which is
created but **read by nothing in M23** (open question Qa). Accepting a former `base` in `classifyEntry`, which changes a
recorded rule and would still fail its placeholder check. Placing the name beneath the overlay, which would make every
override of `brand` stale for an organization whose name is not the file's [src: comment at `:634-637`].
*Residual.* When the directory fails, `i18n/request.ts` serves the files and `brand` reads "Lemnaria" on any host, as it
does today.

### 6. The phone shows only where settings were read and say so [plan D7, S7]

One client context, provided by `[locale]/layout.tsx`, carries `{offeredLocales, defaultLocale, isShopPhoneShown}`.
Four places read the flag: the call link, the WhatsApp action, the already-sent view and the sent-kitchen note. Where the
phone is hidden, two new sentences replace the clause that named it: `submissionResult.alreadySentAdviceWithoutPhone` and
`sentKitchenNote.bodyWithoutPhone`. The Romanian of both is **proposed for the owner's correction**; the Russian is
**drafted, not approved** (ADR 0095 d2) [plan §8; open question Qb].

*Why.* The phone is Lemnaria's, not the deployment's (M-3). The flag is a column of the organization's own row, so no
code finds Lemnaria by slug or id.
*Rejected.* A slug or id check (ADR 0197 d3). Showing the number when unreadable (decision 1).

## Consequences

- Lemnaria, with no host source, sees the same pages, links, phone, file names and words as before, except during a
  settings outage, where its phone is hidden (decision 1) and its three interface sentences follow `{brand}` (decision 5).
- A stale override of one of the three keys, or of `brand`, changes what Lemnaria shows. The owner's listing is a gate
  before S6 merges. **No document read records that it was run** (it is the owner's, read-only, on every environment with
published texts), and S6 is already committed on the branch.
- Deploy order: `0057` and its grant first, then the code. Before that every read is unreadable and Lemnaria's phone is
  hidden [plan §14].
- The proxy's language rule and the page's `notFound()` cannot loop. The cost is a `404` for up to 30 s after a language
  is withdrawn, where a peer process still holds the old row.

## What stays an inference

- That 1,000 ms is long enough on Neon after a quiet period, and that the proxy's shared 300 ms suffices; QA times the
  first and the owed production-build check the second. Falsified by a measured settings read slower than either on a warm
  database.
- That an arbitrary company name reads correctly inside the three sentences in Romanian and Russian: the translator's to
  confirm (re-check B6).
- That `0057`'s re-apply changes no existing row and no grant under the forgotten-ledger test (the policy is created again,
  with a new oid): owed on a live database.

## Open (recommended, built on, owner has not ruled)

- **Qa.** Which display name is authoritative once M20 can edit one: `organizations.display_name` (built on) or
  `organization_settings.display_name`. Recommended as built.
- **Qb.** The Romanian of the two new sentences (decision 6), and the Russian drafts. Recommended as drafted.
- **Qc.** Decision 1's outage exception to M-1: Lemnaria's phone is hidden while its settings cannot be read.
  Recommended: accept, because showing it would break M-3.
- Parent Q1 (`lemn_conf_m23_test`) is unanswered and blocks every owed database check.

## What this record changes

Nothing while Proposed. On acceptance it would add pointers on ADR 0095 (languages per organization), ADR 0188
(brand and stale overrides) and ADR 0163 d1 (the phone is the organization's), each as a dated note, not an edit.

## Note of 2026-12-26: the name shown while the directory cannot be read

Owner's answer to Q-S6-1, relayed by the M18 session ("rest go with recommentation"): while the directory cannot say
which organization a host names, `brand` is the platform's name, "Furniture Builder" (`PLATFORM_NAME`), and no longer
the files' "Lemnaria". It applies to every host, Lemnaria's own included, because during the outage no host can be told
from another. Everything else is still the files' text, so decision 1 stands but for that one word. This answers one
question and does not accept this record, which stays Proposed.

## Proposed dated note — 2026-12-28, a fixed Romanian and Russian offer when settings cannot be read (draft; for the English pull request)

**Status: Proposed. This record is itself unruled** (the note of 2026-12-26 above says it was not accepted), so this is a draft
note and not an amendment; nothing here changes decision 1 until the owner rules. Origin: the owner's 12-hour delegation,
relayed 2026-12-27 (valid to 2026-12-28 10:56 EET), which moved English (M21 W6) out of M21.

Decision 1 says unreadable settings offer `routing.locales` and enforce nothing. Once English is a platform locale that list holds
three languages, so a settings outage, or a host with no host source, would offer `/en` on Lemnaria's own `/`. **Proposed:** when
settings cannot be read, or there is no host source, the offer is the fixed pair Romanian and Russian, and an English browser on
Lemnaria's `/` still gets Romanian, its menu is unchanged and `/en` is not offered. The English pull request must prove it with
settings readable, unreadable and with no host source. Drafts are outside the repository, in the shared notes folder (not read by
the scribe for this note).

## Dated note — 2026-12-28 (the text above is not edited)

The code this record describes is on `main` since 2026-12-27 (pull request 40, `f6c8bd60`), and its database tests pass in
GitHub's run of the merged commit. The status line's "unpushed, unmerged; database checks pending" is therefore out of date.
**The record stays Proposed:** merging is not the owner's ruling on it.
