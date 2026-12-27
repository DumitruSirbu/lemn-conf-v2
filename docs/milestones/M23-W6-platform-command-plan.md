# M23 W6: the platform command, the whole journey, and the close

Written 2026-12-26 at `b1a0e49e`. Parent: [M23 plan](M23-organization-sign-up.md) §7 row W6, criteria W6-1 to W6-3.
Review tier: **Light by the parent plan; raised to logic and security for the command**, because it writes on production.

**Not in this wave.** The page a visitor sees on a suspended organization's address (Q12): it needs the owner's answer, so
the empty `503` stays. A web administration (backlog 342). Deleting an organization (backlog 348). Pushing, merging,
or running the command anywhere but `lemn_conf_m23_test`.

## 1. Decisions

| # | Decision | Why |
| --- | --- | --- |
| D1 | `pnpm platform:org <environment> <action> [slug]`. Actions: `list`, `suspend <slug>`, `reactivate <slug>`, `expire-signups`. No default for any argument; an extra argument, an unknown action, or a slug given to `list` or `expire-signups` is refused | A guess here writes on the wrong shop |
| D2 | Connects as the owner by `MIGRATION_DATABASE_URL`, after `assertDeclaredEnvironmentReaches` (ADR 0169). **The expected database name is also a condition inside each statement** (in one transaction with the reused prune for `expire-signups`), so a wrong database writes nothing. Every line names the reached database | §8's W6 focus: a command that runs against the wrong database. Over HTTP a separate `current_database()` query proves nothing about the next request |
| D3 | `suspend` and `reactivate` are **one statement each**, which locks the row, decides and writes, and answers the row before and after. Only `status` is written | Two statements can disagree, and a reader between them sees a state the command never reported |
| D4 | `suspend` refuses: an unknown slug; the fallback organization (W6-1); an organization that is not a `manufacturer` (organization 1 is the platform's own); a status other than `active` or `suspended`. `reactivate` refuses an unknown slug and a status other than those two, and **may** reactivate the fallback | The fallback is refused so that no deployment serves nobody. A fallback suspended by hand must be repairable |
| D5 | Already in the asked state: nothing is written, the line says so, exit 0. A refusal exits 1 and writes nothing | A repeated command is not a fault |
| D6 | A write is sent **once**. A lost reply says the outcome is unknown and to run `list`; it never says "nothing changed" | The rule of ADR 0201 d4 |
| D7 | A stranger typed the display name, so it is printed as a JSON string with every character outside printable text escaped (control, bidi, zero-width). No e-mail, token or sign-up name is ever printed; `expire-signups` prints counts only (live, expired, consumed; before, removed, after) | Terminal escapes, and personal data in a session record |
| D8 | `expire-signups` runs the nightly prune's own statement (`pruneExpiredSignUpsStatement`), not a second one | One rule for what is expired |
| D9 | The line after a change says that servers follow "usually within about half a minute"; the journey polls for 60 s | The snapshot is refreshed every 30 s, and a server was seen to follow after 30.8 s |
| D10 | The journey has **its own Playwright config** and server, on its own ports, reusing `tests/e2e-signup/support`. Its mail goes through the real Gmail adapter to a local double that the preload redirects to; invented credentials; every other outside host refused | The fake sender cannot be read from a production build, and no run has yet followed a link out of a mail |
| D11 | The modules are not exported from the package's `index.ts`, and a test pins it | The web app must not be able to suspend an organization |
| D12 | `expire-signups` never runs live beside a browser suite of the sign-up | It deletes every expired row of the database, and those suites plant some and take no lock |

## 2. Slices

**S1 The command** (persistence). `src/platform-organization-statements.ts`, `src/platform-organization.ts` (parse, run,
describe), `src/platform-org.ts` (the CLI), package and root scripts; unit tests; a live test on `lemn_conf_m23_test` with
organizations it makes (ids of 3 and more).

**S2 The journey** (web tests only). One organization through the real pages, and Lemnaria beside it:

1. submit the form on the sign-up host; read the mail from the double; its sender name, one recipient, and link; open **that** link;
2. confirm; sign in on `<slug>.lemnaria-e2e.test` with the chosen password;
3. publish a price that differs from the template's, through the staff pages;
4. open the configurator on the new host as a visitor with no session, and read the price of a kitchen: the published one;
5. the same kitchen on Lemnaria's side keeps Lemnaria's price; organizations 1 and 2 unchanged by content;
6. suspend it with **S1's command**: `503` within the snapshot's interval; reactivate: serves again, its design and price kept.

**S3 The runbook** `docs/runbooks/suspending-an-organization.md`: when, the exact commands for each environment, how to
read the output, what a suspension stops (pages, staff, leads) and does not (the nightly jobs and backups), the lost reply, and
how to undo.

**S4 The close.** The censuses of M-3 and M-4 run and are quoted. The test audit (W6-3) over M23's test files.
Q12 goes to the owner with a picture.

## 3. What QA must try

Another environment's label; a string whose database name reads differently to two readers; a slug with case, spaces,
quotes, a leading dash or SQL; `suspend` of the fallback, of organization 1, of a status nobody knows; two suspends at once;
a suspend against a reactivate; a reply that is lost, empty or doubled; a display name of escape codes; a failure whose
message or `cause` holds a connection string; `expire-signups` with a live row beside expired and consumed ones.

## 4. Result (2026-12-26)

Built in `d2b5f286` (command), `9bafc123` (journey), `fe5859b3` (QA's five findings), `2b2ca63d` (logic and security reviews: nothing of
high severity, no blocker) and `61a7c9e1`, `3f1fee75` (audit). All runs were on this machine and on `lemn_conf_m23_test`.

| Criterion | State |
| --- | --- |
| W6-1 | Met. Unit tests, and 50 live tests with real row-lock waits. Not run live: reactivating a suspended fallback, since organization 2 is never touched |
| W6-2 | Met. Step 5 compares two new organizations. **Lemnaria's price is not proved by the journey:** every one of organization 2's 114 books on that database is unreadable, so its visitor is shown no price, before and after. No app code and no spec of `tests/e2e` changed in this wave |
| W6-3 | Met by ADR 0152 Amendment A: every "cannot fail" finding is fixed. Not every file was read (backlog 427) |
| M-3, M-4 | Green, and each goes red on a planted reader; the Turnstile host was missing from the census until `3f1fee75`. Not seen: a mail factory passed by reference |

**Changed from the plan.** D10: Lemnaria's side alone could not carry step 5, so a second organization signs up. A server was seen to
follow a suspension after 4 to 28 s and a reactivation after about 30 s.

**The audit.** Persistence: 50 of 148 files read; two tests that could not fail are fixed and proved under their mutations; one
near-duplicate kept, since the inputs differ. Web: 35 of 454 files read (12 in full), all 361 unit files run
under mutation; five tests that could not fail are fixed in `3f1fee75`, and a sixth found after it is fixed too, each proved under its mutation. Reports:
[persistence](../test-audits/2026-12-26-m23-close-persistence.md), [web](../test-audits/2026-12-26-m23-close-web.md).

**Learned.** `next start --hostname 127.0.0.1` makes Next take its own rewrites for another site's behind the https front (a `500` for an
unmatched page); `--hostname localhost` does not.
