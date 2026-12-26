# M23: what it waits for, in one list

Written 2026-12-23. This is the page for the owner. Everything that can be built without a database, a role or a
deployment is built. **Updated 2026-12-26:** W5 is built too. **The branch is not pushed, merged or deployed. Its database part is pull request 39, open; `0056` to `0060` are applied on staging and on M23's test database, not on preview or production. You have ruled on Q1, Q5, Q10, Q15, Q16 and Q17 and approved the
Romanian sign-up texts (all 2026-12-23, relayed by the M18 session).** Every
other recommendation below is "recommended, built on, owner has not ruled". Where this page repeats a detail, the file named
beside it is the record. Gate numbers and commits: [`../STATUS.md`](../STATUS.md).

## A. What only you can do or allow, in this order

1. **Done, except the CI secret:** `lemn_conf_m23_test` exists and, on your direct word, M23 works there. Never use
   `lemn_conf_m18_test`.
2. **Read `0056`, `0057` and `0058`** before they go to preview and production.
3. **Done on the test database (2026-12-23):** `0001` to `0060` (the last on 2026-12-24) and the grants, read back.
4. **Done, except the settings restore drill, which is yours** (a real export from Blob, a new throwaway database; the step
   itself passes on the test database): every database test M23 owes passes there
   ([`M23-owed-database-checks.md`](M23-owed-database-checks.md)).
5. **Done on the test database (2026-12-24, your "Yes, create it"):** the role `app_provisioning` and its grants. Every
   database of the staging project lists the role; it holds grants on `lemn_conf_m23_test` only. **Yours:** the role on
   preview and production, and its variable `PROVISIONING_DATABASE_URL` on a deployment, after every host is mapped there.
