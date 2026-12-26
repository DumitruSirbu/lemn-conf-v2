# ADR 0187 — Staff are exempt from the customer limits, four shared-resource caps stay, and the new staff preset routes have their own

Status: **Accepted** (2026-11-15). The owner accepted it in chat on 2026-11-15, conditional on the security-read fixes.
This revision applies those fixes (M13 plan §12). **Security re-check 2026-11-15: acceptance holds; F1–F10 applied.**

Proposed 2026-11-15 and revised the same day, for the plan reviews and for the owner's third set of rulings.

- Date: 2026-11-15
- Type: Decision record (owner rulings; architect design)
- Milestone: M13 ([plan](../milestones/M13-staff-presets-screen.md), waves W7a–W7f; the new buckets in W2a, W2b, W5d,
  W5e, W6d and W8a)
- Number: provisional (ADRs 0182–0185 exist uncommitted in the primary checkout; W0 re-checks).

**Evidence tiers:**
- **[owner]**: relayed rulings.
- **[doc]**: a record, quoted.
- **[src]**: source at `c48992e8`.
- **[rev]**: a finding of the 2026-11-15 plan reviews.
- **[inf]**: inference.

## Context

Three owner rulings, all 2026-11-15 [owner]:

1. **O-6.** "Administrators and staff have no limits; limits apply only to end users (potential clients)."
2. **O-7, O-8.**
   - The staff kitchens list (300 pages an hour) and kitchen open (600 an hour) stay. The owner remarked: "I doubt an
     operator will edit more than 20 kitchens per hour… 600 per hour is really a lot."
   - Every sign-in and account-protection limit stays.
3. **Third set.**
   - **T-1, "keep the four, remove the rest."** Kept for staff too, at today's figures:
     - the preset-creation cap (100 a day);
     - the audit-log page bucket (300 an hour);
     - the item-usage bucket (120 an hour);
     - the contact-form limits.

     Removed, the staff-only per-account buckets: note, status, unhide, seen, price-dashboard read, price draft.

     Staff stay exempt from every customer limit except the contact form.
   - **T-2, "Add rate limits" to the new staff preset routes.**

The security review found the first draft's case circular [rev B1]. It deleted every per-account bucket because "they
are counted after admission, so only staff reach them". Four of those buckets guard shared resources against a stolen
session or a runaway script, and the owner kept those four.

### What a signed-in staff member hits today [src]

| Limit | Figure (`limit-policy.ts`) | Recorded by | Under this record |
| --- | --- | --- | --- |
| Mint | 20 / Chișinău day / network block (`:58`) | ADR 0147, 0155 | Exempt |
| Saves (block, credential, account) | 600 / h, 300 / h (`:74-75`) | ADR 0156, 0172 D9 | Exempt |
| Share writes | 60 / h / block (`:80`) | ADR 0156 | Exempt |
| Reads and pages | 600 / h / block (`:84`); pages counted in the interceptor (`proxy.ts:156-170`) | ADR 0156 | Exempt (the interceptor: decision 4) |
| Network-block reads judged **before** admission on staff routes (`staff-kitchens.ts:211`, `staff-audit-log.ts:59`, `price-dashboard-service.ts:282`, `staff-changed-count.ts:36-39`; changed-count 3,600 / h, `:102`) | — | ADR 0156, 0178 | Kept for everyone else (visitors and clients reach them before they are refused); skipped for an exempt session |
| Preset reads | 1,200 / h / block (`:94`) | ADR 0167 *Outcomes* item 7 | ~~Exempt~~ **Kept for staff too** (owner, 2026-11-15) |
| Profile; export (if its gate admits staff) | per account (`:185`, `:191`) | ADR 0172 D5 family | Exempt |
| **Preset creations** | 100 / day, everyone (`:113-121`) | ADR 0167 *Outcomes* item 8 | **Kept for staff** (T-1) |
| **Audit page** | 300 / h / account (`:207-214`) | ADR 0173 | **Kept for staff** (T-1) |
| **Item usage** | 120 / h / account (`:238-243`) | ADR 0178 | **Kept for staff** (T-1) |
| **Contact form** | per block, visitor, address, request (`:132-149`) | ADR 0019 d5, ADR 0157 | **Kept for staff** (T-1) |
| **Kitchens list, kitchen open** | 300 / h, 600 / h / account (`:199`, `:206`) | Owner 2026-10-21; ADR 0173 | **Kept for staff** (O-7) |
| **Sign-in and account protection**: login, register, reset, token completion, mail per address, password re-check, e-mail change (`:168-189`) | — | ADR 0172 D5 | **Kept** (O-8) |
| Note, status, unhide, seen (`:221-229`; `staff-kitchen-actions.ts:286-299`, `staff-kitchen-seen.ts:65-97`) | 120 / h, 120 / h, 60 / day, 600 / h | ADR 0173, 0178 A-12 | **Deleted** (T-1) |
| Price-dashboard read, draft (`:236-237`) | 300 / h, 600 / h | ADR 0178 | **Deleted** (T-1) |
| Account kitchens list, design duplicate | per block, per account (`:246`) | Lot 2 | Unchanged: gated on `design.read.own` / `design.edit.own`, client-only (`capabilities.ts:28-31`) |
| CSP reports | 100 / h / block (`:111`) | ADR 0162 | Unchanged: not a person's action |

