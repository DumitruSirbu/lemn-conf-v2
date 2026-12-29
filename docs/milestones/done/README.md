# Completed milestones — archive

**Do not read the plans in this directory.** They are closed. Everything a session needs about these
phases is summarised in `docs/STATUS.md`, and everything durable about *why* the code is shaped the
way it is lives in `docs/decisions/`.

A milestone plan is an intention recorded at a point in time. Once the phase ships, the code is the
truth and the decision records are the reasoning; the plan becomes history. Reading it costs tokens
and risks acting on a superseded intention — M0's placement model, for instance, was replaced during
M2, and its plan still describes the retired design.

Open one of these only to answer a **historical** question: what a phase originally committed to,
what evidence closed it, or what it deliberately deferred.

| Phase | Closed | What it delivered | Live knowledge now in |
| --- | --- | --- | --- |
| [M0 — Foundations](M0-foundations.md) | 2026-08-24, partially superseded | Workspace, domain package, validation, persistence/versioning conventions. Its placement model was replaced in M2 and the retired modules deleted. | `docs/decisions/0003-design-reference-supersession.md` |
| [M1 — Scene port](M1-scene-port.md) | 2026-08-25 | Supplier geometry ported into `packages/three-adapter`, R3F canvas, camera presets. Closed on a fidelity gate requiring two independent kinds of evidence. | `packages/three-adapter/reference/`, `docs/best-practices/product-invariants.md`, `docs/decisions/0005-m2-row19-m1-wall-gap-finding.md` |
| [M2](M2-void-engine.md) | Placement/column/void engine, picking, DB persistence and shareable links | Closed 2026-08-25 | Void derivation lives in `packages/configurator-domain/src/void-engine.ts` and `DEVELOPMENT-SPEC.md` §3–§4; persistence in ADRs 0002, 0006–0013; the write path's authorisation in ADR 0019 and its client half in M3 Wave 3C-2b. |
| [M3](M3-mutations.md) | Insert, remove, swap, and the client write path | Closed 2026-08-26 | Commands live in `packages/configurator-domain/src/commands/`; the §7 builders and the `BodyProbe` in `packages/three-adapter`; write authorisation in ADR 0019 and `apps/web/src/lib/server/write-token.ts`. Findings: ADRs 0015–0020. |
| [M4](M4-editor-surface.md) | The customer-facing editor panel and its two layout shells | Closed 2026-08-26 | §9's rules live as a pure projection in `apps/web/src/panel/panel-model.ts`, rendered by `editor-panel.tsx`; the shell branch is CSS only (`editor-panel.module.css`, one 900 px query). Read/write access in ADR 0019 and `apps/web/src/lib/server/write-token.ts`. Findings: ADRs 0021–0024. One criterion closed **unmet** — 2C's browser test, see ADR 0024. |
| [M5B — Manual UX remediation](M5B-manual-ux-remediation.md) | Closed 2026-09-02 | Eleven findings from a manual session, plus the width and empty-space work they exposed: an empty space is now recorded in the design document and survives a reload, an insert splits the column it does not fill, adjacent empty spaces merge under an 800 mm cap, the pantry column became the one resizable column, and the hob-oven filler and dishwasher niche gained finishable fronts. | `emptyColumns` on `DesignSchema` and its nine refusal codes (`design.ts`, `validate-design.ts`); `projectEmptyColumns` and `mergeAdjacentEmptyColumns` (`void-engine.ts`, `merge-empty-columns.ts`); `splitColumn` (`commands/split-column.ts`). Decisions: ADRs 0043–0051, with 0033 and 0046 amended at close. Open consequences are backlog 20–24, and **Q5 is still open** — is 800 mm the ceiling on any empty column, or only on a merge? |
| [M7 — Screen 1: room shape, dimensions, presets, bespoke fallback](M7-room-and-presets.md) | Closed 2026-09-29 | `/configurator/room` and its six sub-states under one step; straight, L and mirrored right-hand L kitchens entered through dimensions and carried through to bespoke generation (1F) via the M2/M3 engine's own guards; the mobile gate (7K) and the separate desktop line (7L, `min-width: 900px`, sharing components/rules/copy with the phone); visitor identity and resume, a design opening only in its owning browser, and the private share link; the 3D shell, wall planes, backsplash, seats and camera presets deriving from the customer's own room instead of the seeded reference. The preset story (search, evaluation, application, the thumbnail rig) was deliberately **not** shipped — deferred past M8. | `docs/STATUS.md`'s M7 banner and table row for the full shipped-scope summary and verification evidence; [ADR 0131](../../decisions/0131-the-preset-story-is-deferred-past-m8-and-every-room-goes-from-its-dimensions-straight-to-composition.md) for the preset-path deferral and what a reviver inherits; [ADR 0104 Amendment B](../../decisions/0104-the-mockups-are-the-chrome-specification-and-the-strips-own-row-is-withdrawn.md#amendment-b-2026-09-29--q-7l-1-answered-d1bs-heading-on-site-note-and-plan-hint-are-not-drawn-and-a-desktop-frames-text-is-not-authority-on-its-own) for Step 1's copy doctrine; ADR 0113 for Gate M7-C's withdrawal; ADRs 0108–0131 generally (see the M7 table row in `docs/STATUS.md` for the full list) for the room/generation domain rules. |

