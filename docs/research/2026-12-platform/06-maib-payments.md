# Research 6: maib online card payments for the configurator SaaS

Date: 2026-12-11. Prepared for a Moldova-based owner (SRL). Product: Next.js 16 on a server host (Vercel today,
possibly an EU host later), Postgres. Builds on report 02 (`02-billing-credits-and-monetization.md`), which proposed
Polar (merchant of record) for worldwide sales and maib for Moldovan B2B.

**Evidence labels** (same as report 02)

- **[doc]**: read on maib's, a regulator's or a standards body's own page during this research. URL given.
- **[3p]**: third-party source (blog, package registry, aggregator). Indicative only.
- **[inf]**: my inference or design judgement. No source states it.
- **[open]**: not answered by any public source. Ask maib (ecom@maib.md) or an accountant.

Prices and terms change. Re-check every [doc] figure on the day you sign.

---

## 0. Executive summary

| Question | Answer |
|---|---|
| Which maib API carries subscriptions? | The **v1 e-commerce API** (`https://api.maibmerchants.md/v1`). It is the only maib API with saved-card **recurring** (`savecard-recurring` / `execute-recurring`) and **one-click**, and it accepts **MDL, EUR, USD** [doc]. |
| Is there a newer API? | Yes, the **v2 Checkout API** (`/v2/checkouts`), with a real sandbox host and HMAC-signed callbacks. Its docs say it uses **MDL** and document **no saved cards** [doc]. Not suitable for subscriptions today. |
| Fees (tariff annex in force 17.03.2026) | 200 MDL connection fee. **1.9%** on maib cards, **2.5%** on other Moldovan cards, **3.0%** on foreign cards, 3.5% on Amex. Refunds free. **450 MDL per chargeback**, whatever the outcome. 750 EUR for arbitration [doc]. |
| Cheaper maib rail for invoices | **PayByLink**: 1.3% / 1.8% / 2.5% by the same card split [doc]. Fits lead-fee and manual B2B invoices. |
| Use maib for | MDL B2B subscriptions (recurring API), Moldovan B2B invoices (PayByLink or the bank transfer route), optionally Moldovan consumers in MDL. |
| Do not use maib for | Worldwide B2C credit packs. You become seller of record, so you owe EU VAT from the first euro, UK VAT from the first pound, and so on. A single 450 MDL chargeback costs several times a $5 pack. Keep Polar (MoR) for that, as report 02 proposed. |
| Biggest integration risk | `execute-recurring` returns its result **synchronously**, with no documented callback, no idempotency key and no duplicate-`orderId` error. A timeout leaves the charge state unknown. **Never auto-retry it.** Reconcile instead (§7.3). |

**Differs from report 02.** Report 02 listed a "10 MDL minimum" and "1 MDL per authorization" for maib. I could not
confirm either. The only 10 MDL figure in maib's docs is the **test transaction** you make when activating the
production project [doc]. The tariff annex has a line "8.8 … 1 MDL" whose label was lost in text extraction (§4.3).
Treat both of report 02's figures as unverified. The percentage rates and the 200 MDL connection fee in report 02 agree
with this report.

---

## 1. maib e-commerce APIs available in 2026

maib publishes three merchant APIs on `docs.maibmerchants.md`: the **e-commerce API (v1)**, the **Checkout API
(v2)**, and the **MIA QR API**. There is also a **Request to Pay** API. Each has its own credentials.

### 1.1 e-commerce API v1: the one to integrate

Index of pages: https://docs.maibmerchants.md/e-commerce/llms.txt [doc]

| Aspect | Finding | Source |
|---|---|---|
| Base URL | `https://api.maibmerchants.md/v1/{point}`. JSON over HTTPS. | [doc] https://docs.maibmerchants.md/e-commerce/maib-e-commerce-api.md |
| Hosted page vs direct | **Hosted only.** Every customer-present call returns a `payUrl`. The customer enters card data (or uses Apple Pay / Google Pay) on maib's checkout page. There is no documented server-to-server card-data API. | [doc] https://docs.maibmerchants.md/e-commerce/direct-payment.md |
| Authentication | `POST /v1/generate-token` with `projectId` + `projectSecret`, or with a `refreshToken`. Returns a Bearer `accessToken`, with `expiresIn` and `refreshExpiresIn`. The example shows 300 s and 1800 s. Read the lifetimes from the response; do not hard-code them. | [doc] https://docs.maibmerchants.md/e-commerce/access-token-generation.md |
| Server IP | Error `11101 "Unregistered Project IP: {{ip}}"` (HTTP 403) exists. The onboarding asks for the "IP address (server/hosting)". So API calls are **restricted to registered egress IPs** (§7.6). | [doc] https://docs.maibmerchants.md/e-commerce/errors/api-errors.md, https://docs.maibmerchants.md/e-commerce/integration-steps-and-requirements/integration-steps.md |

**Payment flows**

