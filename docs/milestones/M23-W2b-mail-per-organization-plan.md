# M23 W2b — Mail per organization (dispatch plan)

> **PLANNED 2026-12-23. BUILT 2026-12-23, database checks pending: not closed, not done (§18).** Parent: [M23](M23-organization-sign-up.md) §5.6, §6 row W2b, §7 W2-4 and W2b-1 to W2b-5,
> §8 *W2b*. **Runs after the integration slice I** of [W2 §6.3](M23-W2-settings-and-languages-plan.md#63-i--integration-last-one-owner-full-with-the-security-reviewer),
> which comes after W2 (S1 to S8, S5 and S7 included) and W3 are merged. **No database exists for M23** (parent Q1
> unanswered), so W2b ends as **"built, database checks pending"** (§12). **Tier: Full, with the security reviewer**
> (parent), and a mini-review after the core slices (§6.3). The parent wins where this file disagrees, except where §15
> records a departure. **The owner has ruled on none of parent §9 or of §16 here:** each working choice below is
> *recommended, built on, owner has not ruled*. ADR 0201 stays Proposed.

**Evidence tiers.** **[src]** read in this tree at `53855d67`; every cited source file was clean against that commit.
`node_modules` readings name the package and version. **[doc]** a named record or report. **[inf]** the architect's
reasoning, with what would falsify it. Short paths: `PER` = `packages/persistence`, `WEB` = `apps/web/src`, `SRV` =
`apps/web/src/lib/server`, `WT` = `apps/web/tests`.

## 1. Goal

Every mail the platform sends for an organization goes to that organization's own inbox. Its links use that
organization's own origin and a language it serves, and it carries that organization's name. Lemnaria's mail is
byte-identical on the wire. This must be closed before any second manufacturer row exists on an environment that sends
mail (backlog 388, fourth gate). An organization whose address, origin or name cannot be established gets no mail.
Nothing of Lemnaria's goes out in its place.

## 2. Scope

**In**
- The canonical host in the host snapshot, and a read of one organization's entry by id.
- A second maker of `PublicOrigin`, from that canonical host.
- One identity rule per organization: origin, recipient, From display name, Reply-To, language, brand.
- The recipient and the identity passed to both sender factories, with W3's ceiling kept around every sender.
- The staff digest per organization, with its time budget (backlog 392).
- The contact notice and the contact page's availability.
- Account mail: origin, language, brand, and the 18 mail keys that say "Lemnaria".
- The translation panel's mail preview origin.
- The census of the values W2b moves (the M-3 part for mail).

**Out**
- The Turnstile expected hostname. It stays pinned to `LEMNARIA_PUBLIC_ORIGIN` until W5, which first writes a baseline
  test (parent §5.6).
- A real mail provider, a sending mailbox per organization, and bounces (backlog 350, OD-3).
- Per-organization colours in mail templates (backlog 346).
- The shop phone (W2 S7). Settings writers (W4 inserts the row, M20 edits it).
- Any migration, grant or live test. W2b needs no new column and no new grant (§3).
- `smtp-mail-sender.ts`, which no module imports. W3's census pins that, and it stays so.

**Must not happen**
- A mail of organization A addressed to, linked under, or signed with a value of another organization, Lemnaria's
  deployment values included (M-3).
- A mail sent with no recipient, origin or name it could establish, by falling back to a deployment variable. A
  deployment value is used only where the organization's own row says so.
- A change of any byte in the transport options of a Lemnaria mail (W2b-4): `from`, `to`, `subject`, `text`, `html`,
  `messageId`, and the absence of a `replyTo` key.
- A sender built outside the two factories, a fourth caller of them, or a sender without
  `guardedByPlatformMailCeiling` (W3 D7).
- A recipient, a display name or a Reply-To on `MailMessage` (ADR 0154 d1).
- A display name composed into an address string, or one that adds a header or a recipient.
- An origin built from a request's host (ADR 0165 D7, M18 W3 S6).
- Code that finds Lemnaria by slug or id (ADR 0197 d3).
- A digest of one organization that stops the others, or one whose failure is reported as sent.
- A database touched, a migration written, or an environment variable set, changed or removed.

## 3. Facts the wave rests on

**The snapshot and the directory**
- The host snapshot copies each entry field by field: `plainCopyOf` builds `{organization, hosts,
  isFallbackForUnmappedHosts}` and nothing else (`SRV/organization/snapshot-organization-directory.ts:143-156`). A new
  entry field is dropped silently unless that function names it [src].
- A held snapshot is checked by `isHostDirectoryEntry` (`PER/src/organization-directory.ts:206-221`), which "does not
  refuse" unknown fields (`snapshot-organization-directory.ts:107-119`) [src].
- Snapshot timing: refreshed after `SNAPSHOT_INTERVAL_MS` = 30,000 ms, with an ask deadline of 5,000 ms
  (`snapshot-organization-directory.ts:20,23`) [src].
- `listOrganizations` passes straight through to the source, so jobs read fresh (`:62-66`) [src].
- The whole-directory statement reads `d.host` and never `is_canonical` (`PER/src/neon-organization-directory.ts:141-149`).
  A test pins that absence: `PER/tests/neon-organization-directory.test.ts:341` [src].
- `app_designs` is already granted `SELECT` on `organization_domains.is_canonical` (`0036:13`;
  `PER/tests/application-role-privileges.test.ts:1018`), so W2b needs no grant [src].
- `0056` adds the unique partial index `organization_domains_one_canonical` (`0056:30-31`). It is written and applied
  nowhere, so two canonical rows for one organization are possible on every database today [src; doc: backlog 384
  note].
- Lemnaria's hosts are mapped with `is_canonical = false`, and "W2b builds links from the canonical host"
  (`docs/runbooks/mapping-an-organizations-hosts.md:62`). So Lemnaria has no canonical host and keeps its origin
  through a flag [doc].
- The directory interface has two methods, `resolveHost` and `listOrganizations` (`organization-directory.ts:129-134`).
  Neither answers by id or names a canonical host [src].
- The web tests mock `organization-directory-instance` and answer only `getOrganizationDirectory`
  (`WT/support/vitest.setup.ts:78-81`). A second export of that module is `undefined` in every test unless the mock
  gains it [src].
- The persistence barrel lists names explicitly (`PER/src/index.ts:665-695`). A field added to the exported
  `HostDirectoryEntry` needs no barrel edit; a new exported name does [src].

**Origin and identity**
- `PublicOrigin` is a brand whose only maker is `readPublicOrigin` (`SRV/public-origin.ts:15-22,72-84`). It accepts
  exactly a serialised `https:` origin with a DNS host name; loopback only beside the e2e fake flag (`:102-114`) [src].
- `organization_settings` carries `notification_address` (null or 3 to 254 characters, length only) and three
  `uses_deployment_…` flags (`PER/src/organization-settings.ts:5-15,91-97`). The address is not checked as a mailbox
  [src].
- In the web test world only organization 2 has a settings row, with every flag true; every other organization reads
  `no-row` (`WT/support/organization-settings-world.ts:13-22,37-41`) [src].
- `readOrganizationSettings` never rejects. It holds a reading 30 s, and waits `SETTINGS_READ_DEADLINE_MS` = 1,000 ms
  (`SRV/organization/organization-settings-reader.ts:16,23,79-94`) [src].
- ADR 0201 d2 grants `app_provisioning` `notification_address` and none of the three flags, so every organization it
  creates has them false [doc].
- The brand is `Organization.displayName` (W2 D8). `withOrganizationBrand` is applied only by
  `loadEffectiveMessagesForRequest` (`SRV/translations/effective-messages.ts:610-622,645`). The file says mail and jobs
  "keep the files' `brand` until W2b" (`:608`) [src].
- The lead notice prints `content.brand` as its wordmark (`SRV/mail/lead-notification.ts:506-511`) [src].

**Senders**
- `MailMessage` names no recipient and no sender: "the configured shop inbox is the only recipient there is, and the
  adapter fills it". A message with a `recipient` member is refused on the shop path (`SRV/mail/mail-sender.ts:5-19`;
  ADR 0154 d1) [src, doc].
- The shop adapter writes `to: notificationAddress` from its configuration (`SRV/mail/gmail-mail-sender.ts:93-106`).
  `SmtpMessageOptions` is exactly `from, to, subject, text, messageId, html?`, documented "no reply-to"
  (`SRV/mail/smtp-transport.ts:38-47,66-86`) [src].
- ADR 0164 d4 and its Amendment A forbid `replyTo` and a display name on the wire. d2 fixes `to` as
  `LEAD_NOTIFICATION_ADDRESS` alone [doc].
- The three mail variables are all or nothing: account mail needs `LEAD_NOTIFICATION_ADDRESS` set, though it never
  mails it (`SRV/mail/mail-configuration.ts:59-84`; ADR 0164 d2) [src, doc].
- The fake is chosen only when no mail variable is present (`SRV/mail/select-mail-sender.ts:32-44`). So under the e2e
  flag the deployment's address cannot be read at all [src].
- Both factories wrap every sender they build in `guardedByPlatformMailCeiling` (`create-mail-sender.ts:48,65`;
  `create-customer-mail-sender.ts:44,64`) [src].
- The ceiling "counts attempts and not deliveries": a message the inner sender cannot send spends the figure
  (`SRV/mail/platform-mail-ceiling.ts:51-55`, at `53855d67`) [src].
- W3's sender census allows `smtp-transport` to be imported only by the two adapters, and the factories only by
  `staff-change-digest/route.ts`, `queue-account-mail.ts` and `contact-production-ports.ts`
  (`WT/lib/server/mail/qa-m23-w3-s3-sender-census.adversarial.test.ts:22-34,206-221`) [src].
