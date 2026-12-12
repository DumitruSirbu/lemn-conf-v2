# Research 8: International payment options for a Moldovan SRL (beyond maib)

Date: 2026-12-11. Prepared for a Moldova-based owner (Moldovan SRL, no EU entity). Builds on report 02 (§0–§2) and
report 06 (maib). **Owner decision, 2026-12-11:** maib stays the **default** provider for Moldovan B2B subscriptions in
MDL and for PayByLink invoices. This report covers only what maib does not: international sales.

**Evidence labels**

- **[doc]**: read on the provider's or regulator's own page during this research. URL given.
- **[doc-snippet]**: the provider's own page, but seen only as a search-result excerpt because the page refused
  automated fetching (HTTP 403 or a redirect loop). Weaker than [doc]. Re-check it in a browser.
- **[3p]**: third-party source (blog, review site, news, competitor). Indicative only. Competitor blogs are flagged.
- **[inf]**: my inference or arithmetic. No source states it.
- **[open]**: no public source answers it. Ask the provider.

Not legal, tax or investment advice. Prices and country lists change. Re-check every [doc] figure on the day you sign up.

---

## 0. Executive summary

| Revenue line | Primary | Fallback | Never |
|---|---|---|---|
| **(a) B2C credit packs worldwide** ($5/$12/$25) | **Polar** (merchant of record, MoR). Get written approval for prepaid render credits first. | **Dodo Payments** (MoR). Creem is the cheaper alternative if Dodo declines. | maib or any PSP for consumers outside Moldova. You would owe VAT from the first euro in the EU and the UK (report 06 §5). |
| **(b) B2B subscriptions abroad** (EUR/USD) | **Polar**, the same integration as (a). Annual contracts above about €2k by SWIFT invoice from the SRL. | **Paddle** (MoR, the most mature B2B and invoicing tooling). | — |
| **(b′) cheaper B2B lane, optional** | maib v1 recurring in **EUR** (3.0% on foreign cards), once maib confirms EUR recurring (report 06 §7.1) | — | — |
| **(c) Lead fees and featured placement** | **No MoR.** maib PayByLink or a SWIFT invoice from the SRL, billed B2B. | PayPal Business, from a Moldovan account. Receiving is reported to work but was not confirmed on PayPal's own page. | Polar, Paddle, Dodo, Creem, Freemius, Stripe Managed Payments. Each prohibits marketplaces, advertising or lead generation (§3). |

**Three findings change or sharpen reports 02 and 06:**

1. **Polar's payouts to Moldova are probably MDL by wire, not EUR or USD** [inf from two [doc] pages, §2.1]. This meets
   the owner's requirement, but it means a USD→MDL conversion (1% for non-EU) plus a cross-border fee on every payout.
   **Confirm the payout currency during Polar onboarding.**
2. **Polar's acceptable-use policy (AUP) lists "balances for customers" under *Prohibited*, not *Restricted*.** It sits
   inside "Trading and Financial Services", item 19(a) [doc]. Report 02 called it "restricted". Polar also ships a native
   "Meter Credits" feature, so prepaid **software-usage** credits are almost certainly not what item 19 targets [inf].
   Still, **get written confirmation before building.**
3. **Paddle's own developer docs say to sell prepaid credits as one-time products** [doc], while its AUP clause #10
   prohibits "stored value, including store credit" [doc]. The two Paddle sources conflict. That makes Paddle usable for
   (a) only with written sign-off, and its products under $10 need custom pricing [doc]. So it is not the (a) fallback.

**Credit framing that every MoR is likely to accept [inf]:** credits are **non-refundable, non-transferable,
non-redeemable software-usage entitlements with no cash value**, consumed only inside the product. They are never a
wallet, never a balance in money, and never spendable with third parties. Dodo's docs draw exactly this line: credit
entitlements are separate from monetary "Customer Wallets" [doc]. Creem *requires* Gen-AI products to spend through
its Customer Credits feature [doc]. Write the terms of service this way before you apply anywhere.

---

## 1. Comparison table

MoR means the provider is the legal seller and handles consumer VAT/GST. PSP means **you** are the seller and owe the
tax. "MD" means Moldova.

