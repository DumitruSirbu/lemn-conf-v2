# Pulling published translations into the files

Written with M14 wave W3, 2026-11-30 [the rule: [ADR 0188](../decisions/0188-translations-are-edited-for-every-language-in-the-administration-panel-and-go-live-on-publish-as-an-overlay-over-the-deployed-files.md)
D10 and the security read's S6 and N5; the plan: `docs/milestones/done/M14-translations-management.md`, section 6 and W3 item 6].
**The command has not been run against a live database by its author**: its tests use a counted stand-in for the store and copies of the
files in a temporary directory. The first run against a real environment is the developer's.

**What it is for.** An administrator publishes texts in „Traduceri" and they are live on the next request. The JSON files in git are the typed
baseline and the fallback, and this command brings them up to date **when the developer chooses**. Nothing live waits for it: after the deploy
that carries its commit, each pulled text equals its file text and is inert, so no row's badge and no rendered word changes (plan section 4,
rule 9).

## Run it

```sh
pnpm translations:pull <environment>      # the root script; it runs: pnpm --filter @lemnaria/web run translations:pull <environment>
```

`<environment>` is required and never defaulted: `production`, `preview`, `test` (the names `migrate` takes). The command compares it with the
database the connection string reaches **before it opens a connection**, and refuses a mismatch having read nothing (exit status 1, one line,
no host, no credential).

**The credential is the application role's `DATABASE_URL`, supplied for that one invocation**, as the other runbook commands take theirs:

```sh
(set -a; . ./.env.oneoff.local; set +a; pnpm translations:pull production)
```

- `.env.oneoff.local` is a file of your own that holds `DATABASE_URL=…` for that environment and nothing else, covered by `.gitignore`'s
  `.env*.local`. Do not paste the string into the command: a shell keeps it in its history. The subshell keeps the variable from outliving the run.
- **`.env.prod.local` is never read** by this command or by any script; it is a human-kept record.
- The command also loads the root `.env.test.local`, `.env.migration.local` and `.env.local` **without overriding anything already exported**,
  as `migrate` does. A `DATABASE_URL` that arrives that way names the preview or test database, so `pnpm translations:pull production` then
  refuses: that refusal is the check working.

## What it does

1. Reads the **newest published version's `texts`** and nothing else of the row (no `reviews`, no draft).
2. For each of `ro.json` and `ru.json`, applies each stored text **over the working tree's file, only by keys the file already has**: a text applies
   when it was written over this very file text and passes admission again (plan section 4, rule 1). A stored entry under a key the file lacks is
   ignored, so no key is ever added, removed or reordered (security read B2). **A Catalog row's texts are never written to a file**: they are
   price-book data.
3. Writes `ro.json` and `ru.json` as `JSON.stringify(catalogue, null, 2) + "\n"` in the files' own key order, **only when a text applied**. A run
   with nothing to apply writes nothing, and the three files stay byte-identical; a second run changes nothing.
4. Regenerates `src/messages/ro.d.json.ts` from the Romanian catalogue by JSON serialisation (never by assembling text around a value, so a
   backtick, a comment terminator or a quote in a text cannot break the file; security read N5), in the form next-intl writes it, and writes it only
   when it differs.
5. Prints the **keys** that changed, per language, and the files written. Never a text, a URL, a host or a credential.

It writes `ro.json`, `ru.json` and `ro.d.json.ts` and nothing else. It never writes to the database.

## After a pull

1. **Re-baseline the golden output for the printed keys only** (`apps/web/tests/i18n/golden-output-hashes.ts`), and put the key list in the commit
   message (ADR 0095, Consequences: *"for the changed keys only, with the key list recorded in the commit"*).
2. **Run the web suite.** The wording rules still run over the files (the parity gate, the declaration's freshness, the Romanian-letters lint).
   **A failure of a wording rule is reported to the administrator, and the words are not edited** (owner ruling O-13): the text is theirs, and the
   rule that refuses it is the developer's to explain.
3. Commit through the normal branch and pull request. **`main` is never committed to directly**, and no scheduled job does it (ADR 0188 D10).

## Where the schema stands, as of 2026-11-30

Migrations `0034` and `0035` and their four grants are applied on **test, preview and production** as of 2026-11-30
[coordinator's relay; not re-read by the scribe]. The privilege proof as `app_designs` passed on preview and on
production. Do not re-apply; the procedure for any later table is in
[`applying-a-table-migration-and-its-application-role-grant.md`](applying-a-table-migration-and-its-application-role-grant.md).
The A2-7 restore drill has **not** been run.

## What it costs, said before it is done

- **A developer machine handles a credential that can write** (the application role holds `INSERT` and `UPDATE` where the application needs it;
  security read S6, owner-accepted). The later hardening is a dedicated read-only role for this command and nothing else. The command itself only
  reads.
- The „Descarcă fișierele" fallback (the panel offering the two files for download) is **described, not built**. Until it is, a pull needs a
  developer with a checkout and a connection string.
- A deploy that goes live while a pull's commit is still open changes nothing a customer reads: an unpulled text is still served from the database.

## When it fails

| It prints | Meaning | What to do |
| --- | --- | --- |
| `needs the name of the environment` | No argument. | Name one. |
| `DATABASE_URL is not set` | Nothing was supplied for this invocation. | Supply it as above. |
| `refused: the declared environment "x" is not the database DATABASE_URL reaches (…)` | The label and the database disagree. **Nothing was opened or read.** | Correct the label or the value; never edit the check. |
| `The newest translation version could not be read` | The store answered with no row for the version it named. | Report it; do not retry in a loop. |
| `the pull failed with an unexpected error` | A driver or file failure, whose text is withheld because a driver's error can carry a connection string. | Run it again once; if it repeats, report the time and the environment. |