## Closed by owner ruling, 2026-10-18

Same rule: do not read these except for a historical question. Their live knowledge is in `docs/STATUS.md` and
`docs/decisions/`.

| Phase | Closed | What it delivered | Live knowledge now in |
| --- | --- | --- | --- |
| [M5 — Width editing](M5-width.md) and [its frozen-map plan](M5-frozen-map.md) | 2026-10-18, owner ruling | Width as a neighbour boundary move, and depth as a derived quantity. | `docs/STATUS.md` (M5 row); ADRs 0052, 0053 |
| [M6B — Internationalization](M6B-internationalization.md) | 2026-10-18, owner ruling | Romanian as a source locale in message files; Gate O2 closed 2026-09-11. | ADR 0095 |
| [M7B — U-shaped rooms](M7B-u-shaped-rooms.md) | 2026-10-18, owner ruling | U-shaped rooms, waves U0-U7. | ADRs 0132-0134 |
| [M6 — Price bar and global settings](M6-price-and-global-settings.md) | 2026-10-18, owner ruling | Live price, breakdown and whole-kitchen settings (screens 2D, 2E). | `docs/STATUS.md` (M6 row); the ADRs that cite the plan, e.g. 0071-0094 |
| [M7C — M7 feedback fixes](M7C-m7-feedback-fixes.md) | 2026-10-18, owner ruling | Twelve fixes from the owner's hands-on check of M7 and M7B; log in `docs/archive/M7-FEEDBACK.md`. | ADRs 0104, 0110, 0135, 0139 |

## Standalone plans confirmed shipped, 2026-10-18

Same rule: do not read these except for a historical question.

| Plan | Closed | What it delivered | Live knowledge now in |
| --- | --- | --- | --- |
| [adversarial-review-remediation](adversarial-review-remediation.md) | S1-S12 shipped (commits db9c4024..); archived 2026-10-18 | Remediation of the adversarial review findings. Only SEC-001 stays open, as a launch gate. | `docs/backlog/open.md`, M9; ADR 0051 (its S9 tables stay verbatim) |
| [chrome-parity-with-the-design-reference](chrome-parity-with-the-design-reference.md) | Shipped 2026-09-09/10 (55c0a9b4, 0efcbbd1, d1f34977, b489f028); archived 2026-10-18 | Chrome parity with the design reference. | ADRs 0082, 0094, 0104 |
| [dom-003-set-width-split](dom-003-set-width-split.md) | Shipped in 30283571; archived 2026-10-18 | Nine-module split of `set-width.ts`. | `packages/configurator-domain/src/commands/` |

## Closed sub-wave plans of M8 (archived 2026-10-17)

The M8 parent plan, `M8-review-contact-success.md`, was archived on 2026-12-11 (see below). These four plans are its closed
sub-waves; their close evidence is in the parent plan (*8Q2 as closed*, *8M2 as closed*) and in `docs/STATUS.md`. The same
rule applies: do not read them except for a historical question.