| Provider | Type | MD as merchant | MD payout | Headline fees | Subscriptions | One-off / credits | AUP points that matter here | Payout path | API / webhooks (TS/Next.js) | Onboarding / freeze notes |
|---|---|---|---|---|---|---|---|---|---|---|
| **Polar** | MoR | **Yes**. MD is in the Europe payout list [doc] | Yes, via Stripe Connect Express [doc]. Probably MDL by wire [inf §2.1] | Starter 5% + 50¢. Pro $20/mo at 3.8% + 40¢. +1.5% on non-US cards. $15 per dispute [doc] | Yes | Yes. "Meter Credits" benefit on one-time products; rollover optional [doc] | **Prohibited:** marketplaces (#4, #7); advertising and **lead generation** (#8); human services (#2); "balances for customers" (#19a). **Restricted:** AI content generation tools [doc] | Manual payout, at most once a day. 0.25% + 25¢ per payout, 0–1.25% cross-border, $2/month active fee, 1% FX for non-EU [doc] | Typed SDK. `@polar-sh/nextjs` `Webhooks()` handler. Standard Webhooks signatures (`webhook-id/-timestamp/-signature`) [doc] | New orgs (from 2026-05-12): **7-day hold** on new transactions. Payouts "Held for review" during account reviews [doc]. Support slowness complaints [3p, low reliability]. Review time not found. |
| **Paddle** | MoR | **Likely**. MD is not on the unsupported-seller list [doc] | Wire or Payoneer [doc-snippet] | 5% + 50¢. **Products under $10: "contact us for bespoke pricing"** [doc] | Yes, mature | Credit packs "as one-time products" per its AI page [doc], **but** AUP #10 bans stored value and store credit [doc] | **Prohibited:** human services not tied to software (#2); marketplaces (#6); advertising (#7); stored value (#10). Content generation of deepfakes or likeness is restricted (#16) [doc] | Monthly, created on the 1st and paid by the 15th. $100 minimum. SWIFT wire $15. Up to 1.5% conversion margin [doc-snippet] | Paddle.js plus a Node SDK; signed webhooks. Details not re-fetched here [inf] | Three-phase verification [doc-snippet]. Multiple rejection anecdotes from new SaaS businesses [3p, one is a competitor blog]. |
| **Dodo Payments** | MoR | **Yes**. MD is #103 of 177 [doc] | Yes. Payouts only to listed countries [doc] | 4% + 40¢. +1.5% international. **+0.5% on subscriptions.** $30 per dispute. $1 per refund [doc] | Yes | Yes. Credit entitlements, up to 3 per product, with `credit.*` webhooks [doc] | **Prohibited:** marketplaces and multi-vendor; "stored value"; manual digital services (custom design, consulting). **Restricted:** AI content generation, marketing tools [doc] | Pricing table says standard payouts are free, but its FAQ says $5 under $1,000. **$25 for a USD SWIFT payout** to a non-US business [doc; the page contradicts itself]. A docs page cited $5 + 2.5% [doc-snippet, now redirects] | Standard Webhooks helper in the SDK [doc] | KYC is checked against the country that issued the ID [doc]. Freeze reports not found. |
| **Creem** | MoR | **Yes**. MD is listed [doc]. The payout-method tick for MD was lost in page capture [unverified] | Bank transfer (SEPA or international), USDC on Polygon. No PayPal [doc] | 3.9% + 40¢ on the total including tax [doc]. **No international-card surcharge** [doc-snippet, pricing page]. $25 chargeback [3p, competitor] | Yes | Yes. Gen-AI products **must** use Customer Credits, and image generators must use the Moderation API from 2026-05-01 [doc] | **Prohibited:** marketplaces [doc-snippet, page 404 when fetched]. Advertising is "restricted" [doc-snippet]. Human services not found | Payouts on the 1st and 15th. €50/$50 minimum. **The greater of $7/€7 or 1%** per bank payout; 2% for USDC [doc] | Not checked | Not found |
| **Stripe Managed Payments** | MoR | **No.** MD is not an eligible location; RO, EE and US are [doc] | — | 3.5% + processing, **on the amount including VAT**. +0.7% Billing on subscriptions. $15 per dispute [doc] | Yes | Yes | Fully automated digital products only. **Not through a platform or marketplace.** No professional services (design) [doc] | Normal Stripe payouts in the entity's country [inf] | Best-in-class [inf] | Stripe may refund within 60 days and applies cooling-off periods [doc]. **Needs an EU or US entity.** |
| **Lemon Squeezy** | MoR | Closed to new sign-ups. **Shuts down 2027-03-31** [doc] | — | — | — | — | — | — | — | **Exclude.** |
| **FastSpring** | MoR | Not stated [doc] | Not stated | Quote-based only. No published rate [doc] | Yes [3p] | Not stated | No public AUP found | Not found | Not checked | Excluded. Opaque pricing for a small seller. |
| **2Checkout (Verifone)** | Probably MoR only on **2Monetize** [inf: its payout doc calls 2Monetize users "resellers"]. 2Sell and 2Subscribe: seller-of-record status unverified | Restricted-country page would not load [unverified] | Wire (USD/EUR/GBP), PayPal, Payoneer card [doc] | 2Sell 3.5% + 35¢. 2Subscribe 4.5% + 45¢. 2Monetize "tailored" [doc, page possibly stale]. **+2% cross-border** on 2Sell/2Subscribe [doc] | Yes | Usage-based pricing exists [doc] | Prohibited Products List exists, but its text was not retrieved [unverified] | Weekly or monthly payouts. $50–100 minimum. **Rolling 90-day deposit** held against chargebacks [doc] | Legacy-style API | Deposit plus approval for any payout change [doc]. Excluded. |
| **Gumroad** | MoR since 2025-01-01 [doc-snippet] | MD bank payouts not confirmed. PayPal is the fallback where bank payouts are unavailable [doc-snippet] | PayPal +2% [doc-snippet] | 10% + 50¢ [doc-snippet] | Memberships | Downloads | — | — | Weak for SaaS [inf] | Excluded. Wrong product shape and highest fee. |
| **Payhip** | **Partial** MoR (EU/UK VAT only) [doc-snippet] | Depends on PayPal or Stripe; Stripe is not available to MD | Through your own PayPal [doc-snippet] | 5% (free plan) + processor fees [doc-snippet] | Memberships | Downloads | — | — | Weak for SaaS | Excluded. Not a full MoR, and depends on PayPal. |
| **Freemius** | MoR | **Yes**. MD is in the payout list; the method is not stated [doc] | At least one method [doc] | Not fetched | Yes | Yes | **Prohibited:** marketplaces; human services incl. design [doc] | Not fetched | Built for WordPress and SaaS licensing [inf] | Viable, but a poor fit for a web app; it adds nothing over Polar [inf]. |
| **Chargebee** | Billing layer, not an MoR. "Reach" MoR is a **private beta** [doc-snippet] | — | — | — | — | — | — | — | — | Excluded. |
| **PayPal Business** | PSP / wallet | Business accounts able to **receive** were reported launched for MD in April 2015 [3p, Monitorul Fiscal]. MD has its own merchant-fee page [doc-snippet] | Withdraw to a MD bank: **96 MDL** per withdrawal; to a card, about 88 MDL [doc-snippet]. **MDL is not a PayPal currency** [3p] | Cross-border receive in MD's group: **4.69% + fixed** from EEA/UK buyers, **5.39% + fixed** from others. Fixed fee €0.35 / $0.30. 3.0% currency conversion [doc-snippet] | Yes (PayPal Subscriptions) | Yes | PayPal AUP not reviewed | See withdrawal fees | Mature REST API and webhooks [inf] | Account holds are a known PayPal risk [3p]. **You are the seller and owe the VAT.** |
| **Payoneer** | Receiving account; checkout eligibility unclear | MD is in a receiving-countries list [3p] | Withdraw to a local bank | Card-receiving fees not published per country; 3.99% + $0.49 applies to the PayPal row [doc-snippet] | Not a billing system | Payment requests only | — | — | No usable checkout API for us [inf] | Useful only as a payout destination for Paddle or 2Checkout. |
| **Wise Business** | Account, not an acquirer | **Unconfirmed.** No business country list is published [3p]. **MD is not on Wise's "hold money" list** [doc] | — | — | — | — | — | — | — | Do not plan around it. |
| **Revolut Business** | Account plus merchant acquiring | **No.** MD is not an eligible incorporation country as of Dec 2026; waitlist only [3p]. Eligibility also depends on the applicant's residence [doc-snippet] | — | — | — | — | — | — | — | Excluded for the SRL. |
| **Paysera** (LT) | PSP / e-money | Card gateway reported as "for clients registered within the EU" [doc-snippet]. The fetched fee page does not state eligibility [doc] | — | EU cards 1.45–1.25% + €0.15. Non-EU cards 2.90–2.50% + €0.15. €30 chargeback. **Reserve: 100% for 3 days, 5% for 3 months** [doc] | Not stated | Yes | Not reviewed | Paysera account | Not checked | Likely EU-entity only. |
| **Mollie** | PSP | **No.** EEA, CH and UK businesses only, with an IBAN or UK account [doc-snippet] | — | — | Yes | Yes | — | — | Good | EU entity only. |
| **Adyen** | PSP (enterprise) | MD not found in any Adyen source [unverified] | — | — | — | — | — | — | — | Enterprise minimums; wrong scale [inf]. |
| **Checkout.com** | PSP (enterprise) | Merchant-country list not found [unverified] | — | — | — | — | — | — | — | Wrong scale [inf]. |
| **Stripe (direct)** | PSP | **No.** MD is not on stripe.com/global. RO is [doc] | — | RO account: 1.5% + RON 1 on EEA standard cards, 2.5% + RON 1 on UK cards, +0.7% Billing, +0.5% Tax Basic [doc] | Yes | Yes | Stripe restricted-business list not reviewed | — | Best-in-class [inf] | EU or US entity only (§5). |
| **maib** (default) | PSP | Yes | MDL/EUR/USD account | 3.0% on foreign cards. PayByLink 2.5% on foreign cards. **450 MDL per chargeback** [report 06, doc] | v1 recurring | Yes | — | MDL account within 3 days | Synchronous recurring with no idempotency key (report 06) | Default for MD. |
| **Victoriabank / MICB** | PSP | Yes | Local | Negotiated per contract. MICB: one stale third-party table only (report 06 §6) | No public recurring API | Yes | — | Local | Thin public docs | Use only as a quote to negotiate with maib. |
| **Paynet** | PSP (local) | Yes | Local | Not public | Not found | Yes | — | Local | No public developer portal (report 06) | Same profile as Victoriabank. |

Sources, by row:

- **Polar.** https://polar.sh/docs/merchant-of-record/supported-countries ·
  https://polar.sh/resources/pricing · https://polar.sh/docs/merchant-of-record/acceptable-use ·
  https://polar.sh/docs/features/finance/payouts · https://polar.sh/docs/features/usage-based-billing/credits ·
  https://polar.sh/docs/integrate/sdk/adapters/nextjs ·
  https://learnwithhasan.com/payment-gateways/polar/ [3p]
- **Paddle.** https://www.paddle.com/pricing · https://paddle.com/support/aup/ ·
  https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported-by-paddle ·
  https://developer.paddle.com/get-started/how-paddle-works/ai-companies ·
  https://www.paddle.com/help/manage/get-paid/when-and-how-do-i-get-paid [doc-snippet] ·
  https://www.paddle.com/help/manage/get-paid/is-there-a-fee-taken-for-payouts [doc-snippet] ·
  https://www.paddle.com/help/start/account-verification/what-is-account-verification [doc-snippet] ·
  https://www.capterra.com/p/173382/Paddle/reviews [3p] ·
  https://dev.to/pavelbuild/paddle-rejected-my-saas-3-times-heres-what-they-check-that-isnt-in-their-docs-5dnn [3p]
- **Dodo.** https://docs.dodopayments.com/miscellaneous/accepted-countries-and-territories ·
  https://dodopayments.com/pricing · https://docs.dodopayments.com/miscellaneous/merchant-acceptance ·
  https://docs.dodopayments.com/features/credit-based-billing ·
  https://docs.dodopayments.com/developer-resources/webhooks/intents/credit
- **Creem.** https://docs.creem.io/merchant-of-record/supported-countries ·
  https://docs.creem.io/merchant-of-record/finance/payouts · https://docs.creem.io/guides/faq ·
  https://creem.io/pricing [doc-snippet] · https://docs.creem.io/faq/prohibited-products [doc-snippet; 404 on fetch] ·
  https://fungies.io/alternatives/creem [3p, competitor]
- **Stripe Managed Payments.** https://docs.stripe.com/payments/managed-payments/eligibility ·
  https://support.stripe.com/questions/managed-payments-pricing
- **Lemon Squeezy.** https://www.lemonsqueezy.com/blog/2026-update
- **FastSpring.** https://fastspring.com/pricing/
- **2Checkout.** https://docs.2checkout.com/get-started/getting-started/payouts.md · https://www.2checkout.com/pricing/
  [doc-snippet, possibly stale] ·
  https://docs.2checkout.com/product-catalog/product-catalog/pricing-and-charge-scenarios/cross-border-payments-fee-charges
  [doc-snippet]
- **Gumroad.** https://gumroad.com/pricing · https://gumroad.com/help/article/13-getting-paid ·
  https://gumroad.com/blog/p/gumroad-is-becoming-a-merchant-of-record-more-updates (all [doc-snippet])
- **Payhip.** https://payhip.com/eu-vat · https://payhip.com/pricing (both [doc-snippet])
- **Freemius.** https://freemius.com/help/documentation/selling-with-freemius/supported-countries/ ·
  https://freemius.com/help/documentation/selling-with-freemius/allowed-prohibited-products.md
- **Chargebee.** https://www.chargebee.com/docs/payments/reach.html [doc-snippet]
- **PayPal.** https://www.paypal.com/md/business/paypal-business-fees [doc-snippet; 403 on fetch] ·
  https://www.paypal.com/md/digital-wallet/paypal-consumer-fees [doc-snippet] ·
  https://monitorul.fisc.md/electronic_services/paypal_a_lansat_optiunea_de_a_primi_bani_pentru_utilizatorii_moldoveni.html
  [3p, dated 2015-04-17] · https://incorpore.md/en/blog/payment-processing-moldova-stripe-paypal/ [3p, updated 2026-12-02]
- **Payoneer.** https://www.payoneer.com/fees/ [doc-snippet; redirect loop on fetch] ·
  https://help.smartcat.com/1674961-payoneer [3p]
- **Wise.** https://wise.com/uk/help/articles/2813542/where-do-i-need-to-live-to-hold-money-with-wise ·
  https://incorpore.md/en/blog/wise-revolut-mercury-for-moldovan-srl/ [3p, commercial interest]
- **Revolut.**
  https://help.revolut.com/business/help/setting-up-an-account/is-my-business-eligible/what-country-of-residence-is-eligible-to-open-a-revolut-business-account/
  [doc-snippet; 403 on fetch] · incorpore.md (above) [3p]
- **Paysera.** https://www.paysera.com/v2/en/fees/payment-gateway-with-payment-cards-fees
- **Mollie.** https://help.mollie.com/hc/en-us/articles/115002116105-Can-I-use-Mollie-s-services-in-my-country
  [doc-snippet; 403 on fetch]
- **Stripe direct.** https://stripe.com/global · https://stripe.com/en-ro/pricing

---

## 2. Notes behind the table

### 2.1 How Polar actually pays a Moldovan SRL [inf, built on [doc]]

- Polar pays out through **Stripe Connect Express**, and lists Moldova [doc].
- Stripe's self-serve **cross-border payouts** work only among US, UK, EEA, Canada and Switzerland. Other countries go
  through **Global Payouts** [doc] https://docs.stripe.com/connect/cross-border-payouts
- Stripe's Global Payouts recipient table lists **Moldova: MDL, Wire**. It needs an email, company name, address (not a
  PO box) and phone number. No EUR or USD row is listed for Moldova [doc]
  https://docs.stripe.com/global-payouts/recipient-requirements