## Decision

**1. A capability, not a role name.** `rate-limit.exempt` is added to `CAPABILITIES`. The operator holds it; the
administrator inherits it (every capability but the client's own pair). The client never holds it.

It is never in `CAPABILITIES_HELD_WITHOUT_CONFIRMED_ADDRESS` (`require-capability.ts:16`) [rev]. This is a reviewed
edit of `capabilities.ts`, as ADR 0172 D7 allows, and a dated amendment to D7's list.

**2. One server-only function decides, with its own read before the limiter [rev N2, sec F3].** Every existing session
read goes through `findLive`, which retries transient failures for up to 1.5 s (`neon-session-store.ts:107-108`). Every
existing read also runs **after** the limiter:
- the mint (limiter `api/designs/route.ts:44`, session `:101`);
- a design read (`[id]/route.ts:102, 104`);
- the staff pre-admission (`staff-kitchens.ts:211-213`).

So `limitExemptionOf` reads the session itself, **before** the limiter, through a **new** store method with no retry and
the deadline of decision 3. The existing reads stay exactly as they are. "Read once" applies only where a read already
precedes the judge. A lapsed deadline never changes access or ownership.

*Dated note, 2026-11-15 (W7b review) [src].* On the account arm of save, share and acknowledge, the credential
read (`findLive`) precedes the judge, and the exemption still makes its own lookup. "Read once" does not arise there:
an account credential exists only for a holder of `design.read.own` / `design.edit.own`, which only a client holds
(ADR 0172 Amendment B), so that arm is never exempt. The extra lookup is the residual below.

*Dated note, 2026-11-15 (W7c, coordinator's ruling) [src].* `POST /api/designs/{id}/preset` reads the session
(`mayAuthorPresets`, retrying `findLive`) before its save limiter, and its caller, an administrator, is exempt. The
route still asks through the one shared, cross-site-guarded helper (`limits-unless-exempt.ts`) rather than reuse that
read: one helper for every route outweighs one indexed lookup, reached only by a `preset.create` holder (today the
administrator) who passed the gate. This departs from "read once" on that route by choice. *Corrected 2026-11-15
(W7c security review):* the kept creation cap bounds only stored rows; refusals before it (a stale revision, a refused
candidate, an oversized design, an invalid body) never spend it, so such a loop is bounded by nothing - see the
residual on customer paths below.

It answers "exempt" only when **all** of these hold:
- a live session;
- a confirmed address;
- a role holding the capability (`isCapabilityHeld`).

Nothing in a header, query, body or design document can make a request exempt.

**3. It fails toward limiting, inside its own deadline [rev S1].**
- The lookup has a deadline of 250 ms, under the guarded limiter's (300 ms reads, 3,000 ms writes,
  `enforce-rate-limit.ts:30, 33`).
- There is **no** transient retry: the new method, not `findLive` (`retry-on-transient-failure.ts:17`).
- **What the deadline does.** It stops the request waiting; the request goes on as not exempt. Whether the query itself
  is also aborted depends on the installed driver honouring an abort signal, which W7a verifies [inf]. If it does not, a
  late lookup keeps running at the database after the request has moved on. That is a database-load residual (below).
- A throw, a timeout, no session, an unconfirmed address or a role without the capability: the request is judged
  exactly as today.
- An exempt request is neither judged nor counted.

**4. The interceptor asks only on refusal, and keeps the refusal on any failure [rev S2].**
- An allowed page performs no session lookup.
- A page the block limiter would refuse asks for the exemption through a **non-throwing** session read. A throw or a
  timeout keeps the 429; the existing catch-all that serves the page (`proxy.ts:196-207`) never sees it.
- **The flood path, named:** this is exactly where a flood refused at the block meets a session lookup. It is bounded
  to requests that carry a well-formed session cookie. That shape check is inherited, not new (`session-cookie.ts:22,
  76-83`) [rev N3]. It is also bounded by the deadline.
- The exempt hit has already been counted; only the refusal is lifted.

**5. The new staff preset routes have per-account limits (T-2), an exception to "staff are not limited."**
- They protect against a stolen session or a runaway script, like O-7.
- They fail closed.
- Figures are provisional (owner may retune):

| Route | Limit |
| --- | --- |
| List | 300 / h |
| Image | 6,000 / h (a 200-preset grid 30 times an hour) |
| Visibility | 300 / h |
| Move | 600 / h |
| Update | 120 / h |
| Delete | 10 / h and 30 / UTC day (owner ruling, 2026-11-16) |
| Working copy | 120 / h |
| Preset from a customer's kitchen | 60 / h, besides the creation cap |

- The working-copy route makes a design without asking the customer mint limit: it is a staff route under its own
  bucket.

**6. Why the four are kept (T-1), in the reviewers' terms [rev B1]:**
- **The preset-creation cap.** Each preset is up to 4 MiB of document and 512 KiB of image in Neon. The nightly export
  copies every preset to Blob.
- **The audit page.** It names staff and clients by e-mail; reading it in bulk is harvesting, the same class as O-7.
- **Item usage.** It walks every stored design under a 10-second deadline (`item-usage-read.ts:28`), a database cost
  shared with customers.
- **The contact form.** It sends through the same `GOOGLE_EMAIL` sender as account mail (`mail-configuration.ts:8-15`).
  Exhausting that quota blocks customers' verification and reset mail.

**7. Why the rest are removed (T-1).** Note, status, unhide, seen, price read and price draft each pace one staff
member's own work on rows that are already audited. None guards a quota that customers share.

## Residuals (named, accepted by the owner's ruling)

- **Audit-row flooding.** With the note, status and unhide buckets gone, a stolen staff session can write notes and
  status changes without limit. Each writes an audit row. `staff_audit_events` and `design_notes` grow with it, in Neon
  storage and in the nightly backup chain [inf].
- **Draft and seen rows.** A stolen session can churn price drafts and seen marks without limit [inf].
- *Dated note, 2026-11-16 (W7d reviews) [src].* What the four removed buckets (note, status, unhide, seen) now allow a
 stolen staff session, each audited and none sending mail (the daily digest goes only to the shop): **seen** writes a
 `kitchen-seen` row to `staff_audit_events` on every admitted mark, even one that changes nothing (`design_staff_seen`
 itself is one upserted row per design), so it is the cheapest audit-log flood; **notes** reach the client's own export,
 so ADR 0173's note-spam and export-displacement residuals (newest 100 per kitchen, 2,000 in total) now apply without a
 rate; **unhide** can reverse every client's hide in one burst (each kitchen reappears in its client's list; share links
 stay revoked; a second unhide is a 409 with no row); **status** can be set to `closed` or cycled, emptying the shop's
 daily digest. The cited lines in the table above (`staff-kitchen-actions.ts:286-299`, `staff-kitchen-seen.ts:65-97`)
 were deleted in W7d. Owner ruling T-1 stands; listed for the owner's confirmation.