- nodemailer 10.1.4 (`apps/web/package.json:32`) passes an address object `{name, address}` through without parsing
  (`node_modules/.pnpm/nodemailer@10.1.4/…/dist/cjs/mime-node/index.js:1220-1224`). It writes
  `encodeAddressName(name) <address>` (`:1455-1458`): printable ASCII is quoted with `"` and `\` escaped, and anything
  else becomes an RFC 2047 encoded word (`:1541-1551`; `mime-funcs/index.js:80-82`) [src, `node_modules`]. ADR 0164
  d4 treats the library as a second layer, never the guard [doc].

**The three paths**
- *Contact.* `createSender: () => createMailSender(process.env)` and `readPublicOrigin: () =>
  readPublicOrigin(process.env)` (`SRV/contact/contact-production-ports.ts:91,106`) [src].
  - The notice's words are loaded in `NOTICE_LOCALE`, after the every-request judgement (`:138-141,212-220`) [src].
  - `makeSender` runs before the lookup and throws `sender-unusable` when no sender is made (`submit-contact.ts:371-375`)
    [src].
  - A send that fails after storing answers `502` `CONTACT_NOTICE_NOT_SENT` (`contact-responses.ts:146-149`) [src].
  - The contact page is open while the deployment can select a sender (`contact-availability.ts:16-21`;
    `app/[locale]/configurator/contact/page.tsx:18`; `app/[locale]/d/[id]/contact/page.tsx:41`) [src].
- *The notice's language* is the constant `NOTICE_LOCALE = "ro"` (`lead-notification.ts:50`; ADR 0154 d8, whose Q34 is
  still open) [src, doc]. It is used in four places:
  - the link path, `${origin}/ro/s/<token>` (`sent-kitchen-link.ts:79-81`);
  - the link's allow check (`lead-notification.ts:353-357`);
  - the proof's placeholder link (`deliver-notice.ts:52-55`);
  - `lang` (`lead-notification.ts:356,508`).
  A link built in another locale fails the check and is printed as "unavailable" [src].
- *The digest.* Its route builds the sender and the origin from the environment (`app/api/cron/staff-change-digest/route.ts:181-182`).
  It sets no `maxDuration`, and neither does any route or `vercel.json` [src; backlog 392].
  - The runner resolves the sender and the origin before claiming the day (`SRV/staff/run-staff-change-digest.ts:89-101`).
  - It iterates every manufacturer of any status, in series (`run-staff-change-digest-for-manufacturers.ts:18-25,73-76`).
  - Its words are read 3 times at 3,000 ms each (`effective-messages.ts:115`); a send is bounded at 10,000 ms
    (`smtp-transport.ts:17`); the ceiling at 1,000 ms (`platform-mail-ceiling.ts:14`). Claim, list and record have no
    deadline visible in these files [src].
- *Account mail.* `prepareAccountMail(organization: OrganizationId)` is synchronous and reads the origin and the sender
  from the environment (`SRV/account/queue-account-mail.ts:76-97`). It has seven callers:
  - `register-account.ts:98`
  - `reset-password.ts:86`
  - `change-email.ts:89`
  - `confirm-email-change.ts:57`
  - `password-changed-notice.ts:55`
  - `email-change-reverted-notice.ts:79`
  - `sign-in.ts:319`, which is inside `after()` (`:295`)

  The language is decided by `accountMailLocaleOf(locale)`, which falls back to `routing.defaultLocale`
  (`account-mail-messages.ts:270-273`). It is called at `queue-account-mail.ts:128` and again inside `buildAccountMail`
  (`account-mail-messages.ts:122`). Links are `${origin}/${locale}/account/…` (`:205-207`) [src].
- *The 18 mail keys.* `/usr/bin/grep -c -i "lemnaria"` gives 19 lines in each of `ro.json` and `ru.json`: `brand`
  (`:2`) plus the 18 keys of §8 (`ro.json:595,753,756-757,762-763,768,774,779-780,785-786,791-792,797-798,802-803`)
  [src; re-check B6's 22 less W2 S6's three keys; B6 found no Cyrillic spelling, not re-checked here].
- *The mail preview* builds its links on `readPublicOrigin(environment)`, with `https://example.com` when that is unset
  (`SRV/translations/translation-handlers.ts:509-523`) [src].

## 4. Decisions