- Polar keeps balances in USD [doc]. **The likely chain is USD balance → MDL wire to the SRL's MDL account**, at a cost of
  0.25% + 25¢, plus a cross-border fee of up to 1.25% [doc, payouts page], plus 1% FX for non-EU countries [doc,
  pricing page].
- The two pages may describe the **same** fee under different names: "currency conversion 0.25% EU / 1% other" and
  "cross-border 0–1.25%". At a $1,000 payout the cost is therefore roughly **$15–25 (1.5–2.5%)** [inf, my arithmetic].
- This is acceptable: the owner's requirement allows MDL. But the books then hold USD sales with MDL receipts, so
  reconciliation needs an explicit FX line (§6). **[open] Ask Polar which currency a Moldovan payout account receives.**

### 2.2 Fee drag on credit packs, by MoR [inf, my arithmetic]

Assumptions are the same as report 02 §1.4:

- The pack price includes VAT at 20%.
- The buyer uses a non-US card.
- The fee applies to the gross amount including tax. This is [doc] for Creem and Stripe Managed Payments, and [inf] for
  the others.
- Payout costs are excluded; see the footnote.

| Pack (gross) | Net of VAT | Polar Starter (6.5% + 50¢) | Polar Pro (5.3% + 40¢, +$20/mo) | Dodo (5.5% + 40¢) | Creem (3.9% + 40¢) | Paddle (5% + 50¢; **<$10 needs a custom quote**) |
|---|---|---|---|---|---|---|
| $5 | $4.17 | $3.34 | $3.50 | $3.49 | **$3.57** | $3.42 (quote) |
| $12 | $10.00 | $8.72 | $8.96 | $8.94 | **$9.13** | $8.90 |
| $25 | $20.83 | $18.71 | $19.11 | $19.06 | **$19.46** | $19.08 |

