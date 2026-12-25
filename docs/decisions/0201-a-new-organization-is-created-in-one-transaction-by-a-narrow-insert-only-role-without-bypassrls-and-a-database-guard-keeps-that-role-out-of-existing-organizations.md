# ADR 0201 — A new organization is created in one transaction by a narrow insert-only role without BYPASSRLS, and a database guard keeps that role out of existing organizations

Status: **Accepted — 2026-12-23**, by the owner (M23 gate E6, question Q10): "Accept ADR 0201", answering "Do you
accept ADR 0201, the limited login that creates new organizations?", relayed by the M18 session. It was described to
them as a separate, limited database login that can add a new organization, can't read, change or delete existing
organizations' data, and creates nothing if any step fails. **Not named to them:** the amendments of ADR 0197 d5 and
d9, ADR 0172 D7 and M18 W3 ruling (h); decision 5's *What remains*, including that the role reads and changes every
pending sign-up; decision 6's 7 days. The acceptance does not cover creating the role or `PROVISIONING_DATABASE_URL`: the
owner is asked before either. Built, not connected to the site (`3fe0445c`);
`0060` and the role exist on M23's test database only. Earlier notes below that say "stays Proposed" were true when written.
Date: 2026-12-23
Type: Decision (architect's design for an owner intent)
Milestone: M23 W4 ([plan](../milestones/M23-organization-sign-up.md) §5.4); consumed by M20 W6 (staff invitations)

**Evidence tiers.** **[owner]** the owner, 2026-12-11, relayed by the coordinator. **[src]** read in this tree at
`2bdb50af`; paths under `packages/persistence/src` unless named. **[doc]** a dated record or report. **[inf]** the
architect's reasoning, with the probe that would falsify it (*What stays an inference*).

## Context

The owner chose open sign-up: a manufacturer fills in a form, confirms an e-mail and has a working configurator
[owner, OD-15]. So a public request ends in a new organization with an administrator. Two accepted records stand in the
way.

- ADR 0197 d5 sends the creation of an organization "through a separate role with `BYPASSRLS` that the public
  application never loads" [doc].
- ADR 0172 D7 says the application cannot write `accounts.role`, so every account it creates is a client [doc].

Four facts shape the answer.

- **Creating an organization does not need to cross organizations.** Its id can be drawn first. Every row is then
  written under that id's own context, which the policy allows [inf; P1, P3a].
- **A transaction is one non-interactive HTTP batch.** A statement that matches no row does not stop the next one. A
  statement must raise an error to abort the batch [src: `scoped-executor.ts`].
- **The existing price-book seed updates the draft.** `seedPriceBookStatement` (`price-book-statements.ts:404-442`) needs
  `UPDATE` on `price_book_draft`, so an insert-only role cannot run it [src].
- **The active price book and the active translations are the highest `sequence_number`**
  (`price-book-statements.ts:50`, `translation-statements.ts:41`) [src]. Whoever can insert a version can replace what an
  organization shows.

The measured facts and the census are in the W0 reports:
[Cloudflare and next-intl](../research/2026-12-platform/m23-w0/02-cloudflare-and-next-intl.md) and
[source re-check](../research/2026-12-platform/m23-w0/03-source-recheck-and-census.md).

### Sweep of earlier records

| Record | What it says | How this record treats it |
| --- | --- | --- |
| ADR 0197 d2, d7, d10 | Every statement names its organization; the context is set first; a policy backs both | Kept. Provisioning is one more scoped transaction |
| ADR 0197 d3 | An organization is found by host or kind, never by a literal | Kept |
| ADR 0197 d5 | Creation uses a `BYPASSRLS` role the public application never loads | Would be amended (creation only) |
| ADR 0197 d9 | There are three platform tables | Would be extended by `organization_signups` |
| ADR 0172 D7 | The application cannot write `role`; an injection can still reach staff access through sessions and hashes | Would be amended: a second role may insert it. `app_designs` still cannot |
| M18 W3 ruling (h) | An `OrganizationId` is minted only from a directory row | Would be extended by one minting point |
| ADR 0178, 0162, 0188 | The singletons and translation version 1 are seeded by migrations | Kept for organization 2; a new organization's rows are seeded here with the same literals |
| ADR 0008 | Database roles are created by SQL, owner-run | Kept |
| ADR 0151 | Tests use organizations with id 3 or more | Kept |

## Decisions

### 1. A second role, `app_provisioning`, with no BYPASSRLS

`LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`. It owns nothing. Its connection string is a new,
add-only variable, `PROVISIONING_DATABASE_URL`. **One module reads that variable: the provisioning store.** A census
test fails on a second reader. A deployment without the variable cannot create organizations.

### 2. Exact grants

By column, and nothing else. The [probe's setup file](../research/2026-12-platform/m23-w0/provisioning-probe-owner-setup.sql)
holds the same `INSERT` columns except for the rows marked *new*.

| Table | Grant to `app_provisioning` |
| --- | --- |
| `organizations` | `INSERT (id, slug, kind, display_name)`; `SELECT (id, created_at)` *new*, for the guard of decision 5; `USAGE` on `organizations_id_seq` |
| `organization_domains` | `INSERT (host, organization_id, kind, verified_at, is_canonical)` |
| `accounts` | `INSERT (organization_id, id, email, email_normal_form, email_verified_at, password_hash, role, locale, privacy_notice_version)` |
| `organization_settings` *new* | `INSERT (organization_id, locales, default_locale, display_name, notification_address)` |
| `csp_report_cursor` | `INSERT (organization_id, singleton, last_number)` |
| `catalogue_availability_head` | `INSERT (organization_id, singleton, revision)` |
| `kitchen_defaults` | `INSERT (organization_id, singleton, revision, defaults)` |
| `translation_versions` | `INSERT (organization_id, id, sequence_number, texts, reviews, change_count)` |
| `translation_draft` | `INSERT (organization_id, singleton, revision, changes)` |
| `price_book_versions` | `INSERT (organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id)` |
| `price_book_draft` | `INSERT (organization_id, singleton, revision, changes, base_version_id)` |
| `organization_signups` *new* | `SELECT (id, token_hash, slug, display_name, email, email_normal_form, password_hash, locales, default_locale, consent_version, expires_at, consumed_at, organization_id)`; `UPDATE (consumed_at, organization_id, email, email_normal_form, password_hash)` |

- **`organizations.status`, `is_fallback_for_unmapped_hosts` and `created_at` are left out on purpose.** Their defaults
  are then the only values the role can write: active, not the fallback, created now. Decision 5 depends on the third.
- **The three `uses_deployment_…` flags of `organization_settings` are left out too** (`notification_address`,
  `shop_phone`, `origin`). They default to false. Otherwise the role could create an organization that uses Lemnaria's
  inbox, phone or links.
- **No `SELECT`, `UPDATE` or `DELETE` on any tenant table.** So no seed uses `returning` or `on conflict`.
- The privilege test asserts this exact set as the role itself, in both directions.

### 3. One transaction, guarded first and consumed last

`allocateOrganizationId()` runs `nextval` on the identity sequence as its own statement. A gap after a failure is
harmless. The store mints the `OrganizationId` from that answer.

Then one scoped transaction at the default isolation level, in this order:

1. `set_config('app.org_id', <new id>, true)`, sent by the executor.
2. **The guard.** It locks the sign-up row and aborts unless exactly one live row is found:

   ```sql
   with live as (
     select id from organization_signups
     where id = $signup and consumed_at is null and expires_at > now()
     for update
   )
   select power(case when (select count(*) from live) = 1 then 1 else 0 end, -1) as is_sign_up_live
   ```

   `power(0, -1)` raises `2201F`, the repository's existing abort (`price-book-statements.ts:382`) [src]. The lock makes a
   second submit of the same link wait and then find no live row.
3. `organizations`, then `organization_domains`, then `accounts`, each as `insert … select` from the locked sign-up
   row. The password hash goes from table to table and never passes through the process.
4. `organization_settings`; the singletons; `translation_versions` number 1; `price_book_versions` number 1;
   `translation_draft`; `price_book_draft` with `base_version_id` already set.
5. **Last: consume and erase.** One `update` sets `consumed_at` and `organization_id` and sets `email`,
   `email_normal_form` and `password_hash` to null.

Any error rolls back every step, the consume included. There is no `on conflict do nothing` anywhere: a conflict must
fail the batch, because a skipped insert would leave a partly made organization.

**The price book** is the platform template passed through `stampedWithVersion` (`seed-price-book.ts:92`), inserted by a
new insert-only statement. `seedPriceBookStatement` stays as it is for the owner-run seed.

### 4. A lost reply is settled by reading the sign-up row

The executor's default policy sends a transaction again after a transient failure. Here the call says
`repeat: "never"`.

`consumed_at` and `organization_id` commit together with the organization, so **the sign-up row is the proof**. No write
before the transaction is needed. After a lost reply, a `2201F` or a unique violation, `app_provisioning` reads the row
of this token:

| The row says | The visitor sees |
| --- | --- |
| Consumed, with an organization | Always the redirect to that organization's login: after a lost reply, on a double submit and on a later replay |
| Live, and the slug or host exists in the directory | "This address was taken; start again" |
| Live, and neither exists | "Try again" with the same link. Never "taken" |
| Expired or absent | The expired-link page |

The three cases of the first row look the same in the database, so they get one answer. The redirect holds no secret,
and whoever holds the token created the organization. The answer never depends on the name of a violated constraint.

### 5. A database guard keeps the role out of existing organizations

**The problem.** The role chooses `app.org_id` itself, so the policy accepts any organization it names. Row security
stops an accident here. It does not stop a process that holds the credential. Without a guard, such a process could:

- insert an administrator into any organization, Lemnaria included;
- insert a higher `price_book_versions` number, and so replace Lemnaria's prices;
- insert a higher `translation_versions` number, and so replace Lemnaria's texts;
- map a new host to an existing organization (`organization_domains` has no policy).

The singletons of an existing organization are protected by their primary keys only where the row already exists.

**The guard, recommended.** One `SECURITY INVOKER` trigger function, `before insert for each row`, on **every table with
an `organization_id` that the role may insert into**. When `current_user` is `app_provisioning`, it raises unless the
row's organization was created in this same transaction:

```sql
exists (select 1 from public.organizations where id = new.organization_id and created_at = now())
```

`created_at` defaults to `now()`, which is the transaction's own start time. The role holds no grant to write that
column, so it cannot forge it [inf; P7]. The function reads only `organizations (id, created_at)`, so it needs no
`SECURITY DEFINER`. It raises `P0001`, which a test can tell from a missing grant or a policy refusal, both `42501`.

- Other roles return at once. Client registration and the owner's seeds behave as before.
- The function names the role by a literal. A renamed role would switch the guard off, so the privilege test asserts
  that `PROVISIONING_DATABASE_URL` connects as exactly `app_provisioning`.
- A `before` trigger runs before the policy's check. So for an existing organization this guard answers first, and the
  policy is what refuses a row that names an organization other than the context.
- A catalogue test compares the guarded tables with the tables the role may insert into, both ways.
  *Dated note, 2026-12-23 (scribe; the ADR stays Proposed):* the test must set `organizations` aside. The role may insert
  into it (decision 2's table), and it has no `organization_id`, so the guard's own rule ("every table with an
  `organization_id`") does not reach it; the guard reads it instead.
- It needs an attended migration. These would be the repository's first trigger and first function [src: none in
  `migrations/`]. M18's static migration check and the break-glass runbook must be read against them in W4.

**M20's invitations** insert an account into an organization that already exists, so this guard refuses them. M20 W6
extends the function by one clause: the row's organization and e-mail match a live invitation. M20 writes that in its
own record. This record grants nothing for it in advance.

**What remains, and what the owner accepts.** Whoever controls the public process can still:

- create any number of new organizations, each with its own administrator, and take names;
- read and alter pending sign-ups, e-mails and password hashes included;
- **map a host that nobody has mapped yet to an organization it just created.** So every host that serves Lemnaria must
  be in `organization_domains` before the variable is set on that deployment. The primary key then protects it;
- do everything `app_designs` can do, which includes forging a session for an existing administrator (the accepted
  residual of ADR 0172 D7).

So the guard returns the risk for existing organizations to the level ADR 0172 D7 already accepts. **It does not make a
compromised process safe.** What bounds the rest: one importer module, bound parameters only, tagged-template SQL, the
platform rate limits, the suspend command and security review of W4 and W5.

### 6. Personal data in a sign-up row

- **On success** the e-mail and the hash are erased in the transaction that consumes the row (decision 3). A table check
  enforces it: a consumed row has null `email`, `email_normal_form` and `password_hash`, and an organization.
- **On expiry** (24 hours) the row is deleted, by the nightly prune or earlier by a new sign-up for the same name.
  Personal data of an unconfirmed sign-up therefore lives at most about 48 hours.
- A consumed row keeps its token hash, slug and organization id for 7 days, so an old link still leads to the login. Then
  the prune deletes it, and the link gets the expired-link page.

**An expired row must not hold its name.** The unique index covers unconsumed rows, and an index cannot test the clock.
So the submit deletes an expired, unconsumed row with the same slug in the same batch, before its insert.

**`app_designs` on `organization_signups`:**

- `INSERT (id, token_hash, slug, display_name, email, email_normal_form, password_hash, locales, default_locale,
  consent_version, expires_at)`. Not `consumed_at`, `organization_id` or `created_at`.
- `SELECT (slug, expires_at, consumed_at)`: enough for availability, take-over and prune. **It cannot read back an
  e-mail, a hash or a token hash.**
- `DELETE`. Postgres cannot limit a delete by column or by age, so an injection there could delete pending sign-ups. The
  harm is a repeated form.

### Dated note, 2026-12-23: Q15 is ruled, and what it changes here

The owner ruled that people choose their password when they confirm their e-mail ("Yes, at confirmation", relayed by the
M18 session; M23 §9 Q15). **That accepts Q15 only; this ADR stays Proposed.** The consequences below are the
coordinator's [inf], and decisions 2, 3, 5 and 6 are to be read with them:

- **`organization_signups` has no `password_hash` column.** It leaves both roles' grants on that table, the consume
  statement and the table check. `accounts` keeps its `INSERT (password_hash)` for `app_provisioning`.
- **Decision 3, step 3:** the confirmation request checks and hashes the password before the transaction, and the
  `accounts` insert takes the hash as a bound parameter. The sentence "The password hash goes from table to table and
  never passes through the process" no longer holds.
- **Two submits of one link with different passwords:** the first to commit sets the password. The second finds the row
  consumed and gets the login redirect of decision 4; its password is not stored.
- **Decision 5, what remains:** pending sign-ups no longer expose password hashes. Whoever controls the process at the
  moment of a confirmation still sees that password, as at any login.
- **The link is worth more than before.** For its 24 hours it can set an administrator's password, so it is as powerful as
  a reset link, which ADR 0172 limits to 30 minutes. Whoever submits first holds the account until the address's owner
  resets, and a reset does not undo what they did meanwhile. The owner ruled 24
  hours the same day, told that whoever opens it first gets the account (M23 §9 Q16).

**Dated note, 2026-12-23: Q17 is ruled, and the terms are accepted at the confirmation** (the owner, "yes to all three",
relayed). `consent_version` leaves `organization_signups` and both roles' grants on it (decisions 2 and 6). The accepted
version is a bound input of the `accounts` insert, as the password hash is.

**Dated note, 2026-12-24: from the reviews of `0059`.** Decision 6 says Postgres cannot limit a delete by age. A grant
cannot; a row security policy could, and this table has none, so the accepted risk stands and a later migration can narrow
it. The table refuses a row that expires more than 168 hours after it is made, because the application role may write
`expires_at`; the 24 hours of Q16 stay the code's rule.

**Dated note, 2026-12-24: the role exists on M23's test database, and the guard reads `xmin`.** The owner allowed the role
("Yes, create it"), for `lemn_conf_m23_test`; its connection string is in an untracked file of M23's worktree and is set on no
deployment. **Decision 2 gains one column:** `SELECT (id, created_at, xmin)` on `organizations`, because a trigger that runs
with the caller's rights must read `xmin` to compare transactions (see the note on `xmin` below). Measured as the role:
without the grant `42501`; with it, `xmin = pg_current_xact_id()::xid and created_at = now()` holds for an organization
inserted in the same transaction and not for an existing one. P0 to P5 pass
([report](../research/2026-12-platform/m23-w0/REPORT.md)). P4a shows only that the role cannot read; it no longer shows
isolation by context. **`organization_domains` has no row security**, so a row for an organization created in the same
transaction is accepted there under another context or none [measured]; decision 5's sentence on the policy refusing a
foreign context holds for the other nine guarded tables.

**Dated note, 2026-12-24: limits missing from *What remains*, found by the adversarial test and the review of `0060`.**
*What remains* was not described to the owner at the acceptance (*Status*, *Open*), and neither were these; all are put to
them on M23's owner page. None reaches an existing organization's rows; each needs control of the public process. Whoever
has it can also:

- **stop sign-ups until the owner repairs them.** By inserting organizations under ids ahead of the sequence: a sign-up that
  draws such an id fails on the primary key and creates nothing, and a planted block fails every sign-up until the sequence
  is moved past it [measured for single ids, 2026-12-24, rolled back; the block is inference]. Or, as any Postgres login
  role can, by changing the role's own session defaults, which survive a new password [measured, rolled back], or its own
  password [PostgreSQL's manual, `ALTER ROLE`; not tried]. The guard still refuses in each case;
- **alter used sign-up rows** as well as pending ones, because the `UPDATE` grant is by column and not by row: point one at
  another organization, or mark it unused again [measured, rolled back]. That person then loses the way from the old link
  to the login page. No organization is opened: the store never acts on that reference, and the slug is already taken
  [inference from decision 4's table];
- **read the id and the creation time of every organization**, which the guard and the seeds need. The owner was told the
  login "can't read ... existing organizations' data"; this is the exception.

The guard names the role by `current_user`, so **no role is ever made a member of `app_provisioning` that inherits its
grants**: it would insert under its own name and the guard would let it. The measurements are the test session's rolled-back transactions
on `lemn_conf_m23_test`, recorded only here: `tests/qa-m23-w4-0060*` holds none of these three.

**Dated note, 2026-12-25: P6, P7 and P8 pass on `lemn_conf_m23_test` with `0060` applied** [measured, as the role itself;
[results](../milestones/M23-owed-database-checks.md)]. P6: the batch makes exactly the rows of W4-1, a failure at any
statement leaves nothing, and of two submits of one link one commits. P7: the guard refuses all ten tables for an existing
organization, two transactions that start at one instant included, and accepts a new organization's rows. P8: a commit
whose reply is lost is answered as success. The role holds exactly decision 2's columns. The store refuses a connection as
any other role. The table under *What stays an inference* is to be read with this note.

## Alternatives considered

- **The `BYPASSRLS` role of ADR 0197 d5, loaded by the public process.** Rejected. It would read and write every
  organization's rows. Creation needs none of that.
- **A `SECURITY DEFINER` function owned by the table owner.** The public role would hold only `EXECUTE`, which is a
  smaller surface. Rejected for now. The function would run with the owner's rights, so one mistake in it has the widest
  reach. It would hold the seeds as PL/pgSQL beside the TypeScript the rest of the code uses. The owner's row-security
  standing also differs between databases. It is the fallback if P7 fails.
- **A separate provisioning process or worker.** This is the only option that keeps the credential out of the public
  process. Rejected for the launch: it needs a second deployment, a queue and a waiting page, and the worker would still
  act on what the public process writes. Reconsider before gate G2, or when a second operation needs the role.
- **Owner-approved creation.** Safest, and rejected by the owner: sign-up is open [owner, OD-15].
- **Guarding only `accounts`.** Rejected. It leaves prices, texts and hosts open.
- **Allowing an administrator insert where the organization has none.** Rejected. Organization 1 may have none, so the
  rule would leave it open.
- **A restrictive policy for the role instead of a trigger.** Rejected. `create policy … to app_provisioning` fails on a
  database without the role, it breaks the "exactly one canonical policy" checks, and `organization_domains` has no
  row security to attach it to.
- **Comparing `xmin` with the current transaction.** Rejected. `created_at` says the same with an ordinary column.
  *Dated note, 2026-12-23 (scribe, from the review of W4's early parts; the ADR stays Proposed; recommended, owner has
  not ruled):* that sentence is wrong, and so is decision 5's use of `created_at = now()` as proof of "this same
  transaction". `now()` is the transaction's start time, which two transactions can share, so the equality is not unique
  to one transaction. `xmin` does not say the same: it names the transaction that wrote the row. **Recommended:** guard
  by transaction id, and test it (P7) with two transactions that start at one instant. The guard is not written yet
  (no migration from `0056` is applied); decision 5's SQL is to be read with this note.
- **Letting a missing sign-up row fail through a foreign key.** Works, but gives an error that a real defect could also
  give, and takes no lock first.
- **Recording the drawn id on the sign-up row before the transaction.** Not needed (decision 4), and it adds a write
  that can itself be lost.

## What stays an inference

P0 to P5 **passed on M23's test database on 2026-12-24**
([script](../research/2026-12-platform/m23-w0/provisioning-probe.mts),
[results](../research/2026-12-platform/m23-w0/REPORT.md)). P6 to P8: see the dated note of 2026-12-25.

| Claim | Falsified by |
| --- | --- |
| The role is narrow and owns nothing | P0 |
| `nextval` works for it over Neon HTTP | P1 |
| An explicit id does not collide with a later default id | P2 |
| The insert-only seed passes every policy and grant | P3a; P3b shows today's seed statement is refused |
| A foreign or missing context is refused by policy | P4a, P4b, P4c |
| The probe role holds exactly the probe's set (it has one probe-only `SELECT` and lacks the rows marked *new*) | P5 |
| `app_provisioning` holds exactly decision 2's set | W4's privilege test, owed |
| The guard statement aborts the whole batch, and a second submit waits and then aborts | P6, owed: written in W4, because `organization_signups` does not exist yet |
| The trigger allows a seed into the new organization and refuses each guarded table for an existing one, under `SECURITY INVOKER` | P7, owed in W4 |
| A commit whose reply was dropped is reported as success | P8, owed in W4 |

## What this would amend

Accepted 2026-12-23. The dated notes on these records are written by the scribe with W4's close:

- **ADR 0197 d5:** creating an organization uses `app_provisioning`, without `BYPASSRLS`, inside the public application.
  Reconciling billing and purging keep d5's text.
- **ADR 0197 d9:** `organization_signups` is a further platform table. (The counter table of d13 comes from M23 W3 and
  does not depend on this record.)
- **ADR 0172 D7:** the application's own role still cannot write `role`. A second role may insert it, for an
  organization's first administrator. Promoting an account stays an owner act.
- **M18 W3 ruling (h):** the provisioning store is a second place that mints an `OrganizationId`, from the sequence.

## Open

- The ADR is accepted, but the residual in decision 5 was not described to the owner. It is put to them on M23's owner
  page.
- The 7 days of decision 6 is a proposal. No rule requires that figure.

## Consequences

- Open sign-up works without any role that can read across organizations.
- W4 carries two migrations: the sign-up table, and the attended guard.
- Every later table that a new organization needs a row in must be added to the seed, the grant, the guard and the
  privilege test. The tests of decisions 2 and 5 fail until it is.
- The database refuses what M20's invitations need until M20 says, in its own record, why it may.