| Flow | Endpoint(s) | Notes | Source |
|---|---|---|---|
| One-step ("direct", SMS) | `POST /v1/pay` | Required: `amount` (≥1, X.XX), `currency` (MDL/EUR/USD), `clientIp` (IPv4 only, error 12019), `language` (ro/en/ru), `callbackUrl`, `okUrl`, `failUrl`. Optional: `orderId` (≤36 chars), `description` (≤124), `email`, `items[]` (≤50). Returns `payId` and `payUrl`. | [doc] https://docs.maibmerchants.md/e-commerce/direct-payment.md |
| Two-step (DMS) | `POST /v1/hold`, then `POST /v1/complete` | The hold reserves the amount and the complete captures it. `confirmAmount` may be lower than `amount`. Partial refund is not allowed while in Hold (13110). | [doc] https://docs.maibmerchants.md/e-commerce/payments-types.md, https://docs.maibmerchants.md/e-commerce/errors/api-errors.md |
| Refund | `POST /v1/refund` | `payId` plus an optional `refundAmount`. Full or partial, **only once per payment**. Refunding the remainder of a partial refund requires emailing ecom@maib.md. No time limit is stated. | [doc] https://docs.maibmerchants.md/e-commerce/payment-refund.md |
| Payment info | `GET /v1/pay-info/{payId}` | Returns status, `threeDs`, `rrn`, `approval`, masked card, `amount`, `confirmAmount`, `refundAmount`, `currency`, `billerId`, `billerExpiry`. **There is no documented lookup by `orderId`.** | [doc] https://docs.maibmerchants.md/e-commerce/payment-information.md |
| Recurring | `POST /v1/savecard-recurring`, `POST /v1/execute-recurring` | §2 | |
| One-click | `POST /v1/savecard-oneclick`, `POST /v1/execute-oneclick` | The customer is redirected to the checkout page for CVV (which can be excluded) and 3-D Secure. This is customer-initiated, so it is not for unattended billing. | [doc] https://docs.maibmerchants.md/e-commerce/payments-types.md |
| Delete card | `/v1/delete-card` | | [doc] https://docs.maibmerchants.md/e-commerce/payments-types.md |

**Statuses** [doc] https://docs.maibmerchants.md/e-commerce/transaction-and-3d-secure-status.md

- **Transaction:** `OK`, `FAILED`, `CREATED`, `PENDING`, `DECLINED`, `TIMEOUT`. A payment stuck in `CREATED` becomes `TIMEOUT` if the customer does not pay **within 10 minutes**.
- **`PENDING`** also means "card saved without a charge" for `savecard-*` calls made without an `amount`.
- **3DS:** `AUTHENTICATED`, `NOT_AUTHENTICATED`, `UNAVAILABLE`, `ATTEMPTED`, `REJECTED`, `SKIPPED`, `NOTPARTICIPATED`.

**Callbacks (v1)** [doc] https://docs.maibmerchants.md/e-commerce/notifications-on-callback-url.md

- maib POSTs JSON `{ result: {...}, signature }` to the callback URL.
- **Signature:**
  1. Sort the keys of `result` alphabetically.
  2. Join the values with `:` and append the project's **Signature Key** as the last element.
  3. Hash with SHA-256 to **raw bytes**, not hex.
  4. Base64-encode, then compare with `signature`.

  The docs give it as `Base64(sha256(Implode(Sort(Params) + SignatureKey, ':')))`.
- The merchant must answer **HTTP 200**. Otherwise maib retries after 10 s, 60 s, 300 s, 600 s, 3600 s, 43200 s and 86400 s.
- **maib source IPs:** 91.250.245.70, 91.250.245.71, 91.250.245.142.
- [inf] Values must be stringified exactly as maib does, for example decimals. Test against a real test-project callback before trusting your implementation. Nested `result` fields such as `items` are not covered by the documented rule.

**Test environment (v1).** There is no separate sandbox host. You email ecom@maib.md to get a **Test Project** (`projectId`,
`projectSecret`, Signature Key) on the same API host, with test cards. All payment types can be tested there: direct,
two-step, recurring and one-click. A successful test `payId` is a precondition for production activation [doc]
https://docs.maibmerchants.md/e-commerce/terminology.md, https://docs.maibmerchants.md/e-commerce/integration-steps-and-requirements/integration-steps.md

**SDKs**

| Kind | Package | Source |
|---|---|---|
| Official | PHP: https://github.com/maib-ecomm/maib-sdk-php | [doc] https://docs.maibmerchants.md/e-commerce/plugins-and-solutions/sdk.md |
| Official | .NET: https://github.com/maib-ecomm/maib-api-dotnet-client | [doc] https://docs.maibmerchants.md/e-commerce/plugins-and-solutions/sdk.md |
| Third-party, not endorsed by maib on any page found | npm `@maib/ecommerce` / `@maib/merchants`, published by an individual maintainer from the `zerodaysoft/maib-sdk` repository | [3p] https://www.pkgstats.com/pkg:@maib/merchants |
| Third-party | Python `maib-ecommerce-sdk` (alexminza) | [3p] https://pypi.org/project/maib-ecommerce-sdk/ |
| Third-party, marked "UNOFFICIAL" | Go `go-maib-ecomm` | [3p] https://beta.pkg.go.dev/github.com/NikSays/go-maib-ecomm |

There is **no official Node SDK**. The API surface is about eight endpoints, so write a thin in-house TypeScript adapter rather
than take a dependency on an unofficial package that would handle the project secret [inf].