6. **Probes P0 to P8 pass on the test database (P6 to P8 with the guard `0060` applied, 2026-12-24).**
7. **Done on the test database (2026-12-24):** `0059`, the sign-up table, and its grants. Preview and production are yours.
8. **Before the merge, apply to preview and then production**: the migrations, the grants and Lemnaria's settings row,
   in the order of the deploy runbook. Before that, list Lemnaria's published overrides of `brand` and of the 18 mail keys
   and of W2's three changed keys (read-only, empty means go on), and check that organization 2's `display_name` is
   exactly `Lemnaria`.
   From the moment `0057` is applied, the emergency script on M18's branch stops at its own check. Use this branch's
   `docs/runbooks/m18-break-glass.md` from then on, also before the merge (the M18 session's report).
9. **Browser tests on the test domain** (E4 DNS, E5 Turnstile hostnames): the sign-up form, the inbox page, the verify page
   at phone size, and one Turnstile answer on a subdomain.
10. **Done on the test database (2026-12-26):** one production build with a host source, two organizations beside
    Lemnaria. No design, link, session, request or mail crossed from one to another. Two points came of it: Q-H-1 below and
    backlog 425.
11. **One real mail send** from an organization's own identity, to see what Gmail does with the display name and the
    Reply-To. Until then that part is inference.
12. **Vercel's Fluid compute setting**, and the figure for the digest route's `maxDuration` (set to 300 in code; its
    comment says that is the default with Fluid compute; nobody has checked Vercel's documentation or your plan).

## B. Open questions, with the recommendation

All are "recommended, built on, owner has not ruled". `§9` is [M23](M23-organization-sign-up.md) §9.

| Question | Recommendation, in one line | Where |
| --- | --- | --- |
| Q1 Which databases | **Ruled yes** ("Yes, create it"): a new empty `lemn_conf_m23_test` on the staging project | §9 |
| Q2 Where sign-up lives | A host of its own, `PLATFORM_SIGNUP_HOST` | §9 |
| Q3 Platform administration | Command line is enough for the tester launch | §9 |
| Q4 Fallback off in production | No, not until G2 | §9 |
| Q5 What a new organization starts with | **Ruled** ("Yes, use the sample"): `SAMPLE_PRICE_BOOK`. You were told two figures are your approximate shop prices: sink cover 200 lei, dish rack 400 lei | §9 |
| Q6 The mockup's extra fields | Trim country, currency, service area and "14 days free" | §9 |
| Q7 Ceiling figures | Sign-up 5 per network and 3 per address a day; availability 60 per network an hour; mail 10 times the per-organization figure (a cap of 400 a day and "fail open" are in the W3 plan) | §9, W3 plan |
| Q8 Privacy notice for other organizations | A placeholder that names the organization, until G2's texts exist | §9, W2 plan §3 |
| Q9 Reuse a slug after 24 hours | Yes | §9 |
| Q10 Accept ADR 0201 (it amends 0197 d5 and 0172 d7) | **Accepted** ("Accept ADR 0201"). You were not told of the two amendments or of the remaining risks; the ADR's status lists them. Say so if any changes your answer | ADR 0201 |
| Q11 Refuse names containing `lemnaria` | Yes, in W5 | §9 |
| Q12 What a suspended organization's visitor sees | A short neutral page in the organization's language, no reason given. Today it is the browser's own "This page isn't working, HTTP ERROR 503". [Picture](M23-Q12-suspended-page.png): "Această pagină nu este disponibilă momentan" / "Te rugăm să revii mai târziu." and "Эта страница временно недоступна" / "Пожалуйста, зайди позже." The words are drafts and none is in the code | §9 |
| Q13 A 5 second limit on the organization lookup | Yes | §9 |
| Q14 Directory outage: other organizations' pages show Lemnaria's texts | Show a neutral error there instead; only Lemnaria's own address keeps its texts. Not built yet | §9 |
| Q15 Choose the password at the confirmation step | **Ruled yes** (you, 2026-12-23, "Yes, at confirmation", relayed by the M18 session). ADR 0201 carries a note with what it changes; read that note with the ADR | §9 |
| Q16 How long the confirmation link works | **Ruled: 24 hours** (you, "yes to all three", relayed by the M18 session) | §9 |
| Q17 Where the terms are accepted | **Ruled: on the confirmation page** (you, "yes to all three", relayed by the M18 session). `0059` carries that shape | §9 |
| W2 Qa, Qb, Qc (which display name is authoritative; the Romanian of two new sentences; the phone hidden when settings cannot be read) | As built | W2 plan §15 |
| W2b-Q1 Reply-To on every non-Lemnaria mail is the organization's address | Yes | W2b plan §16 |
| W2b-Q2 Russian notice and digest copy is an unsigned draft | Yes, with your sign-off before the first Russian organization | W2b plan §16 |
| W2b-Q3 A 5,000 ms mail deadline; no mail during a settings outage | As built | W2b plan §16 |
| The two accepted behaviours of W2b's QA (slow settings under a refused name; the digest's outcome listener) | Accepted, recorded | W2b plan §18 |
| A stranger's company name as a mail's sender name (looks like a bank, or like Lemnaria) | Before public sign-up: send as "Name via <platform>", refuse look-alikes and `@` | this page |
| All organizations share one mailbox's limit of about 400 mails a day | Accept for the testers; a mail provider before public sign-up | W3 plan |
| Mail while the mail counter cannot be reached | It is sent, uncounted ("fail open") | W3 plan |
| While settings cannot be read, every request asks again and waits | Accept for now | backlog 417 |
| A sign-up whose reply is lost reads as "taken" when tried again | Accept: the confirmation mail or the 24 hours settle it | M23, "W5: what the reviews require" |
| Used sign-ups are kept 7 days, without the address or the password | Yes | ADR 0201 |
| The shop's real phone number | Yours to give: the one in the code is a placeholder | `apps/web/src/shop/shop-phone.ts` |
| Accept ADR 0198 and ADR 0202 | 0202 is built on, not ruled | STATUS |
| Q-S4a-1 How many sign-ups a day the whole platform may send a verification mail for | **Answered 2026-12-25: "100 is good"** (relayed by the M18 session). 100 a UTC day (a quarter of the 400 mails a day the one mailbox allows), counted only for a request that would send a mail and answered `503` for everyone past it. Built | W5 plan A10, `limit-policy.ts` |
| Q-S4a-2 What a visitor is told past three attempts for one address in a day | **Today:** "check your inbox", with nothing sent, the same as a first attempt, so the answer reveals nothing. An honest "too many attempts" would reveal nothing the repeat does not already reveal (the visitor has just made the attempts), and would stop a visitor who mistyped their company name three times from waiting for a mail that never comes. **Kept as it is until you answer** | W5 plan §6, As built, W5-S4a part 2 |
| Q-S5-1 The terms and the data processing agreement (added 2026-12-26) | The confirmation page asks people to agree to both and shows neither. **Needed before sign-up is switched on:** the texts, or links to them. When they change, the page says "reload and read them again", which means nothing until there is something to read | W5 plan, As built, W5-S5 |
| Q-S5-2 Three sentences that may be untrue (added 2026-12-26) | (a) A submit that got no answer says "Cererea nu a putut fi trimisă"; it may have arrived. Proposed: "Nu știm dacă cererea a ajuns. Verifică-ți e-mailul înainte să încerci din nou." (b) A confirmation page that is reloaded says the link is no longer valid; it may still be. Proposed: "Deschide din nou link-ul din e-mail." (c) When the terms change, the page says to reload, which would lose the link. Proposed: "Termenii s-au schimbat. Citește-i din nou și bifează acordul." **Kept as they are until you answer** | W5 plan, Still without words |
| Q-H-1 The bare platform domain and deeper addresses show Lemnaria (added 2026-12-26) | `shop.<apex>` that nobody took answers `404`, as designed (SU-6). The apex itself, and `a.b.<apex>`, still answer Lemnaria's page, because the rule covers one label only. Recommended: decide what the apex shows (a platform page, or a redirect to the sign-up host) **before sign-up goes live**; until then point no DNS record of the bare apex at the site | Seen on a production build with a host source |
| Q-S6-1 "Lemnaria" on another organization's host during a database outage (added 2026-12-26) | While the directory cannot be read, a page renders the deployed words with no organization's data (ADR 0188 D3, ADR 0202 decision 1, as designed), and the deployed brand is "Lemnaria". With one organization that is right; with more, another organization's customers would see that name until the database answers. Recommended: a neutral word in that one case, **decided before the second organization is live** | Seen in W5-S6 with every database host refused |

**What was not described to you when you accepted ADR 0201** (its decision 5, *What remains*). Someone who took control of
the public app's process could still, with the new login:

- create any number of new organizations and take their names;
- read and change pending sign-ups, e-mail addresses included, and change used ones;
- see how many organizations exist and when each was created. You were told the login can't read existing organizations'
  data; this is the one exception;
- do everything the app's own login can already do today, which includes signing in as an existing administrator without
  the password. The new login does not add this, and the database guard does not prevent it;
- stop all sign-ups until you repair them, by taking organization ids in advance or by changing the login's own password
  or settings;
- attach a web address nobody has claimed yet to an organization they made. So every Lemnaria address must be registered
  before the login is switched on.

They could not add anything to an existing organization through the new login itself, once the database guard is applied: it passed its tests on the test
database (probe P7) and is on no other database.

## C. Texts waiting for your approval

- **Approved 2026-12-23** (you, "Approve the texts", relayed by the M18 session): the sign-up form's and the mail's
  Romanian, in `apps/web/src/signup/signup-message-proposals.json`. You saw 15 texts word for word (`approved`); the
  other labels and error messages were only described to you (`approved-as-described`).
- **Approved 2026-12-25** (you, relayed by the M18 session): the inbox and confirmation page's Romanian texts, as listed in
  the [W5 plan](M23-W5-sign-up-surface-plan.md) §10, and **the platform's name, Furniture Builder**, on the sign-up pages
  and in the sign-up mail. Lemnaria keeps its own name everywhere else. Not decided: the production domain, the sender
  address, a logo. The name's trademark is not checked.
- **Still to be written and shown to you:** every Russian sign-up text.
- **The Russian ones are not written.** Until they are, a Russian sign-up gets the Romanian verification mail, because the
  Romanian words under `ru` would say the wrong hours (relayed).
- **The terms and their version.** The checkbox text is a placeholder (§2 of the plan).

## D. Before M23 merges

0. **What keeps M23 open after W6** (2026-12-26). In order: your yes to merge pull request 39; this branch then takes `main`
   (points 1 to 3) and its checks run again; the owner's items of part A. The test audit's "cannot fail" findings are all fixed
   ([persistence](../test-audits/2026-12-26-m23-close-persistence.md), [web](../test-audits/2026-12-26-m23-close-web.md)); the files it did not read are backlog 427 and block nothing. Running `platform:org` on preview or
   production is yours alone ([runbook](../runbooks/suspending-an-organization.md)); it has run on `lemn_conf_m23_test` only.

1. **Revert `3f06f390`** (the S0 commit).
2. **Merge M18's final tip only then** (it contains `eb4eb104`; the tip was `1e886d28` on 2026-12-23). `eb4eb104` opens the shared test databases again, and this branch should
   stay refused from them until its own merge. It removes `SHARED_TEST_DATABASE_NAMES`; this branch had added the
   `lemn_conf_m18_` refusal beside it in `packages/persistence/src/migration-target.ts`, and that part goes by hand:
   the file ends as M18 has it. `design-db-restore.md` keeps M18's imported version constant (checked on M18's branch,
   2026-12-23).
   **From that merge on, the code no longer refuses `lemnaria_test` and `lemn-conf-v2-staging`.** Before any live run or
   migration on this branch, check which database `TEST_DATABASE_URL` and `MIGRATION_DATABASE_URL` name: `0056` to `0058`
   must not reach those two while other branches use them.
   **The same merge brings main's PR 35:** a connection that never opened is now repeated under every repeat policy
   except `never`. Read against M23's code, not run: the platform rate-limit store gains the repeat, which is safe since
   no statement ran; provisioning uses `never` and is unchanged; the W3 S1 tests raise failures without a socket cause,
   so they should not change. Re-run `qa-m23-w3-s1-*` and `neon-platform-rate-limit-store.test.ts` after the merge. Any
   test from main that opens the organizations' `NeonRateLimitStore` by URL must open it through `openScopedExecutor`.
3. M18's own gates stay open (restore drills with `0054` and `0055`, your S0.1 on preview and production, option (c));
   see STATUS.
