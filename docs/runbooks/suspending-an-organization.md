# Suspending an organization, and reactivating it

Written in M23 W6 slice S3, 2026-12-26, from [the W6 plan](../milestones/M23-W6-platform-command-plan.md) (D1 to D9) and the code
of `packages/persistence/src/platform-org*.ts`. **The command has been run only against the repository's test database
`lemn_conf_m23_test`, on organizations made for that run. It has not been run on production or preview.** The owner runs it
there, with the owner's credential. No agent runs it on either, sets or reads a variable, or prints a secret
([environments-and-resources.md](../best-practices/environments-and-resources.md): variables and resources are add-only).

## When

An organization has to stop answering for a while: abuse, a dispute, an unpaid account, a mistake in what it published. The
organization and everything it holds stay; only its pages, staff pages and API stop answering until you reactivate it. To remove an
organization is a different act that has no command (backlog 348).

## Before you run it

1. **The credential reaches the database you mean.** The command reads `MIGRATION_DATABASE_URL`, the owner's, and compares the
   environment you type with the database that string names before it connects ([ADR 0169](../decisions/0169-the-migration-commands-refuse-a-declared-environment-the-credential-does-not-reach-and-the-criteria-that-say-so.md)).
   `.env.migration.local` holds production's. For preview, set the variable for that one invocation from a file in a subshell, as
   [environments-and-resources.md](../best-practices/environments-and-resources.md) says, and never edit `.env.migration.local`.
2. **The organization migrations are applied on that database.** `list`, `suspend` and `reactivate` read and write
   `organizations` (migration `0036`); `expire-signups` also needs `organization_signups` (`0059`). Run
   `pnpm --filter @lemnaria/persistence run migrate:status <environment>` first; it must say the database is level.
3. **The deployment reads the host.** `TRUSTED_HOST_SOURCE` must be `host` on the deployment that serves the organization.
   - Absent: no request is resolved by host, every request is the fallback organization's, and a suspended manufacturer is
     never looked at. **The suspension is stored and not enforced there.**
   - Set to anything else, the empty string included: every request is refused with `503` as a misconfiguration, whatever
     the organization.
   - Preview deployments keep the fallback and cannot map hosts, so a suspension is not visible on them either
     ([mapping-an-organizations-hosts.md](mapping-an-organizations-hosts.md)).

   Source-verified, 2026-12-26: `apps/web/src/lib/server/organization/host-source.ts` (`selectHostSource`) and `apps/web/src/proxy.ts`
   (`proxy`: under a `none` source the request is answered without the host check, and `organizationOfProxiedRequest` may still
   ask the resolver, which gives the fallback organization: a fallback suspended by hand can therefore fail pages there).

4. **Read the list first.** The slug you will type is the one `list` prints.

## The commands

The first argument is the environment, always typed, never defaulted. From the repository root:

```sh
pnpm --silent platform:org production list
pnpm --silent platform:org production suspend <slug>
pnpm --silent platform:org production reactivate <slug>
pnpm --silent platform:org production expire-signups
```

Always give `--silent`: without it `pnpm` prints what you typed, the arguments in full, before any script runs and before the
command can refuse them. That echo of the outer `pnpm` cannot be switched off from inside the command and is accepted when
`--silent` is left out, so never paste a connection string, or anything else secret, as an argument.

For preview, the same with `preview`, under the subshell of step 1 above. An environment that is not the one the credential
reaches ends the run before any connection: `MigrationTargetMismatchError`, exit 1. Slugs are DNS labels (lower case letters,
digits and hyphens, at most 63 characters); anything else, and any extra argument, is refused before the command reads a variable.

**Do not follow the advice that ends a mismatch refusal.** The text is shared with the migration commands and its example
names `migrate <environment>`. Never run `migrate` to get past it; set `MIGRATION_DATABASE_URL` for that one invocation as
_Before you run it_, step 1, says, and run `platform:org` again.

## Reading the output

A result or a refusal starts `[platform-org] <database>:`, naming the database the run reached, so read that first; it goes to
standard output. A fault starts `[platform-org] <ErrorName>:` and goes to standard error. A refused argument and an environment
the credential does not reach are faults of this kind. When the server or the driver gave a code, the fault ends with it.