| Wave | Closed | What it delivered | Live knowledge now in |
| --- | --- | --- | --- |
| [8Q2 — CSP report table](8Q2-csp-report-table.md) | 2026-10-14 | CSP violation reports kept in a fixed-size table of our own. | ADR 0162 |
| [8M2 — shop WhatsApp and already-sent](8M2-shop-whatsapp-and-already-sent.md) | 2026-10-14 | The design goes to the shop's WhatsApp; an already-sent kitchen shows its request and a call. | ADR 0163 |
| [8N (wave id 8J2) — nodemailer Gmail notification](8N-nodemailer-gmail-notification.md) | built and reviewed, docs closed 2026-10-17 | The shop's notice leaves through Gmail SMTP by nodemailer. | ADR 0164 |
| [8V — done-page link and shop e-mail](8V-done-page-link-and-shop-email.md) | built and reviewed, docs closed 2026-10-17 | The done page links to the customer's design; the shop's e-mail is branded HTML led by a frozen view-only link. | ADR 0165 |

## M10 — closed 2026-11-11

Same rule: do not read it except for a historical question.

| Phase | Closed | What it delivered | Live knowledge now in |
| --- | --- | --- | --- |
| [M10 — Manufacturer price dashboard](M10-price-dashboard.md) | 2026-11-11; `pnpm check` exit 0 and `pnpm ci:local` PASSED on `1857809d` (figures in the plan's close block and `docs/STATUS.md`) | The pricing model (anchor plus steps, round-up rules, hardware and lift pricing, material percentages), the versioned price book with a draft and publish, availability, defaults, the desktop price dashboard, the customer-side price notice and forced replacement, the staff-change digest and kitchens nav badge, and the nightly price-dashboard export. | `docs/STATUS.md` (M10 row); ADRs 0062, 0068, 0070, 0072, 0081, 0092, 0099, 0100, 0106, 0173-0178; `docs/archive/m10-price-dashboard-release-notes.md`; `docs/test-audits/m10-close-audit.md` |

## Shipped to main and archived, 2026-12-11

Same rule: do not read these except for a historical question. PR numbers and dates are from
`git log refs/remotes/origin/main --merges` (coordinator, 2026-12-11). Each plan carries a one-line "Dated status,
2026-12-11" under its title. Items these plans left open are carried to `docs/backlog/open.md` (entries 333 to 339).

| Plan | Shipped | What it delivered | Open items now in |
| --- | --- | --- | --- |
| [M8 — Review, contact, success](M8-review-contact-success.md) | PRs #11 to #13, 2026-10-15 to 2026-10-19 | Screens 3, 4 and 5; the mail work. | backlog 333 |
| [8U — Merge adjacent empty spaces](8U-merge-adjacent-empty-spaces.md) | PR #12 | Adjacent empty spaces merge anywhere in a run; ADR 0166. | backlog 255 (S5 never built) |
| [8q-s0-measurements](8q-s0-measurements.md) | with M8 | Measurement record for wave 8Q. | none |
| [M8B — Login and register](M8B-login-register-plan.md), [Lot 1 review](M8B-account-screens-lot1-review.md), [Lot 2](M8B-account-screens-lot2-plan.md), [Lot 3](M8B-account-screens-lot3-plan.md), [customer profiles](M8B-customer-profiles.md) | PR #14, 2026-10-25 | Accounts, the client dashboard, the staff area; ADRs 0172 to 0174. The profiles plan is superseded by the shipped accounts. | backlog 335 |
| [M8C — Generation fill and preset authoring](M8C-generation-fill-and-preset-authoring.md) | merged to main before #14 | Fill every wall-run end; save, list and use presets; ADRs 0167, 0168. | backlog 334 |
| [M8D — Preset screens to the v2 mockup](M8D-preset-screens-to-mockup.md) | merged to main (PR number not verified) | Preset list, preview carousel and save dialog; ADR 0104 Amendment G. | backlog 334 |
| [M10 reports: C4 sheet message](m10-c4-sheet-message-plan.md), [hydration 418 diagnosis](m10-hydration-418-diagnosis.md), [Z1 visual pass](m10-z1-visual-pass-report.md) | with M10 | Records that belong to M10. | none |
| [M11 — Owner feedback of 2026-11-07](M11-owner-feedback-2026-11-07.md) | PR #17 | Account header, share sheet, card thumbnails, contact prefill, staff 3D view; ADRs 0179 to 0181. | backlog 311 |
| [M12 — Owner feedback of 2026-11-14](M12-owner-feedback-2026-11-14.md) | pushed straight to main by the owner | Corner handles, the cabinet over the fridge, availability, the staff kitchen page; ADRs 0182 to 0185. | backlog 313, 316, 320 |
| [M13 — Staff presets screen](M13-staff-presets-screen.md) | PR #18, 2026-11-29 | Order, hide, edit in 3D, delete presets; ADRs 0186, 0187. | backlog 336 |
| [M14 — Translations management](M14-translations-management.md) | PR #19, 2026-12-01 | Edit both languages in the panel, live on publish; ADR 0188. | backlog 337 |
| [M15 — Cabinet move and extend](M15-cabinet-move-and-extend.md) | PR #23, 2026-12-07 | Move a cabinet, extend into a gap; ADRs 0191, 0192. | backlog 338, 325 to 331 |
| [M16 — Selection corner marks and tall tops](M16-selection-restyle-and-tops-over-tall-columns.md) | PR #24, 2026-12-08 | Corner-mark selection, tops over tall columns, width label; ADRs 0193, 0194. | backlog 339, 332 |
| [M17 — A move toward a corner jumps over it](M17-move-over-the-corner.md) | PR #26, 2026-12-11 | A move toward a corner jumps over it and swaps with the same-width column past it; handles lifted above the room card; ADR 0196. | backlog 379 (378 closed by M19) |
| [M18 — Multi-tenant foundation](M18-multi-tenant-foundation.md) (wave plans `M18-W4a` to `M18-W9` beside it) | PR #28, live 2026-12-24 | `organization_id` on 27 tenant tables, forced row-level security, host to organization, Lemnaria as organization 2, organization 1 (consumer) empty; migrations `0036` to `0055`. | ADR 0197; `docs/runbooks/m18-break-glass.md`; backlog 388, 397 to 409 |
| [M19 — Phone cabinet sheet](M19-phone-cabinet-sheet.md) | PRs #32 and #33, 2026-12-13 and 2026-12-14 | No footer: price, bin and ✓ in the header, sections as a bottom dock, segmented move control, compact phone price block; ADR 0199. | backlog 325, 378 (closed); 327 |
| [M21 — Consumer organization 1](M21-consumer-organization-free-limits-and-premium-cabinet-types.md) ([W3](M21-W3-tables-plan.md), [W4](M21-W4-server-checks-plan.md), [W5](M21-W5-editor-plan.md), [W7](M21-consumer-pdf-plan.md)) | PR #42, live 2026-12-28 | Premium cabinet types and one entitlement check, a daily allowance of new kitchens, the editor without prices, a free PDF made in the browser; migrations `0061`, `0062`. W6 (English) moved out and is still open: `../M21-W6-english-plan.md`. | ADR 0197 (notes of 2026-12-27), 0204, 0207; M22 plan §5.7; backlog 442 to 445, 447 to 457 |
| [migration-environment-safety-check](migration-environment-safety-check.md) | commit `c3ee58af` | `migrate` refuses an environment/database mismatch; ADR 0169. | none |

Not archived because still planned and unbuilt: `../M9-delivery-preparation.md`, `../M8B-login-backoff-design.md`,
`../M8B-mail-sender-lemnaria-md.md`.

## What still binds from these phases

Closed does not mean inert. Two guarantees established here constrain every later phase:

- **The structural parity suite.** M1's port is diffed against vendored reference geometry at a
  1e-6 m epsilon. It is the only thing standing between the project and silent visual regression, and
  it must keep running. It was nearly lost once, when the untracked `design-source/` folder it
  originally read from was scheduled for deletion.
- **Row 19 — wall seating.** Every mounted body's back face lies exactly on its wall plane. This
  applies from M2 onward, not just to M1's scene, and it was corrected once in step across both the
  port and its reference.