| # | Decision | Why, and what was rejected |
| --- | --- | --- |
| D1 | **`HostDirectoryEntry` gains one required field, `canonical`: `{kind: "host", host}` or `{kind: "none"}`.** Plain frozen data, told apart by `kind` and never by identity (module copies share `globalThis`, not objects). `hostDirectoryEntryOf` sets it from rows whose `is_canonical` is exactly `true`. The host is one of `hosts`. Zero or two or more such rows give `none`, and the organization stays readable. The Neon statement adds `d.is_canonical`. `plainCopyOf` copies the field. `isHostDirectoryEntry` requires it, so a slot without it is not held and is asked again. The fake's `FakeDomain` gains `isCanonical?` (default false) and refuses two canonical hosts for one organization, as `0056` will | It sits where the hosts already are, in the one read. **Rejected:** a field of `Organization` (every literal, every statement, and a join for `listOrganizations`); an optional field (a forgotten copy would read as "no host", silently); "unreadable" for two canonical rows (that would take the shop's pages down for a mail concern); a branded `CanonicalHost` exported from persistence (a new barrel name; the census of D14 holds the rule instead) |
| D2 | **A read by id: `entryOfOrganization(id)` on `SnapshotOrganizationDirectory`**, answering the entry or `{kind: "not-in-directory"}`. It uses the same held snapshot, interval and deadline. A second getter, `getOrganizationEntries()`, in `organization-directory-instance.ts` returns the same instance typed by a narrow web interface. The shared test mock gains the getter, answered from the request world's fake through `readHostDirectory()` | The mail paths hold only an id (§3), and the snapshot already holds every organization. **Rejected:** widening persistence's `OrganizationDirectory`, which every test double implements; a query per mail |
| D3 | **A second maker: `publicOriginOfCanonicalHost(host)` in `public-origin.ts`**, accepting `https://<host>` only when `originKindOf` classes it `public` **and the host is not `localhost`, not under `.localhost`, and has at least two labels** (a single label is no public name). That means no loopback, no address literal, no trailing dot, no `http:`. These extra refusals are this maker's alone: `readPublicOrigin` accepts what it did. Only the identity module of D4 calls it (census, D14: a scan guards it, so no comment says so) | The brand's module stays its only maker. **Rejected:** the request's host (ADR 0165 D7); a loopback escape for canonical hosts (W6 decides how an e2e follows a link on `<slug>.localhost`, §14) |
| D4 | **One identity per organization, from one pure function**, `mailIdentityOf({entry, settings, environment})` in a new `SRV/organization/organization-mail-identity.ts`. It has two thin readers: the request one (snapshot entry and the cached settings reader) and the digest's (snapshot entry and the job's own store, D12). The rule is §4.1. **The name is read once, from the entry, and is part of the resolved identity (`displayName`, typed `UsableMailDisplayName`, which only the name rule's guard makes).** The loaders of the words take that value and no other string, so the From and `{brand}` cannot come from two reads. **The name is judged first, before the flags, for every organization, Lemnaria included** ("Lemnaria" passes). The recipient and the Reply-To it returns are the ASCII form of the address (`asciiMailboxOf` of `plain-mailbox.ts`, the one address predicate, which also judges the 254-character limit on that form), and the adapters accept them unchanged. **Lemnaria's identity comes from its flags:** `uses_deployment_origin` gives the origin, and `uses_deployment_notification_address` gives the recipient **and the bare, Reply-To-free identity of today** | W2b-4 needs today's From and no Reply-To for Lemnaria, and no flag covers identity. Tying identity to the address flag reuses W2's shape [inf: falsified if the owner wants Lemnaria's mail to gain a display name]. **Rejected:** a new `uses_deployment_mail_identity` column (`0057` is I's and built on); a slug or id check (ADR 0197 d3) |
| D5 | **Settings that cannot be read, or an organization missing from the snapshot, mean no mail on every mail path.** Mail paths wait `MAIL_SETTINGS_DEADLINE_MS` = 5,000 ms for their own answer, even when they join a read a shorter caller started. The digest's job store has the same deadline. A page never waits that long (the contact page's availability is D10) | M-3 outranks M-1 for sending, as in W2 D7. **This is an M-1 exception during an outage only, and it makes the deploy order critical (§14):** `0057`, its grant and Lemnaria's row must be in place before this code. 5,000 ms matches the snapshot's cold-start allowance [inf; QA times it]. **Rejected:** deployment values when unreadable (that is the leak); the reader's 1,000 ms (a cold database would refuse a Lemnaria registration that works today) |
| D6 | **The recipient goes through the factory, never on the message.** `createMailSender(environment, recipient)`, where `recipient` is required and is `deployment`, `address`, or `none`. The factory resolves `deployment`: the configuration's `LEAD_NOTIFICATION_ADDRESS` for the adapter, recorded as `deployment` by the fake. `none` builds a sender, still guarded, whose inner `send` answers `refused` with no status and reaches no adapter and no fake. `LEAD_NOTIFICATION_ADDRESS` stays required for the configuration | ADR 0154 d1 is kept: a customer address still cannot become a recipient by type. The ceiling counts attempts (§3), so a `none` attempt counts like any unsendable one, and W3's census stays green. **Rejected:** a recipient on `MailMessage`; an optional parameter that defaults to `deployment` (a forgotten argument *is* the leak); resolving the deployment's address in the identity module (it breaks under the e2e flag, §3); dropping the all-or-nothing rule (ADR 0164 d2, and nothing in M23 needs it) |
| D7 | **Identity on the wire.** `SmtpMessageOptions.from` becomes `string` or `{name, address}`, and `replyTo` becomes an own key that is present only with a value. The deployment identity builds today's object exactly. Display name = `Organization.displayName`, passed as an object and never as a composed string. **A name holding `\p{Cc}`, `\p{Cf}`, `\p{Co}`, `\p{Zl}` or `\p{Zp}` makes the organization's identity unusable, and none of its mail is sent** (one line; the rule applies to every organization's name, the flags notwithstanding). The same name feeds `{brand}` in subjects, which the port refuses on a line break. Reply-To = the organization's notification address when it is one plain mailbox, on **all three paths** for a non-deployment organization | One rule for From and for `{brand}`, refused in the style of ADR 0164 d4 (lines are refused, never rewritten). **W5's sign-up form must import this same rule**: parent §5.3 checks only the name's length, and a name the form accepts but D7 refuses silences that organization's mail. Reply-To on the notice and the digest keeps an organization's reply, quoting a lead, out of the deployment's mailbox [inf]. Customer mail: §16 W2b-Q1. `\p{Cf}` (bidi controls) is this plan's addition [inf]. **Rejected:** `"Name <addr>"` strings; normalising the name; Reply-To only on customer mail |
| D8 | **Language.** The notice and the digest are written in the organization's `default_locale`: words, `lang`, every link path, the kitchen-link allow check, and the proof's placeholder. Account mail uses the account's locale when the organization offers it, else its default. It is resolved once, in the readiness, and handed to the loader and to `buildAccountMail` as `request.locale`. `buildAccountMail`'s own `accountMailLocaleOf` then maps a served locale to itself, so its signature, and the translation preview that calls it (`translation-mail-preview.ts:112`), do not change. `NOTICE_LOCALE` is deleted | W2b-2 needs a locale the organization serves. For Lemnaria, `ro` is its default, so nothing changes. **Rejected:** keeping `ro` and relying on W2's `307`. The words would be Romanian for a `{ru}` organization, and W2b-2's letter fails |
| D9 | **Brand on the mail path.** A mail loader (request) and a mail wrapper (job) apply `withOrganizationBrand` with `Organization.displayName`. The 18 keys take `{brand}`, as W2 D9 did for three | Lemnaria's words are unchanged (`brand` = file text, W2 D8). **Rejected:** `organization_settings.display_name` (W2 Qa: read by nothing in M23) |
| D10 | **Contact.** The identity is read once per request, after the every-request judgement (ADR 0157 d1). <br>• **The page closes only for a permanent state:** settings read, the address flag false, and no plain-mailbox address. Otherwise it keeps today's environment-only check. While settings are unreadable the page uses the reader's own 1,000 ms and stays open: a settings outage must not take a shop's form down (parent §5.2; W2 D3; backlog 417). The POST is the real check. <br>• A direct POST for an organization **with no address, or whose name cannot stand as a sender's** (both permanent) is stored, gets the guarded refusing sender of D6, and answers `502 CONTACT_NOTICE_NOT_SENT`, with the existing notice-not-sent line and one identity line (W2-4). The `refused` outcome of the identity carries the addressing of a recipient that does not exist (recipient `none`), so the path builds the refusing sender from it with no deployment value. An account mail with that outcome is not sent, and S7b decides so before any row changes. <br>• A POST while the identity is **unreadable** (transient) is today's `sender-unusable`: refused before storing, `unavailable`, retryable. <br>• **No origin: the notice is sent without its link** (ADR 0165 D4) | W2-4's letter (stored, not mailed, logged) with the smallest change: no eighth mail kind, and no edit of `submit-contact.ts`. ADR 0165 D4 is a dated Accepted record and beats W2b-2's prose for the notice (§15). **Rejected:** refusing a permanent case before storing; a new outcome kind (ADR 0154 d1) |
| D11 | **Account mail.** `prepareAccountMail` becomes `async` and resolves the identity. With no origin, or an unusable identity, it answers `unavailable` before any row changes, as it does today for a missing variable. The wait depends on the organization alone. **Per caller** [src]: <br>• `register-account.ts:98`, `reset-password.ts:86`, `change-email.ts:89` and `confirm-email-change.ts:57` call it on the request path. Each call comes after a judgement of the request's own shape (the fields, the address's form, the body against the session, the token's form), and before any lookup of whether an account exists. <br>• `sign-in.ts:319` (through `after()` at `:295`), `password-changed-notice.ts:55` (`after()` at `:28-30`) and `email-change-reverted-notice.ts:79` (`after()` at `:40-42`) run after the response. Their callbacks must now await. <br>The readiness carries the identity and the resolved locale | Today's rule ("a link that cannot be written is not worth a row") holds, and no answer's timing depends on whether an address has an account [inf; QA times it]. **Rejected:** resolving inside `after()`, where rows would change and the mail be dropped silently |
| D12 | **The digest, per organization, before the claim.** Its identity uses the snapshot entry and `NeonOrganizationSettingsStore` over the run's own `executorOf(organization)`, so a refused context latches as it does today. Outcomes are §4.2. **Each organization has `DIGEST_ORGANIZATION_BUDGET_MS` = 45,000 ms, counted from the start of its run** [inf]. <br>• The known bounds before the send are the snapshot ask (5,000, cold only), settings (5,000, D5) and words (3 × 3,000). Claim and list have none. <br>• **A send reserve of 15,000 ms** covers the ceiling (1,000), the send (10,000) and the record (4,000 margin). <br>• **Immediately before `sender.send`, a run with less than the reserve left does not send.** It answers `failed` `DIGEST_TIMED_OUT`, with the day claimed and nothing recorded, so its kitchens stay eligible: the class of a refused send. <br>• The route races each run against the budget and moves on at its end. A started send then has its reserve to finish. A record that still outlasts the budget after an accepted send is reported `DIGEST_TIMED_OUT`, and the next digest may list those kitchens again. That is the class `DIGEST_RECORD_FAILED` already accepts. <br>• `maxDuration` is set on the route to a figure quoted from Vercel's current documentation and the owner's plan at S4's dispatch. **This plan states no figure** | W2b-5 cannot be met by `maxDuration` alone while claim, list and record have no deadline. Serial order is kept. **Limit, recorded:** one run reaches about `maxDuration ÷ 45 s` manufacturers. *Trigger:* that bound approaches the manufacturer count; then concurrency or per-organization resumption (backlog 348). **Rejected:** the request path's cached settings reader in a job (it bypasses the job's executor and its latch) |
| D13 | **The mail preview** uses the organization's identity origin, with the example origin when there is none, and the organization's brand (`withOrganizationBrand` over the catalogue `translation-mail-preview.ts` builds) | After S7a a preview would otherwise print "Lemnaria" for another organization. A preview never shows another organization's origin or name [inf: whether non-platform staff reach the panel is M20's question] |
| D14 | **Census (W2b's share of M-3).** A source census lists every reader of `LEAD_NOTIFICATION_ADDRESS`, `LEMNARIA_PUBLIC_ORIGIN`, `readPublicOrigin`, `isLoopbackPublicOrigin`, `publicOriginOfCanonicalHost` and the deployment identity constant. A planted new reader fails it. No production module outside `organization-mail-identity.ts` passes the deployment recipient or identity. **A later reader is added with its reason:** W5's verification mail, which has no organization and uses the sign-up host's origin, is the first expected entry | It closes the interim of S3a and S3b (§7). The phone and Turnstile parts of M-3 stay W2's and W5's |

### 4.1 The identity rule (D4)

| Organization's state | Origin | Recipient | From | Reply-To | Language |
| --- | --- | --- | --- | --- | --- |
| Settings unreadable, or not in the snapshot | none | none | — | — | — (no mail on any path; *transient*; the contact page stays open, D10) |
| `uses_deployment_origin` and `uses_deployment_notification_address` true (Lemnaria) | `readPublicOrigin(env)`, as today | `deployment` | bare sender, as today | none (no key) | its default (`ro`); account mail: the account's if offered |
| Both flags false, a canonical host, a plain-mailbox address | `https://<canonical host>` | that address | `{name: displayName, address: sender}` | that address | its default; account mail: the account's if offered |
| Both flags false, a canonical host, address null or not one plain mailbox | `https://<canonical host>` | none (*permanent*) | as above | none | as above |
| Both flags false, no canonical host (or two before `0056`) | none (*permanent*) | as the address allows | as above | as the address allows | as above |
| Display name breaks D7's rule (any flags, Lemnaria included; judged before the flags) | — | — | — | — | — (no mail; *permanent*; the outcome carries recipient `none`) |
| Mixed flags (owner SQL only; ADR 0201 d2 grants none) | each flag governs its own value | | identity follows the address flag | | |

What each path needs. Account mail needs an origin; its recipient is the customer. The notice needs a recipient; the
origin is optional (D10). The digest needs both.

Who writes which line. `readMailIdentity` writes its own line for the two states it decides itself: *transient* (settings
unreadable, directory unavailable) and a refused name. That line is written once per organization and reason for the life
of the process, through the shared writer of `organization-first-line.ts` (the settings reader's `claimFirstLine` is the
same claim). It writes **none** for "no recipient" or "no origin": whether either matters depends on the path, so S4, S5
and S7b each write their own line for what their mail lacks.

### 4.2 The digest by organization (W2b-1, W2b-5)

| Organization | Outcome | Day claimed | Line | Run |
| --- | --- | --- | --- | --- |
| Active or **suspended** (M18 W5 ruling kept, `run-…-for-manufacturers.ts:18-21`), addressed, with origin | `sent` / `nothing-to-send` to its own address, links `https://<its origin>/<its default>/staff/kitchens/…`, words in its default | yes | — | done |
| No canonical host and no origin flag, but a usable address | `unaddressed`, reason `no-origin` | no | one | done |
| No usable address and no address flag | `unaddressed`, reason `no-recipient` | no | one | done |
| Neither a canonical host nor an origin flag, and no usable address | `unaddressed`, reason `no-recipient` (S4 reports the missing recipient first) | no | one | done |
| Display name unusable | `unaddressed`, reason `display-name-unusable` | no | one | done |
| Settings unreadable, refused context, no row | `failed` `DIGEST_SETTINGS_UNAVAILABLE` | no | one | failed (`503`) |
| Missing from the snapshot, or the snapshot cannot be asked | `failed` `DIGEST_DIRECTORY_UNAVAILABLE` | no | one | failed |
| Deployment flag true, variable unset | `failed` `DIGEST_MAIL_UNAVAILABLE` or `DIGEST_ORIGIN_UNAVAILABLE`, as today | no | one | failed |
| Less than the send reserve left just before the send | `failed` `DIGEST_TIMED_OUT`; **no send starts**; nothing recorded; its kitchens stay eligible | yes | one | failed |
| Over its whole budget (a started send or a record still running) | `failed` `DIGEST_TIMED_OUT`, never reported as sent; a record that lands later is that run's own bookkeeping; a record lost after an accepted send may list the kitchens again next day (`DIGEST_RECORD_FAILED`'s class) | yes | one | failed |