| Line says                                                                                                                                   | Meaning                                                                                                                                         | Exit |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| `suspended organization 7 acme "Acme": active -> suspended.` then a line that servers pick the change up usually within about half a minute | Done                                                                                                                                            | 0    |
| `reactivated organization 7 acme "Acme": suspended -> active.` and the same second line                                                     | Done                                                                                                                                            | 0    |
| `... is already suspended; nothing was written.` (or `active`)                                                                              | A repeat. Nothing was written                                                                                                                   | 0    |
| `suspend refused: ... the fallback ...`                                                                                                     | Organization 2, Lemnaria, answers every unmapped host; suspending it would leave a deployment serving nobody. Nothing was written               | 1    |
| `suspend refused: ... not a manufacturer`                                                                                                   | Organization 1 is the platform's own. Nothing was written                                                                                       | 1    |
| `... refused: ... neither active nor suspended`                                                                                             | The row's status is one this command does not move. Nothing was written                                                                         | 1    |
| `refused: no organization has that slug`                                                                                                    | Nothing was written                                                                                                                             | 1    |
| `refused: the server answered as a database other than the one this run reached by name`                                                    | The statement compared `current_database()` with the name in the connection string and they differ. Nothing was written. Stop and ask the owner | 1    |
| `PlatformOutcomeUnknownError: The outcome of ... is not known`                                                                              | See _A lost reply_                                                                                                                              | 1    |

`reactivate` may reactivate the fallback, so a fallback suspended by hand can be repaired. A display name is printed as a quoted
string with every unprintable character written `\uXXXX`: a name that looks odd here was typed by a stranger. The command
prints no e-mail address, token or sign-up name, and never a connection string.

## What a suspension stops, and what it does not

**Stops** (source-read from [the W1 plan](../milestones/M23-W1-host-gate-plan.md), D9 to D10 and S3; not re-run here): the
organization's pages, its staff pages and its routes answer `503` (a short page for a page, empty for a route) with `X-Robots-Tag: noindex` and write nothing,
the contact form included, so nothing a visitor sends while it is suspended is stored. The `503` is temporary, never a `404`.
During a database outage the proxy lets a request through and the route refuses it, so a page may show the framework's error
instead.

**Does not stop:** the nightly jobs and backups. They list organizations of every status (`statuses: EVERY` in
`backup-designs.ts`, `backup-presets.ts`, `backup-price-dashboard.ts`, the rate-limit prune and the staff-change digest), so a
suspended organization is still backed up. Nothing is deleted: designs, prices, accounts, sessions, hosts and the slug stay, so
the name is still taken and the sign-up form refuses it. A visitor of a page sees two sentences in the language of the address (Q12): the page is unavailable for now, come back later.

**How long it takes.** A server reads the directory at most every 30 seconds (`SNAPSHOT_INTERVAL_MS`), and one measurement
of the change reaching a server took 30.8 s (relayed by the coordinator, 2026-12-26; not re-measured here). Say "about half a
minute", and do not repeat the command because the first look still shows the old page.

## `expire-signups`

Deletes the sign-up rows that are past their time, with the statement the nightly prune uses, and prints counts only: `before`
and `after` as live, expired and consumed rows, and how many it removed. A consumed row is kept for 7 days, so it is not
removed earlier. It is safe to run again. It asks the same database question first, in the same transaction, and a mismatch
aborts it before the delete.

## A lost reply

A change is sent once, and never again by the command. If the reply is lost, empty or unreadable, the line says the outcome is not
known and exits 1: the statement may or may not have been applied. **Run `list`** and read the organization's status. Run the
change again only if the status is not the one you wanted; a repeat of an applied change is harmless (`already`). For
`expire-signups` the same line says to run it again, which is safe, since `list` does not show sign-ups.

## Undo

`pnpm --silent platform:org <environment> reactivate <slug>`. The organization serves again within about half a minute, with its design
and prices as they were, because nothing was removed.

## Related

- [The W6 plan](../milestones/M23-W6-platform-command-plan.md) and ADR 0169 (the environment check).
- [mapping-an-organizations-hosts.md](mapping-an-organizations-hosts.md): how hosts map to an organization and why the fallback is on.
