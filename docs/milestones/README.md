# Milestones

This folder holds the plans of milestones that are still open. It is the plan and its ordering, not the
current state. As of 2026-12-11 every milestone through M16, plus the open-fronts view (PR #25, ADR 0195), has
shipped to main and is archived; the next phase is the platform expansion, whose program is
[`../PLATFORM_ROADMAP.md`](../PLATFORM_ROADMAP.md) and whose first milestone is M18 (planned, nothing built).

- **[`../STATUS.md`](../STATUS.md) is the source of truth for status.** The status column below was brought up to
  date on 2026-12-11 from `git log refs/remotes/origin/main --merges`; if the two disagree, STATUS wins.
- **Do not read `done/` or [`../archive/`](../archive/README.md)** except to answer a historical question.
  Their plans describe intentions that have shipped or been superseded. See [`done/README.md`](done/README.md).
- The pre-2026-10-18 version of this file (status prose, struck-through corrections, open-question table,
  "why Mx sits between" essays) is frozen in
  [`../archive/milestones-README-history.md`](../archive/milestones-README-history.md).

Every wave follows [`../WORKFLOW.md`](../WORKFLOW.md): plan, implement, adversarial QA, review, verify,
commit, archive. QA gates review. A milestone's close includes the test audit; a "cannot fail" finding keeps
it open. Deviating is a decision to record in `../decisions/`.

## Open milestones

| Milestone | Scope | Status (per STATUS) |
| --- | --- | --- |
| [M9](M9-delivery-preparation.md) | Delivery preparation: hosting, providers, the launch gate. Inherits M8's waves 8R, 8S. | Proposed stub; no plan, no waves |
| [M8B login back-off](M8B-login-backoff-design.md) | Follow-up to the shipped accounts: failed attempts only, a growing delay, a day ceiling. | Planned, nothing built (source-verified by the coordinator, 2026-12-11: no back-off code) |
| [M8B mail sender `@lemnaria.md`](M8B-mail-sender-lemnaria-md.md) | Follow-up to the shipped accounts: mail under the domain provider's SMTP. | Planned, nothing built (the only SMTP sender is Gmail, source-verified by the coordinator, 2026-12-11) |
| M17 (move over the corner) | Built, audited and gated on branch `m17-move-over-the-corner`, 12 commits ahead of main; plan and ADR are on that branch, not here. | **In progress on its branch, not merged** (coordinator, 2026-12-11). Its ADR is numbered 0195, colliding with main's; see backlog 340 |
| [M18](M18-multi-tenant-foundation.md) | Platform phase P1, multi-tenant foundation: organizations, `organization_id` on every tenant table, RLS, host to organization, Lemnaria as organization 2, organization 1 (consumer) empty; no visible change. Program: [`../PLATFORM_ROADMAP.md`](../PLATFORM_ROADMAP.md) (phases P2 to P9 are backlog 342 to 377). | **Planned** 2026-12-11; nothing built; 13 waves; entry gates in its §4 (ADR 0197 acceptance; M17 merged; M18's own databases inside the staging branch and CI secrets) |
| [M19](M19-organization-sign-up.md) | Launch step L2 (roadmap §0): organization sign-up on its own host, verify first, then one transaction creates the organization, its first administrator, its `slug.sirbu.xyz` mapping and its per-organization seed rows (the singletons M18 W8a enables, a price book from the platform template); languages per organization; the platform rate-limit ceiling; Lemnaria's single-shop values made per organization; a command-line suspend. Proposes amending ADR 0197 d5 and ADR 0172 d7 (a provisioning role, no `BYPASSRLS`). | **Planned** 2026-12-12; nothing built; 7 waves (W0 to W6); entry gate: M18 merged and its §5.4 applied |
| [M20](M20-organization-admin.md) | Launch step L3: the staff dashboard per organization: navigation gated by organization kind, translations moved to the platform organization (organization 1's overlay read by every organization), empty states, settings (name, languages, notification address, shop phone, logo), team invitations, and the route-level IDOR suite. | **Planned** 2026-12-12; nothing built; 7 waves (W1 to W7); entry gate: M19 merged |
| [M21](M21-consumer-organization-free-limits-and-premium-cabinet-types.md) | Roadmap L4: organization 1's consumer accounts, one entitlement check, premium cabinet types shown locked, a daily free allowance counted at the mint, the no-price editor, English. Manufacturers unchanged. | **Planned** 2026-12-12; 6 waves; W1 (domain only) implemented (`b5f2d9fc`), merged into `m18-multi-tenant-foundation` 2026-12-12; W3 onward wait on M18 |
| [M22](M22-credit-ledger-and-payment-port-with-a-mock-provider.md) | Roadmap L5: the append-only credit ledger (the only balance), the `PaymentGateway` port, a mock adapter refused in production, checkout, callback, reconciliation, spends wired to M21. ADR 0199. | **Planned** 2026-12-12; 6 waves (W1, W2, W3a, W3b, W4, W5); W1 (domain only) implemented (`b5f2d9fc`), merged into `m18-multi-tenant-foundation` 2026-12-12; W2 onward wait on M18 |

## Done milestones

All are archived in [`done/`](done/README.md) and must not be read.

| Milestone | Milestone | Milestone |
| --- | --- | --- |
| M0 | M1 | M2 |
| M3 | M4 | M5 (and its frozen-map plan) |
| M5B | M6 | M6B |
| M7 | M7B | M7C |
| 8M2 | 8N (8J2) | 8Q2 |
| 8V | adversarial-review-remediation | chrome-parity-with-the-design-reference |
| dom-003-set-width-split | M10 (archived 2026-11-11) | 8U (archived 2026-12-11) |
| 8q-s0-measurements | M8 (PRs #11 to #13) | M8B accounts: login-register, Lot 1, Lot 2, Lot 3, customer profiles (PR #14) |
| M8C | M8D | M10 reports: m10-c4, m10-hydration-418, m10-z1 |
| M11 (PR #17) | M12 (direct push) | M13 (PR #18) |
| M14 (PR #19) | M15 (PR #23) | M16 (PR #24) |
| migration-environment-safety-check | | |

## Phase sequence and why it holds

Anchors: [ADR 0003](../decisions/0003-design-reference-supersession.md) (design reference supersession),
[ADR 0002](../decisions/0002-db-backed-shareable-persistence.md) (persistence). The behavioural contract is
[`../design/DEVELOPMENT-SPEC.md`](../design/DEVELOPMENT-SPEC.md); its §12 build order (parts, placement and
void model, picking, insert/remove/swap, panel, resize, then presets, verification, contact) is followed.
The risky 3D layer and picking come first; the form screens come last. M1 to M6 ran against a seeded L room
that is a development fixture and must never be shown to a customer as a chosen room.

- **M5B before M6.** M6's price derives from `placements`; M5B added `emptyColumns` to the persisted document
  (ADR 0044) and changed how many bodies a span can hold (ADR 0046). Pricing first would be done twice.
- **M6B before M7.** Romanian became a source locale (closes ADR 0001 decision 5) so M7 and M8 screens are
  authored as keys, not hardcoded copy.
- **M7B before M8.** M8's review groups wall, band, order; a third wall (U-shaped rooms) reaches the stored
  document, so M8 first would rework it.
- **M8C before M8B**, by owner ruling (fixes first, then the preset milestone, then login / register /
  dashboard; `../archive/OWNER_FIXES.md`). M8 is not done and M8C does not close M8's open items. Accounts, roles
  and the dashboard stay M8B's.
- **M8B after M8, before launch.** Split from M8 so a pull request is a reviewable unit; nothing ships before
  every milestone is done, so the split costs no release.
- **Beyond M16 (2026-12-11).** M8B, M10 to M16 and the open-fronts view shipped before M9; M9 is still a stub.
  The next phase is the platform expansion ([`../PLATFORM_ROADMAP.md`](../PLATFORM_ROADMAP.md)): **M18 (P1) first**,
  because every later phase needs organizations; then P2. The roadmap recommends re-planning M9 as its launch gate
  (owner decision OD-13).
- **M9 last** (after M8B). That placement is the architect's recommendation, not an owner ruling. M9 owns the
  launch gate, waves 8R and 8S, and the hosting and provider choices.
- **Preset Preview in step 1E** (owner Q-6 ruling): the card has Preview only; Preview opens a carousel
  pop-up whose Select copies the preset and opens the editor ([ADR 0003](../decisions/0003-design-reference-supersession.md),
  4b amendment; [M8C plan](done/M8C-generation-fill-and-preset-authoring.md)). This overrides "no confirm screen"
  and, for that pop-up only, the "no pagination in a chooser" rule.

## Mobile gate

Mobile is the owner's top priority and its mockup is the only one covering all five screens. Milestones
flagged mobile-gated (M4, M6, M7, M7B U7, M8, M8B, M8C P4 and P8) cannot close on desktop evidence.

- Domain, store, scene and panel sections are one set with no viewport awareness; only the layout shell
  branches (`DEVELOPMENT-SPEC.md` section 10.1). A rule that must differ between viewports is a wrong rule:
  stop and return it to planning.
- The one sanctioned difference: on mobile the sheet is dismissed to inspect the result; every edit still
  applies immediately. Any second difference is a defect until proven otherwise.
- Desktop chrome for screens 3 to 5 is undesigned. Do not invent it; ship them responsively from the mobile
  design and record the gap.

## Rules every phase inherits

- Never offer what cannot be satisfied: disabled-with-reason beats warn-after-click (spec sections 9, 13.1).
- One code path for insert and swap. Voids are derived, never authored.
- No product logic in components; commands return `{ok}` or `{ok:false, reason}`.
- Do not re-propose a rejected direction (spec section 13.2): auto-shifting a run, free-form width entry,
  deriving a wall plane from a previous occupant's bbox, a cabinet navigator list, pagination in a chooser.
- Romanian copy comes verbatim from the mockups where a frame supplies it; a content slot stays a slot.
- CRM integration is out of scope.

## Open questions

Open product questions are not tracked here. See [`../PRODUCT_REQUIREMENTS.md`](../PRODUCT_REQUIREMENTS.md),
each milestone plan, and `../decisions/`. The earlier table is in the history copy above.