`unaddressed` is a deliberate state, not a fault, so it does not turn the cron red every night. The line names the
organization's id and the reason, never an address, host or name.

**Dated note, 2026-12-23 (as built; the rows above are kept as planned):** [src] `run-staff-change-digest.ts` and
`run-staff-change-digest-for-manufacturers.ts`. See §18 for the details.
- `unaddressed` has a fifth reason, `origin-unusable`: the organization holds a canonical host that the origin maker
  refuses (`organization-mail-identity.ts:56-63`). It is the same class as `no-origin`: no claim, one line, run `done`.
- The last row's "Day claimed: yes" is **unknown** when the claim never answers: the budget ends the whole run, so the
  run may never have reached the claim. The first `DIGEST_TIMED_OUT` row (a send that did not start) is the one that
  knows the day is claimed.
- An organization the invocation had no room to start is `failed` `DIGEST_NOT_REACHED`: no ports made, nothing claimed.
- A refused job context makes the night `failed` (`503`) whatever the organization's own status.

## 5. Every reader of the two variables, and what becomes of it

Command, source only: `/usr/bin/grep -rn "LEAD_NOTIFICATION_ADDRESS\|LEMNARIA_PUBLIC_ORIGIN" apps/web/src packages/*/src
apps/web/next.config.ts`. Then the carriers: `notificationAddress`, `\breadPublicOrigin\b`, `isLoopbackPublicOrigin`
and `PUBLIC_ORIGIN_VARIABLE`.