- *Dated note, 2026-11-16 (W7e reviews; coordinator, provisional — owner to confirm) [src].* Removing the price draft
 bucket left one draft path uncapped that is not a stored-row cost: a draft change (and a publish) that deletes a row
 the active book states runs the item-usage count — a scan of every stored design under a 10 s deadline, the very cost
 decision 6 keeps the usage bucket for — and a refused change writes nothing, so it can be replayed. **Ruling:** that
 deletion count is charged to the kept `staff-price-usage` bucket (120/h, fail-closed); ordinary draft writes stay
 unlimited. Also named: every price-dashboard read writes a `price-catalogue-viewed` audit row, so plain GETs from a
 stolen staff session grow `staff_audit_events` without limit; a change-then-publish loop stores one full price-book
 version per pair and flips live prices each time; an admitted staff read makes two session lookups (the exemption's
 and admission's). The table's line citations for `staff-kitchens.ts`, `price-dashboard-service.ts` and
 `staff-changed-count.ts` moved in W7e.
- *Dated note, 2026-11-16 (W7e and W7f reviews; coordinator, provisional — owner to confirm).* An exempt **operator**
 (who holds neither `price.edit` nor `audit.read`) looping the price or audit reads now skips the block and is refused
 403 at admission: two session reads and one `refused` log line per request, uncapped (the 600/h block bounded it
 before). A page reached by a typed address or bookmark (`Sec-Fetch-Site: none`) is never exempt in the interceptor —
 "cross-site never exempt" applied literally. The account profile's own save cap (30/h) is exempt for staff with the
 read (decision 4 table, "own profile"). ADR 0178 is owed a dated pointer to this record (scribe, close).
- *Dated note, 2026-11-16 (W7f reviews; coordinator, provisional — owner to confirm).* The export's condition "if its
  gate admits staff" is settled: every role holds `account.manage.own`, so staff skip the daily export bucket. A stolen
  staff session can therefore loop `POST /api/account/export` (a measure, four reads, one log line per request) and
  the profile save (one `UPDATE accounts` and one log line per request) without a cap. This is the same class as the
  operator refusal loop above: named, not mitigated. Decision 2's "read once where a read already precedes the judge"
  gains a second departure beside `POST …/preset` (W7c). The profile save and the export read the session at their
  gate and again, through the one cross-site-guarded helper, for the exemption: one indexed lookup within 250 ms on
  low-volume endpoints. That is chosen over a second exemption path.
- **A stolen staff session is unlimited on customer paths:** mints, saves, reads [sec F6]. It can grow the `designs` table,
  Neon storage and the nightly Blob export without bound. The owner ruled this way (T-1); it is named, not mitigated.
- **Share links grow without bound for a stolen staff session** [W7b security review]. The share-write bucket no
  longer applies to staff, and revoked links are kept by design (migration `0006`), so looping issue/revoke on a design
  that session holds a credential for grows `design_share_links` (Neon storage, backup chain) and churns that design's
  row lock. No other account's links are reachable. Pruning old revoked rows is a later owner call.
- **Public preset reads: superseded by an owner ruling, 2026-11-15.** The W7c security review found that exempting
  `GET /api/presets` and `GET /api/presets/{id}/image` left decision 5's staff caps bounding only hidden presets. The
  owner ruled: "staff get the normal customer limit on the public preset list and pictures" - those two routes keep
  `refusalOfPresetReadLimit` for every caller; staff work goes through the staff routes and their own caps.
- **A loop of pre-cap refusals on `POST /api/designs/{id}/preset`** (stale revision, refused candidate, oversized design,
  invalid body) costs a session read, an exemption lookup and a stored-design load each time and spends no cap. Named,
  not mitigated. The same holds for the staff write routes `POST /api/staff/presets/{id}/visibility` and
  `/position` [W2b security review]: a malformed id or body is refused after admission (a session read and touch) and
  before the bucket, so such a loop is uncapped; it writes no preset row and no audit row.
  The same holds for `PUT /api/designs/{id}/preset` [W5e security review]: a present write cookie plus a well-formed
  forged session cookie costs one session read (with its transient retries) and one log line per request, before the
  account bucket; no limiter covers `/api`. Named, not mitigated; a network-keyed limiter ahead of the session read is
  the owner's option.
  The same holds for `POST /api/staff/presets/{id}/working-copy` [W5d security review]: a forged session (one read,
  401), a client or operator (one read, 403), or an administrator's malformed id (a read and a session touch, 404) is
  refused before the working-copy bucket.
  The same holds for W6d's `POST /api/staff/presets/{id}/delete`: a forged session (one read, 401), a client or operator
  (one read, 403), or an administrator's malformed id (a read and a session touch, 404) is refused before its buckets.
  A malformed body is judged after the buckets and spends one delete (W6d plan order, corrected 2026-11-16).
- **Every admitted delete request spends a delete** [W6d security review]: a refused body, a 404, a 409 and every 503
  (including before the `DELETE` grant is issued). A looping client bug or a stolen session can use up an
  administrator's deletes for the rest of the hour (and of the day, under the daily cap) without writing an audit row.
  No data is touched; the feature is unavailable until the window turns.
- **Staff writes re-check the live session in SQL, not the role or capability** [W5e security review]. An administrator
  demoted or unconfirmed in the milliseconds between admission and the batch still commits that one write. This holds
  for every staff write, not only the preset update; closing it means joining a role predicate into each `actor` step.
  With W6, one such write is a delete that cannot be undone [W6a security review].
- **The exemption's session read runs on every request that carries a well-formed session cookie** [sec F6]. That
  includes forged and refused cookies, and reads as well as writes. The shape check (`session-cookie.ts:22`) filters
  malformed values, not attackers. Each such request costs one indexed lookup within the deadline. If the driver does
  not abort a lapsed lookup, abandoned queries add database load (decision 3).
- A visitor without a session cookie adds no session read.
- **The interceptor's ask-on-refusal** adds a bounded lookup to refused pages that carry a well-formed session cookie.
- The kept caps, the kitchens-list buckets (O-7), the sign-in limits (O-8), the new staff preset buckets (decision 5)
  and the audit trail bound what a stolen session does to client data and shared quotas.

## Alternatives considered

- **Exempt by role name.** Rejected (ADR 0172 D7 revision).
- **Raise the figures for staff instead.** Rejected: the owner said no limits, except where he kept or added them.
- **A client header or token.** Rejected: it is client-controlled.
- **Ask for the exemption only on refusal, everywhere.** Rejected where the route already reads a session: exempt work
  would spend the shop network's budget. Used only in the interceptor (decision 4).
- **Delete every per-account staff bucket.** Rejected [rev B1; owner T-1].

## Records amended (dated pointers owed)

| Record | Amended point |
| --- | --- |
| ADR 0147 (Accepted) | "For everyone": except an exempt session |
| ADR 0155 (Accepted) | The mint asks for the exemption, under its own deadline, before the limiter |
| ADR 0156 (Accepted) | Saves, shares and reads skip every bucket for an exempt session. The network-block reads on staff routes skip only for exempt sessions. The interceptor follows decision 4 |
| ADR 0167 *Outcomes after Amendment A* (Proposed) | Item 7: exempt. Item 8 (creation cap): **kept for staff** |
| ADR 0172 D7 (Accepted) | The capability list gains `rate-limit.exempt` |
| ADR 0172 D5 | Unchanged (O-8) |
| ADR 0173 (Proposed) | Note, status and unhide buckets deleted; audit page, list and open kept |
| ADR 0178 | Seen, price read and price draft deleted. Item usage kept. The changed-count's network-block read is skipped for exempt sessions, not deleted [rev N1] |
| ADR 0019 decision 5 (Accepted) | Its surviving rows apply to non-exempt requests, except the contact form, which applies to everyone |
| ADR 0157 | Unchanged (the contact form keeps its limits for everyone) |

## Dated pointer, 2026-11-30: d5 is applied to the translation routes by ADR 0188 (D12, R7; Proposed)

Appended; nothing above is changed. [ADR 0188](0188-translations-are-edited-for-every-language-in-the-administration-panel-and-go-live-on-publish-as-an-overlay-over-the-deployed-files.md)
(Proposed; it takes effect on acceptance) applies d5's pattern, per-account buckets that fail closed against a stolen
session, to the new translation routes. The figures the owner ruled as O-10 are: read 300/h, draft 300/h, publish
10/h, restore 10/h, preview 120/h (ADR 0188 R7; M14 §10.1).

## Amendment — 2026-12-12: the four shared-resource caps count per organization (M18 W1b; the scribe; the earlier text is not edited)

d6's four caps, among them the preset-creation cap *"counted once over every caller"*, now count **per organization**
([ADR 0197](0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md)
d13; its table, row 0187) [doc-quoted]. As built in W1b: the cap buckets' digests lead with the organization and their
figures are read through `effectiveFigureOf(policy, organization)`, the seam, which answers the default for every
organization in M18 [doc-quoted: the [M18 plan](../milestones/done/M18-multi-tenant-foundation.md) §5.2, §6 W1b; commit
`cd7fffb1`; the scribe ran nothing].

**The consequence this amendment names:** the resources the caps guard (one mail sender, one database, one Blob quota)
are no longer bounded platform-wide by these caps. Plan §5.2 records owner question Q7, a platform-wide ceiling as a
second, higher bucket, as answered yes on 2026-12-11. The W1b close record does not report such a ceiling as shipped, so
it is **not built as far as this record can tell [inference; falsified by a ceiling bucket in the W1b diff]**. In P1
only organization 2 resolves, so the number of organizations a client can reach is one (plan §5.2). The security
reviewer for W1b was told to read this record's d6 (plan §6).

**Not done here:** d5's staff exemption becomes "only on their own organization's hosts" in W4b, which owes its own
amendment. Nothing else here is superseded.

## Amendment — 2026-12-13: staff are exempt from the customer limits only on their own organization's hosts (M18 W4b; the scribe; the earlier text is not edited)

This is the amendment the 2026-12-12 amendment above says W4b owes. The exemption (the "exempt only when all of these
hold" list and the staff exemption it describes, which the amendment above calls d5's) now holds **only on the hosts of
the staff member's own organization**. (The 2026-12-12 amendment's "d5" refers to this exemption, decisions 1 to 4 of
the body; the body's d5 is the staff preset-route limits. The earlier text is left as written.)

- **Mechanism.** The exemption is looked up under the host's organization: `limitExemptionOf(organization, cookies)`,
  `isExemptFromTheCustomerLimits(organization, request)`, and the proxy's page-read exemption (the non-throwing read
  that decision 4 describes) [doc-quoted: the coordinator's W4b hand-off, 2026-12-13; the names are those it gives, the
  scribe did not re-read the call sites].
- **Consequence.** A staff session of organization B presented on organization A's host is anonymous there, because a
  session is found only within the request's organization ([ADR 0172](0172-a-client-account-is-an-e-mail-and-an-argon2id-password-a-session-is-a-hashed-host-only-cookie-a-role-is-a-named-set-of-capabilities-and-a-claimed-design-opens-on-any-device.md),
  amendment of 2026-12-13). An anonymous request is judged and **counted** like any customer's. On B's own host the same
  session is exempt.
