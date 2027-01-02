# M20 W4 — Settings: dispatch plan

> **STATUS: PLANNED, 2026-12-30. Nothing is built, and no W4 code starts until W3 closes** (one wave at a time; W3's S3a,
> S3b and S5 are open, and S4b below needs W3's panel). **Branches:** S1 is cut from `origin/main` on a branch of its own and
> merges as a schema-only pull request (D3). After that merge, `main` is merged into `claude/m20-w3-w4`, and every later slice
> is built there. Parent: [M20](M20-organization-admin.md) §5.4, §6 row W4, §7 W4, §9 Q4 and Q9. **Tier: Full + security +
> visual** (raised from M20 §6's "Full + visual": the wave adds a write on a tenant table, a grant, and a personal-data field).
> Gate E8 applies: `0063` and its grant are applied on preview and production before any code that reads them merges.
> Nothing here was run, and no database was read.
>
> **Update, 2026-12-31.** S1 (migration `0063`, the grant runbook, tests, and ADR 0209 as Proposed) was committed locally at
> `aacb0468` on branch `claude/m20-w4-s1-schema`, and is not pushed. It started before W3 closed, at the coordinating
> session's request, as an exception for this slice only; S2a onward still waits for W3. `0063` is an attended migration
> (D1 expected otherwise). The scratch-schema test `migration-0063.live` ran once on 2026-12-31 on `lemn_conf_m23_test`
> (26 of 26 passed; commit `223ccc55` on `claude/m20-w4-s1-schema` records it), so the table checks and a repeated apply of
> the SQL are shown there. The grant and the row security are still unproven (the application-role and privilege tests
> have not run), and the runner's forget-the-ledger path was not run.
>
> **Update, 2027-01-01.** S1 is merged: PR #49, merge `8cd53f3e` on `main`, mergedAt 2027-01-01T09:27:21Z; its checks were
> 26 passed, 6 skipped (read with `gh`). It was pushed with `--no-verify` on the owner's yes (e2e gates lacked
> `TEST_DATABASE_URL` locally). `0063` and its six-column grant were applied on preview and production on 2027-01-01 and read
> back as the runbook expects (`docs/STATUS.md` section 1, relayed from the coordinator; that line does not claim
> row security), so E8 is met for S1. `main` is merged into `claude/m20-w3-w4`. M22 W2 has since taken `0064` to `0067`
> (PR #51), so the next new number is `0068`.
> `main`'s push run 53119264746 for the merge was still in progress when last read: staging is not claimed to hold `0063`.

**Evidence.** **[src]** read in this tree at `1318013f` (or `origin/main` `7a67280d`), with file:line. **[doc]** a dated
record. **[inf]** the architect's reasoning, with what would falsify it.

## 1. Goal and scope

An organization's administrator edits its display name, its languages and default language, its notification address and,
for a manufacturer, its shop phone, on `/[locale]/staff/settings`. Each save is a compare-and-set with one audit row. The
phone becomes per organization (ADR 0163 d1 superseded), and the name in the brand, the header and the mail sender comes
from the settings row.

**In:** migration `0063` and its grant; the reader, fake, export and restore for the new columns; the write and its audit
actions; the API and page; phone resolution; the launch gate's reduction; the getting-started panel's phone step (W3 D1);
the name source; the runbook for Lemnaria's switch.
**Out:** the logo (W5), the team page (W6), colours, currency, custom domains (M20 §2), a write to `organizations`, and any
change to the `uses_deployment_*` flags by the application.

**Must not happen**
- `app_designs` gains a write on a flag, on `organization_id` or on any column of `organizations`; `app_provisioning` gains
  any `UPDATE`.
- A save at a stale revision writes the row or an audit row. A refused save of any kind writes neither.
- An audit detail holds a name, an address, a phone number or any free text (ADR 0178, *Staff audit actions*).
- A flagged field, or a phone sent for the consumer organization, is written, whatever the request holds.
- A save that passes leaves the organization unable to send mail. This covers a name the mail rule refuses, an address that
  is not a plain mailbox, and a row the reader cannot read back.
- Lemnaria's `tel:` link, WhatsApp link, phone text, brand, mail and e2e change (M-1). A page of organization A shows
  Lemnaria's number, or B's name or number.
- A language change answers `404` on a page that answered `200` before it. The one exception is ADR 0202's accepted case:
  for up to 30 s after a language is withdrawn, a process that still holds the old row may answer `404` for it.
- The reader serves a revision older than one this process has just saved.

## 2. Facts this plan rests on [src]

| Fact | Where |
| --- | --- |
| The next migration is `0063`. `origin/main` ends at `0062`, and no local or remote branch holds `0063` or later (checked on every ref, 2026-12-30). No branch holds ADR `0209` or later | `packages/persistence/src/migrations/`; `git ls-tree` over all refs |
| `organization_settings` has one policy, `as permissive for all`, with the same predicate in `using` and `with check`. **UPDATE is therefore already permitted within the organization, and it cannot move a row to another one**, so no policy change is needed | `0057_create_organization_settings.sql:68-70` |
| `app_designs` holds table-level `SELECT`, which also covers new columns and the `where` and `returning` of an update | grants runbook `:2980` |
| `app_provisioning` inserts the settings by a column list that names no `revision` and no phone. So `revision` needs `not null default`, and the phone must be nullable | grants runbook `:3308`; `provisioning-sign-up-statements.ts:126-133` |
| Organization 1's notification address is `null` (its `0057` seed names none) | `0057…sql:56-58` |
| The unattended screen accepts `add column if not exists` without a function call in the clause. `ATTENDED_MIGRATIONS` is checked in both directions | `migration-safety.ts:491-517`; `attended-migrations.ts:1-25` |
| CI runs on pull requests to `main` and on pushes to `main`. Each persistence job migrates its own `lemn_conf_ci_*` database, and the e2e jobs migrate `lemn-conf-v2-staging` | `ci.yml:14-21, 249, 290, 566, 667`; ADR 0208 |
| A checkout older than the database's ledger is refused ("checkout is older than the database") | `migration-plan.ts:57-75` |
| The privilege test and the application-role tests run only with `DATABASE_URL`, which CI does not set. **Green CI proves no grant** | `application-role-privileges.test.ts:282, 1519`; `rls-on-conflict.application-role.test.ts` (header) |
| The read statement and the export name their columns, so a database at `0063` changes nothing that `main` reads | `organization-settings-statements.ts`; `price-dashboard-row-statements.ts:149-165` |
| The reader holds 30 s on `globalThis`. A late answer replaces the entry only if its ask is newer | `organization-settings-reader.ts:16, 226-235, 350-371` |
| A dashboard write is one `with` statement: actor branch (a live administrator of this organization), compare-and-set, audit row. "A save that changes nothing writes nothing." | `kitchen-defaults-statements.ts` (`saveKitchenDefaultsStatement`); `api/staff/prices/defaults/route.ts` |
| The audit labels are a `Record` over every action, so a new action does not type-check until it has a label. The audit rows also switch over the actions | `i18n/content.ts:1703` (`resolveStaffAuditCopy`); `staff-audit-rows.tsx:145`; `staff-audit-dashboard-details.ts:59` |
| `settings` is a page name with capability `organization.manage`, and it is in the proxy's staff list. But `StaffPage` and `BUILT_STAFF_PAGES` lack it, so `staffPathOf(…, "settings")` does not compile today and navigation does not link it. The nav labels sit beside `staffShell.navPresets` | `staff-pages.ts:34`; `proxy.ts:74`; `staff-paths.ts:11`; `staff-page.ts:34-46`; `ro.json:1208`; `content.ts:1499` |
| An unaudited page render rests on "the rows hold no personal data". The notification address is personal | ADR 0178 amendment 2026-11-08; `design-db-restore.md:621-626` |
| The phone helpers default to Lemnaria's constant, and the presentation carries only a boolean | `shop-phone.ts:15, 20, 26`; `organization-presentation-of-request.ts:79` |
| The mail name is read from the directory entry and judged before the settings. The request path passes the directory's name. The mail preview takes its name from `readMailIdentity` | `organization-mail-identity.ts:132-133`; `i18n/request.ts:90-94`; `translation-handlers.ts:533-538` |
| Lemnaria's mail has no From display name and no Reply-To because its address flag is set | W2b plan D4, D7 [doc] |
| The name and address rules that mail needs live in the web app | `mail/usable-mail-display-name.ts:35`; `lib/server/mail/plain-mailbox.ts:45` |
| Sign-up writes both names from the same column, so they are equal at birth. `0057` seeded Lemnaria's settings name from its directory name | `provisioning-sign-up-statements.ts:56-57, 129-130`; `0057…sql:53` |
| Staff Russian copy uses *ты*: 31 staff keys and 30 price-dashboard keys match a *ты* form, and none matches a *вы* form. W3's unbuilt panel drafts use *вы* ("Проверьте", "Отправьте") | a count over `messages/ru.json`, 2026-12-30; W3 plan §4 |
| No mockup draws the settings page. `platform/OrgBranding.dc.html` draws a logo, a colour and "where requests go" | `docs/design/mockups/platform/` |

## 3. Decisions (2026-12-30, architect; each open to the owner)

| # | Decision | Alternatives rejected |
| --- | --- | --- |
| **D1** | **`0063` adds two columns**: `revision bigint not null default 1` (check `>= 1`), and `shop_phone_e164 text` (nullable). The phone's check is the E.164 shape `^\+[1-9][0-9]{6,14}$` **and** `<> '+37300000000'`. It is only `add column if not exists`, so it is expected to clear the unattended screen and stay **out** of `ATTENDED_MIGRATIONS` [inf]. S1 runs `migrate:unattended-check` and lists the file only if the check refuses it | Seeding Lemnaria's phone: M20 §5.4 forbids it. A `char_length` check: it is a function call, which the screen refuses. Domain rules in SQL: two copies of one rule |
| **D2** | **Grant:** `GRANT UPDATE (locales, default_locale, display_name, notification_address, shop_phone_e164, revision) ON public.organization_settings TO app_designs;`. Nothing for `app_provisioning`. No policy change (§2) | A table-level `UPDATE`: it would reach the flags |
| **D3** | **The order is ADR 0203's.** First a schema-only pull request from `origin/main`: `0063`, its tests and the runbook section, with no reader. Then the owner applies it and the grant, on preview and then production. The W4 code merges after that (E8). Q1 | ADR 0204's apply-then-merge-with-code: every other branch's CI fails on the shared databases from W4's first PR run until M20 merges (`migration-plan.ts:57`) |
| **D4** | **The write is one statement**: actor branch, then `update … set <named fields>, revision = revision + 1 where revision = $expected`, with the flag predicates **in SQL** (`and not uses_deployment_shop_phone` when the phone is named, and the same for the address), then an audit row conditional on the update. **Six outcomes:** `saved` (revision + 1, one audit row); `unchanged` (every named field equals the row **at the expected revision**: nothing written, same revision, no audit row); `stale` (the revision moved, even when the values would be equal); `locked` (a flag); `no-row`; `actor-refused` (no live administrator of this organization). Zero rows does not always mean stale. Audit action `organization-settings-saved` (27 characters, within `0020`'s 32), with detail `{changedFields: closed codes, revision}`. The write is a port of its own, so the reader's port (used by the proxy) gains no write method | Two statements: they are not atomic. Judging flags only in the handler: a stale read races the owner's flag change |
| **D5** | **The body is `expectedRevision` plus only the fields being changed**; an absent field is unchanged. Only the phone may be cleared (`null`). The address may not be cleared, but an address that is already `null` (organization 1) may stay so. **A named field is judged by the rules its use needs**, not only the table's. Name: `isStorableOrganizationName` **and** `isUsableMailDisplayName`. Address: ≤254 characters and `asciiMailboxOf` defined. Phone: `normalisePhoneNumber`'s normal form and `isLaunchReadyShopPhone`. Languages and default: `judgeLanguageSelection` over `routing.locales`. **The reader's checks for the new columns are the table's, no stricter**, because one failed check makes the whole row unreadable, which stops mail and hides the phone | A whole-row `PUT`: it would always name locked fields (D6, D7). Clearing the address: the contact page closes and mail stops silently (Q5). The domain phone rule in the reader: a row the owner wrote would turn unreadable |
| **D6** | **Languages are read-only while the deployment has no host source** (`host-source.ts:29`). The server refuses a body that names `locales` or `defaultLocale` then. Without a host source the proxy enforces nothing but the layout answers `404`, so narrowing Lemnaria's list would `404` its `/ru` pages (ADR 0202 d2, *Known gap*). Q4 | Allowing it with a warning: the `404` is the outcome M-1 forbids |
| **D7** | **Locked fields.** The address is locked where `uses_deployment_notification_address` is set, and the phone where `uses_deployment_shop_phone` is set. The origin has no field. A locked field is drawn read-only with a note. A body that **names** a locked field is refused with no write, whatever its value. The consumer organization has no phone field, and a body naming the phone is refused | Accepting an unchanged locked value: a crafted body can then probe the lock |
| **D8** | **The page fills its form from `GET /api/staff/settings`, which reads the store directly and is audited** (`organization-settings-read`, detail `{revision}`, fail closed). It does not use the 30 s reader, which can hold an old revision. The page render reads nothing personal. A `409` answer carries no row; the screen keeps what was typed and offers to reload. `GET` and `PUT` take the same admission and buckets as `api/staff/prices/defaults` (ADR 0187: staff are exempt from the customer limits). Q6 | The 2026-11-08 unaudited render: its premise, "no personal data", is false here |
| **D9** | **Effective phone:** the flag set gives `SHOP_PHONE_E164`; otherwise the column; unreadable settings give none (ADR 0202 d1). The presentation carries `shopPhoneE164: string \| null` in place of `isShopPhoneShown`. **The three helpers lose their default argument**, so a call site that was missed no longer compiles instead of showing Lemnaria's number | Keeping the defaults: a missed site renders Lemnaria's number under A |
| **D10** | **The launch gate is reduced, not widened.** The write and the table both refuse the placeholder, so only a flagged organization can show it, and the existing check of the constant covers every manufacturer. A text test pins `0063`'s literal to `SHOP_PHONE_PLACEHOLDER_E164`. A manufacturer with no phone fails no gate (Q9). This narrows M20 §7 W4's wording; it is recorded in ADR 0209 | A gate that reads every organization: a cross-organization read with a production credential inside a gate (ADR 0163 d2 kept the gate static) |
| **D11** | **Name source.** Request path: the settings name when it was read, otherwise the directory's. Mail and job paths: the settings name; unreadable settings still send no mail, so there is no fallback there. `mailIdentityOf` judges the name **after** the settings are read; the mail preview follows it through `readMailIdentity`. A published `brand` override still wins (ADR 0202 d5). This reverses ADR 0202 Qa's recommendation, as M20 §5.4 already says; ADR 0209 records it, Proposed. Q2, Q3 | Keeping the directory authoritative: it needs `app_designs` to write `organizations`, which has no row security |
| **D12** | **Panel step "phone"**, between "prices" and "share". It shows exactly when `shop_phone_e164` is null, comes from the same settings reading (no new read), and links to `staffPathOf(locale, "settings")`. This lifts W3's must-not "no link to `/settings`" for this one link. The flags are all false for an eligible organization (W3 D4), so the column is the effective phone | Hiding the step once the page is visited: that needs stored state |
| **D13** | **Lemnaria's switch (owner-run SQL; runbook written in S2c):** copy the real number and address into the row, bump `revision`, and clear **only** `uses_deployment_shop_phone` and `uses_deployment_notification_address`. `uses_deployment_origin` stays set, so W3 D4 keeps Lemnaria out of the panel and its mail keeps an origin. The table refuses the placeholder, so the switch cannot run before the real number exists. **Visible effect:** with the address flag cleared, Lemnaria's mail gains a From display name and a Reply-To (W2b D4, D7), so its mail changes. Q10 | Clearing all three flags: the panel becomes eligible, and with no canonical host Lemnaria's mail stops |
| **D14** | **Export and restore.** The export adds both columns. The restore sets `revision = organization_settings.revision + 1`, never the file's value, so an older tab's compare-and-set cannot succeed. A record with no `shop_phone_e164` key (written before `0063`) leaves the phone as it is. An explicit `null` clears it | Restoring the file's revision: a stale tab could overwrite the restore |

## 4. Records this wave changes (sweep of `docs/decisions/`, 2026-12-30)

| Record | Says | Now | How |
| --- | --- | --- | --- |
| ADR 0163 d1 | The shop's phone is one constant | **Superseded**: a column per organization; the constant remains the deployment's value behind the flag | ADR 0209; dated note on 0163 |
| ADR 0163 d2, Amendment B item 5 | The gate refuses the constant | **Kept**, and it now covers every manufacturer by construction (D10). Once Lemnaria's flag is cleared, the constant is unused and still red: Q9 | Dated note |
| ADR 0202 Qa, d5 | Directory name authoritative (recommended, built on) | **Reversed** (D11). 0202 is still Proposed, so this asks the owner rather than overruling a ruling | ADR 0209; Q2 |
| ADR 0202 d1, d6 | Unreadable settings hide the phone; the flag decides | Kept; the flag or the column decides (D9) | Dated note |
| ADR 0202 d2, *Known gap* | No host source: the layout `404`s an unoffered locale | Made unreachable by D6 | Dated note |
| M23 W2 D8, W2b D4 and D9 | The name is read once, from the entry, and judged before the flags | The settings name, judged after the settings are read (D11) | ADR 0209 |
| ADR 0164 d4 and Amendment A | No display name on the wire | Unchanged by W4. W2b §18 says Amendment B is owed; only Amendment A is written [src]. D13 would show Lemnaria a display name | Not W4's; noted |
| ADR 0188 | `brand` overlay | Unchanged: an override still beats the saved name | Criterion in S5 |
| ADR 0178 | Closed audit list; unaudited render only without personal data | Two new actions; the page read is audited (D8) | ADR 0209 |
| ADR 0197 d2, d3 | Statements name their organization; RLS is the backstop; no literal ids | Kept: the write takes its id from the scope, and flags, never a slug, mark Lemnaria | — |
| ADR 0203, 0204 | Migration order | 0203's pattern chosen (D3) | Q1 |
| W3 plan D1, *Must not* (no `/settings` link) | Phone step deferred to W4 | Built here (D12); the must-not is lifted for that link only | W3 plan note at close |

No record is overturned silently. ADR 0209 is **owed, Proposed**, and written by the scribe at S1's dispatch.

## 5. Drawings and new copy (owner approval, Q7)

```
Settings, 390 x 844, a manufacturer's administrator  | 1440 x 900: the same fields in one 640 px column,
+--------------------------------------+             | under the staff frame's navigation (with "Setări")
| [=]  Atelier Nord                    |             |
| Setări                         (h1)  |             | Lemnaria (flags set): the e-mail and phone fields
| Numele afacerii                      |             | are text, not inputs, each with the note
| [Atelier Nord.....................]  |             | "Setat de platformă. Nu se poate schimba aici."
| Apare în antetul site-ului și ...    |             |
| Limbi oferite   [x] Română [x] Русский             | No host source: the languages are text, with
| Limba implicită (o) Română ( ) Русский             | "Limbile nu pot fi schimbate deocamdată."
| E-mail pentru cereri                 |             |
| [office@atelier-nord.md..........]   |             | Consumer organization: no phone field.
| Telefonul magazinului                |             |
| [+373 69 123 456.................]   |             | A refusal is shown under its field. A conflict
| Clienții te sună sau îți scriu ...   |             | shows a banner with [Reîncarcă] above [Salvează].
| [ Salvează ]                         |             |
+--------------------------------------+             |

Getting-started panel with three steps (W3 drawing, extended)
390 x 844: one column              | 1440 x 900: three columns in one card
| Primii pași              (h2) |  | | Primii pași                                                      (h2) |
| 1 Revizuiește și publică ...  |  | | 1 Revizuiește și publică  | 2 Adaugă telefonul     | 3 Trimite linkul   |
|   [ Deschide prețurile ]      |  | |   prețurile               |   magazinului          |   clienților       |
| 2 Adaugă telefonul magazinului|  | |   [ Deschide prețurile ]  |   Clienții te vor ...  |   https://atelier- |
|   Clienții te vor putea ...   |  | |                           |   [ Deschide setările ]|   nord.example.md/ro|
|   [ Deschide setările ]       |  | |                           |                        |   [ Copiază linkul ]|
| 3 Trimite linkul clienților   |  | Steps renumber as they disappear; two open steps take two columns,
|   ... [ Copiază linkul ]      |  | one takes the full width (as W3 D7 draws it).
```

Keys under `staffSettings.*` unless named. The Russian is drafted per ADR 0095 d2 in the *ты* register (ADR 0163 d10, and
the staff copy's own register, §2), and is owed the owner's reading.

| Key | ro | ru |
| --- | --- | --- |
| `staffShell.navSettings`, `title` | Setări | Настройки |
| `nameLabel` / `nameHint` | Numele afacerii / Apare în antetul site-ului și în e-mailuri. | Название компании / Отображается в шапке сайта и в письмах. |
| `languagesLabel` / `defaultLanguageLabel` | Limbi oferite / Limba implicită | Языки сайта / Язык по умолчанию |
| `languagesLocked` | Limbile nu pot fi schimbate deocamdată. | Языки пока нельзя изменить. |
| `addressLabel` / `addressHint` | E-mail pentru cereri / Aici primești cererile clienților. | E-mail для заявок / Сюда приходят заявки клиентов. |
| `phoneLabel` / `phoneHint` | Telefonul magazinului / Clienții te sună sau îți scriu pe WhatsApp la acest număr. Lasă gol ca să nu-l arăți. | Телефон магазина / Клиенты звонят или пишут в WhatsApp на этот номер. Оставь пустым, чтобы не показывать его. |
| `lockedNote` | Setat de platformă. Nu se poate schimba aici. | Задано платформой. Здесь изменить нельзя. |
| `save` / `saving` / `saved` | Salvează / Se salvează… / Salvat. | Сохранить / Сохраняем… / Сохранено. |
| `conflict` / `reload` | Setările au fost schimbate între timp. Reîncarcă pagina și încearcă din nou. / Reîncarcă | Настройки изменились за это время. Обнови страницу и попробуй снова. / Обновить |
| `unavailable` | Setările nu pot fi citite acum. Încearcă mai târziu. | Настройки сейчас недоступны. Попробуй позже. |
| `nameInvalid` | Scrie un nume de 1–120 caractere, fără caractere invizibile. | Введи название от 1 до 120 символов без невидимых знаков. |
| `addressInvalid` / `phoneInvalid` | Scrie o adresă de e-mail validă. / Scrie un număr de telefon valid. | Введи правильный адрес e-mail. / Введи правильный номер телефона. |
| `languagesNone` / `defaultNotChosen` | Alege cel puțin o limbă. / Limba implicită trebuie să fie una dintre cele alese. | Выбери хотя бы один язык. / Язык по умолчанию должен быть среди выбранных. |
| `staffAudit.actionOrganizationSettingsSaved` / `…Read` (Q7a) | Setări salvate / Setări deschise | Настройки сохранены / Настройки открыты |
| `staffKitchens.gettingStarted.phoneTitle` | Adaugă telefonul magazinului | Добавь телефон магазина |
| `…phoneBody` | Clienții te vor putea suna sau scrie pe WhatsApp. Pasul dispare după ce salvezi numărul. | Клиенты смогут позвонить или написать в WhatsApp. Шаг исчезнет, когда сохранишь номер. |
| `…phoneLink` | Deschide setările | Открыть настройки |

**Recount.** The golden figures 314 and 705 are expected unchanged, because staff copy resolves outside `resolveContent`
(W3 plan §4) [inf]. The implementer runs both and quotes them. A figure that moves is reported, never edited silently.

## 6. Slices (sequential: S1 → S2a → S2d → S2b → S2c → S3a → S4a → S5 → S3b1 → S3b2 → S4b)

| Slice | Items (≤5) | Production files | Reading |
| --- | --- | --- | --- |
| **S1 Migration and grant** (own branch from `origin/main`; schema-only PR, D3) | (1) `0063`; (2) the grant runbook section (apply, grant, read-back probes, the changed "settings update" probe); (3) the privilege test's exact grant set; (4) an application-role live test (criteria below); (5) the `migrate:unattended-check` result | `0063_organization_settings_revision_and_shop_phone.sql` (new); `attended-migrations.ts` only if refused; the runbook (doc) | This plan D1–D3, §2; ADR 0197 d2; ADR 0201 grants table; ADR 0203; `0057…sql`; `migration-safety.ts:491-530`; `attended-migrations.ts`; grants runbook `:2787-3045, 3308`; `application-role-privileges.test.ts:269-300, 1519-1600`; `rls-on-conflict.application-role.test.ts`; `best-practices/environments-and-resources.md` (CI's test databases, test-database isolation) |
| **S2a Reader and fake** | (1) `revision` and `shopPhoneE164` on `OrganizationSettings`, with the table's checks; (2) the read statement; (3) the Neon store; (4) the fake, seeded under the same rule | `organization-settings.ts`, `organization-settings-statements.ts`, `neon-organization-settings-store.ts`, `fake-organization-settings-store.ts` | D5 (the reader half); `organization-settings.ts`; `organization-field-bounds.ts`; `qa-m23-w2-s2-store-and-fake.adversarial.test.ts`; `qa-m23-w4-early2-fakes-against-the-table.adversarial.test.ts` |
| **S2d Audit actions** (gated on Q7a) | (1) the two actions and their closed details in the domain list; (2) their rows on the audit page; (3) their labels in `ro`/`ru` | domain `staff/dashboard-audit-action.ts`, `staff/staff-audit-rows.tsx`, `staff/staff-audit-dashboard-details.ts` (if its switch is exhaustive), `i18n/content.ts`, `messages/{ro,ru}.json` | D4, D8; ADR 0178 (*Staff audit actions*, ruling 2026-10-26); `content.ts:1700-1760`; `staff-audit-rows.tsx:120-160`; `staff-audit-dashboard-details.ts`; `dashboard-audit-entries.ts:110-120` |
| **S2b Write** | (1) the save statement (D4); (2) the write port and the Neon store; (3) the fake's save, with the same six outcomes; (4) the export of both from persistence `index.ts` | the save statement file, the Neon write store, the fake, persistence `index.ts` | D4, D7; ADR 0178 (*Capability gates*); `kitchen-defaults-statements.ts`; `neon-kitchen-defaults-store.ts`; `fake-kitchen-defaults-store.ts`; `dashboard-actor-statement.ts`; the S2d diff |
| **S2c Export, restore, switch** | (1) the export statement and row source; (2) the restore block (D14) and its tests; (3) the switch runbook (D13) and its text test | `price-dashboard-row-statements.ts`, `price-dashboard-row-source.ts`; `design-db-restore.md`, the switch runbook (docs) | D13, D14; W2b plan D4, D7; `design-db-restore.md:600-680`; `price-dashboard-restore-runbook.test.ts`; `qa-m23-w2-s8-columns-and-restore-step.adversarial.test.ts`; `organization-settings-backup.live.test.ts` |
| **S3a API** | (1) `GET`, `PUT` and `HEAD` on `api/staff/settings`; (2) the pure judgement (D5–D7); (3) the save service: admission (`organization.manage`, origin, bounded body, the defaults route's buckets), judgement, store, answer codes; (4) the reader holds the saved row after commit; (5) census entries | `app/api/staff/settings/route.ts`, `lib/server/staff/settings-save.ts`, `lib/server/staff/settings-judgement.ts`, domain `organization-admin/settings-change.ts`, `organization-settings-reader.ts` | D4–D8; M20 §5.1, §5.4; ADR 0187; ADR 0202 d1–d3; `api/staff/prices/defaults/route.ts`; `kitchen-defaults-save.ts`; `account-request.ts` (`readGuardedBody`); `language-selection.ts`; `usable-mail-display-name.ts`; `plain-mailbox.ts`; `host-source.ts`; `organization-census-routes.test.ts` (`STAFF_API_ROUTES`); W1's capability census |
| **S4a Phone resolution** (7 files, mechanical: removing the defaults breaks every caller at once, so it is not split; mini-review) | (1) `shopPhoneE164` in both presentations; (2) the helpers lose their default argument; (3) the four consumers take the number from the presentation | `shop-phone.ts`, `organization-presentation.tsx`, `organization-presentation-of-request.ts`, `call-shop-link.tsx`, `send-on-whatsapp.tsx`, `already-sent-view.tsx`, `sent-kitchen-note.tsx` | D9; ADR 0163 d1, d2, d9; ADR 0202 d1, d6; M23 §5.6 (shop phone row); the presentation equality test; `qa-8m2-launch-gate.adversarial.test.ts` |
| **S5 Name source** (before S3b, or the name field does nothing) | (1) `mailIdentityOf` takes the settings name, judged after the read; (2) the request path takes the settings name, else the directory's | `organization-mail-identity.ts`, `i18n/request.ts` | D11; ADR 0202 d5 and the note of 2026-12-26; W2b plan D4, D7, D9 and §4.1; `effective-messages.ts:600-700`; `run-staff-change-digest.ts:100-175`; `translation-handlers.ts:525-540` |
| **S3b1 Page entry and copy** (gated on Q7; 4 code files plus the copy) | (1) `settings` in `StaffPage` and `BUILT_STAFF_PAGES`; (2) the nav label in the staff shell; (3) `staff/settings/page.tsx` behind `organization.manage`; (4) §5's settings copy in `ro`/`ru` | `staff-paths.ts`, `lib/server/staff/staff-page.ts`, `staff-shell.tsx`, `app/[locale]/staff/settings/page.tsx`; `i18n/content.ts`, `messages/{ro,ru}.json` | §5; D6–D8; `staff-paths.ts`; `staff-page.ts:30-60`; `staff-shell.tsx`; `content.ts:1490-1510`; W3 S4's page census; ADR 0095 d2 |
| **S3b2 Settings screen** | (1) the form, its locked and no-host-source states; (2) the `GET` load, the save and the `409` state | `staff/settings-screen.tsx`, `staff/settings-screen.module.css`, `staff/use-staff-settings.ts` | §5 (approved drawing); D5–D8; `best-practices/browser-and-visual-qa.md`; the S3a and S3b1 diffs |
| **S4b Gate and panel step** (needs W3 S3a/S3b built) | (1) the `0063` literal pinned to the placeholder; (2) the `phone` step in the domain rule; (3) the fact from the settings reading; (4) the step drawn, with its copy | `organization-admin/getting-started.ts`, `lib/server/staff/getting-started.ts`, `staff/getting-started-panel.tsx`; `i18n/content.ts`, `messages/{ro,ru}.json` | D10, D12; W3 plan D1–D5, D7, §7 S2 and S3; `shop-phone.launch-check.ts`; `vitest.launch.config.ts` |

Mini-reviews: after S2b (security: the write), after S4a with S5 (logic: M-1), then the full round on the whole wave.

**QA reading:** this plan §1, §3, §7; M20 §2, §7 W4, §8; ADR 0197 d2, d6; ADR 0178 (*Capability gates*, *Staff audit
actions*); ADR 0202 d1, d5, d6; `best-practices/engineering-conventions.md`; the slice's files; `fast-check` for the
properties marked (P).
**Logic reviewer reading:** this plan; M20 §5.1, §5.4, §9 Q4, Q9; ADR 0163 d1, d2; ADR 0202 (whole); W3 plan D1–D5; the diff.
**Security reviewer reading:** this plan §1, D2–D8, D13, D14; ADR 0197 d2, d7; ADR 0201 d2 (grants table); ADR 0178
(*Capability gates*, 2026-11-08 amendment); ADR 0187; W2b plan D7; the grants runbook section; the diff.
**Clean-code reviewer reading:** `best-practices/engineering-conventions.md`; the diff.
**Visual reviewer reading:** §5 (approved drawings); `best-practices/browser-and-visual-qa.md`; captures at 390×844 and
1440×900 for a provisioned manufacturer, Lemnaria (locked fields) and the consumer organization, in `ro` and `ru`, and the
panel with three, two and one open steps.

## 7. Acceptance criteria

**S1**
- The privilege test names the exact `UPDATE` column set of D2. It fails if a flag, `organization_id` or a table-level
  `UPDATE` is granted, and it fails if `app_provisioning` holds any `UPDATE` on the table.
- As `app_designs`: under A's context, an update with no `where` changes exactly A's row; an update naming B's row
  changes 0 rows; with no context set, an update changes 0 rows; an update of a flag or of `organization_id` is refused
  with `42501`. The proof is the live run, not CI (§2).
- The table refuses `'+37300000000'`, `'+0123456'`, `''` and a 17-digit number. It accepts `null` and `'+37369123456'`.
  Provisioning's column list still inserts (revision 1, phone null).
- `migrate:unattended-check` passes, and `0063`'s presence in `ATTENDED_MIGRATIONS` matches the screen. A re-apply under
  the forget-the-ledger test changes no row. The PR carries no reader of either column.

**S2a**
- (P) For arbitrary rows, the reader accepts a row exactly when the table would hold it. A non-null phone the table holds is
  never made unreadable by a stricter rule.
- The fake and the Neon store answer the same for the same row (contract test).

**S2d**
- Every action has a label and a row in both languages. An audit detail with a planted name, address or phone, or any key
  outside the closed list, is refused by the detail reader.

**S2b**
- (P) Over interleavings of two saves at one revision, exactly one is `saved` or `unchanged`, and the other is `stale`.
  The revision rises by exactly one per `saved`, and the audit rows equal the `saved` answers.
- `unchanged` needs the expected revision: an equal save at an old revision is `stale`.
- `stale`, `locked`, `no-row` and `actor-refused` each write no row and no audit row. A flag set between the read and the
  save gives `locked`, not a write. An operator's session gives `actor-refused`.

**S2c**
- The export carries both columns. A restore of a pre-`0063` record leaves the phone unchanged; a record with `null`
  clears it. Every restore raises the revision, so a save at the pre-restore revision answers `stale`.
- The switch runbook's SQL raises the revision, refuses to run while the phone it copies is the placeholder (the table's
  check), and leaves `uses_deployment_origin` set (a text test reads it).

**S3a**
- An operator gets `403`. A body naming the phone from the consumer organization is refused with no write. A cross-site
  `PUT` is refused before the body is read.
- A body naming a locked field is refused with no write, even when its value equals the stored one. Unknown keys are
  refused. An absent field is left as stored. A body that clears the address is refused; organization 1 can save its name
  with its address still `null`.
- (P) Name, address and phone: every value the save accepts passes `isUsableMailDisplayName`, `asciiMailboxOf` and
  `isLaunchReadyShopPhone` respectively, and reads back through the reader as readable. Removing the last language, or a
  default not among those chosen, is refused, and M23 W2-2 and W2-3 still hold.
- With no host source, a body naming `locales` or `defaultLocale` is refused, and the `GET` says the languages are locked.
- After a `saved` answer, this process's next settings read returns the new revision. A read asked before the commit and
  answered after it does not replace the saved entry.
- The route is in `STAFF_API_ROUTES` and the capability census. A planted handler that judges no capability fails the
  census.

**S4a**
- Lemnaria (flag set): the `tel:` address, the `wa.me` URL, the displayed number and the already-sent sentence are
  byte-identical to before. Its e2e passes unedited.
- A (no flag, phone set): A's number in all four places. A with no phone, and any organization with unreadable settings:
  no call link, no WhatsApp action, and the without-phone sentences.
- (P) Over every flag value × column value (null or a number) × read or unreadable, the presentation's number is the
  constant only when the settings were read and the flag is set.
- No call site passes no argument to a phone helper (the type check proves it).

**S5**
- A's pages, notice, account mail, digest and mail preview say A's saved name. The directory's name appears only on the
  request path, and only while A's settings are unreadable.
- Unreadable settings send no mail on the mail and job paths (unchanged). A name the mail rule refuses in the row gives
  `display-name-unusable`, as before.
- With a published `brand` override, the override still shows (ADR 0202 d5).

**S3b1 / S3b2**
- The navigation links `settings` only for `organization.manage`. The page is in W3 S4's census with its named state. An
  operator gets the in-shell `403`.
- Lemnaria's address and phone are text with `lockedNote`. The consumer organization has no phone field. With no host
  source the languages are text. The screen sends only the fields that changed.
- A `409` keeps the typed values and shows `conflict` with `reload`. At 390 px nothing scrolls sideways, and each control is
  at least `--touch-target` tall.

**S4b**
- (P) Open steps: `phone` exactly when the phone is null, over every combination with W3's two facts. Eligibility is
  unchanged (W3 S2's property still holds). The step links to `staffPathOf(locale, "settings")`, and it reads nothing
  beyond W3's reading.
- A text test fails if `0063`'s literal and `SHOP_PHONE_PLACEHOLDER_E164` differ. The launch check stays out of `check`
  and `ci:local`.

## 8. What is provable without a database

**Without one:** every pure rule (D5–D7, the steps, the presentation), the fake's six outcomes, the statements' text,
the route, the page and the panel on fakes, the migration's text and the unattended screen.
**Only with one:** the grant and the policy as `app_designs` (S1), the compare-and-set's atomicity on Postgres (S2b), the
restore block run as written (S2c), and the export on a real row. These need the owner's yes to a database (Q8). Until
then they are recorded as **not run**, never as passed.

## 9. Risks

| Risk | Mitigation |
| --- | --- |
| The reader reads new columns on a database without `0063`: every read is unreadable, all mail stops and Lemnaria's phone is hidden | D3 and E8: apply and grant before the code merges. The S1 runbook ends with a read-back |
| `0063` reaches the shared CI databases before `main` holds it, and every other branch fails | D3: the schema PR merges the same day its checks run (ADR 0203's consequence). Review S1 before its PR opens: the first CI run freezes the file |
| Lemnaria's switch makes it eligible for the panel | D13: the origin flag stays set. A switch runbook that clears it is refused at review |
| An administrator types a wrong address and leads go nowhere | Q5. The audit row records that it changed, but not to what |
| After a rename the directory name is stale (used by `platform:org` and during a settings outage) | Accepted residual, recorded in ADR 0209 |
| Another process shows the old name or phone for up to 30 s | The page says nothing about it unless a test shows the lag (M20 §5.4) |

## 10. Owner questions

Blocking first.

- **Q1 (blocks S1's merge) — ANSWERED 2026-12-30: yes.** A schema-only pull request for `0063` first (ADR 0203's pattern), then the apply and the grant on
  preview and production, then W4's code? Recommended: yes. Owner ruling 2026-12-30 ("go with recommendations"): `0063`
  ships first as its own schema-only pull request (D3).
- **Q3 (blocks S5's merge).** Run on preview and production, as the owner:
  `begin; select set_config('app.org_id', '2', true); select o.display_name = s.display_name as equal from organizations o
  join organization_settings s on s.organization_id = o.id where o.id = 2; rollback;`. One row reading `t` is needed;
  **zero rows is not "equal"**. Repeat with `'1'` for organization 1.
- **Q7 (blocks S2d, S3b1, S3b2 and S4b).** Approve the drawings (§5) and the `ro`/`ru` copy. **Q7a**, the two audit labels,
  blocks S2d and therefore the write, so it is asked first. The Russian is in *ты*, as the staff copy is (§2). W3's
  unbuilt panel drafts use *вы*; recommended: re-draft them in *ты* as part of W3's Q5, so one panel has one register.
- **Q8 (blocks S1's live proof).** Which database for the application-role test and the live store tests? The precedent is
  `lemn_conf_m23_test`, allowlisted for one run, with connections supplied in the shell.
- **Q2 — ANSWERED 2026-12-30: yes.** Accept ADR 0209: the settings name is authoritative, which reverses ADR 0202 Qa's recommendation? Recommended: yes,
  as M20 §5.4 says. Owner ruling 2026-12-30 ("go with recommendations"): the organization name entered in settings is
  authoritative (D11), reversing ADR 0202 Qa's recommendation. ADR 0209 is still owed at S1's dispatch; the ruling is
  given, the record is not yet written.
- **Q4.** Languages read-only while no host source is set (D6)? Recommended: yes.
- **Q5.** The notification address may not be cleared, and a change takes effect at once without a confirmation mail?
  Recommended: yes for W4; a confirmation mail could come later.
- **Q6.** Each opening of the settings page writes an audit row (D8)? Recommended: yes.
- **Q9.** Once Lemnaria's phone flag is cleared (D13), should the constant's gate be retired? Recommended: retire it in the
  same change, since the table then guards every number.
- **Q10.** Is Lemnaria's switch wanted before the real number exists? It cannot run before (D13), and it gives Lemnaria's
  mail a display name and a Reply-To.