**Payout cost on top**, assuming one $1,000 payout a month [inf]:

| Provider | Payout cost | As a share |
|---|---|---|
| Polar | about $15–25 | about 1.5–2.5% (§2.1) |
| Creem | $10 | 1% |
| Dodo | $25 SWIFT | 2.5%, if its pricing table is right |
| Paddle | $15 SWIFT, plus up to a 1.5% FX margin | up to 3% |

**Disputes** cost Polar $15, Dodo $30 and Creem $25 [3p]. **Refunds** cost $1 each at Dodo.

**Reading:**

- Creem is cheapest per sale by about 1–2 points.
- Polar, Dodo and Paddle are within about 1 point of each other.
- On packs this small the differences are cents, so **AUP fit and payout reliability decide, not price** [inf].

### 2.3 B2B subscription drag

Example: €99 a month, sold to an EU business with a valid VAT ID, so reverse-charged and no VAT on the price [inf]. The
buyer pays with an EU card.

| Rail | Fee per charge | Notes |
|---|---|---|
| Polar Starter | about €6.89 (5% + 1.5% + ~€0.45) | MoR. Whether Polar collects the VAT ID and applies reverse charge was **not verified** [open] |
| Dodo | about €6.33 (4% + 1.5% + 0.5% subscription + ~€0.37) | — |
| Creem | about €4.23 | — |
| Paddle | about €5.40 | MoR with B2B invoicing [inf] |
| maib v1 in EUR | **€2.97** (3.0%) | You are the seller. EU B2B reverse charge is simple. A 450 MDL chargeback is the risk (report 06) |
| PayPal (MD account, EEA buyer) | about €4.99 (4.69% + €0.35) | Plus 3.0% if converted [doc-snippet] |
| Stripe Billing via a Romanian entity | about €1.70 + 0.7% | EEA standard cards. Business and commercial card rates were not checked |