- **Unchanged.** The 250 ms deadline, the absence of a transient retry, and failing toward limiting (decision 3) are as
  before. The four kept caps (decision 6) still apply to everyone, per organization.
- **Pinned by** W4b-13, `apps/web/tests/lib/server/rate-limit/limit-exemption-organization.test.ts` [source-verified:
  the file exists at that path; the scribe ran nothing and did not read its assertions].

## Dated note — 2026-12-23: the shared mail sender gets its platform-wide ceiling (M23 W3; the scribe; this record's text is not edited)

The 2026-12-12 amendment says the platform-wide ceiling was **not built as far as the record could tell**. For the one
mail sender (the `GOOGLE_EMAIL` sender d6 names for the contact form) it is now built on M23's branch, **not merged,
database checks pending**: a decorator in both mail-sender factories counts every send in one platform bucket,
`platform-mail-sent`, 400 a UTC day, beside the per-organization caps and not instead of them. A refusal answers
`quota-spent` [plan: [`M23-W3`](../milestones/M23-W3-platform-ceiling-plan.md) D5, D7; the figure source-verified at
`limit-policy.ts:1158`]. The other shared resources d6 names (the database, the Blob quota behind the preset and mint
caps) have **no** platform ceiling yet; M20 W7 owns them [plan W3 §2]. d6's four per-organization caps are unchanged.
