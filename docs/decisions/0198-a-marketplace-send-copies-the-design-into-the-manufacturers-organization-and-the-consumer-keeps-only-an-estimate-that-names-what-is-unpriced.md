# ADR 0198 — A marketplace send copies the design into the manufacturer's organization, and the consumer keeps only an estimate that names what is unpriced

Status: **Proposed — 2026-12-11.** The marketplace is the owner's intent C, accepted 2026-12-11 (relayed); the
mechanism below is the architect's design, which the owner accepts or amends. Nothing is built; it belongs to phase
P5 ([roadmap](../PLATFORM_ROADMAP.md) §5). Decision 2's single-transaction variant waits on M18 wave 0, probe S0.5.
Date: 2026-12-11
Type: Decision (architect's design for an owner intent)
Milestone: Platform roadmap phase P5 (not yet planned)

**Evidence tiers.** **[owner]** the owner in chat, 2026-12-11, relayed by the coordinator. **[src]** read at
`56e4a91b`. **[doc]** a research report in `docs/research/2026-12-platform/`. **[inf]** the architect's reasoning.

## Context

[owner, C] *"A consumer section 'who can build this?' lists subscribed manufacturers serving the consumer's location;
with one click the consumer sends the configuration to a manufacturer and sees that manufacturer's approximate price
computed from the manufacturer's own price book."*

The design lives in organization 1 (the consumer platform). The price book, its availability and its defaults live in
organization N. [ADR 0197](0197-the-platform-is-one-shared-schema-of-organizations-isolated-by-row-level-security-org-1-is-the-consumer-platform-and-lemnaria-is-its-own-organization.md)
isolates the two by row-level security: organization 1's context cannot read N's rows, and N's cannot read the
consumer's design. None of the five research reports addresses this [doc: 01–05].

Facts it rests on [src]:

- The catalogue is code shared by every organization (`packages/configurator-domain/src/catalog.ts`); only
  availability and prices are per organization. An item id in a consumer's design means the same item to every
  manufacturer.
- Pricing is I/O-free and takes the book as a parameter (ADR 0062, *"the book is a parameter, not an import"*).
- A contact request already stores a frozen snapshot: the design document and its priced review
  (`contact_submissions.design_document`, `priced`; ADR 0150, ADR 0153).
- The review refuses a design containing something the shop does not supply, one thing at a time (ADR 0148), and the
  submission shares that refusal rule (ADR 0150).

## Decisions

1. **One named operation, *send to manufacturer*, is the only code that runs under two organizations.** It is a
   server operation with its own persistence port, never a general "switch organization" capability. It reads the
   consumer's design under organization 1's context, then reads N's published book, availability and defaults under
   N's context. No `SECURITY DEFINER` function, no `BYPASSRLS` role, and no table readable across organizations is
   added for it.
2. **Atomicity.** Preferred: one transaction that sets organization 1's context, writes the consumer's record, sets N's
   context, and writes the lead, if M18 W0's S0.5 shows a second `set_config` re-scopes the statements after it.
   Otherwise two transactions, N's first, idempotent on a send id that the consumer's record carries, so a retry
   neither duplicates the lead nor loses the record [inf: falsified if S0.5 fails and no idempotency key fits ADR
   0145's retry].
3. **The receiving organization owns a snapshot.** Under N's context the operation writes a frozen copy of the design
   (no write token, no account) and a lead shaped like a contact request: the design document, the estimate (decision
   5), the consumer's contact details as consented (decision 6), and the consent receipt. N's staff see it on their
   existing kitchen pages (ADR 0173, 0180, 0185). The consumer's later edits never reach it; sending again creates a
   new lead.
4. **The consumer keeps a narrow read-back in organization 1**, written at send time: the recipient organization's id
   and display name, the estimate's figure, the unpriced items, the book version's label, the currency, the time, and
   the send id. Organization 1 never reads N again to show it.
5. **The estimate prices what it can and names what it cannot; it never refuses.** It is a new I/O-free domain
   function, separate from the review. For each placement and chosen finish it answers a price from N's book or an
   unpriced line with a reason: `not-offered` (N marks the item unavailable), `finish-not-offered`, or `no-price`
   (N's book has no row for it). The figure covers the priced lines only, and the consumer is told how many items it
   leaves out. **ADR 0148 and ADR 0150 are not changed**: an organization's own customers still meet the review's
   refusal; only the marketplace estimate uses this function.
6. **Consent per recipient** [doc: 03 §2.3, 02 §5.3]. The consumer names each recipient by an explicit action; the
   receipt holds the time, the notice version, the recipient organization and a hash of the design revision sent.
   Never one action for several recipients without a fresh choice each.

## Alternatives considered

- **A platform copy of every manufacturer's book**, readable from organization 1. Rejected: a second source of
  prices that drifts, and every manufacturer's full book reachable from the consumer path.
- **A `SECURITY DEFINER` pricing function** in the database. Rejected: it moves pricing out of the domain package and
  puts a policy bypass on a public path [doc: 01 §3.3].
- **Refusing to estimate a design that holds an item N does not offer** (the review's rule). Rejected: the owner wants
  an approximate price; a consumer's kitchen is rarely all one manufacturer's catalogue [inf].
- **Live read-back** (the consumer's page asks N's current book each time). Rejected: a cross-organization read on
  every page view, and the price would move after sending.

## Open (for the P5 plan; owner questions where marked)

1. **Owner:** an exact figure, a rounded figure, or a range.
2. **Owner:** when the consumer's contact details reach the manufacturer: at send, or when N accepts the lead (with a
   lead fee) [doc: 02 §5.3 recommends on acceptance].
3. Can repeated sends scrape a book? Totals only, no per-line prices to the consumer, a limit per consumer and per
   recipient.
4. Currency and rounding per organization: ADR 0175's 10-lei rounding is Lemnaria's rule.
5. Whether a send is re-estimated when N publishes a new book (ADR 0157 refuses a retry across a change of book for
   an organization's own request).
6. **Owner:** how many recipients per design; whether N can decline; what the consumer sees after withdrawing.
7. Billing of lead fees and featured placement happens outside a merchant of record (Polar and Paddle prohibit
   marketplaces) [doc: 02 §0].
8. **Owner, added 2026-12-11 by the coordinator:** is the estimate shown **before** the send (in the "who can build
   this?" list, as the draft mockups `design/mockups/platform/Builders.dc.html` and `SendLead.dc.html` show) or only
   **after** it? Decisions 1–5 cover after: the only cross-organization read happens inside the send. Before-send
   pricing means an organization-1 request reads every listed organization's published book and availability, so
   decision 1's "one named operation" becomes two (a read-only *estimate for directory* and the send), each
   needing the same no-`BYPASSRLS` scoping, and open item 3 (scraping a book) becomes acute. The owner's words
   ("send ... and automatically ... he will see the approximate price", 2026-12-11) read as after.

## Consequences

- P5 needs: the estimate function (domain), the send port (persistence), the read-back table in organization 1, and
  a lead source marker on N's contact rows.
- The estimate's unpriced list is a new consumer-facing string family (ADR 0095: Romanian source, codes from the
  domain).
- The design copy in N doubles storage per send; designs are small JSON documents [inf].