[inf] For B2B, an MoR's tax value is small in the EU, because of reverse charge. It is real for **US** customers,
because state sales tax on SaaS can apply to B2B too, and for buyers **without** a VAT ID. The MoR's main value to a
Moldovan seller is simply **being able to take foreign cards with recurring billing at all**.

### 2.4 PayPal from Moldova: what is and is not established

- **Receiving:** Moldovan users could open business accounts to receive payments from April 2015 [3p, Monitorul Fiscal,
  2015-04-17]. PayPal publishes a Moldova merchant-fee page with cross-border receiving rates [doc-snippet]. Together
  these make receiving very likely, but **not confirmed on a live PayPal page** (403 to automated fetch).
- **Withdrawing:** the Moldova fee pages list a 96 MDL bank withdrawal and an 88 MDL card withdrawal [doc-snippet].
- **Moldovan currency rule:** a Moldovan article mentions a duty to route foreign receipts to a Moldovan settlement
  account first [3p, unverified]. **Ask the accountant.**
- **Verdict [inf]:** usable as a **secondary** rail for (c) B2B invoices and as a buyer-side option. Not as an MoR. You
  remain seller of record.

### 2.5 Crypto / stablecoin checkout (brief)

- Moldova's **Law on the crypto-asset market** (MiCA-based) was published on 17 September 2026 and **enters into force
  on 17 March 2027** [3p, Logos Press, 2026-09-18]
  https://logos-pres.md/en/news/the-law-on-the-crypto-asset-market-will-come-into-force-on-17-march-2027/