**Apple Pay / Google Pay.** Both are offered on maib's hosted checkout page. Google Pay is included automatically and
at no extra charge. The same page lists QR MIA and Visa / Mastercard / Amex [doc]
https://www.maib.md/en/persoane-juridice/e-commerce/goecomm. The v1 docs mention Apple Pay and Google Pay on `payUrl`,
including for `savecard-recurring` [doc]
https://docs.maibmerchants.md/e-commerce/recurring-payments/register-card-in-the-maib-ecomm-system.md. Whether a wallet
payment can register a usable `billerId` is **[open]**.

### 1.2 Checkout API v2: newer, but not for subscriptions yet

- **Hosts:** `https://api.maibmerchants.md` (production) and `https://sandbox.maibmerchants.md` (sandbox) [doc] https://docs.maibmerchants.md/checkout/getting-started/api-fundamentals
- **Auth:** `POST /v2/auth/token` with `clientId` / `clientSecret`. The example token lifetime is 300 s [doc] https://docs.maibmerchants.md/checkout/api-reference/endpoints/authentication/obtain-authentication-token.md
- **Endpoints:** `POST /v2/checkouts` returns `checkoutUrl`. Also cancel, get, list, payments by id or filter, and `POST /v2/payments/{payId}/refund` [doc] https://docs.maibmerchants.md/checkout/llms.txt
- **Currency:** "the API uses `MDL`" [doc] https://docs.maibmerchants.md/checkout/getting-started/api-fundamentals. **No saved-card or recurring endpoints** are listed.
- **Callbacks use a different scheme from v1:** HMAC-SHA256 over `{rawBody}.{timestamp}`, with headers `X-Signature: sha256=<sig>` and `X-Signature-Timestamp` (ms). Compare in constant time and reject stale timestamps. The docs do not state the replay window, and the docs' example disagrees on whether to keep the `sha256=` prefix [doc] https://docs.maibmerchants.md/checkout/api-reference/callback-notifications.md
- **Its advantages over v1:** a filterable payment listing, which gives better reconciliation, and a real sandbox.

[inf] Use v2 for one-off MDL payments only if maib steers you there. Subscriptions need v1. Do not mix the two signature
schemes in one verifier.

### 1.3 MIA instant payments (QR) and Request to Pay

- **MIA** is the National Bank of Moldova's instant payment system. It launched for individuals on 12 March 2024 and for businesses on 31 July 2024, with static, dynamic and hybrid QR codes [doc] https://mia.bnm.md/en/about, https://www.bnm.md/ro/print/content/mia-plati-instant-devine-disponibila-pentru-toti-antreprenorii-din-tara. In September 2026 BNM reported more than 1 million users and B2B payments by QR code [doc] https://bnm.md/en/print/content/more-1-million-users-mia-instant-payments-expands-options-businesses-b2b-payments-qr-code
- **maib MIA QR API:**
  - Same hosts as v2, with sandbox at `sandbox.maibmerchants.md`.
  - The currency is MDL.
  - Static, dynamic and hybrid QR codes, plus cancel, refund and list/get endpoints, and signed webhooks.
  - Test credentials come from ecom@maib.md.

  [doc] https://docs.maibmerchants.md/mia-qr-api, https://docs.maibmerchants.md/mia-qr-api/overview/specificatii-tehnice-generale.md, https://docs.maibmerchants.md/mia-qr-api/llms.txt
- **Request to Pay:** a payment request that the merchant pushes to the customer's bank app, where the customer accepts or rejects it. The bank sends a server-to-server callback with the outcome. Recurring use is not described [doc] https://docs.maibmerchants.md/request-to-pay
- [inf] MIA has no card-on-file equivalent, so it cannot carry unattended monthly billing. It is good for one-off MDL payments, and Request to Pay suits a "your monthly invoice is due" prompt to a Moldovan B2B customer.

---

## 2. Recurring payments (card-on-file)

**Supported.** maib describes recurring payments as periodic, subscription-style charges for which the customer does not
re-enter card data [doc] https://docs.maibmerchants.md/e-commerce/payments-types.md

**Registration:** `POST /v1/savecard-recurring` [doc] https://docs.maibmerchants.md/e-commerce/recurring-payments/register-card-in-the-maib-ecomm-system.md

- **Required fields:** `billerExpiry` (MMYY, how long maib keeps the card), `email`, `currency`, `clientIp`, `language`.
- **Optional `amount`:** with it, the call charges and saves the card (final status `OK`). Without it, the call only saves the card (final status `PENDING`).
- **Flow:** the customer completes the hosted checkout, including 3DS. The callback carries `billerId` and the effective `billerExpiry`, which is capped at the card's own expiry.

**Charge:** `POST /v1/execute-recurring` [doc] https://docs.maibmerchants.md/e-commerce/recurring-payments/execute-recurring-payment.md

