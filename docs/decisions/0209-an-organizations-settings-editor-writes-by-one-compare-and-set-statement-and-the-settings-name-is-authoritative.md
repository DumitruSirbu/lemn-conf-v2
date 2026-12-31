# ADR 0209 — An organization's settings editor writes by one compare-and-set statement, and the settings name is authoritative

Status: **Proposed — 2026-12-31.** Two rulings below are the owner's. **Everything else is the architect's decision and is
open to the owner.** It amends no record while it is Proposed.
Date: 2026-12-31
Type: Decision (the architect's design, written by the scribe from the M20 W4 plan; the plan is not on `main`)
Milestone: M20 W4 (parent [M20](../milestones/M20-organization-admin.md) §5.4)

**Evidence tiers.** **[doc]** a dated record. **[src]** read in this tree on 2026-12-31. **[inf]** the architect's
reasoning. The scribe ran nothing. Nothing here had been run against a database when this was written; since then `packages/persistence/tests/migration-0063.live.test.ts` has been run once (2026-12-31, scratch schema, 26 of 26 passed; see the 0063 section of `docs/milestones/M23-owed-database-checks.md`).

## Context

An organization's administrator will edit its display name, languages, notification address and, for a manufacturer, its
shop phone. W4 adds a write on a tenant table, a grant and a personal-data field. This record keeps the reasons for the
shape, because the plan holding them is not on `main`. Only slice S1 (migration `0063`, its grant, its tests and the
runbook) exists on this branch; nothing reads or writes either new column yet.

## Owner rulings (2026-12-30, "go with recommendations")

- **Q1.** `0063` ships first as its own schema-only pull request (ADR 0203's order), then the owner applies it and the
  grant on preview and production, then W4's code merges. [doc: relayed from the plan, not a verbatim quotation]
- **Q2.** The organization name entered in settings is authoritative. This **reverses ADR 0202 Qa's recommendation** (the
  directory name authoritative). ADR 0202 is itself still Proposed, so no accepted ruling is overturned. [doc: relayed]

## Decisions (architect, open to the owner)

1. **Two columns (D1).** `revision bigint not null default 1` (check `>= 1`) and `shop_phone_e164 text`, nullable. The
   phone's check is the E.164 shape and `<> '+37300000000'`. No seeding of Lemnaria's phone (M20 §5.4). `revision` has a
   default and the phone is nullable because `app_provisioning` inserts by a column list that names neither.
2. **`0063` is listed as attended.** The plan expected it to clear the unattended screen and stay out of
   `ATTENDED_MIGRATIONS`. **It does not:** the screen refuses an inline `check (`, so the file is in
   `ATTENDED_MIGRATIONS` [src: `packages/persistence/src/attended-migrations.ts`]. D1's expectation was wrong.
3. **Grant (D2).** `UPDATE (locales, default_locale, display_name, notification_address, shop_phone_e164, revision)` to
   `app_designs`; nothing to `app_provisioning`; no policy change, because `0057`'s one policy already has the same
   predicate in `using` and `with check`. A table-level `UPDATE` is rejected: it would reach the flags.
4. **Order (D3).** ADR 0203's: schema-only pull request first. ADR 0204's apply-then-merge-with-code is rejected: every
   other branch's CI fails on the shared databases from W4's first run until M20 merges.
5. **One statement (D4).** Actor branch, then `update ... where revision = $expected` with the flag predicates in SQL,
   then an audit row conditional on the update. Six outcomes: `saved`, `unchanged`, `stale`, `locked`, `no-row`,
   `actor-refused`. Audit actions `organization-settings-saved` and `organization-settings-read`; details hold closed
   codes and the revision, never a name, address or phone (ADR 0178). Rejected because: two statements are not atomic, and judging the flags
   only in the handler lets a stale read race the owner's flag change.
6. **Body and rules (D5-D8).** The body is `expectedRevision` plus only the changed fields. A field is judged by the
   rules its use needs, and the reader's checks for the new columns are the table's, no stricter. Languages are read-only
   while no host source is set. A body naming a locked field is refused whatever its value. The page loads from an
   audited `GET`, not from the 30 s reader. Rejected because: for D7, accepting an unchanged locked value lets a crafted
   body probe the lock; for D8, the 2026-11-08 unaudited render rests on "no personal data", which is false here (the
   notification address is personal).
7. **Phone (D9, D10).** The flag set gives the constant, otherwise the column, unreadable settings give none. The
   helpers lose their default argument. The launch gate is reduced, not widened: this narrows M20 §7 W4's wording.
8. **Name source (D11).** The settings name, judged after the settings are read, on the mail and job paths with no
   fallback, and on the request path with the directory's name as fallback. A published `brand` override still wins
   (ADR 0202 d5). Accepted residual: the directory name goes stale after a rename.
9. **Panel phone step (D12).** A step "phone" sits between "prices" and "share". It shows exactly when
   `shop_phone_e164` is null, comes from the same settings reading and links to the settings page. This lifts W3's
   must-not "no link to `/settings`" for this one link only. Rejected because: hiding the step once the page is visited
   needs stored state.
10. **Lemnaria's switch (D13).** Owner-run SQL clears only the phone and address flags and leaves
   `uses_deployment_origin` set. Visible effect: its mail gains a From display name and a Reply-To (Q10). Rejected
   because: clearing all three flags makes the panel eligible and, with no canonical host, stops Lemnaria's mail.
11. **Export and restore (D14).** The restore sets `revision = revision + 1`, never the file's value. A record with no
   `shop_phone_e164` key (written before `0063`) leaves the phone as it is; an explicit `null` clears it. Rejected
   because: restoring the file's revision lets a stale tab overwrite the restore.

## Records this wave changes

| Record | Change | State at S1 |
| --- | --- | --- |
| ADR 0163 d1 (one phone constant) | Superseded by a column per organization | **Owed**; still true at S1 |
| ADR 0163 d2, Amendment B item 5 (gate) | Kept; covers every manufacturer (D10) | **Owed** |
| ADR 0202 Qa, d5 (directory name) | Reversed by Q2 | **Owed** as a dated note on 0202; no code reads the name yet |
| ADR 0202 d1, d6 | Kept; the flag or the column decides (D9) | **Owed** |
| ADR 0202 d2 *Known gap* | Kept; made unreachable by D6 | **Owed** |
| W3 plan D1, *Must not* (no `/settings` link) | Lifted for the phone step's one link (D12) | **Owed** as a note on the W3 plan at close |
| ADR 0178, 2026-11-08 amendment (unaudited render only without personal data) | Its premise is false for the settings page: the address is personal, so the page read is audited (D8) | **Owed** |
| M23 W2 D8, W2b D4 and D9 | Name read from the settings, judged after | **Owed** |
| ADR 0178 | Two new audit actions | **Owed**; neither exists at S1 |

No dated note is written on those records at S1: each states what W4's code will do, and at S1 no code does it. They are
owed at the slice that makes them true.

## Open owner questions

Q3 (name equality probe, blocks S5), Q4 (languages read-only), Q5 (address not clearable), Q6 (page read audited), Q7
(drawings and `ro`/`ru` copy), Q8 (database for live proof), Q9 (retire the constant's gate after Lemnaria's switch), Q10
(Lemnaria's switch before the real number exists). Unanswered.

## Consequences

- Until the owner applies `0063` and the grant on both environments, W4's code must not merge (gate E8). Green CI proves
  no grant: the application-role tests run only with `DATABASE_URL`, which CI does not set.
- Once the grant is applied, the application role can update six columns of `organization_settings`, so a session with
  row security off could change them for every organization (see `m18-break-glass.md`).
- A compromised `app_designs` can run arbitrary SQL and so set `app.org_id` (ADR 0197). With the grant it could change
  another organization's `notification_address` or phone even with row security on, which redirects that
  organization's mail and shows a number of the attacker's choosing. [inf]