- An earlier report says the law will legalise holding and trading **but ban crypto payments** [3p, finance-minister
  statement] https://cointelegraph.com/news/moldova-legalize-crypto-2026-eu-mica-regulations
- A law-firm summary says the current AML law bars virtual-asset services in Moldova, and that a 2022 National Bank
  instruction told payment providers to stop facilitating payments to crypto exchanges [3p].
- Creem offers payouts in USDC [doc]. Stripe's stablecoin payouts are for US senders only [doc].
- **Verdict [inf]:** do not offer stablecoin checkout and do not take USDC payouts into the Moldovan SRL. The jurisdiction
  risk is high, and the bank may question the source of funds. Revisit only through an EU entity under MiCA.

---

## 3. Acceptable-use check per revenue line

| | (a) prepaid credits | Photoreal renders (AI-assisted) | (b) B2B SaaS | (c) lead fees / featured placement | Human design review |
|---|---|---|---|---|---|
| **Polar** | Native Meter Credits [doc]. Item 19(a), "balances for customers", is **Prohibited** under financial services [doc]. **Get written confirmation** | AI content generation is **Restricted** (closer review) [doc] | OK | **Prohibited**: advertising and lead generation (#8); marketplaces (#4, #7) [doc] | **Prohibited** (#2) [doc] |
| **Paddle** | AI page says credit packs are OK [doc]. AUP #10 bans stored value [doc]. **Conflict** | Deepfake and likeness content is restricted (#16) [doc] | OK | **Prohibited** (#6, #7) [doc] | **Prohibited** unless tied to software (#2) [doc] |
| **Dodo** | Credit entitlements are a first-class feature. "Stored value" is prohibited [doc] | Restricted, needs review [doc] | OK | Marketplaces **prohibited**. Advertising not named; marketing tools restricted [doc] | **Prohibited** ("custom design ... consulting") [doc] |
| **Creem** | **Required** for Gen-AI products [doc] | Moderation API required [doc] | OK | Marketplaces **prohibited**. Advertising "restricted" [doc-snippet] | Not found |
| **Stripe Managed Payments** | Digital products OK [doc] | An AIaaS tax code exists [doc] | OK | Not "through a platform or marketplace" [doc] | Professional services excluded [doc] |

[inf] On the renders: a deterministic path tracer (report 04) is **not** "AI content generation". Describe the product
accurately in every application. If the renders use AI enhancement, say so and expect a review. Misdescribing the
product is the most common route to a frozen MoR balance.

[inf] **Do not disguise lead fees or featured placement as a SaaS add-on on an MoR.** For example, a "Featured" plan
whose only value is ranking in a consumer directory is advertising under Polar #8 and Paddle #7. An AUP finding after
launch freezes the **whole** balance, including the credit-pack revenue.

**The MoR reviews the whole platform, not only the lines it bills.** Keeping lead fees off the MoR is necessary, but it
may not be enough:

- Paddle's verification starts with a **domain review** [doc-snippet]
  https://www.paddle.com/help/start/account-verification/what-is-account-verification
- Creem's account-review checklist treats marketplace pages as unacceptable for a store's website [doc-snippet]
  https://docs.creem.io/merchant-of-record/account-reviews/account-reviews
- Polar's AUP excludes businesses whose primary offering is human services or **the sale of physical goods** [doc].
  Kitchens are physical goods, sold by the manufacturers.

If the domain that sells credit packs also runs a "get quotes from manufacturers" side, a reviewer may classify the
**whole product** as a marketplace or a lead-generation business, whichever rail bills the lead fees [inf]. If that
happens, every MoR is lost at once.

**Disclose the lead and placement side up front, and never hide it.** Also ask explicitly that a configurator for
physical goods counts as software, not as a seller of physical goods. Separating the consumer credit product onto its
own domain or brand may help, but only if the separation is real [inf].

---

## 4. Recommendations (maib remains the default for Moldovan B2B in MDL)

### (a) B2C credit packs, worldwide

- **Primary: Polar.**
  - Moldova is a listed payout country [doc].
  - The native credits feature is the strongest signal that usage credits are acceptable [doc].
  - It has a first-party Next.js webhook adapter [doc]. It is also the rail report 02 chose, so no rework.
  - **Before building:** email Polar the product description and the credit terms (§0). Ask in writing:
    1. Does item 19(a) cover non-cash software-usage credits?
    2. Are AI-assisted renders acceptable?
    3. What payout currency will a Moldovan SRL's payout account receive?
    4. The platform also has a manufacturer lead and featured-placement side, billed separately through maib, never
       through Polar. Does that make the credit-pack and SaaS lines ineligible?
    5. Does a 3D configurator for kitchens (physical goods made by third-party manufacturers) count as software, rather
       than as a physical-goods seller?
  - If Polar says no to 4 or 5, every MoR is likely out (§3). Then (a) has no compliant rail without an entity, and
    Stripe Managed Payments has the same marketplace clause.
  - Move to the **Pro** plan at about 90 sales a month (report 02 §1.4).
- **Fallback: Dodo Payments.**
  - Moldova is explicitly listed for merchants and payouts [doc].
  - Credit entitlements come with their own webhook events [doc].
  - Its AUP draws the entitlement-versus-wallet line explicitly [doc].
  - Costs: $30 disputes, a $1 refund fee and an unclear payout fee [doc]. Open it only if Polar declines or freezes.
- **Alternate fallback: Creem.** It is cheapest per sale, but its Moldova payout method was not confirmed and its fuller
  AUP text was not retrieved.
- **Not Paddle for (a)**, because of the AUP conflict and the under-$10 rule.
- **Optional:** Moldovan consumers in MDL through maib, later (report 06 §7.1).

### (b) B2B subscriptions abroad (EU, UK, Ukraine, Romania, Central Asia, US)

- **Primary: Polar.**
  - It is the same adapter, webhooks and payout account as (a).
  - As MoR it handles US state sales tax and buyers without a VAT ID [inf].
  - [open] Confirm that Polar collects VAT IDs and applies EU reverse charge on business purchases, and whether it issues
    invoices that satisfy EU and UK B2B buyers.
- **Fallback: Paddle.**
  - It suits plain B2B SaaS under its AUP [doc].
  - It has a mature subscription and invoicing product. Payouts go by wire or Payoneer [doc-snippet].
  - Customers are not locked into Polar's continued operation.
  - **Concentration risk [inf]:** with Polar primary for both (a) and (b), one AUP finding on credits also freezes
    foreign B2B revenue. Paddle is the hedge. Consider opening it early, for B2B only, once foreign B2B revenue
    matters.
- **Annual contracts above about €2k:** a SWIFT invoice in EUR or USD from the SRL. Use maib PayByLink in EUR if maib
  confirms that currency [open, report 06]. This is export of services, zero-rated in Moldova if art. 111 places supply
  abroad (report 06 §5.4 [open]).
- **Optional cost lane:** maib v1 recurring in EUR for EU and Romanian customers who accept it. It costs 3.0% against
  about 6.5% plus payout costs [doc/inf]. Do this after the MoR lane works, not before.
- **Ukraine and Central Asia [inf]:**
  - MoR checkouts accept most cards. Paddle's unsupported list is for **sellers**, and sanctions apply to the buyer
    side too: Russia, Belarus, Crimea and the occupied regions [doc].
  - Stripe Managed Payments restricts Russia, Iran and others as **buyer** countries [doc].
  - Expect higher decline rates for Central Asian cards. Bank transfer by invoice is the fallback there.

### (c) Lead fees and featured placement, charged to manufacturers

- **Primary: maib, the default.**
  - Use PayByLink, or bill on the manufacturer's maib or bank invoice, in MDL for Moldovan manufacturers.
  - For foreign manufacturers, use a SWIFT invoice in EUR or USD from the SRL, or PayByLink if maib enables EUR.
  - These are B2B, so EU reverse charge applies and Moldova treats the export as zero-rated [inf / report 06 §5].
- **Fallback: PayPal Business**, as a pay-by-link option for foreign manufacturers who will not wire. It costs
  4.69–5.39% + fixed, plus withdrawal fees [doc-snippet].
- **Never an MoR** for (c). Every MoR checked prohibits lead generation, advertising or marketplaces (§3).
- **With an EU entity:** plain Stripe (not Managed Payments) or Mollie can carry (c) with card-on-file and invoicing. That
  is subject to Stripe's own restricted-business review, which was not checked here.

---

## 5. What changes with an EU or US entity

| Unlocks | Romanian SRL (or another EU entity) | US entity (Stripe Atlas) |
|---|---|---|
| Stripe Payments and Billing | **Yes.** RO is listed [doc]. RO pricing: 1.5% + RON 1 on EEA cards, +0.7% Billing [doc]. **A Moldova-resident director passing Stripe verification is unverified** (report 02 §1.1) | Yes. Atlas is designed for founders from anywhere [doc-snippet]. A Moldova-specific restriction was not found |
| Stripe Managed Payments (MoR at 3.5% + processing) | **Yes.** RO is eligible [doc] | **Yes.** US is eligible [doc] |
| Mollie | **Yes.** RO is listed [doc-snippet] | No |
| Paysera card gateway | Likely, since the gateway is for EU-registered clients [doc-snippet] | No |
| Revolut Business | **Conditional.** The company qualifies, but the **applicant's residence** must be on Revolut's list (EEA, UK, US, UAE, ...) [doc-snippet]. A Moldova resident may fail | Conditional, the same residence test |
| Wise Business | Conditional. Moldova is not on the "hold money" residence list [doc] | Conditional |
| EU VAT | Union OSS. The €10k intra-EU threshold for e-services becomes available to an entity established in one member state (report 06 §5.1) | US sales-tax nexus per state. Non-Union OSS for the EU |
| Overhead | Romanian micro-enterprise tax: 1% under €100k, with at least one employee (report 02 [3p]). A second set of books | US filings (Form 1120/5472). **30% US withholding on dividends to a Moldovan shareholder**, because the 1973 US-USSR treaty gives no reduction [3p, incorpore.md] |

[inf] An entity mainly buys **Stripe Managed Payments and plain Stripe for (c)**. Polar and Dodo already serve the SRL.
Consider it when MoR fees plus payout friction exceed the entity's annual overhead, or when (c) volume needs
card-on-file. Ask Stripe support about the Moldova-resident director **before** incorporating.

---

## 6. Integration note

**One port, several adapters.** This extends the shape in report 06 §7.2.

- `PaymentGateway` port, implemented by `MaibEcommerceV1Gateway` (default), `PolarGateway`, `DodoGateway` (dormant
  fallback) and `ManualInvoiceGateway` (SWIFT or PayByLink, with status set by reconciliation).
- **A routing table, in config:** (revenue line, customer country) → provider. Moving a line between providers is a config
  change, not a code change.
- Each adapter declares capabilities, for example `supportsRecurring`, `isMerchantOfRecord` and `allowedRevenueLines`.
  The domain refuses to route lead fees to an adapter that is a merchant of record.

**The ledger is the source of truth** (report 02 §2.1):

- Credits are granted by **our** append-only ledger.
- Polar Meter Credits and Dodo credit entitlements are optional mirrors. Never treat them as the balance, or switching
  providers strands customer credits.

**Webhook dedupe:**

- `provider_event` is unique on `(provider, dedupe_key)`.
- Polar and Dodo both sign with **Standard Webhooks** [doc], so `dedupe_key = webhook-id`.
- maib v1 has no event id, so use `payId + status + statusCode` (report 06 §7.3).
- Verify the signature on the raw body. Return 2xx for unknown event types (Polar's SDK does this) [doc].

**Grant on payment, not on checkout:**

- Polar's own guidance says `checkout.created` and `order.created` are not proof of payment [doc].
- Grant credits on `order.paid`, idempotently, keyed by provider order id.
- Reverse on `order.refunded` or a dispute, allowing the balance to go negative and then blocking spend.

**Reconciliation:**

1. Every 15 minutes, poll the provider API for intents still pending.
2. Daily, compare the sum of paid orders per provider and currency against the provider balance report.
3. On each payout, import the payout and its fee lines, then match the **MDL** receipt in the bank (Polar §2.1) against
   the **USD** ledger with an explicit FX-difference entry.
4. Alert on any unmatched payout older than 10 business days. That covers Polar's 7-day hold plus Stripe's 4–7 day
   arrival [doc].

---

## 7. Not verified, and what to ask

| # | Item | Ask |
|---|---|---|
| 1 | The currency of Polar payouts to a Moldovan SRL (MDL wire assumed) | Polar support |
| 2 | Polar's view on: non-cash usage credits under item 19(a); AI-assisted renders; whether the separately billed lead and placement side taints the platform; whether a configurator for physical goods counts as software | Polar, in writing |
| 3 | Whether Polar collects VAT IDs, applies reverse charge and issues B2B invoices | Polar docs or support |
| 4 | The conflict between Paddle's AI-companies page (credit packs OK) and AUP #10 (stored value prohibited) | Paddle, in writing |
| 5 | Dodo's payout fee: free, $5, $5 + 2.5%, or $25 SWIFT (its own pages conflict) | Dodo |
| 6 | Creem: the payout method for Moldova, the full AUP text, and the chargeback fee | Creem |
| 7 | PayPal Moldova fees, receiving and withdrawal. Live pages returned 403; snippets only | Check in a browser |
| 8 | 2Checkout: the restricted-country list, the Prohibited Products List, and whether 2Sell/2Subscribe make it the seller | Verifone sales |
| 9 | Wise, Revolut, Payoneer Checkout, Adyen and Checkout.com eligibility for a Moldovan SRL | Try sign-up, or ask sales |
| 10 | The Moldovan currency rule on routing foreign receipts, and VAT on MoR payouts (export of services?) | Moldovan accountant |
| 11 | Stripe verification of a Romanian or US entity with a Moldova-resident director | Stripe support, before incorporating |
| 12 | Onboarding times for all MoRs, and account-freeze statistics | No public source found. Anecdotes only [3p] |
