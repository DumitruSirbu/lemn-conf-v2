# Research 3: Privacy compliance and security baseline for a worldwide multi-tenant kitchen configurator SaaS

Date: 2026-12-11. This is research, not legal advice. Before launch, have an EU-qualified privacy lawyer and a Moldovan
lawyer review the entity choice and the DPA.

**Evidence labels**, per AGENTS.md rule 2:

- **[fetched]**: primary page fetched and read this session.
- **[snippet]**: search-result snippet or secondary summary only; not opened at the source.
- **[statute]**: GDPR text recalled from the Regulation (EUR-Lex 32016R0679,
  https://eur-lex.europa.eu/eli/reg/2016/679/oj). **Not verified this session** (EUR-Lex returned an empty page),
  **except Art. 27(2)(a)**, which was checked against the mirror https://gdpr-text.com/read/article-27/.
  Check the others before quoting them in legal text.
- **[repo]**: read in this repository at HEAD.
- **[inference]**: my reasoning, not stated by any source.

---

## 0. Findings that change a decision now

1. **Vercel Functions run in Washington D.C. (`iad1`) by default for all new projects.** Pin `regions: ["fra1"]` in
   `vercel.json` (or in the dashboard) so functions sit next to Neon Frankfurt. Routing Middleware runs in every region
   whatever this setting says, so "EU residency" can honestly mean *data at rest* (and most function processing). It
   cannot mean that every request is handled in the EU. **[fetched]**
   https://vercel.com/docs/functions/configuring-functions/region
2. **If Resend is used again (see finding 3), note that it stores account data, email metadata, logs and API records in the US, whichever sending region you choose**
   (the EU sending region is `eu-west-1`). Disclose Resend as a US transfer. **[fetched]**
   https://resend.com/docs/dashboard/domains/regions. Resend is DPF-certified, with the UK Extension. Its SCCs are in
   the DPA and do not depend on DPF status. **[snippet]** https://resend.com/changelog/data-privacy-framework-certification,
   https://resend.com/legal/dpa
3. **Mail: the brief says "Resend and Gmail SMTP", but the repository says Resend is no longer in use.**
   - ADR 0164 replaced the Resend adapter with Gmail SMTP (nodemailer) and deleted the Resend adapter (`fb15fa08`)
     **[repo]** (`docs/backlog/open.md` ~l.2839; `docs/decisions/0001-…md` l.60).
   - ADR 0157 calls the Gmail sender a "consumer account" **[repo]**.
   - ADR 0172 D6 plans to move customer mail to the owner's domain `lemnaria.md`, sent through the *domain provider's
     mail service* **[repo]**.

   Consumer Gmail comes with no Art. 28 processor agreement **[inference]**. **Must fix before launch:** choose one
   provider that has a DPA. The options are:
   - Resend again (EU sending, but US logs: finding 2);
   - Google Workspace under the Cloud Data Processing Addendum;
   - the domain provider's mail service, *if* it offers a DPA and states where data is stored.

   Whichever is chosen is a sub-processor.
4. **The Vercel DPA covers Pro and Enterprise only.** On Hobby, no Art. 28 contract with Vercel exists. Pro is a
   compliance must-have, not an optional cost. **[snippet]** https://vercel.com/legal/dpa, plus community threads.
   Vercel is DPF-certified **[snippet]** https://vercel.com/kb/guide/is-vercel-certified-under-dpf
5. **Neon:** Azure regions were deprecated on 2026-04-07, and new Azure projects are blocked. To "verify the EU region",
   confirm the project is `aws-eu-central-1` (Frankfurt) in the Neon console. **[snippet]**
   https://neon.com/docs/import/azure-regions-deprecation. **The default history (PITR) window is 1 day on paid plans.**
   The maximum is 7 days on Launch and 30 days on Scale (Free: 6 h). Raise the window explicitly. **[fetched]**
   https://neon.com/docs/introduction/plans
6. **Stripe does not list Moldova as a supported merchant country.** **[snippet]**
   https://incorpore.md/en/blog/payment-processing-moldova-stripe-paypal/ and https://docs.stripe.com/tax/supported-countries/europe/moldova.
   This, plus the processor-transfer point in §3, makes an **EU (or other Stripe-supported) entity** the pragmatic
   choice. Alternatively, a merchant-of-record (Paddle, Lemon Squeezy, Polar) can sell credits, and it then becomes
   the seller of record and an independent controller for payment data. **[inference]**
7. **The EU-US DPF stands for now.** The General Court dismissed *Latombe* (T-553/23) on 2025-09-03. The appeal,
   C-703/25 P, is pending. Rely on DPF and keep SCCs in every US vendor contract as the fallback. **[snippet]**
   https://eur-lex.europa.eu/eli/C/2025/6610/oj, plus the IAPP / WilmerHale write-ups.

---

## 1. Personal data inventory and lawful basis

The **controller** column distinguishes two cases. **P** means the platform acts as controller (its own consumer org
and its own operations). **M** means the manufacturer org is controller and the platform is its processor.

| # | Data | Where it lives | Controller | Lawful basis (GDPR Art. 6) | Retention (proposal) |
|---|---|---|---|---|---|
| 1 | Account: email, argon2id hash, display name, role, org membership | Postgres | P for consumer and staff accounts; M for a manufacturer's own staff accounts *within* its tenant (inference: P controls the login identity itself) | 6(1)(b) contract | Life of account plus 30 days, then delete |
| 2 | Session records (hashed token, created/last-seen, user-agent, IP) | Postgres | P | 6(1)(f) security; strictly necessary cookie, so no consent needed (ePrivacy Art. 5(3) exemption) | Session lifetime plus 30 days |
| 3 | Kitchen designs (dimensions, modules, finishes, notes, room photos if any) | Postgres / blob | P (consumer org); M (white-label tenant) | 6(1)(b). Designs by themselves are personal data only when linked to an account or lead (inference) | Account life; anonymous drafts 90 days |
| 4 | Contact request / lead: name, phone, email, address/city, design snapshot, notes | Postgres, email | **M** on a white-label tenant; **P** then the receiving manufacturer as an independent controller in the marketplace (§2) | 6(1)(b) pre-contractual steps at the data subject's request, *or* 6(1)(a) consent for the marketplace hand-off (pick one, see §2) | M's instruction (default 24 months after last activity); marketplace: P keeps 12 months for disputes |
| 5 | IP addresses in rate-limit tables | Postgres | P (also when serving a tenant: security of the service is the processor's own Art. 32 duty, see inference §2) | 6(1)(f) security / fraud prevention; GDPR Recital 49 names network security as a legitimate interest [statute] | **Hours to 7 days.** Store an HMAC of IP with a rotating key, not the raw IP |
| 6 | CSP violation reports (document-uri, blocked-uri, UA, IP at the edge) | Logs / endpoint | P | 6(1)(f) | 7–30 days; strip query strings from URIs |
| 7 | Server / function logs, Vercel request logs, Sentry events | Vercel, log drain, Sentry | P (Vercel and Sentry are processors) | 6(1)(f) | 14–30 days. Turn on Sentry PII scrubbing; send no request bodies |
| 8 | Audit log (who did what, actor id, IP, target) | Postgres | P; M can see its own tenant's entries | 6(1)(f) accountability; 6(1)(c) where the law requires it | 12–24 months |
| 9 | Payment metadata: provider customer id, amount, credits, invoice, country, VAT id | Postgres + provider | P (and the provider as independent controller for card data and KYC) | 6(1)(b); 6(1)(c) tax/accounting retention | Accounting law: EU states commonly 6–10 years; Moldova: verify with an accountant [inference] |
| 10 | Location for matching manufacturers (city / region or coarse geo, not GPS) | Postgres | P | 6(1)(b) when the user asks to be matched; do not infer location silently from IP for profiling | With the lead |
| 11 | Render jobs: design geometry and textures sent to a GPU provider; output images | GPU provider (transient), blob | P or M by tenant | 6(1)(b) | Provider: delete on job completion (contractual); outputs: with the design |
| 12 | Email delivery data (recipient, subject, status, opens) | Mail provider (Resend would be US) | P / M | 6(1)(b) / (f) | Resend keeps 30 days [snippet] https://resend.com/security/gdpr ; turn off open/click tracking |
| 13 | Analytics cookies / IDs | Browser + vendor | P | **Consent** (ePrivacy Art. 5(3)) for EU/EEA. The UK DUAA now exempts first-party-style statistics cookies under conditions [snippet], but EU visitors still need consent | 13 months maximum (CNIL practice, inference) |
| 14 | Advertising cookies / IDs (Google Ads, AdSense) | Browser + Google | P (Google as independent / joint controller for some purposes) | **Consent** through a Google-certified, IAB TCF-integrated CMP for EEA/UK/CH personalised ads [snippet] https://support.google.com/adsense/answer/13554116 | Per vendor |
| 15 | Manufacturer B2B data: company, VAT, billing contact, logo, domain | Postgres, blob | P | 6(1)(b) | Contract plus statutory accounting period |
| 16 | Support / DSAR correspondence | Mailbox | P | 6(1)(c) / (f) | 3 years |

**Data the product must not collect:** precise GPS, birthdates (use an age attestation instead), government IDs, and
special-category data. Free-text "notes" may still hold special-category data, for example "wheelchair user". The UI
should say *don't include health information*. **[inference]**

---

## 2. Roles, the lead marketplace, the DPA and the sub-processor list

### 2.1 White-label manufacturer tenants: the platform is **processor** (Art. 28)

The manufacturer decides why it collects leads and what it does with them. The platform hosts a standardised tool. In
EDPB Guidelines 07/2020 (final version 2.1, 2021-07-07), a standardised SaaS provider remains a processor even though it
designs the means. **[snippet]**
https://edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-072020-concepts-controller-and-processor-gdpr_en

**The processor role holds only while the platform does nothing of its own with tenant lead data.** That rules out
cross-tenant analytics on leads, ad targeting, feeding the marketplace, and training models. If any of these happens,
the platform becomes a controller for that purpose (Art. 28(10)) **[statute]**. Make this both:

- **a contractual term in the DPA**: "processes only on documented instructions; no use for own purposes"; and
- **a tested invariant**: Postgres RLS plus tenant-isolation tests (§6) proving one org's leads are never readable
  from another org's context or from the consumer org.

The platform remains its own controller for security telemetry: rate-limit IPs, WAF logs, abuse detection. State this
in the DPA as a carve-out (a common industry pattern; **[inference]**).

### 2.2 The platform's own consumer org: the platform is **controller**

The platform is controller for consumer accounts, designs, credits, marketing, ads and analytics.

### 2.3 Marketplace hand-off of a consumer's lead to a manufacturer

- At the moment of sending, the **manufacturer receives the data as an independent controller**. This is not joint
  control, because it decides its own follow-up. The platform's disclosure is a transfer between controllers.
  **[inference]**, consistent with Guidelines 07/2020.
- **Lawful basis. Pick one and record it per lead:**
  - **Option A (recommended): consent, Art. 6(1)(a) + 7.** Use an unticked checkbox or an explicit "Send my design and
    contact to *[Manufacturer X, city]*" button that names the recipient. Store the timestamp, the notice version, the
    recipient org id and the exact data set sent. Consent is easy to evidence and fits a marketplace that may later
    take money from manufacturers.
  - Option B: Art. 6(1)(b), "steps at the request of the data subject prior to entering into a contract". This is
    defensible when the user explicitly asks for a quote from a named manufacturer. It is weaker if the platform
    chooses the manufacturer or charges a fee per lead.
- **Never send to multiple manufacturers without a fresh choice by the user.** Each recipient is named.
- The manufacturer gets **no marketing rights** without its own separate consent. Bind this in the marketplace terms
  for manufacturers, which are a controller-to-controller data-sharing clause, not a DPA.
- **Withdrawal:** the consumer can withdraw. The platform stops future sends and tells the manufacturer (Art. 19
  notification of erasure to recipients, **[statute]**). The manufacturer's own copy is then its own responsibility.
- **If the manufacturer is outside the EU/EEA**, the hand-off is a third-country transfer. For a consumer-initiated,
  explicit send, the Art. 49(1)(a)/(b) derogations are arguable. SCCs Module 1 (C2C) in the marketplace terms are
  cleaner. **[inference]**

### 2.4 DPA template to offer manufacturers

**Base:** the European Commission's Art. 28(7) Standard Contractual Clauses between controllers and processors
(Implementing Decision (EU) 2021/915). Use it as-is, with annexes filled in, rather than a bespoke DPA. This saves
legal cost, and EU procurement teams accept it. **[inference]**
https://eur-lex.europa.eu/eli/dec_impl/2021/915/oj

The annexes must cover:

- **I.** The parties.
- **II.** The processing description: categories (lead contact data, designs, notes), data subjects (the
  manufacturer's prospective customers and its staff), purpose (hosting the configurator and lead inbox), and duration.
- **III.** Technical and organisational measures (TOMs): copy the §6 baseline.
- **IV.** Sub-processors, with **general authorisation** plus **30 days' notice** and a right to object.

Also include:

- **If the processor entity is outside the EU** (Moldovan entity): add **SCCs 2021/914 Module 2 (C2P)** with the
  Moldova importer.
- **Gap:** the Commission said it would adopt separate SCCs for importers already subject to GDPR through Art. 3(2).
  Whether they have been adopted is **unverified** this session. Check
  https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/standard-contractual-clauses-scc_en.
  Until then, market practice is to use Module 2 anyway. **[inference]**
- **Breach notice to the controller:** "without undue delay, and in any case within 24–48 h". This leaves the
  manufacturer room to meet its own 72 h.
- **Deletion and return** at contract end: export within 30 days, then delete; backups roll off within the backup
  window.
- **Audit right:** met by questionnaire and reports first; on-site at the controller's cost.

Publish the DPA as a click-through at `/legal/dpa`, incorporated by reference into the B2B terms. Offer a
countersigned PDF on request.

### 2.5 Sub-processor list

| Sub-processor | Purpose | Data location | Transfer mechanism | Notes |
|---|---|---|---|---|
| Vercel Inc. | Hosting, CDN, functions, firewall, logs | Functions pinned to `fra1`; edge is global; Vercel's own control data is in the US | DPF + SCCs (Vercel DPA) [snippet] | Pro plan needed for the DPA |
| Neon (a Databricks company) | Postgres | AWS eu-central-1 (Frankfurt) | DPF / SCCs (Neon DPA) [snippet] https://neon.com/dpa ; sub-list https://neon.com/subprocessors | Neon itself uses US sub-processors, e.g. Grafana [snippet] |
| **Mail provider: one of** (currently consumer Gmail per ADR 0164 [repo]) | Transactional email | | | Pick one before launch |
| … Resend (option) | | Sending from eu-west-1; **account data and logs in the US** [fetched] | DPF + SCCs [snippet] | Not in use per repo |
| … Google Workspace (option) | | Global | Google Cloud DPA, SCCs + DPF | Consumer Gmail: not acceptable |
| … Domain provider's mail service (ADR 0172 D6 plan) | | **Unknown: verify** | Needs a DPA; if none exists, do not use it for customer PII | |
| Payment provider (Stripe via an EU entity, or a MoR) | Payments | EU/US | Provider DPA; a MoR is an *independent controller*, not a sub-processor | |
| GPU render provider (e.g. Modal, RunPod, Replicate, or an EU host such as Scaleway / OVH / Hetzner GPU) | Renders | **Prefer an EU region** | DPA + SCCs | Send geometry only, no names; delete on completion |
| Sentry (if used) | Errors | Choose the **EU data region (de.sentry.io)** | DPA | Scrub PII |
| Google Ads / AdSense | Ads | Global | Google is independent / joint controller under its ads controller terms, **not** a sub-processor | Consumer org only; never on white-label tenants |
| Cloudflare (DNS only) | DNS | n/a | Minimal personal data | |

**How to publish:**

- A static page at `/legal/subprocessors` with a "last updated" date, linked from the DPA.
- An RSS feed or email subscription so manufacturers receive the **30-day advance notice** of changes.
- Keep the list in git as a single source, so the page and the DPA annex cannot drift. **[inference]**

---

## 3. Moldova specifics, GDPR reach, and other regimes

### 3.1 Moldova

- **Law 195/2024 on the Protection of Personal Data** was adopted 2024-07-25 and has been **in force since
  2026-08-23**. It replaces Law 133/2011 and aligns with the GDPR, with some national deviations. A companion law,
  160/2026, covers crime-related processing. **[snippet]**
  https://moldpres.md/eng/society/new-rules-on-personal-data-protection-enter-into-force-in-moldova-as-of-august-23 ,
  https://logos-pres.md/en/news/new-personal-data-protection-rules-have-taken-effect/ ,
  https://datepersonale.md/en/?p=11337
- **Registration with the NCPDP:** the mandatory registration or notification of databases was **abolished on
  2022-01-10**. In its place: a DPIA before high-risk processing, and **prior consultation** with the NCPDP when the
  residual risk is high. **[fetched]** https://www.dlapiperdataprotection.com/?c=MD&t=law. The DLA Piper page still
  describes Law 195 as "scheduled", so it predates August 2026.
- **DPO:** required for public bodies, for large-scale systematic monitoring, and for large-scale special-category
  processing. **[fetched, DLA]** A small configurator likely needs no DPO at launch. Ad-tech-driven "systematic
  monitoring" at scale could change that. **[inference]**
- **Breach notification (new law):** notify the NCPDP within **72 h**; tell data subjects without undue delay when the
  risk is high. **[fetched, DLA]**
- **Fines (new law):** up to **MDL 2,000,000 or 2% of worldwide turnover**, whichever is higher, phased in over three
  years. **[fetched, DLA]**
- **Moldova's own extraterritorial rule:** non-Moldovan controllers that offer services to, or monitor, people in
  Moldova must appoint a local representative. This is irrelevant if the owner's entity is Moldovan; relevant if the
  operating entity moves to the EU and keeps serving Moldovan users. **[fetched, DLA]** **[inference]** on its
  application.
- **Outbound transfers from a Moldovan controller (e.g. to Vercel, Resend, Google in the US):**
  - Transfers to the EU are free.
  - Transfers to "adequate" countries are allowed. **The NCPDP keeps that list. I could not fetch it this session, so
    whether the US or DPF counts is unverified.**
  - Otherwise: safeguards (the NCPDP Standard Data Transfer Agreement, i.e. SCC-like clauses) or derogations.
    **[fetched, DLA]**
  - Action: check https://datepersonale.md for the current adequacy list and transfer-clause template under Law 195.
- **EU adequacy for Moldova:** **none.** Moldova is not on the Commission's list. **[fetched]**
  https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/adequacy-decisions_en
  The list is Andorra, Argentina, Brazil (2026-01-27), Canada, Faroe Islands, Guernsey, Israel, Isle of Man, Japan,
  Jersey, New Zealand, Korea, Switzerland, UK (renewed December 2025), US-DPF, Uruguay, and the European Patent
  Organisation.

### 3.2 GDPR Art. 3(2) and Art. 27

- **Art. 3(2)(a)** ("offering goods or services … to data subjects in the Union") and **(b)** (monitoring behaviour in
  the Union). A worldwide consumer platform with EU-language pages, EUR prices and EU ads targeting is **clearly within
  scope** even without an EU establishment. **[statute]** EDPB Guidelines 3/2018 v2.1 apply the "targeting" test.
  **[snippet]** https://edpb.europa.eu/sites/edpb/files/files/file1/edpb_guidelines_3_2018_territorial_scope_en.pdf
- **Art. 27(1)** requires a non-EU controller or processor under Art. 3(2) to designate an EU representative in writing.
  **Art. 27(2)(a)** (verified via the gdpr-text.com mirror) exempts only "processing which is occasional, does not include, on a large scale, processing of
  special categories … and is unlikely to result in a risk". **[statute]** A continuously running consumer platform
  plus a processor service for EU manufacturers is **not occasional**, so if the entity stays in Moldova, **appoint an
  Art. 27 representative.** Commercial services cost roughly €500–2,000 per year (estimate).
- **Art. 3(2) also reaches the processor role.** The DPA still needs Art. 28 terms. Because Moldova lacks adequacy,
  every EU manufacturer that puts its customers' leads into the platform is **exporting** to a third-country processor.
  Its procurement team will ask for SCCs Module 2 and a transfer impact assessment (TIA).

### 3.3 Should the owner operate through an EU entity?

**Recommendation: yes, if paying EU manufacturers or EU card payments are part of year one.** **[inference]**, based
on the facts above. Romania is the natural choice: language, proximity, and an SRL is cheap. Estonia (e-Residency
OÜ) is easy to run remotely.

| | Moldovan entity only | EU entity (e.g. Romanian SRL / Estonian OÜ) as contracting party and controller/processor |
|---|---|---|
| Art. 27 EU representative | Needed | Not needed |
| EU manufacturers' DPA | Needs SCCs Module 2 and a TIA on Moldova | Plain Art. 28 DPA; no transfer at contract level |
| Stripe | Not supported for Moldova [snippet] | Supported |
| One-stop-shop lead supervisory authority | None: every EU DPA is competent | Main establishment, so one lead SA (only if real decision-making happens there) |
| Remaining transfer | n/a | **Depends on how the owner is engaged.** (a) Owner is **director or employee of the EU entity**: remote access from Moldova is **not a transfer**. EDPB Guidelines 05/2021 v2, Example 8: an employee abroad "is not another controller, but an employee, and thus an integral part of the controller" [fetched] https://edpb.europa.eu/system/files/2023-02/edpb_guidelines_05-2021_interplay_between_the_application_of_art3-chapter_v_of_the_gdpr_v2_en_0.pdf . Art. 32 still needs a risk assessment of processing in Moldova (device security, MFA, local-law access), and the privacy notice should mention processing outside the EU (same guidelines, §4). (b) Owner **bills through a Moldovan company as contractor**: that company is a third-country processor, so **SCCs Module 2/3 are needed** [inference from the same guidelines' Example 5] |
| Moldovan users | Law 195 applies directly | Law 195 reach plus possibly a Moldovan representative (§3.1) |
| Cost | Lowest | Roughly €1–3k per year accounting plus registered office (estimate) |

### 3.4 Other regimes (brief)

- **UK GDPR + PECR / DUAA 2025:**
  - The UK has EU adequacy (renewed December 2025) **[fetched]**.
  - A UK representative (UK GDPR Art. 27) is needed if UK users are targeted and there is no UK establishment.
    **[inference]**
  - DUAA 2025 relaxes consent for some statistics, analytics and appearance cookies, with conditions. **Ads still
    need consent.**
  - PECR fines now reach GDPR level (£17.5m or 4%). **[snippet]**
    https://www.cliffordchance.com/insights/resources/blogs/talking-tech/en/articles/2026/02/key-aspects-of-the-data--use-and-access--act-take-effect.html
- **CCPA/CPRA:** applies to a for-profit business doing business in California that meets one of:
  - more than **$26,625,000** in global annual revenue (CPI-adjusted from 2025-01-01; next adjustment expected
    2027-01-01);
  - buys, sells or shares the personal information of 100,000 or more CA consumers or households; or
  - earns 50% or more of revenue from selling or sharing PI.

  **Likely not met early.** Watch the 100k threshold if ads "share" data. **[snippet]**
  https://www.cppa.ca.gov/regulations/cpi_adjustment.html. A dozen-plus other US state laws carry similar or lower
  thresholds. Re-check when US traffic grows.
- **Switzerland (revFADP):** similar to GDPR; Swiss-US DPF exists. **Brazil LGPD**, **Canada PIPEDA**, **Ukraine and
  Romania** (as EU): covered by a GDPR-grade programme with local notices. **[inference]**
- **EU Digital Services Act:** a marketplace connecting consumers with traders brings DSA "online platform" duties:
  trader traceability (Art. 30), a notice-and-action contact point, and terms transparency. Micro and small enterprises
  are exempt from several Section 3–4 duties. **[inference]**, so check before the marketplace launches.
- **EU consumer law** for B2C credit sales: 14-day withdrawal right. For digital content supplied immediately, you
  need express consent and acknowledgment of losing that right. **[inference]**
- **VAT:** B2C digital services to EU consumers mean EU VAT through OSS (an EU entity) or non-Union OSS. A MoR removes
  this. **[inference]**

---

## 4. Required artefacts

| Artefact | Must-have before launch? | Notes |
|---|---|---|
| **Privacy policy (consumer org)** | Yes | Arts. 13/14 content. List every recipient category, each US transfer by name (Vercel, the mail provider, Google), retention, rights, contact, representative (if any), NCPDP and EU SA complaint routes. Romanian, Russian and English at least (inference: match UI languages) |
| **Privacy notice template for manufacturers' tenants** | Yes | The manufacturer is controller and must publish its own notice. Ship a fill-in template and a footer link slot in the white-label UI |
| **Terms B2C** | Yes | Credits (non-refundable rules within EU consumer law), acceptable use, marketplace mechanics, ads, age, liability |
| **Terms B2B (manufacturer subscription / MSA)** | Yes | SLA-lite, fees, data ownership, DPA incorporated, sub-processor notice, termination export |
| **Marketplace terms for manufacturers receiving leads** | Before the marketplace | Controller-to-controller clause, no marketing without consent, response obligations |
| **DPA (Art. 28) + sub-processor page** | Yes | §2.4–2.5 |
| **Cookie policy + consent banner** | Yes if any non-essential cookie / SDK | Strictly necessary (session, CSRF, consent record) need no consent. **Client-side security and monitoring scripts also read device state (ePrivacy Art. 5(3)):** load BotID only on the protected forms and document it as strictly necessary for security; ship the Sentry browser SDK **without Session Replay**, or gate replay behind consent [inference]. Analytics need consent in the EU. **Ads need a Google-certified CMP integrated with IAB TCF v2.3** for personalised ads in EEA/UK/CH (TCF v2.3 mandatory from 2026-02-28) **plus Google Consent Mode v2** signals [snippet]. Options: Cookiebot, Usercentrics, Didomi, CookieYes, Iubenda. Equal-prominence "Reject all"; no cookie walls |
| **Records of processing (Art. 30)** | Yes (in practice) | The < 250 staff exemption does not apply to non-occasional processing [statute, Art. 30(5)]. Keep two registers, *as controller* and *as processor*. A spreadsheet in git is fine |
| **DSAR, export, delete flows** | Yes | Self-serve "download my data" (JSON + design files) and "delete account" with 30-day soft-delete then hard delete. Rights inbox `privacy@`; respond within 1 month. Tenant leads: route DSARs to the manufacturer and give it tools (export one lead, delete one lead) |
| **Retention schedule** | Yes | §1 table, implemented as **scheduled jobs**, not policy prose. Include backups: Neon history window plus nightly exports carrying the same expiry |
| **Breach runbook (72 h)** | Yes | Detect → triage (is it personal data?) → contain → assess risk → notify the lead SA / NCPDP within 72 h of awareness (Art. 33 [statute]; Law 195 [fetched, DLA]) → notify data subjects if high risk (Art. 34) → notify affected **manufacturer controllers** within 24–48 h → breach log (Art. 33(5): log *every* breach, notified or not). Add it to `docs/runbooks/` |
| **DPIA** | **Yes, a lightweight one** | Triggers: ads/tracking at scale, a marketplace matching people to businesses, many tenants, possibly minors. Law 195 makes the DPIA the replacement for registration [fetched, DLA]. A 3–5 page DPIA covering the marketplace and ads is proportionate |
| **Legitimate Interest Assessments** | Yes, short | For security logging, rate limiting and fraud prevention |
| **Children / age gating** | Yes | Art. 8: for information-society services offered directly to a child on the basis of consent, the age is **16**, which Member States may lower to **no lower than 13** [statute]. Recommendation: **require 16+** (or 18+, simpler for credit purchases and contracts) at sign-up, with a self-declaration checkbox. Serve **no personalised ads** to anyone under 18 (DSA Art. 28(2) bans profiling-based ads to minors on platforms, inference on applicability). Design-only use without an account needs no age gate |
| **Security policy / TOMs doc, incident response plan, vendor register** | Yes | Feeds DPA Annex III |
| **Accessible contact for the NCPDP / SA, and representative details** | Yes | In the privacy policy |

---

## 5. Data residency

- **Postgres:** Neon `aws-eu-central-1` (Frankfurt). Verify in the console that the project region is not an Azure one
  (deprecated) and not a US one. **[snippet]**
- **File storage** (logos, renders, exports, nightly backups): use an EU bucket. Vercel Blob region is **unverified**
  this session, so check it. If not EU-pinnable, use Cloudflare R2 with an EU jurisdiction bucket, AWS S3 eu-central-1,
  or Scaleway/OVH. **Nightly backups must go to EU storage and be encrypted** (age/GPG or SSE-KMS). **[inference]**
- **Functions:** set `"regions": ["fra1"]` in `vercel.json`. In Next.js you can also set `export const preferredRegion =
  'fra1'` per route (inference, from the Next.js route-segment config; not fetched). Middleware runs globally. Keep
  middleware free of PII reads and DB calls. **[fetched, Vercel regions doc]**
- **Email:** if Resend is chosen, send from `eu-west-1`, but metadata and logs sit in the US (disclose). **[fetched]**
  If the domain provider's mail is chosen, confirm its storage location and DPA.
- **Renders:** pick an EU GPU region. Send no PII in job payloads (geometry, material ids and a random job id only).
- **Transfers to the US:**
  1. Check that each vendor is **active** on the DPF list at https://www.dataprivacyframework.gov/list and record the
     check date in the vendor register.
  2. Keep the SCCs from each vendor DPA as the fallback while C-703/25 P is pending.
  3. Write a one-page TIA for non-DPF vendors.

  Vercel, Resend and Neon/Databricks all claim DPF certification. **[snippet]**
- **Honest claim wording:** "Customer data is stored in the EU (Frankfurt). Some service providers process limited data
  (e.g. email delivery logs) in the US under the EU-US Data Privacy Framework and Standard Contractual Clauses."

---

## 6. Security baseline for a small team

### 6.1 Why a VPN is not what protects end users

A VPN encrypts the path between *one device* and a VPN server. It protects the owner on hotel Wi-Fi. It does nothing
for end users. Their data is at risk where it is *stored and served*:

- a broken authorisation check (one tenant reading another's leads: OWASP A01);
- injection;
- a stolen admin session or password;
- a leaked database URL or API key in a repo or log;
- a vulnerable dependency;
- a mis-scoped database role;
- an unencrypted backup in the wrong bucket.

TLS already encrypts every user's traffic in transit. What protects users is:

- correct authorisation and tenant isolation;
- strong authentication for staff;
- secrets hygiene;
- patched dependencies;
- edge protection (WAF, rate limits, bots);
- monitoring;
- tested restores.

A VPN or IP allow-list is useful only for **restricting admin or database access**, for example Neon IP Allow (a Scale
plan feature) **[fetched]**. **[inference]**

### 6.2 Controls

**Edge**

- **Vercel Firewall:**
  - DDoS mitigation, custom rules (Pro: 40 per project), IP blocks (Pro: 40) and Attack Mode are **free on all plans**.
    Mitigated traffic is not billed as CDN usage. **[fetched]**
    https://vercel.com/docs/vercel-firewall/vercel-waf/usage-and-pricing
  - WAF rate limiting is billed per region, usage-based on Pro.
  - The OWASP CRS managed ruleset is billed per request and per size. It is listed among Priority-project usage items
    ($200 per project per month), so **whether CRS needs a Priority project on Pro is ambiguous on the page.** Verify
    before relying on it.
  - Must-have custom rules: block/challenge `/admin*` outside expected countries; rate-limit `/api/auth/*` and the
    contact route at the edge **in addition to** the existing app-level per-IP limits; deny common scanner paths.
- **Bot protection:**
  - Enable the Vercel **Bot Protection** managed rule and **BotID** on sign-up, login, password reset, the contact/lead
    route and credit purchase.
  - BotID has a free Basic mode and a paid Deep Analysis mode. The **Deep Analysis price and the promo status (free
    until "January 15") are unverified.** **[snippet]** https://vercel.com/docs/botid
  - **No CAPTCHA solving or bypass is relevant here.** If BotID is insufficient, add Cloudflare Turnstile on forms only;
    it works without proxying.
- **Cloudflare in front, or not:**
  - **Not as a proxy.** Vercel discourages reverse proxies, and specifically with Bot Protection, because the firewall
    loses client visibility, bot detection degrades, a "Proxy Detected" banner appears, and caching gets messy. Verified
    Proxy exists; self-hosted proxies need Enterprise. **[snippet]** https://vercel.com/docs/security/reverse-proxy
  - Use **Cloudflare as DNS only (grey cloud)** if you like its DNS and registrar.
  - **Trade-off:** Cloudflare's free WAF and bot tools are generous, but you would run two firewalls and lose Vercel's
    signals. For one small team, a single firewall (Vercel) is simpler. **[inference]**

**Transport and headers**

- **HSTS:** `max-age=63072000; includeSubDomains; preload`. Submit to hstspreload.org only once **every** subdomain is
  HTTPS-only. Caution with **customer custom domains**: preload applies to *your* apex, not to theirs. On tenant custom
  domains, send HSTS **without `preload` and without `includeSubDomains`**. If a tenant maps its apex, those flags
  would force HTTPS on all of the tenant's other subdomains. **[inference]**
- **CSP** (already enforced): keep nonces / `strict-dynamic`, `frame-ancestors 'none'` (or a per-tenant allow-list if
  embedding is a feature), `object-src 'none'`, `base-uri 'none'`. Send reports to a rate-limited endpoint with short
  retention (§1 #6).
- Other headers:
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy` (camera, mic and geolocation off unless used)
  - `Cross-Origin-Opener-Policy: same-origin`
  - Verify with securityheaders.com / Mozilla Observatory.

**Identity and sessions**

- **MFA mandatory for platform super-admins and staff:** passkeys (WebAuthn) preferred, TOTP fallback, recovery codes.
  Make MFA **available, then enforced per org policy** for manufacturer admins. Consumer users: optional.
- Session hardening:
  - host-only `__Host-` cookie, `Secure; HttpOnly; SameSite=Lax` (Strict for admin);
  - hashed tokens (already done);
  - rotate on login and privilege change;
  - idle timeout (admin 30 min, user 30 days) and absolute timeout;
  - "sign out all sessions";
  - re-authenticate before sensitive actions (email change, MFA change, export, delete);
  - CSRF: SameSite plus Origin check on mutations.
- **Password policy** (NIST SP 800-63B practice, **[inference]**, not fetched): minimum 12 (or 8 + breach check)
  characters, maximum 64+, no composition rules, no forced rotation, and a **breached-password check through HIBP
  Pwned Passwords k-anonymity** (send the first 5 SHA-1 hex characters to `api.pwnedpasswords.com/range/`; free, no
  key). Keep argon2id parameters at or above OWASP's (m=19 MiB, t=2, p=1 minimum, **[inference]** from the OWASP
  Password Storage Cheat Sheet).
- Account enumeration-safe responses, login throttling per account *and* per IP, email verification, and secure reset
  tokens (single-use, 30–60 min, hashed).
- **Admin access through SSO:**
  - Platform staff: put the internal admin console behind Google Workspace / Microsoft Entra SSO with MFA, or at least
    passkeys.
  - Vercel SAML SSO is a paid add-on (~$300 per month per a third-party source, **[snippet]**), so it is not needed
    early. Instead enforce 2FA on GitHub, Vercel, Neon, Resend, the payment provider, the registrar and DNS.
  - **These vendor consoles are the real crown jewels.**

**Data layer**

- **Tenant isolation:**
  - Every tenant-owned table has `org_id NOT NULL`.
  - Application-level scoping is the primary control.
  - **Postgres RLS as defence in depth:** `ALTER TABLE … ENABLE/FORCE ROW LEVEL SECURITY` with policies on
    `current_setting('app.org_id')`, set by `SET LOCAL` inside each transaction.
  - Watch out for connection poolers and transaction mode. With Neon's pooler, `SET LOCAL` inside an explicit
    transaction works; session-level `SET` does not. **[inference]**
- **Least-privilege DB roles:**
  - `app_runtime`: DML only, no DDL, no `BYPASSRLS`, not the owner.
  - `app_migrator`: DDL, used only by CI migrations.
  - `app_readonly`: support and analytics.
  - `backup_export`: read, plus RLS bypass only where needed.
  - Never run the app as the Neon owner role.
- **Encryption:**
  - In transit: TLS everywhere, `sslmode=verify-full` to Neon.
  - At rest: Neon and AWS storage encryption (provider default).
  - **Field-level encryption** is optional at launch. It is worth it for **phone and address in leads** and any
    payment-adjacent tokens: AES-GCM via libsodium or Node crypto, with the key in a KMS or env var, a key id stored
    per row, and rotation by re-encrypting lazily.
  - Trade-off: no SQL search on encrypted fields. Use a blind-index HMAC for equality lookups. **[inference]**
- **Backups:**
  - Neon PITR window raised to **7 days (Launch) or up to 30 (Scale)**. The default is 1 day. **[fetched]**
  - The existing nightly export goes to **EU storage, encrypted, with 30–35 day retention**.
  - **A quarterly restore drill** into a fresh Neon branch or project, timed (RTO) and documented in
    `docs/runbooks/`.
  - Protected branches are available on Launch and Scale. **[fetched]**
  - Backups must honour deletion: document that erased data persists in backups up to N days and is not restored into
    production (a "beyond use" note in the privacy policy).

**Secrets**

- Use Vercel env vars marked **Sensitive**, separate Preview, Production and Development values, and never give
  Preview the production DB URL or keys.
- Rotate on staff departure and on any suspicion. Run a calendar rotation for high-value keys (DB, payment, mail)
  every 6–12 months.
- Store webhook secrets per environment.
- Turn on **GitHub secret scanning + push protection** (free for public repos; private repos need GitHub Secret
  Protection, about $19 per committer per month, **[inference]**, not fetched). Alternatively, run **gitleaks** in a
  pre-commit hook and in CI for free.
- Respect the project rule that env vars and resources are add-only, and never print values (AGENTS.md rule 1)
  **[repo]**.

**Supply chain and code**

- **Dependabot** alerts + security updates (free) or Renovate.
- `pnpm audit --prod` in CI (fail on high/critical).
- **Socket.dev** for malicious-package detection (free tier for small teams).
- Lockfile committed; `pnpm` `onlyBuiltDependencies` / disallow install scripts by default.
- **SAST:** GitHub CodeQL (free for public repos; private needs GitHub Code Security) or Semgrep CE (free) in CI.

**Application-specific risks**

- **Webhook signature verification:**
  - Payment provider (Stripe `constructEvent` / MoR HMAC), Resend/Svix webhooks, render provider callbacks.
  - Verify against the **raw body**, check timestamp tolerance (≤ 5 min), use an idempotency key table, and compare in
    constant time.
- **Uploads (logos):**
  - Allow-list PNG/JPEG/WebP. **Reject SVG** or sanitise it server-side (SVG = XSS).
  - Enforce max size and pixel dimensions.
  - Re-encode through `sharp` to strip EXIF and polyglots.
  - Store in a separate bucket or domain with `Content-Disposition` and `X-Content-Type-Options: nosniff`.
  - Malware scanning (ClamAV / a cloud AV API) is *later*: re-encoding already neutralises most image threats.
    **[inference]**
- **Custom domains, SSRF and takeover:**
  - Verify ownership by TXT record before attaching (through the Vercel Domains API).
  - **Never have the server fetch a tenant-supplied URL** (logo URL, webhook URL). If you must, use a fetch proxy that
    resolves DNS, blocks private, link-local and metadata ranges (169.254.169.254, 10/8, 172.16/12, 192.168/16, ::1,
    fc00::/7), re-checks after redirects, and caps size and time.
  - Remove domains from the project when a tenant churns, to prevent **subdomain takeover**.
  - Resolve tenant from host through an allow-list table, never by trusting `X-Forwarded-Host` without validation.
- **Tenant isolation tests (must-have):**
  - An automated suite creates orgs A and B and asserts, for **every** tenant-scoped route and server action, that A's
    session cannot read, list, update or delete B's resources (IDOR), including by guessing ids and by host-header
    swap.
  - Add DB-level tests that `app_runtime` without `app.org_id` set sees zero rows.
  - This is the single most important test class for a multi-tenant SaaS. **[inference]**
- **Audit logs:**
  - Append-only table: actor, org, action, target, IP-hash, UA, timestamp.
  - Cover logins, MFA changes, role changes, exports, lead views and status changes, settings, domain changes and
    impersonation.
  - Super-admin "impersonation" must be explicit, time-boxed, reasoned, and visible to the tenant.
- **Logging, monitoring and alerting:**
  - **Sentry** (EU region) for errors, with PII scrubbing.
  - A **Vercel log drain** to an EU-hosted store (Better Stack, Axiom EU, Grafana Cloud EU) for 14–30 days.
  - Uptime check.
  - Alerts on: 5xx spike, auth-failure spike, rate-limit spike, a new super-admin, a failed backup job, and an unusual
    export volume.
- **Incident response:**
  - A one-page plan: roles (even if it's one person), contacts (vendors, lawyer, NCPDP / lead SA), and how to revoke
    sessions globally, rotate all secrets and put the site in maintenance or Attack Mode.
  - Ties into the breach runbook (§4).
- **Testing:**
  - **OWASP ASVS 5.0 (released 2025-05-30) Level 2 as target.** Note that v5 renumbered requirements versus 4.0.3, so
    cite v5 ids. **[snippet]** https://owasp.org/projects/asvs ; https://github.com/OWASP/ASVS
  - **External pen test before public launch of the multi-tenant and marketplace features.** Scope it to auth,
    tenant isolation, custom domains, uploads, payments and webhooks.
  - Run OWASP ZAP baseline scans in CI on Preview (free).

---

## 7. Rough monthly costs (USD, small SaaS, launch scale)

All figures are **estimates**. Vendor pages where marked; otherwise inference from typical published tiers. Verify at
purchase.

| Item | Monthly | Basis |
|---|---|---|
| Vercel Pro (1 seat) + usage | $20 seat + ~$0–80 usage | $20 per seat [snippet] |
| Vercel WAF rate limiting / BotID Deep Analysis | ~$0–30 | Usage-based; BotID DA price unverified |
| Vercel Priority project (only if OWASP CRS / Page Integrity are needed) | $200 | [fetched]. **Later** |
| Neon Launch, Frankfurt, 7-day PITR | ~$20–60 | $0.106 per CU-h, $0.35 per GB-month, $0.20 per GB-month history [fetched] |
| Neon Scale (30-day PITR, IP Allow, SOC 2) | ~$70–250 | $0.222 per CU-h [fetched]. **Later** |
| Mail provider with DPA (Resend Pro / Workspace seat) | ~$7–20 | Typical tiers (inference) |
| EU object storage for backups / renders (R2 / S3) | ~$1–10 | Inference |
| Sentry Team (EU) | ~$26 (free Developer tier possible at start) | Inference |
| Log drain (Better Stack / Axiom) | $0–25 | Inference |
| Uptime monitoring | $0–10 | Inference |
| CMP (Cookiebot / Usercentrics / CookieYes, TCF-certified) | ~$10–60 | Inference; only needed with ads |
| Socket, Dependabot, Semgrep CE, gitleaks, ZAP | $0 | Free tiers |
| GitHub secret protection / code security (private repo) | $0–40 | Inference; optional |
| Art. 27 EU representative (if Moldovan entity) | ~$40–170 (€500–2,000 per year) | Inference |
| EU entity accounting + registered office (if chosen) | ~$100–250 | Inference |
| Pen test (one-off, small scope) | $3,000–10,000 once | Inference |
| Privacy-lawyer review of policies + DPA (one-off) | $1,500–5,000 once | Inference |
| **Recurring total, launch** | **~$100–300 per month** (without Priority project or Neon Scale); **~$400–700** with them | |

---

## 8. Prioritised checklist

| # | Item | Priority | Effort | Evidence tier |
|---|---|---|---|---|
| 1 | Pin Vercel function region to `fra1`; confirm Neon is `aws-eu-central-1` | **Must, before launch** | XS | fetched / snippet |
| 2 | Move all mail off consumer Gmail to a provider with a DPA (Resend / Workspace / domain provider per ADR 0172); list it as sub-processor; disclose any US storage | **Must** | S | repo + fetched |
| 3 | Be on Vercel Pro (DPA coverage); accept DPAs with Vercel, Neon, the mail provider, render provider, Sentry | **Must** | XS | snippet |
| 4 | Decide the entity (EU entity recommended); if Moldovan, appoint an Art. 27 EU representative and add SCCs Module 2 to the manufacturer DPA | **Must** | M | statute + inference |
| 5 | Choose the payment route (Stripe via a supported entity, or a MoR) | **Must** (before credits) | M | snippet |
| 6 | Privacy policy, B2C terms, B2B terms, DPA (Commission 2021/915 SCC base), sub-processor page | **Must** | M | statute |
| 7 | Marketplace consent: named-recipient explicit action, per-lead consent record, C2C clause for manufacturers | **Must** (before marketplace) | S | inference |
| 8 | Records of processing (controller + processor), LIA, lightweight DPIA (marketplace + ads) | **Must** | S | statute / fetched (Law 195) |
| 9 | Retention jobs (IP hashes hours to 7 days, CSP 30 days, logs 30 days, anonymous drafts 90 days, accounts) | **Must** | S | inference |
| 10 | DSAR: self-serve export + delete; tenant tools for lead export and delete | **Must** | M | statute |
| 11 | Breach + incident runbook (72 h, manufacturer notice 24–48 h, breach log) | **Must** | S | statute / fetched |
| 12 | Age gate 16+ (or 18+), no personalised ads to minors | **Must** | XS | statute |
| 13 | Cookie banner: none needed if strictly necessary only; certified TCF v2.3 CMP + Consent Mode v2 **before** ads | **Must before ads/analytics** | S | snippet |
| 14 | Tenant isolation: `org_id` everywhere + RLS (FORCE) + `SET LOCAL` + IDOR test suite | **Must** | M–L | inference |
| 15 | Least-privilege DB roles (runtime, migrator, readonly) | **Must** | S | inference |
| 16 | MFA (passkeys/TOTP) mandatory for super-admins and staff; 2FA on all vendor consoles | **Must** | M | inference |
| 17 | Session hardening, re-auth for sensitive actions, HIBP k-anonymity check, enumeration-safe auth | **Must** | S | inference |
| 18 | Vercel Firewall custom rules + edge rate limits on auth and lead routes; BotID on forms | **Must** | S | fetched / snippet |
| 19 | HSTS (preload on your apex only), full secure-header set, CSP reporting with retention | **Must** | XS | inference |
| 20 | Webhook signature verification (raw body, timestamp, idempotency) | **Must** (with payments) | S | inference |
| 21 | Logo upload: no SVG (or sanitise), re-encode with sharp, size limits, separate origin | **Must** | S | inference |
| 22 | Custom domains: TXT verification, host allow-list, no server-side fetch of tenant URLs, remove on churn | **Must** (with custom domains) | S | inference |
| 23 | Neon PITR raised to 7 days; encrypted EU nightly export; first restore drill | **Must** | S | fetched |
| 24 | Secrets: Sensitive env vars, no prod secrets in Preview, gitleaks/push protection, rotation calendar | **Must** | S | inference |
| 25 | Dependabot + `pnpm audit` gate + Socket; Semgrep/CodeQL | **Must** (free) | XS | inference |
| 26 | Sentry EU with PII scrubbing; log drain; basic alerts | **Must** | S | inference |
| 27 | Append-only audit log incl. impersonation | **Must** for admin actions; extend later | M | inference |
| 28 | External pen test scoped to tenancy, auth, domains, payments | **Before public multi-tenant launch** | $ | inference |
| 29 | ASVS 5.0 L2 self-assessment | Within 3 months of launch | M | snippet |
| 30 | Field-level encryption for lead phone/address | Later (3–6 months) | M | inference |
| 31 | Neon Scale (30-day PITR, IP Allow) | Later, at first paying enterprise customer | $ | fetched |
| 32 | Vercel Priority project / OWASP CRS managed ruleset | Later, if attack volume warrants | $ | fetched (ambiguous) |
| 33 | SSO for the internal admin console; Vercel SAML | Later (team > 2) | M | snippet |
| 34 | Malware scanning of uploads | Later | S | inference |
| 35 | UK representative, US state-law review (CCPA thresholds), DSA platform duties | Later, by traffic | S | snippet / inference |
| 36 | Re-check DPF status after the C-703/25 P ruling; keep SCCs in place | Ongoing | XS | snippet |

### Open items not verified this session

- NCPDP adequacy list and transfer-clause template under Law 195.
- Whether the Commission adopted SCCs for Art. 3(2) importers.
- BotID Deep Analysis price.
- Whether OWASP CRS needs a Priority project on Pro.
- Vercel Blob region pinning.
- Current Vercel DPA version date.
- Official DPF list entries for each vendor.
- Accounting retention period in Moldova.