- **Fields:** `billerId`, `amount`, `currency`, optional `orderId`, `description`, `items`.
- **Result:** returned **in the HTTP response** (`status`, `rrn`, `approval`, masked card). The page documents no callback for this call [doc]. Reading the result as synchronous is my inference [inf].
- **No idempotency key.** The error catalogue has no duplicate-`orderId` error. The only `orderId` error is length (12025) [doc] https://docs.maibmerchants.md/e-commerce/errors/api-errors.md
- **Relevant errors:**
  - `13003` Biller ID not found
  - `13111` Biller ID inactive
  - `13112` Biller ID not allowed for this payment type
  - `13113` "{{paymentType}} payment type in {{currency}} currency is not allowed for this Project". This suggests **recurring, and each currency, are enabled per project** [inf from the message text].

**Prerequisites stated by maib:** the customer must have an account on the merchant's site or app. The first transaction
happens on the maib checkout page [doc] https://docs.maibmerchants.md/e-commerce/payments-types.md

**[open] Ask ecom@maib.md**

1. Does recurring need separate enablement on the production project, and does it change the risk assessment or tariff?
2. Is 3DS skipped on merchant-initiated `execute-recurring` charges? Is the first charge flagged correctly as a credential-on-file setup under Visa/Mastercard MIT rules?
3. Can a duplicate `orderId` be rejected, so that it works as an idempotency key? Is there a lookup by `orderId`?
4. Is there a callback for `execute-recurring`, or only the synchronous response?
5. Can a card saved via Apple Pay or Google Pay become a recurring `billerId`?
6. Is there an account updater for reissued cards? [inf] Probably not, so plan a "card expires soon, please re-register" flow driven by `billerExpiry`.

**Fit for monthly or annual subscriptions:** yes, technically [inf]. Dunning, plan changes, proration and invoices are
**yours to build**. maib provides a charge primitive, not a billing engine.

---

## 3. Currencies, cross-border cards, 3-D Secure

| Topic | Finding | Source |
|---|---|---|
| Charge currencies (v1) | **MDL, EUR, USD** on `pay`, `savecard-recurring` and `execute-recurring`. A project may restrict some combinations (13113). | [doc] https://docs.maibmerchants.md/e-commerce/direct-payment.md, https://docs.maibmerchants.md/e-commerce/errors/api-errors.md |
| Charge currency (v2 Checkout, MIA) | MDL | [doc] https://docs.maibmerchants.md/checkout/getting-started/api-fundamentals, https://docs.maibmerchants.md/mia-qr-api/overview/specificatii-tehnice-generale.md |
| Foreign cards | Accepted. The tariff prices "cards issued abroad" at 3.0%. Visa, Mastercard and Amex are accepted. | [doc] tariff annex 17.03.2026 (§4.3); https://www.maib.md/en/persoane-juridice/e-commerce/goecomm |
| Settlement | Credited to the merchant's current account at maib on business days, in "up to 3 days" | [doc] https://www.maib.md/en/persoane-juridice/e-commerce/goecomm |
| Settlement currency and FX for EUR/USD charges | Not stated publicly. maib offers MDL, EUR and USD accounts. | **[open]**; [doc] https://www.maib.md/en/persoane-juridice/carduri-si-conturi/conturi-curente-persoane-juridice |
| 3-D Secure | Applied on the hosted page. The result is reported in `threeDs`. One-click forces 3DS. Dynamic 3DS may return `SKIPPED`. | [doc] https://docs.maibmerchants.md/e-commerce/transaction-and-3d-secure-status.md, https://docs.maibmerchants.md/e-commerce/payments-types.md |

[inf] For foreign B2B customers, a EUR price charged through maib at 3.0% is cheaper than Polar's 5% + 50¢ + 1.5% on
non-US cards (report 02 §1). The catch is that you are then the seller of record. For B2B this is mostly fine, because
EU B2B is reverse-charged (§5.3). For B2C it is not fine.

---

## 4. Merchant onboarding

### 4.1 Requirements

**Who can apply** [doc] https://docs.maibmerchants.md/e-commerce/integration-steps-and-requirements/integration-requirements.md

- A legal entity registered in Moldova (SRL, SA, ÎI…) that is a maib client.

**Website requirements**

- HTTPS.
- No prohibited goods or services.
- Detailed service descriptions, including delivery method and terms. For digital products, system requirements.
- A **Terms and Conditions** page covering:
  - general provisions
  - personal data protection and privacy
  - ordering and payment
  - delivery
  - **returns**
  - contacts
- A **mandatory checkbox** accepting the T&C before payment.
- A **confirmation email** containing the order number, company name, site name, amount, currency, date and description.
- A return page that shows the payment details.
- Display of the **IDNO, legal name and legal address**.
- maib and Visa / Mastercard logos, preferably in the footer.

**Prohibited categories**

- Gambling, lotteries and betting
- Tobacco
- Drugs and prescription medicines
- Matrimonial and escort services
- Pornography
- Other illegal or reputation-damaging activity

**Not mentioned:** SaaS, subscriptions, digital goods and marketplaces. [inf] None of these is prohibited on the public
list. A marketplace or lead-fee model may still draw scrutiny in the bank's compliance check, so describe it explicitly in
the questionnaire.

### 4.2 Process and timeline

The steps [doc] https://docs.maibmerchants.md/e-commerce/integration-steps-and-requirements/integration-steps.md:

1. Get test credentials from ecom@maib.md, integrate, and send them a successful test `payId`.
2. Submit the questionnaire and documents.
3. The bank checks compliance.
4. Sign the contract, at a branch or with a digital signature.
5. Register on maibmerchants, giving the domain, platform, **server IP** and user.
6. Activate the production project and set the callback, OK and fail URLs. Make a **10 MDL** test transaction.

**Timeline:** no SLA is published [open]. [inf] Budget 2–6 weeks, most of it in steps 2–4.

### 4.3 Fees

Source: maib tariff annex for legal entities "in vigoare din 17.03.2026", section VIII (e-commerce), [doc]
https://www.maib.md/files/2026/tarife-si-conditii/pj/Anexa-nr1-Tarife-MAIB-necreditare-PJ-in-vigoare-din-17-03-2026.pdf.
I extracted the text programmatically, and some row labels were lost. A newer annex dated **06.04.2026** exists
(https://www.maib.md/files/2026/persoane-juridice/tarife/anexa_nr_1_tarife_maib_necreditare_pj_in_vigoare_din_06_04_2026_1.pdf),
but it **could not be read** in this research. Confirm the figures against it.

| Item | e-commerce (VIII) | PayByLink (IX) | Confidence |
|---|---|---|---|
| Connection fee (incl. VAT) | 200 MDL | 200 MDL | [doc] |
| maib-issued cards | **1.9%** | **1.3%** | [doc] |
| Other Moldovan cards | **2.5%** | **1.8%** | [doc] |
| Foreign cards | **3.0%** | **2.5%** | [doc] |
| American Express | 3.5% | 3.5% | [doc] |
| Meal-ticket cards | 3.5% | n/a | [doc] |
| Refund | Free | Free | [doc] |
| Each chargeback, "regardless of the later result" | **450 MDL** | 450 MDL | [doc] |
| Arbitration escalation | **750 EUR** | 750 EUR | [doc] |
| Row 8.1 / 9.1, "Gratuit" | Label lost. Probably the monthly or subscription fee, consistent with report 02's "no monthly fee". | | [inf] |
| Row 8.8 / 9.7, "1 MDL" | Label lost. Possibly a per-transaction or per-refund fixed fee. | | [inf] |
| Section X: 0.5% / 0.7% / 2.0% by MCC category (I transport…, II "most businesses", III high-risk) | Label lost. Probably MIA instant-payment acceptance. Category II at 0.7% matches report 02's "MIA about 0.7%". | | [inf] |

The marketing page says "from 1.9%" and that Google Pay carries no extra fee [doc]
https://www.maib.md/en/persoane-juridice/e-commerce/goecomm. The general e-commerce conditions define a
"chargeback/dispute risk value" [doc, partially extracted]
https://www.maib.md/files/2023/PJ/conditii_generale_PJ/Conditii_Generale_ecommerce.pdf. [inf] Expect a reserve or a limit
for high-risk profiles. Ask about this.

### 4.4 PCI DSS

maib's checkout is a full redirect (`payUrl`), and the app stores only `billerId` and the masked PAN. That puts the
merchant in **SAQ A**: per PCI SSC, merchants that redirect consumers to a compliant third party for payment can use
SAQ A, and the script-attack criterion does not apply to redirects [doc] https://www.pcisecuritystandards.org/faqs/1588,
https://blog.pcisecuritystandards.org/faq-clarifies-new-saq-a-eligibility-criteria-for-e-commerce-merchants. Storing only
the token keeps you there [inf]. Never embed card fields of your own.

---

## 5. Tax and VAT if maib (not an MoR) sells to consumers abroad

Not legal or tax advice. Confirm with a Moldovan accountant and, before any EU B2C sales, an EU VAT adviser.

### 5.1 EU consumers: non-Union OSS

- The **non-Union scheme** is for a business with no place of business or fixed establishment in the EU. It declares
  B2C services to EU consumers. You register in **one** Member State and file **quarterly** [doc]
  https://vat-one-stop-shop.ec.europa.eu/one-stop-shop_en
- **The threshold does not apply.** The €10,000 threshold applies to telecommunications, broadcasting and electronic
  services. It requires the supplier to be established in "only one Member State" [doc, same page]. A Moldovan SRL is
  established in **none**, so it cannot use the threshold, and **VAT is due in the customer's Member State from the first
  euro** [inf from the EC wording; the same conclusion is stated in [3p]
  https://vatit.com/blog/oss-for-digital-services-10-things-eu-and-non-eu-suppliers-need-to-check/].
- **Payment deadline and record keeping** (generally cited as end of the month after the quarter, and 10 years of
  records): **not verified** in this research. Check the EC OSS guidelines at
  https://vat-one-stop-shop.ec.europa.eu/system/files/2021-07/OSS_guidelines_en.pdf
- **Evidence of customer location.** You must determine and keep evidence of where each customer is. maib's callback
  returns only a masked card number, with no issuer country [doc §1.1]. So you would need your own BIN-country lookup
  plus IP geolocation and the billing country, and you would have to resolve conflicts [inf].
- **Pricing.** 27 EU VAT rates apply to $5–$25 packs, so either the net revenue varies by country or the display price
  does [inf].

### 5.2 UK and the rest of the world

- **UK:** a business outside the UK supplying digital services to UK consumers "will need to register for UK VAT" [doc]
  https://www.gov.uk/guidance/the-vat-rules-if-you-supply-digital-services-to-private-consumers. Non-established
  businesses have **no registration threshold** [doc] https://www.gov.uk/guidance/vat-place-of-supply-of-services-notice-741a
- **Others:** Norway, Switzerland, Australia, Japan, India and others have similar remote digital-services regimes, each
  with its own threshold. That makes about 80 jurisdictions, as report 02 noted [inf / report 02].

### 5.3 B2B customers abroad

- **EU business customers:** the place of supply is the customer's country, and the customer reverse-charges the VAT
  [inf; general EU rule, not re-fetched here]. Collect and validate their VAT ID through VIES and invoice without VAT.
- [inf] This is why maib in EUR is viable for **B2B** abroad but not for B2C.

### 5.4 Moldovan VAT on services to non-residents

- **Where the place of supply is outside Moldova** (Codul fiscal art. 111), the service is an **export of services**
  (art. 93 pt. 11) and is **zero-rated with the right to deduct** input VAT (art. 104 lit. a) [doc]
  https://monitorul.fisc.md/en/questions/1-28411-cum-se-determina-regimul-fiscal-privind-tva-in-cazul-serviciilor-prestate-de-catre-un-rezident-al-republicii-moldova-unui-nerezident.html
- **Caveat: this FISC.md answer is dated 1 March 2018.** Art. 111 classifies services through the CAEM codes. Services
  not listed in its paragraphs (1)–(3) default to the **supplier's** seat, which would make them a Moldovan supply
  taxable at the standard rate.
- [open] Whether B2C electronic services to foreign consumers count as export (0%) or as a Moldovan supply (20%) under
  the **current** art. 111 is for the accountant. The answer changes the margin on every maib-processed foreign B2C sale.
  Moldovan VAT registration status, and the threshold, also matter [open].

### 5.5 Comparison: PSP (maib) vs merchant of record (Polar / Paddle) for B2C

| | maib (you are the seller) | Polar / Paddle (MoR is the seller) |
|---|---|---|
| EU VAT | You register for non-Union OSS, file quarterly, and keep location evidence | MoR collects and remits [doc in report 02] |
| UK and others | Separate registrations | MoR |
| Fee on a $5 foreign-card pack | 3.0% ≈ $0.15 | Polar Starter 5% + 50¢ + 1.5% ≈ $0.83 (report 02 §1.4) |
| Chargeback | **450 MDL** each, win or lose [doc] ≈ $25–27 at roughly 17–18 MDL/USD [inf, FX assumed]. That is about **5× a $5 pack**. | Polar $15 per dispute [report 02] |
| Fraud and card-testing exposure on small packs | Yours | Shared with the MoR |
| Payout | MDL account at maib, within 3 business days | Polar through Stripe Connect Express (report 02) |

[inf] maib's percentage fee is far lower, but the per-chargeback cost, the multi-country VAT compliance and fraud on
low-ticket consumer sales dominate at the $5–$25 price points. An MoR is the right call for worldwide B2C.

---

## 6. Alternatives inside Moldova (brief)

| Provider | What is public | Source |
|---|---|---|
| **Victoriabank** | Internet acquiring needs a Victoriabank account, an SSL site and a contract. Merchant docs are given after signup. Commissions are negotiated per contract. Third-party WooCommerce and PHP integrations exist, supporting 3DS and MD5/SHA256 signatures. No public recurring API was found. | [3p] https://ro.wordpress.org/plugins/wc-victoriabank/faq/, https://support.ecom.md/en/articles/podkliuchenie-oplaty-cherez-victoriabank |
| **MICB (Moldindconbank)** | Card acceptance with 3DS and plugins. One third-party table quotes 2% on MICB cards, 3% + 3 MDL on Moldovan cards and 3.5% + 3 MDL on international cards. The table may be stale and misaligned. | [doc] https://micb.md/en/persoane-juridice/; [3p] https://ecommerce4all.md/en/module/e-payment/offers-and-possibilities/ |
| **Paynet (Paynet Business)** | Hosted payment page, API and a native Shopify integration (May 2026). No public developer portal was found. | [doc] https://paynet.md/en/news/details/paynet-business-integrare-shopify-moldova; [3p] https://www.drupal.org/node/3634267 |
| **MIA (via any bank)** | Instant MDL account-to-account payments by QR, link or Request to Pay. Cheap, but no card-on-file. | [doc] https://mia.bnm.md/en/about |

[inf] maib has the only **public, self-serve developer documentation** with recurring, plus a published tariff and the
largest market share. Get a competing Victoriabank quote only to negotiate on price.

---

## 7. Recommendation and integration architecture

### 7.1 Scope

| Revenue line | Rail | Why |
|---|---|---|
| Moldovan B2B subscriptions (MDL) | **maib v1 recurring.** Bank transfer and MIA Request to Pay as fallbacks. | Local cards at 1.9–2.5%, settlement in MDL, no VAT complexity [inf] |
| Foreign B2B subscriptions | **Start with Polar** (report 02). Add **maib v1 in EUR** once maib confirms EUR recurring and the settlement FX. | maib at 3.0% is cheaper, and EU B2B is reverse-charged [inf]. Polar is already needed anyway, so this is a later optimisation. |
| Lead-fee and manual B2B invoices | **maib PayByLink** (1.3 / 1.8 / 2.5%) or bank transfer | Cheapest card rail. The MoRs prohibit lead fees and marketplaces (report 02). |
| B2C credit packs, worldwide | **Polar (MoR)**, not maib | §5.5 |
| B2C credit packs, Moldovan consumers | Optional maib `pay` in MDL, later | Domestic VAT only. Prove it is worth a second B2C rail first [inf]. |

### 7.2 Hexagonal shape [inf]

```
domain (packages, I/O-free)
  BillingLedger, Subscription, Invoice, CreditGrant      <- provider-neutral (report 02 §3)
  port: PaymentGateway
    startCheckout(intent)        -> { providerPaymentId, redirectUrl }
    registerCardForRecurring(..) -> { providerPaymentId, redirectUrl }
    chargeSavedCard(mandate,amt) -> ChargeOutcome  (Succeeded | Declined | Unknown)
    refund(payment, amount)      -> RefundOutcome
    fetchPayment(providerPaymentId) -> ProviderPaymentSnapshot
  port: ProviderEventVerifier
    verify(rawRequest) -> VerifiedProviderEvent | throws InvalidSignature

adapters (packages/persistence for SQL; apps/web for HTTP)
  MaibEcommerceV1Gateway, MaibV1CallbackVerifier (sorted-values SHA-256, Base64)
  PolarGateway, PolarWebhookVerifier
  route handler: POST /api/payments/maib/callback  (Node runtime, raw body)
```

Design rules taken from maib's documented behaviour:

- **`Unknown` is a first-class outcome.** On a timeout or 5xx from `execute-recurring`, record the attempt as
  `unknown` and **do not retry**. The reconciliation job resolves it. There is no idempotency key and no lookup by
  `orderId` (§2), so a blind retry can double-charge the customer.
- **One `orderId` per billing period**, for example `sub_<id>_<YYYYMM>`, which fits 36 chars. It is unique in your DB
  even though maib does not enforce uniqueness. Before any manual re-charge, check maib's portal or ask support.
- **One refund per payment**, enforced in the domain. A second refund returns `REVERSED` or 13116, and finishing a
  partial refund needs support (§1.1).
- **Token cache.** Cache the access token for `expiresIn` minus a margin, and use the refresh token. Never log
  `projectSecret` or the Signature Key.
- **Persist `rrn` and `approval`.** They identify the transaction with the bank, and maib's confirmation-email
  requirements point to them.
- **Card expiry.** Persist `billerId`, `billerExpiry` and the masked card on a `payment_mandate` row. Notify the customer
  30 days before `billerExpiry`.

### 7.3 Tables [inf]

| Table | Purpose and key constraints |
|---|---|
| `payment_intent` | Our attempt. `(provider, provider_payment_id)` unique. `order_ref` unique. `status ∈ created/pending/succeeded/declined/failed/timeout/unknown/refunded`. Also `amount_minor`, `currency`, `rrn`, `approval`, `three_ds`, `kind ∈ one_off/register/recurring/paybylink`. |
| `payment_mandate` | `billerId`, `billerExpiry`, masked card, `org_id`, `status ∈ active/expired/revoked`. |
| `provider_event` | Every inbound callback. Columns: `provider`, `dedupe_key` (for maib v1: `payId` + `status` + `statusCode`, since there is no event id [inf]), `raw_body`, `received_at`, `signature_valid`, `processed_at`. Unique on `(provider, dedupe_key)`. |
| `ledger_entry` | Append-only money and credit movements (report 02). Written only by the event processor or the reconciler. |

### 7.4 Callback handling (idempotent)

1. Read the raw body. Verify the signature, and return 400 if it is invalid. The IP allowlist is defence in depth only:
   behind a CDN or proxy, read the real client IP from the trusted header [inf].
2. `INSERT … ON CONFLICT DO NOTHING` into `provider_event`.
3. In the same transaction, apply the state transition to `payment_intent`. The transition is monotonic: a
   `succeeded` intent never goes back to `pending`. Write any ledger entries.
4. Return **200** quickly. maib retries anything else for up to about 37 hours [doc §1.1], so a slow or failing handler
   produces duplicates, which step 2 absorbs.

### 7.5 Reconciliation job [inf]

Run it every 5–15 minutes, plus a daily full pass.

- **`created` or `pending` intents older than about 15 minutes:** maib times them out at 10 minutes [doc]. Call
  `GET /v1/pay-info/{payId}` and apply the result through the same transition code as the callback.
- **`unknown` recurring charges:** there is no `payId` if the call timed out before the response arrived. Flag them for
  manual check in the maibmerchants portal. Ask maib whether a by-`orderId` lookup exists (§2 [open]). Do not re-charge
  until resolved.
- **Daily:** compare the sum of `succeeded` intents per day and currency against the maib settlement credit on the
  current account. Settlement takes up to 3 business days, net of fees, so match on value date and alert on any mismatch.
- **Subscriptions due:** the billing scheduler creates the intent row (with `order_ref`) **before** calling
  `execute-recurring`. That ordering is what makes `unknown` recoverable.

### 7.6 Hosting note [inf]

- maib v1 rejects API calls from IPs not registered for the project (error 11101) [doc]. Default Vercel serverless
  functions do not have a fixed egress IP [inf], so on Vercel you would need a static-IP egress option or proxy.
- An EU host (a VM or container platform with a static IP) avoids this. Register the production egress IP at onboarding
  step 5, and re-register it before any host migration.
- [open] Confirm with maib whether more than one IP can be registered per project, so you can run old and new hosts in
  parallel during a cutover.

---

## 8. Open questions to send to ecom@maib.md

1. Production enablement of **recurring** for a SaaS subscription merchant: conditions, any extra tariff, any reserve.
2. 3DS and MIT flagging on `execute-recurring`. Is there a callback for it? Duplicate-`orderId` behaviour and lookup by
   `orderId`.
3. **EUR/USD settlement:** which account currency, FX rate and spread.
4. Can a wallet payment (Apple Pay or Google Pay) register a recurring `billerId`?
5. Registered **server IPs**: how many per project, and how to change them during a host migration.
6. The labels of tariff rows 8.1, 8.8 and section X, and whether the **06.04.2026** annex changed section VIII.
7. Is v2 Checkout planned to support EUR and saved cards? Which API does maib recommend for new integrations?
8. Onboarding timeline, and whether a SaaS with marketplace lead fees fits a single MCC.

---

## Sources

- maib e-commerce v1 index: https://docs.maibmerchants.md/e-commerce/llms.txt
  - Pages read: terminology, integration steps, integration requirements, maib-e-commerce-api, payments-types,
    access-token-generation, direct-payment, payment-refund, payment-information, transaction-and-3d-secure-status,
    notifications-on-callback-url, recurring-payments (register card, execute), errors/api-errors, plugins-and-solutions/sdk.
    All are under https://docs.maibmerchants.md/e-commerce/
- maib Checkout v2: https://docs.maibmerchants.md/checkout/llms.txt, api-fundamentals, obtain-authentication-token,
  register-a-new-hosted-checkout-session, callback-notifications
- maib MIA QR: https://docs.maibmerchants.md/mia-qr-api, overview/specificatii-tehnice-generale.md
- maib Request to Pay: https://docs.maibmerchants.md/request-to-pay
- maib product pages: https://www.maib.md/en/persoane-juridice/e-commerce/goecomm,
  https://www.maib.md/en/persoane-juridice/carduri-si-conturi/conturi-curente-persoane-juridice
- maib tariff annex 17.03.2026 (read): https://www.maib.md/files/2026/tarife-si-conditii/pj/Anexa-nr1-Tarife-MAIB-necreditare-PJ-in-vigoare-din-17-03-2026.pdf
  - 06.04.2026 annex (not read): https://www.maib.md/files/2026/persoane-juridice/tarife/anexa_nr_1_tarife_maib_necreditare_pj_in_vigoare_din_06_04_2026_1.pdf
- maib e-commerce general conditions (partially extracted): https://www.maib.md/files/2023/PJ/conditii_generale_PJ/Conditii_Generale_ecommerce.pdf
- SDKs: https://github.com/maib-ecomm/maib-sdk-php, https://github.com/maib-ecomm/maib-api-dotnet-client,
  https://www.pkgstats.com/pkg:@maib/merchants, https://pypi.org/project/maib-ecommerce-sdk/
- BNM MIA: https://mia.bnm.md/en/about,
  https://bnm.md/en/print/content/more-1-million-users-mia-instant-payments-expands-options-businesses-b2b-payments-qr-code
- EU OSS: https://vat-one-stop-shop.ec.europa.eu/one-stop-shop_en; [3p]
  https://vatit.com/blog/oss-for-digital-services-10-things-eu-and-non-eu-suppliers-need-to-check/
- UK: https://www.gov.uk/guidance/the-vat-rules-if-you-supply-digital-services-to-private-consumers,
  https://www.gov.uk/guidance/vat-place-of-supply-of-services-notice-741a
- Moldova VAT (FISC.md, 2018): https://monitorul.fisc.md/en/questions/1-28411-cum-se-determina-regimul-fiscal-privind-tva-in-cazul-serviciilor-prestate-de-catre-un-rezident-al-republicii-moldova-unui-nerezident.html
- PCI SSC: https://www.pcisecuritystandards.org/faqs/1588,
  https://blog.pcisecuritystandards.org/faq-clarifies-new-saq-a-eligibility-criteria-for-e-commerce-merchants
- Alternatives: https://ro.wordpress.org/plugins/wc-victoriabank/faq/,
  https://support.ecom.md/en/articles/podkliuchenie-oplaty-cherez-victoriabank, https://micb.md/en/persoane-juridice/,
  https://ecommerce4all.md/en/module/e-payment/offers-and-possibilities/,
  https://paynet.md/en/news/details/paynet-business-integrare-shopify-moldova, https://www.drupal.org/node/3634267
- Polar fees and AUP: as cited in report 02 (`02-billing-credits-and-monetization.md`). Not re-fetched here.
