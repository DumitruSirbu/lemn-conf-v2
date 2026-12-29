# ADR 0205 — Platform translations are one overlay of the consumer organization, and each organization keeps its item names and brand

Status: **Proposed — 2026-12-27.** It follows decisions Q1 to Q3 of
[M20 §9](../milestones/M20-organization-admin.md), decided under the owner's 12-hour delegation. While Proposed it
amends no record; accepting it amends ADR 0188. Nothing is built.
Type: Decision
Milestone: M20 W2

## Context

The owner ruled that translations are the platform's (backlog 380, 381). Today each organization has its own published
overlay over the deployed files (ADR 0188), the price-book rows an organization adds take their Russian names only from
that overlay, and a published `brand` override beats the organization's name.

## Decision

1. The interface texts come from the published overlay of the organization of kind `consumer`, found by kind and never
   by a literal (ADR 0197 d3), for every organization and on the request, mail and job paths.
2. `createdRow.*` and `brand` come from the requesting organization's own overlay.
3. A manufacturer keeps the translations screen for its own `createdRow.*` entries only. The platform's screen refuses
   both namespaces.
4. Lemnaria's published texts are copied to the platform once, by the owner, without those two namespaces.
5. This is a second named cross-organization read beside ADR 0198's send: read-only, one executor, one census entry.
6. It ships on its own, after M20 closes, once production serves organizations by host.

## Alternatives considered

- **Each organization translates everything.** Rejected by the owner's ruling.
- **Platform texts in a table with no organization.** Needs a new table and publish path; the consumer organization's
  overlay already has both.
- **A new editor for item names in the price dashboard.** The screen already does it, narrowed.
- **Ship inside M20.** Would hold the milestone until production serves by host, or leave nowhere to edit.

## Consequences

Lemnaria's staff lose the editing of interface texts on Lemnaria's host. One platform administrator's text reaches every
organization's pages and mail (a false phone number or address included), so each platform publish keeps its audit row.
A fault in the platform overlay shows on every
organization; an unavailable one falls back to the deployed files (ADR 0188).