| Reader | Today | After W2b |
| --- | --- | --- |
| `mail-configuration.ts:10,15,51,66` (the name, the list, the usability rule, the read) | Required; its value is the one inbox | Unchanged. Still required (D6). Read as a recipient only through `recipient = deployment` |
| `gmail-mail-sender.ts:97,99,104` (`notificationAddress` → `to`) | Every shop mail | The factory hands the resolved recipient. `to` is the deployment's only for `deployment` (S3a, S3b) |
| `smtp-mail-sender.ts:41,125,127` | Imported by nothing | Unchanged (W3's census pins it) |
| `create-mail-sender.ts` via `readMailConfiguration` | Builds with the one inbox | Takes the required `recipient` (S3b) |
| `select-mail-sender.ts:40` → `contact-availability.ts:18` | The page is open while the deployment can send | Plus the organization's identity: `isContactSendableFor` (S5) |
| `public-origin-variable.ts:3` (the name) | — | Unchanged |
| `queue-account-mail.ts:79` (`readPublicOrigin`) | Every account link | Only through the identity, for `uses_deployment_origin` (S7b) |
| `contact-production-ports.ts:106` → `deliver-notice.ts:143` | The notice's kitchen link | The identity's origin (S5) |
| `staff-change-digest/route.ts:182` | Digest links | The identity's origin (S4) |
| `translation-handlers.ts:514,516` | Preview links | The identity's origin, or the example (S8) |
| `turnstile-verification.ts:64,124,210-218` | Expected hostname and the test-secret rule | **Unchanged until W5.** Until then a challenge on another organization's host fails, so account flows there are tested with Turnstile faked (§14) |
| `account-mail-messages.ts:26` (a comment naming `readPublicOrigin` as the only maker) | — | Reworded to name both makers (S7b) |
| `WT/**` and `apps/web/vitest.config.ts` | 38 files name a variable (same grep, outside `src`) | They keep setting Lemnaria's deployment values; tests of another organization gain a settings row and a canonical host (§10, *contract changes*) |

## 6. Entry gates, ownership and run order

### 6.1 Entry gates
1. W2's lane is merged, S5 and S7 included. S5 owns `register-account.ts` and `contact-production-ports.ts`, which W2b
   edits too.
2. W3 is merged, and I, its QA and its review are done. After I, `PER/src/index.ts` lists settings exports by name.
3. **Before S7a merges:** the owner's read-only listing of published overrides (§12 item 1). An empty list means go; a
   non-empty one means stop.
4. The tree is frozen for each QA (WORKFLOW, *Freeze the tree*).

### 6.2 Who owns what
Each parallel slice runs in its own worktree, cut from the step's base and merged in the order of §6.3. A merge
conflict means an ownership breach, and is a stop. Within the wave, a file passes from slice to slice only in that
order.

| Slice | Production files | Test-support files it alone edits |
| --- | --- | --- |
| S1 | `PER/src/organization-directory.ts`, `neon-organization-directory.ts`, `fake-organization-directory.ts`; `SRV/organization/snapshot-organization-directory.ts`, `organization-directory-instance.ts` | `WT/support/vitest.setup.ts` (the directory mock), `WT/support/request-world.ts`, `WT/lib/server/organization/directory-for-tests.ts` |
| S3a | `SRV/mail/mail-identity.ts` (new), `smtp-transport.ts`, `gmail-mail-sender.ts`, and the one adapter call in each of `create-mail-sender.ts` and `create-customer-mail-sender.ts`, which passes the deployment recipient and identity (5) | `WT/lib/server/mail/mail-test-support.ts` if needed |
| S7a | `WEB/i18n/content.ts`, `WEB/messages/ro.json`, `ru.json`, `ro.d.json.ts` (data) | none (no golden hash may change) |
| S3b | `SRV/mail/create-mail-sender.ts`, `create-customer-mail-sender.ts` (both after S3a), `fake-mail-sender.ts` + one line each in the three callers (declared) | W3's factory tests: the new argument only |
| S2 | `SRV/public-origin.ts`, `SRV/organization/organization-mail-identity.ts` (new), `organization-settings-reader.ts`, `SRV/translations/effective-messages.ts` | `WT/lib/server/organization-mail-log-entries.ts` (new) + one spread line in `log-organization-census-entries.ts` |
| S4 | `app/api/cron/staff-change-digest/route.ts`, `SRV/staff/run-staff-change-digest.ts`, `run-staff-change-digest-for-manufacturers.ts`, `SRV/mail/staff-change-digest.ts` | `WT/support/job-wire-database.ts` (the settings read on the job wire) |
| S5 | `SRV/contact/contact-production-ports.ts`, `contact-availability.ts`, `app/[locale]/configurator/contact/page.tsx`, `app/[locale]/d/[id]/contact/page.tsx`; built: `SRV/contact/contact-mail-ports.ts` (new: the identity as ports, the one factory call of the contact) and `contact-log.ts` (one function, `reportContactNoticeRecipientMissing`) | the two census files of the three callers (the contact's line only) |
| S6 | `SRV/mail/lead-notification.ts`, `SRV/contact/sent-kitchen-link.ts`, `deliver-notice.ts`, `contact-production-ports.ts` (after S5) | — |
| S7b | `SRV/account/queue-account-mail.ts`, `SRV/mail/account-mail-messages.ts` (a comment only, §5) + `await` at the seven callers of §3 (declared) | — |
| S8 | `SRV/translations/translation-handlers.ts`, `translation-mail-preview.ts` | the census test (new) |

### 6.3 Run order (at most three agents at once)

| Step | Agent 1 | Agent 2 | Agent 3 |
| --- | --- | --- | --- |
| 1 | S1 | S3a | S7a (after gate 3) |
| 2 | QA S1 (persistence suite; one at a time) | QA S3a | QA S7a |
| 3 | S2 (after S1 and S3a merge) | S3b (after S3a; it takes over both factories) | — |
| 4 | QA S2 | QA S3b | — |
| 5 | **Mini-review of S1, S2, S3a, S3b:** logic, clean-code, security (3) | | |
| 6 | S4 | S5 | S7b (after S7a) |
| 7 | QA S4 | QA S5 | QA S7b |
| 8 | S6 (after S5) | — | — |
| 9 | QA S6, then S8, then QA S8 | — | — |
| 10 | **Review of the wave:** logic, clean-code, security (3), then fixes, then QA again | | |

Merge order: S1, S3a, S7a, S3b, S2, then S5, S4, S7b, S6, S8.

**Departure, by the coordinator, 2026-12-23:** step 1 (S1, S3a, S7a), and S3b, S2 after it, may be written before slice I
and before W2's S5 and S7 are reviewed. No open slice owns their files: W3's code is closed, S6 is the last W2 slice that
edited the messages, and I edits the persistence barrel, which none of them does. S4 to S8 wait for gates 1 and 2. The
slices run one after another in this one worktree and not in worktrees of their own, because the limit is three agents
and QA needs the same tree. The owner's listing of overrides (gate 3) still comes before M23 merges.

## 7. Slices

None of the slices needs a database, a role, a secret, DNS or a deployment to build, or to pass its own gate. Every
test runs on fakes, on the mocked Neon driver, or on nodemailer's composer, which opens no socket. What does need them
is owed and listed per slice in the *Owed* column, and in §12.

**When it can start.** Everything waits for the entry gates of §6.1 (parent §6: "W2, W2b and W3 may not overlap"; "any
mail file" may not be written early). S1 is the one slice whose files no open W2, W3 or I slice owns at `53855d67`.
Pulling it forward would be a departure, for the coordinator to record if it wants one.

| Slice | Work (≤ 5 items) | Tests to write or change | Reading | Owed (DB / role / secret / deploy) |
| --- | --- | --- | --- | --- |
| **S1 Canonical host in the snapshot** (Full) | D1, D2: the field, the statement, the fake, the copy, the read by id and its getter | Agreement of fake and mocked Neon on zero and one canonical row; two canonical rows tested on `hostDirectoryEntryOf` and the mocked Neon driver (answering `none`, the organization readable), and the fake's refusal of the same contents; `plainCopyOf` round-trip property over generated directories, **with a sabotage run that drops the field and goes red**; a slot without the field is re-asked; `entryOfOrganization` for a known, unknown and unreadable organization; `neon-organization-directory.test.ts:341` changes from "not contain" to the new exact statement (a contract change, named) | §4 D1, D2; §3 *snapshot*; W1 plan D1, D4; `0036:13`; `0056`; `organization-directory.ts:160-231`; `neon-organization-directory.ts:141-215`; `snapshot-organization-directory.ts` (whole); `vitest.setup.ts:60-100`; `request-world.ts` | **DB:** `neon-organization-directory.live.test.ts` with canonical rows, after `0056` is applied (§12) |
| **S3a Identity on the wire** (Full + security) | D7 at the adapter: (1) the types `MailRecipient` and `MailSenderIdentity`, and the deployment constant, in `mail-identity.ts`; (2) the display-name rule; (3) `from` as an object and `replyTo` as an own key; (4) the adapter takes recipient and identity, and refuses unsent on an unsafe name or a non-mailbox Reply-To; (5) the factories' one adapter call each passes the deployment recipient and identity, so the tree compiles and behaves as today. **First commit: a baseline test** pinning today's options for the shop and customer adapters on fixed inputs, green before any production edit | W2b-3 property: a display name from arbitrary strings, with line breaks, quotes, commas, `<`, `@`, bidi controls and non-Latin letters, composed by nodemailer's real composer, yields exactly one `From`, one `To`, at most one `Reply-To`, no other header, and one envelope recipient. W2b-4 at the adapter: the deployment identity's options equal the baseline, with no `replyTo` key. `qa-8n-header-injection` and `gmail-mail-sender.test.ts` green | §4 D6, D7; ADR 0154 d1, d5; ADR 0164 d1, d2, d4 and Amendment A; `smtp-transport.ts`; `gmail-mail-sender.ts`; `customer-mail.ts`; `plain-mailbox.ts`; nodemailer `mime-node/index.js:1194-1240,1433-1470,1541-1551` | **Secret:** the owner's one real send (§12 item 7) |
| **S7a The 18 mail keys** (Light) | D9's words: the 18 keys of §8 take `{brand}` in `ro`, `ru` and the generated mirror; `content.ts` passes `brand` to each | Lemnaria's rendered text of every one of the 18 keys is byte-identical (no golden hash changes); under organization 3 none holds "Lemnaria"; a published override of one key whose `base` is the old text is stale and renders the new file text (W2 D10); `catalogue-parity` and `golden-output` green | §8; W2 §4 D8 to D10, §8; ADR 0095 d2; ADR 0188 (stale rule); re-check B6; `text-overlay.ts`; `engineering-conventions.md` §4 | — (gate 3 is a database read by the owner) |
| **S3b The factories take the recipient** (Full) | D6: (1) a required `recipient` for the shop factory and a required identity for both; (2) `none` gives a guarded refusing sender; (3) the fake records the recipient and identity it was built with; (4) the three callers pass the **deployment** recipient and identity explicitly (an interim equal to today, closed by S4, S5, S7b and asserted by S8) | Every built sender is guarded, for each recipient kind (W3's census and `mail-factories-platform-ceiling` green with the new argument only, and no assertion removed); `none` reaches neither the adapter nor the fake, and answers `refused` without a status; a call without a recipient does not compile (a `@ts-expect-error` test) | §4 D6; W3 §4 D7, D8; `create-mail-sender.ts`; `create-customer-mail-sender.ts`; `fake-mail-sender.ts`; `platform-mail-ceiling.ts`; `qa-m23-w3-s3-sender-census.adversarial.test.ts` | — |
| **S2 The identity** (Full + security) | D3, D4, D5, D9's loaders: (1) the second maker; (2) `mailIdentityOf` and the request reader; (3) the mail deadline in the settings reader; (4) the mail loader and the job wrapper with the brand | §4.1 as a property over every combination of flags, address shapes, canonical states and settings readings: the origin is the deployment's **only** under its flag, the recipient likewise, and nothing names another organization's host or address; the second maker refuses loopback, `http:`, an address literal, a trailing dot and upper case; a mail reader joining a 300 ms proxy read still waits 5,000 ms; the identity line names id and reason only (log census) | §4 D3 to D5, D9, §4.1; W2 §4 D2, D7, D8; ADR 0165 D7; ADR 0197 d3; `public-origin.ts`; `organization-settings-reader.ts`; `effective-messages.ts:540-680` | **DB:** the settings read on Neon is I's live test (§12) |
| **S4 The staff digest** (Full + security) | D8 for the digest, D12, §4.2: (1) recipient, origin, language and brand per organization, before the claim; (2) the new outcomes and codes; (3) the per-organization budget; (4) `maxDuration` with a quoted figure | W2b-1: organizations 2, 3 (active), 4 (suspended), 5 (no host), 6 (no address) in one run. Lemnaria's fake inbox receives exactly one digest, its own; 3 and 4 go to their own addresses with links on their own hosts and in their own locales; 5 and 6 are `unaddressed`, unclaimed, one line each; the run is `done`. W2b-5: one organization that never answers costs at most its budget, and the later ones are sent. A claim that answers with less than the send reserve left starts no send, records nothing, and leaves the kitchens eligible. Lemnaria's options equal the baseline. `qa-m18-w7-job-isolation-sweep` green, its job wire answering the settings read | §4 D8, D12, §4.2; backlog 388 (fourth gate), 392; M18 W5 ruling (suspended); `route.ts`; `run-staff-change-digest*.ts`; `staff-change-digest.ts`; `effective-messages.ts:115,560-605` | **Deploy:** the `maxDuration` figure is quoted, not observed. **DB:** Lemnaria's e2e (§12) |
| **S5 Contact recipient, origin, availability** (Full + security) | D10: (1) the identity read after admission; (2) `createSender` with the organization's recipient; (3) the notice's origin and brand; (4) the page's availability per organization | W2-4 (blocker): a submission on A's host is mailed to A's address. With A's address null and the flag false, the row is stored, the fake records no message, the answer is `502 CONTACT_NOTICE_NOT_SENT`, and one line is written; `LEAD_NOTIFICATION_ADDRESS` is never the recipient. Unreadable gives `unavailable` and nothing stored. No origin gives a notice with "link unavailable". The page is closed for the null address only. While settings are unreadable it stays open and answers within the reader's 1,000 ms | §4 D6, D10; W2-4; ADR 0157 d1; ADR 0165 D4; ADR 0164 d6; `contact-production-ports.ts`; `submit-contact.ts:330-375`; `deliver-notice.ts`; `contact-availability.ts`; the two pages | **DB:** Lemnaria's e2e (§12) |
| **S6 The notice's language** (Full) | D8 for the notice: (1) `NOTICE_LOCALE` deleted; (2) the link path, its allow check and the placeholder in one locale, the organization's; (3) `lang` and the words in it | A `{ru}` organization's notice links `/ru/s/<token>` and **prints the link** (not "unavailable"); Lemnaria's notice equals the baseline; a link in a locale other than the notice's is refused by the check | §4 D8; ADR 0154 d8 (Q34); ADR 0165 D4, D5; `lead-notification.ts:40-80,340-365,500-515`; `sent-kitchen-link.ts`; `deliver-notice.ts:40-110` | — |
| **S7b Account mail** (Full + security; seven one-line callers declared) | D8 for accounts, D11: (1) `prepareAccountMail` async with the identity; (2) the language once, from the offered list; (3) brand and identity on the message; (4) the seven `await`s | W2-3 (mail half): an account stored in `ru` under a `{ro}` organization gets mail in `ro`; A's verification link is on A's origin; with no canonical host and no flag, registration answers `unavailable` and writes no row. Each of the seven paths waits the same way whatever the address (QA times it). Lemnaria's options equal the baseline | §4 D7, D8, D11; W2-3; ADR 0172 d5 and Amendment E; `queue-account-mail.ts`; `account-mail-messages.ts`; the seven callers at the lines of §3 | **DB:** Lemnaria's e2e (§12) |
| **S8 Preview and census** (Light) | D13, D14: (1) the preview's origin; (2) the preview's brand; (3) the census | Organization 3's preview has its own origin, or the example one, and its own name, never "Lemnaria" or `LEMNARIA_PUBLIC_ORIGIN`'s; organization 2's preview is unchanged. The census of §5, a planted reader failing it, and no production module but the identity module passing the deployment recipient or identity | §5; §4 D13, D14; parent §7 M-3; `translation-handlers.ts:370-390,500-525`; `translation-mail-preview.ts`; `qa-m23-w3-s3-sender-census.adversarial.test.ts` (method) | — |

**Per slice: what must not happen, and the intent to state in the dispatch**

| Slice | Must not | Governing intent |
| --- | --- | --- |
| S1 | Make an organization unreadable for a mail reason; let a copy drop the field; add a query per host or per mail | The snapshot carries what a mail needs, and the request path pays nothing for it |
| S3a | Change a byte of the deployment identity's options; compose an address string; trust nodemailer as the guard | A name typed by a stranger reaches one header, quoted, and nothing else |
| S7a | Change `brand`'s file text or any golden hash | Lemnaria reads the same words; nobody else reads "Lemnaria" |
| S3b | Default the recipient; build or wrap a sender outside the factories; drop the decorator | The recipient is chosen per organization, and every sender is still counted |
| S2 | Fall back to a deployment value; call a factory; name a host, an address or a name in a line | An organization's mail is addressed from its own row, or not at all |
| S4 | Claim a day before the identity is known; mark a refused or timed-out digest as sent; let one organization stop another | Each manufacturer's digest is its own (backlog 388) |
| S5 | Mail `LEAD_NOTIFICATION_ADDRESS` for an organization without the flag; read the identity before the limiter | A lead reaches its own shop or no shop (W2-4) |
| S6 | Build a link in one locale and check it in another | The notice's link works in a language the shop serves |
| S7b | Change a row before the mail is known to be writable; wait longer for one address than another | Account mail is the organization's, with today's guarantees |
| S8 | Show another organization's origin or name in a preview; allowlist without a reason | Every reader of a deployment value is named |

## 8. User-visible strings (S7a)

**Changed: "Lemnaria" becomes `{brand}`, and nothing else.** Lemnaria's rendered Romanian and Russian are
byte-identical. The keys are:
- `leadNotice.noReply` and `accountMail.noReply`;
- `accountMail.confirmEmail.{subject,intro}`;
- `.alreadyRegistered.{subject,intro}`;
- `.resetPassword.subject`;
- `.passwordChanged.subject`;
- `.emailChange.{subject,intro}`;
- `.emailChangeAddressInUse.{subject,intro}`;
- `.emailChanged.{subject,intro}`;
- `.emailChangeReverted.{subject,intro}`;
- `.emailChangeRequested.{subject,intro}`.

That is 18 keys in each of `ro.json` and `ru.json` (re-check B6). In `ru.json` the name is written in Latin letters
(re-check B6: no Cyrillic form), so `{brand}` takes no Russian case ending [src].

**Not changed.** `brand` itself, and the three keys W2 S6 changed. No key is added.

**Reached for the first time [inf, §16 W2b-Q2].** A `{ru}`-default organization's notice and digest are written in
Russian. The `leadNotice` and digest leaves in `ru.json` are drafts that ADR 0154 d8 says nothing reads while the
language is `ro`. An arbitrary company name inside these sentences is the translator's to confirm (re-check B6). **No
Russian line is approved by this plan.**

## 9. QA counterexamples, with the expected answer

| Slice | Try | Expected |
| --- | --- | --- |
| S1 | Organization 3 with hosts `a.x` (canonical) and `b.x`; organization 5 with none | `host a.x`; `none` |
| S1 | Organization 4 with two canonical rows, on the mocked Neon driver and through `hostDirectoryEntryOf` | `none`, and 4's pages still resolve |
| S1 | The same contents handed to the fake | The fake refuses to be made, as `0056` will refuse the second row |
| S1 | Zero and one canonical row on the fake and on the mocked Neon driver | Equal entries, `canonical` included |
| S1 | A slot planted without `canonical`; a slot with `canonical: {kind: "host", host: "c.x"}` where `c.x` is not in `hosts` | Not held, asked again; refused as not an entry |
| S1 | `entryOfOrganization` for 2, for an unknown 99, for an unreadable row | Lemnaria's entry with `none`; `not-in-directory`; `not-in-directory` |
| S3a | Display names `Acme`, `A, B <x@y.z>`, `"Q"`, `a\r\nBcc: v@x.md`, `‮evil`, `Мебель Плюс`, 120 Cyrillic letters | One `From`, no `Bcc` and no extra header; the CR/LF and U+202E names make the identity unusable; the Cyrillic name is an encoded word |
| S3a | Reply-To `a@b.md, c@d.md`; `a@b.md\n` | No mail built (refused unsent), no second recipient |
| S3a | The deployment identity on fixed inputs | Options deep-equal the baseline; `"replyTo" in options` is false |
| S3b | `createMailSender(env)` with no recipient | Does not compile |
| S3b | Recipient `none` with the fake flag; with the provider | `refused`, no status; the fake records nothing; nodemailer's `createTransport` never called; one ceiling hit |
| S3b | 400 mails, then a 401st with any recipient | `quota-spent`, as W3 |
| S2 | Flags `(origin true, address false)` with own address `x@y.md` | Origin from env; recipient `x@y.md`; organization identity |
| S2 | Settings read times out at 300 ms in the proxy; a mail read joins it | The mail read waits up to 5,000 ms for the store's own answer |
| S2 | Canonical host `127.0.0.1`, `localhost`, `a.localhost`, `shop`, `xn--bcher-kva.example`, `A.example` | Refused, refused, refused (D3: nothing under `.localhost`), refused (one label), accepted, refused (no stored host is upper case) |
| S8 | Organization 3's preview, no canonical host, display name `Acme` | `https://example.com` links and "Acme", never `LEMNARIA_PUBLIC_ORIGIN`'s origin or "Lemnaria" |
| S4 | §4.2's five organizations in one run, in a random order (property) | As §4.2; Lemnaria's inbox gets only Lemnaria's digest |
| S4 | Organization 3's settings store never answers | `DIGEST_SETTINGS_UNAVAILABLE` after 5 s (D5), unclaimed; later organizations still sent |
| S4 | Organization 3's claim answers after 35 s (fake clock) | No send starts; `DIGEST_TIMED_OUT`; the day is claimed, nothing recorded, its kitchens eligible next day; later organizations still sent |
| S4 | Organization 3's send is accepted, then `recordDigested` never answers | `DIGEST_TIMED_OUT` at 45 s, never `sent`; the run moves on |
| S4 | A suspended organization 4 | Its digest is sent to 4's address, on 4's host (which answers `503`; recorded, §14) |
| S5 | Contact on organization 3's host, address `shop@acme.md` | The fake shop sender was built with `address shop@acme.md`; the message has no recipient member |
| S5 | Organization 3 with null address; the page, then a direct POST | The page is closed; the POST answers `502`, the row is stored, no message is recorded, and one identity line plus the notice-not-sent line are written |
| S5 | Organization 3's settings unreadable (the store hangs) | The page renders within the reader's 1,000 ms and is open (today's environment-only check); the POST answers `unavailable` and nothing is stored |
| S5 | Organization 3 with no canonical host and an address | The notice is sent with "link unavailable"; no link of another origin |
| S6 | `{ru}` organization; a design request | `/ru/s/<token>`, printed as a link; `lang="ru"` |
| S7b | Register on organization 3 (Turnstile faked), account locale `ru`, organization `{ro}` | The mail is in `ro`, its link is `https://<3's host>/ro/account/…`, From is `3's name`, Reply-To is 3's address |
| S7b | Register on organization 3 with no origin | `unavailable` before any row; the account store holds nothing |
| S7b | Timing of `register` for an existing and a new address on organization 3 | Same distribution (the identity read is before any lookup) |
| S7a | Organization 2, a published override of `accountMail.noReply` with the old `base` | Stale: the new file text renders "Lemnaria" through `{brand}` |
| S8 | A planted `readPublicOrigin(process.env)` in a new module | The census fails, naming the module |

## 10. Acceptance criteria and their tests

| Criterion | Proved by |
| --- | --- |
| W2-4 (blocker) | S5's contact tests on two mapped hosts (fakes) |
| W2b-1 (blocker) | S4's five-organization run; **owed**: Lemnaria's e2e |
| W2b-2 Every link of A is on A's origin, in a locale A serves; no origin means no mail | S2's property; S4, S6, S7b path tests. **Narrowed for the notice** (D10, §15) |
| W2b-3 A display name adds no header and no recipient | S3a's property through nodemailer's composer |
| W2b-4 Lemnaria's mail is byte-identical on the wire | S3a's baseline, re-run by S4, S5, S6 and S7b on their path; **owed**: the owner's real send for what Gmail does after the options (§12 item 7) |
| W2b-5 One hanging digest does not stop the others | S4's budget test |
| W2-3 (mail half) | S7b |
| W2b-6 (this plan) The canonical host survives every copy of the snapshot | S1's round-trip property and its sabotage |
| W2b-7 (this plan) Every sender stays guarded and built in the two factories | S3b plus W3's census, unchanged but for the argument |
| W2b-8 (this plan) No "Lemnaria" in another organization's mail; Lemnaria's words unchanged | S7a, and S4, S5, S7b under organization 3 |
| W2b-9 (this plan) An unsafe display name stops that organization's mail, and nobody else's | S2 and S3a |
| W2b-10 (this plan) The contact page is closed exactly when the organization has no address by its own row (permanent); a settings outage never closes it nor holds it past 1,000 ms (backlog 417) | S5 |
| M-3 (W2b's part) | S8's census and the two-host tests above; **owed**: one production build with two mapped hosts (§12) |

**Contract changes, not regressions.** Each is named in the slice's handoff, with the assertion kept.
- `neon-organization-directory.test.ts:341` (S1).
- Tests that build a `HostDirectoryEntry` by literal gain `canonical` (S1).
- W3's factory tests gain the argument (S3b).
- Mail tests of an organization other than 2 seed a settings row and a canonical host (S4, S5, S7b).
- The job wire answers the settings read (S4).

Any other red test is a finding.

## 11. QA and reviewers: Reading

- **QA:** this file §2, §4, §4.1, §4.2, §9; parent §2 *Must not happen*, §5.6, §7 W2b, §8 *W2b*; ADR 0154 d1; ADR 0164 d2,
  d4; ADR 0197 d3; ADR 0151; `engineering-conventions.md`, *Coverage an adversarial pass owes*.
- **Logic reviewer:** §3, §4; parent §5.6; ADR 0154 d1, d8; ADR 0164 d2, d4, Amendment A; ADR 0165 D4, D7; ADR 0157 d1;
  W2 D7, D8; W3 D7, D8; the diff.
- **Clean-code reviewer:** `engineering-conventions.md`; the diff. Told: S3b's deployment arguments at the three callers
  are an interim, as are S3a's deployment arguments inside the two factories. S3b replaces the second, and S4, S5 and
  S7b the first; S8 asserts both are gone.
- **Security reviewer:** §2 *Must not*, §4 D6, D7, D10, D11; ADR 0164 d4; ADR 0172 Amendment E; ADR 0197 d3, d6;
  research 03 §6.2; the diff. Ask first: can any value of one organization (address, host, name) reach another
  organization's mail? Can a display name or a stored address reach a header unquoted, or add a recipient? Does any
  path's timing depend on the address?

**Governing intent, to paste into each dispatch.** *A mail belongs to one organization: its inbox, its origin, its
language and its name, read from its own rows. Where those cannot be read, nothing is sent, and nothing of Lemnaria's is
sent in its place. Lemnaria's mail leaves exactly as before, and every mail is still counted in the platform's
ceiling.*

## 12. Verification, owed checks, commits

1. **Before S7a merges** (owner, read-only, on every environment with published texts, production included). List
   organization 2's published overrides of the 18 keys of §8 **and of `brand`**, in `ro` and `ru`, in the newest
   `translation_versions` row (a published override of `brand` wins over the organization's name, ADR 0202 d5, and from S7a on it
   changes the wording of all 18 texts, which used to spell the name out). An empty list means go on; a non-empty one means stop (W2 D10's rule). Also confirm that the 18 keys' file
   texts at merge time match what was listed.
2. Per slice: the paired tests and the affected suites, run by the coordinator and quoted (`cd packages/persistence &&
   pnpm exec vitest run <files>`; `cd apps/web && pnpm exec vitest run <files>`). Persistence runs are one at a time.
   Run `apps/web` `tsc --noEmit` after S3b, S7a and S7b.
3. At the wave's close: `pnpm check` in the wave's tree, quoted.
4. **Owed database checks**, after W2's and W3's owed checks, on `lemn_conf_m23_test` once the owner creates it.
   `TEST_DATABASE_URL` is set only in that run's shell and never printed, and the guard's line naming the database is
   quoted.
   1. `cd packages/persistence && pnpm exec vitest run tests/neon-organization-directory.live.test.ts` with canonical
      rows (after `0056`).
   2. Lemnaria's full e2e on M23's dev database, with no host source and no spec edited (M-1). This needs `0057`, its
      grant and Lemnaria's row first.
5. **Owed build check.** One production build against the test database, with `TRUSTED_HOST_SOURCE=host` in that shell
   only and the fake mail flag on. Test organizations 3 and 4 each get a settings row and a canonical host. Then:
   - a contact submission on each reaches only its own recipient;
   - the digest route mails each its own;
   - Lemnaria's inbox gets only its own.
   Count with the fake sender, never a real one.
6. **Owed figure.** S4's `maxDuration`, quoted from Vercel's current documentation (Context7) and the owner's plan.
7. **Owed secret (owner).** One real send from a non-deployment identity, to see whether Gmail keeps the display name
   and the Reply-To (§14). Until then that half of W2b-4 and M-3 is [inf].
8. Commits: per slice, then review fixes. The S3a baseline test lands in its own commit, before S3a's first production
   edit.

## 13. Stop conditions

- A slice needs a file of another slice, a sixth production file beyond those declared, or a new export from the
  persistence barrel.
- W3's census needs a new allowed importer of `smtp-transport`, a fourth factory caller, or a sender outside the
  factories.
- The baseline of S3a cannot be kept for the deployment identity.
- An existing golden hash changes, or the override listing (§12 item 1) is not empty.
- The identity can be decided only from a request's host or headers.
- The digest's `maxDuration` cannot be quoted.
- A recorded decision blocks a slice: ADR 0154 d1, ADR 0164 d2 or d4, or ADR 0165 D4 or D7 read against a slice's
  intent. The implementer reports; the coordinator answers before any code.

## 14. Risks

| Risk | Mitigation |
| --- | --- |
| Code deploys before `0057`, its grant or Lemnaria's row: every Lemnaria mail stops and the contact page closes | Deploy order in I's runbook (W2 §6.3 items 9, 10). Nothing ships mid-milestone. Owed e2e (§12 item 4) |
| A settings outage stops Lemnaria's mail (D5) | Outage only, logged, 5 s for a cold start. Recorded as an M-1 exception beside W2 D7 |
| Gmail replaces the display name with the account's own, which could read "Lemnaria" on another organization's mail [inf] | Owner's real send (§12 item 7) before any second organization sends mail. If Gmail rewrites it, this is a stop for G2, not for W2b |
| Reply-To shows the administrator's sign-up address to every customer | §16 W2b-Q1; W5's form can say so |
| A `{ru}` organization reaches unsigned Russian notice and digest copy | §16 W2b-Q2; translator sign-off before the first such organization |
| Canonical changes take up to 30 s (the snapshot); a job reads a snapshot up to 30 s old | Accepted [inf]; an organization created within 30 s of the digest is `DIGEST_DIRECTORY_UNAVAILABLE` for that day |
| Serial digest: `maxDuration ÷ 45 s` bounds the manufacturer count | D12's trigger; backlog 348 |
| A suspended organization's digest links answer `503` | Recorded; the M18 ruling keeps the digest |
| W6's e2e follows a link on `https://<slug>.localhost` with no port | W6's to solve. The parent plan's e2e signs in on `<slug>.localhost` but follows no mail link built from a canonical host (the verification mail's link is on the sign-up host, §5.3), so the maker refuses `localhost` and `*.localhost` outright |
| Turnstile stays pinned to Lemnaria until W5, so account flows on another host cannot be exercised end to end | Unit tests fake Turnstile; W5 owns the change |

## 15. Where this plan departs from the parent

- **Ten slices, not two** (§7). The five-file limit cannot hold two.
- **W3 ran before W2b** (W3 §15). So W2b keeps W3's decorator and census instead of wiring the ceiling itself.
- **The notice without an origin is sent without its link** (D10), as ADR 0165 D4 rules. W2b-2's "is not sent" holds for
  account mail and the digest only.
- **A permanent "no address" stores the request and answers `502`** (W2-4's letter). A transient unreadable identity is
  refused before storing.
- **The contact page closes only for that permanent case** (D10). §5.6 said the page "asks the organization's own
  address", and a settings outage leaves it open on today's environment check.
- **The digest's "no address" and "no host" are `unaddressed`, not `failed`** (§4.2). The parent said only "no mail, one
  line logged".
- **Lemnaria's identity is tied to `uses_deployment_notification_address`** (D4). §5.6 gave every organization a display
  name and a Reply-To, which W2b-4 forbids for Lemnaria.
- **`\p{Cf}` is refused in a display name** (D7), beyond ADR 0164 d4's line rule.
- **A blank display name is refused as well** (S3a as built, 2026-12-23): nodemailer writes a blank name as the bare
  address, so the mail would read as the deployment's. "Blank" means nothing to see: only spaces, default-ignorable
  characters (U+3164, variation selectors, U+034F), combining marks, or U+2800. A name with visible text keeps passing
  with a no-break space or a combining mark in it. **A name holding `=?`, the opener of an RFC 2047
  encoded word, is refused too**, without decoding it: a reader that decodes one inside quotes would show characters the
  rule refuses, and readers accept malformed words that no exact shape covers (S3b's QA). Amendment B records both with
  D7's rule.
- **Names that need a joiner are refused** (consequence of `\p{Cf}`, seen by S3b's QA): a family emoji, a Persian word
  with U+200C, some Hindi conjuncts. Romanian and Russian names need none. Such an organization gets no mail, so the
  sign-up form must apply the same rule (§17).
- **The adapters' addressing argument is optional after S3a** and falls back to the deployment's. D6 rejects such a
  default, so **S3b also owns `gmail-mail-sender.ts`**: it makes the argument required there and updates every test call,
  `qa-m23-w3-s3-equality` included, by the new argument only.
- **ADR work owed at close is more than notes** (scribe):
  - ADR 0164 needs **Amendment B**: d2 (`to` per organization) and d4 (display name and Reply-To allowed, under D7's rule).
  - ADR 0154 d8 needs a note: the notice is written in the organization's default locale; Q34 stays open.
  - ADR 0165 D7 needs a note: a second origin maker, from the canonical host.
  - The parent named only notes on 0164 and 0165.

## 16. Open questions (recommended, built on, owner has not ruled)

The labels are prefixed so they cannot be confused with W2 §15's Qa to Qc.

- **W2b-Q1.** Reply-To on every mail of a non-Lemnaria organization is its notification address. At creation that is
  the administrator's sign-up e-mail, so every customer sees it, while the copy still says "do not reply".
  *Recommended:* yes, keep the copy. Without it, a reply quoting a lead or an account goes to the deployment's mailbox.
  W5's form tells the administrator.
- **W2b-Q2.** A `{ru}`-default organization's notice and digest are written in Russian, reaching unsigned drafts.
  *Recommended:* yes, with the owner's sign-off of those leaves before the first such organization (W5 lets a sign-up
  choose `ru`).
- **W2b-Q3.** The 5,000 ms mail settings deadline and failing closed for mail during a settings outage (D5), while the
  contact page stays open (D10). *Recommended:* as built.
- **W2b-Q4, withdrawn 2026-12-23.** It asked whether an account's mail stays in a language its organization dropped, and
  recommended yes. That contradicted W2-3 and W2b-2, which already answer: such mail is in the organization's default
  locale, so its links open in the language it is written in. Until S7b is built the code still writes it in the
  registered language. *Dated note, 2026-12-23:* that last sentence is out of date. S7b is built (`773c6d5f`), and
  `queue-account-mail.ts` takes the account's language only when the organization offers it, else the organization's
  default (`languageOfAccountMail`, [src] lines 177 and 211).
- Parent Q1 (`lemn_conf_m23_test`) is unanswered and blocks every owed check. Parent Q34 (ADR 0154 d8) stays open.

## 17. What W4 and W5 can build offline

"Offline" means: no database, role, DNS record, secret or deployment is needed to write the part and pass its own
tests. **That is not permission to dispatch it.**
- W4 may not be dispatched before E6 (ADR 0201 accepted) and E7 (P0 to P5 run) (parent §4, §6).
- Parent §6 lets a part be written early only when its files are new and shared with nobody.
- Parent §6 forbids an early migration, an early edit of `PER/src/index.ts`, `proxy.ts`, any mail file or the message
  files, and an early table list, census or privilege test.

| Part | Files | Depends on | Why it needs no database, role, DNS or deployment | When |
| --- | --- | --- | --- | --- |
| W4: insert-only seed statements for every per-organization row | New `PER/src/provisioning-*.ts`, not exported; statement-text tests | ADR 0201 d2, d3 (Proposed); the literals of `0009:52`, `0024:62`, `0025:76`, `0029:68`, `0034:76`, `0035:56`; W2 §5 for `organization_settings` | Statement text and a recording executor, as W2 S2 tested its store | Early (parent §6 row 4); rework if E6 amends ADR 0201 |
| W4: the template book, stamped, and its insert-only `price_book_versions` statement | Same files | `SAMPLE_PRICE_BOOK`, `stampedWithVersion` (`seed-price-book.ts:92`); parent Q5 | Pure | Early (parent §6 row 4) |
| W4: the guard statement and the batch order, as text | Same files | ADR 0201 d3 | Text only. That it aborts the batch is P6, owed | Early; proven only by P6 |
| W4: the provisioning store's interface, fake and contract, with M-2's property on the fake | New `PER/src/provisioning-store*.ts`, not exported | ADR 0201 d3, d4; the sign-up row's shape (parent §5.3) | Fake only. The Neon form's live half and the variable's census wait | Early as new files; the Neon store and census at dispatch |
| W4: the sign-up row's store (hold, expire, consume, erase) on a fake | New files, not exported | Parent §5.3; ADR 0201 d6 | Fake only | Early as new files |
| W4: the miss path's host predicate (exactly one label before `TENANT_APEX`, `isSubdomainShape`) | One new pure file | Parent §5.4 step 3; `subdomain.ts` | Pure. Its merge into the snapshot waits for W2b S1 | Early as a new file |
| W4 and W5: readers of `TENANT_APEX` and `PLATFORM_SIGNUP_HOST` (absent means refuse, or off) | New pure files | Parent §5.1 | Pure, over an environment handed in | Early as new files |
| W5: **the Turnstile baseline test** of today's rule | One new test file; no production file | `turnstile-verification.ts:158,210-218` | Test only, on today's code | **Any time** (parent §5.6 asks for it first) |
| W5: the sign-up form model and its messages list | New `WEB/signup/*`; no message file edited | Parent §5.3 item 1; `judgeSubdomain`; Q6 (trimmed fields) | Pure | Early (parent §6 row 5) |
| W5: the availability answer (`reserved` by whole host, `taken`, `available`, `invalid`) over a fake sign-up store | New pure file | Parent §5.3 item 2; the W4 sign-up store fake | Pure plus fake; the route waits | Early as a new file |
| W5: the verification mail's builder | New pure file | W2b S2 (the second origin maker or an equivalent), S3b (the factories' identity argument); a reasoned entry in W2b's census (D14), since this mail has no organization | Pure | After W2b |
| W5: the display-name rule in the sign-up form | The form model above | W2b S3a's rule (D7), imported, never copied | Pure | After W2b S3a |

**What cannot start, and what it waits for**
- `0059` and `0060`: parent §6 forbids early migrations. Their numbers follow I's `0057` and `0058`. Applying them waits
  for E2 and Q1.
- `app_provisioning`'s privilege test, run as the role, and probes P0 to P8: E3 (the role), E2 and Q1 (the database),
  E7.
- W4's dispatch as a whole: E6 and E7.
- The census of `PROVISIONING_DATABASE_URL` and the edit of `open-database.ts`'s closed union of variable names: W4's
  dispatch (a census may not be written early).
- The miss path wired into the snapshot: W2b S1 (the same file) and W4's dispatch.
- The prune of sign-up rows: W4's migration.
- W5's `proxy.ts` branch, the `i18n/request.ts` branch, the sign-up root layout and `not-found.tsx`: parent §6 (no early
  `proxy.ts`), and W4.
- The submit and verify routes: W4's store and migration.
- The Turnstile hostname per organization: W5, after its baseline.
- Every browser check, W5-5 and the 390×844 captures on `sirbu.xyz`: E4 (DNS) and E5 (Turnstile widget hostnames). A
  capture on `localhost` needs a local build, which waits for W5's surface.

## 18. As built (2026-12-23)

**State: built, database checks pending. Not closed, not done.** Local branch `claude/m23-organization-sign-up-1e51ff`,
nothing pushed. **Not run:** any migration from `0056` on, any live test, e2e, a production build, `pnpm check`,
`pnpm ci:local`. *Update, 2026-12-23:* the mutation sweep has run: W2b, 120 planted faults, 109 caught as the suite stood,
4 equivalent, 7 holes closed (`13a410f3`) [git: commit subject; the split of the other 7 relayed]. Still owed: two
census-planting mutants that need a live edit. The scribe re-ran nothing. Tiers: **[src]** read in this tree; **[git]** the branch's reflog, read by the scribe (`git log` was not
available to it); **[coord]** relayed by the coordinator.

**Commits** [git]: S1 `eaf1b044`; S3a `0f64d791`; S7a `da5dc216`; S3b `dd3219c1`; S2 `abe6898f`; mini-review fixes
`5134f2f4`; S5 `2721203f`; S4 `0226b658`; S7b `773c6d5f`; S6 `27d1bc8b`; S8 `ffacda24`; wave review fixes `81abe68e`
(amended once); its QA `1ba7bc8d`. Slice QA and fix commits sit between them (`e2759d98`, `dfe383eb`, `32c72062`,
`95c93bd9`, `8903ab83`, `acb75640`, `79386407`, `5639ab06`, `bcaddf81`).

**Reviews** [coord, relayed]: security, no Critical, High or Medium. Logic, one Medium (a night past the 300 s limit) and
four Low. Clean code, six small items. The 11 fixes from them are in `81abe68e`, and `1ba7bc8d` is their QA. The
reviewers' reports were not read by the scribe, so the finding labels below (L4) are the coordinator's.

**What the review fixes changed or recorded** (each [src], file named):
- **The digest's start rule (D12, the logic Medium).** `maxDuration = 300` is set on the route
  (`staff-change-digest/route.ts:51`), written as a literal because Next reads it from the source. An organization is started only while
  `DIGEST_ORGANIZATION_BUDGET_MS` (45,000 ms) plus `DIGEST_INVOCATION_MARGIN_MS` (10,000 ms) remain of the 300 s,
  counted from the route's start (`run-staff-change-digest-for-manufacturers.ts:50,134-136`). Each one that is not
  started is `failed` `DIGEST_NOT_REACHED`, with nothing claimed, and the night is `503`. Each organization's line is
  written as its outcome lands, so a night the platform cuts short has still written what it had.
- **Known remainder of D12.** The loop runs in the directory's order (`:91-95`) and that order is fixed, so with many
  organizations that are slow the same tail is not reached every night. Backlog 422.
- **The 300 is not yet quoted.** The route's comment says 300 is the default of every tier with Fluid compute; the
  scribe did not check Vercel's documentation, and §12 item 6 (the figure from the documentation and the owner's plan)
  stays owed. ADR 0142 carries a dated note.
- **§4.2** gained `origin-unusable`, the "Day claimed" correction and the refused-context rule (note under §4.2).
- **L4, with D13.** The translations preview answers `503`, with no detail, when the organization's mail identity cannot
  be read or its name is refused: none of its mail would be sent either (`translation-handlers.ts:516-540`). Tested in
  `translations-preview-organization.test.ts:179-190` and `qa-m23-w2b-s8-preview.adversarial.test.ts:356-369`
  (not run by the scribe).

**Accepted after QA** (recommended, built on, owner has not ruled):
- **Under a refused name, settings slower than 1,000 ms have the request judged by the platform's languages.** The
  contact request's languages come from a resolved identity (5,000 ms) and otherwise from the presentation's reader
  (1,000 ms), so a refused name with slow settings is judged against the platform's list. Effect: one row stored,
  nothing mailed, since a refused name has no recipient (`contact-production-ports.ts:206-220`). W2's plan carries the
  same note (its *As built* list, "Settings are read only for an admitted, well-formed body").
- **The digest's outcome listener must not throw.** A throw is not caught and ends the night
  (`run-staff-change-digest-for-manufacturers.ts:58-62`); the route's listener writes lines through a function that
  swallows a failing transport (`route.ts`, `writeLine`).

**Findings now in the backlog:** 418 to 423 (see the index).
