# Research 2: Billing and monetization for the kitchen configurator SaaS

Date: 2026-12-11. Prepared for a Moldova-based owner. Product: Next.js 16 on Vercel, Neon Postgres, its own auth.

**Evidence labels used below**
- **[doc]**: read on the provider's or regulator's own page during this research (URL given).
- **[3p]**: third-party source (blog, aggregator, review site). Indicative only.
- **[inf]**: my inference or design judgement. No source states it.

Prices change often. Re-check every **[doc]** figure on the day you sign up.

---

## 0. Executive recommendation

| Revenue line | Recommended rail now | Why | Scale path |
|---|---|---|---|
| **B2B subscriptions, Moldovan manufacturers (MDL)** | Bank invoice in MDL, plus maib e-commerce card acquiring for card payers | Customers already pay in lei. maib charges 1.9% on its own cards, 2.5% on other Moldovan cards and 3.0% on foreign cards, with no monthly fee [doc] | Unchanged. Local rails stay cheapest for MDL. |
| **B2B subscriptions, worldwide manufacturers** | **Polar** (merchant of record) by card, with Paddle as backup. Annual contracts above about €2k/yr by bank-transfer invoice. | Polar lists Moldova as a payout country [doc]. B2B sales within the EU are mostly reverse-charge, so a merchant of record (MoR) adds little tax value here. It is mainly a card-acceptance rail for a seller that Stripe does not serve. | A Stripe Atlas US entity with Stripe Billing, once volume justifies the overhead. |
| **B2C credit packs, worldwide consumers** | **Polar** as MoR, provided Polar approves the use case in writing | Consumer VAT/GST in more than 80 countries is the hard part, and an MoR absorbs it. Polar has a native "Meter Credits" feature [doc], which is the strongest available evidence that prepaid usage credits are acceptable there. | Stripe Managed Payments (3.5% plus processing [doc]) through an Atlas US entity, or an EU entity in a Stripe-supported country with an EU-resident representative. |
| **Marketplace lead fees, featured placement, ads, human design review** | **Not through any MoR.** Use B2B invoices (bank transfer or maib) or add them to the B2B subscription invoice. | Paddle's acceptable-use policy (AUP) prohibits advertising services, marketplaces, stored value and human services [doc]. Polar's prohibits marketplaces, advertising and human services [doc]. | A Stripe account, after the entity is set up. |

**The decisive finding.** The question is not only whether a Moldovan seller can onboard. It is also whether each product passes the provider's AUP, because the MoRs prohibit several of the planned revenue lines. Design billing around a **provider-neutral internal ledger and adapter**, so that one revenue line can move between providers without touching domain code. Lemon Squeezy shows why this matters: it is closing and will stop processing payments on 2027-03-31 [doc].

---

## 1. Payment provider choice

### 1.1 Is Stripe available to a Moldovan business? No.

- On stripe.com/global, Moldova is **not** listed. Romania is listed. India and Indonesia are marked "Preview". Five African countries are marked "Extended network" (Paystack) [doc]. https://stripe.com/global
- Moldova is also absent from **Stripe Managed Payments** (Stripe's MoR product). Its eligible business locations are CA, US, 31 European countries including RO and EE but not MD, and AU, HK, JP and SG [doc]. https://docs.stripe.com/payments/managed-payments/eligibility
- **An Estonian e-Residency company does not solve this on its own.** Stripe's support page says the individuals associated with the account must reside in a country Stripe supports. For people outside those countries, it points to Stripe Atlas [doc]. https://support.stripe.com/questions/supporting-companies-that-registered-in-estonia-through-e-residency
- **A Romanian SRL with a Moldova-resident director: unverified.** I found no Stripe page that settles whether a representative or owner living outside a supported country passes verification for a Romanian account. Stripe requires the representative to be an owner or executive [doc: https://docs.stripe.com/connect/required-verification-information]. Residency rules vary by country, and the one example I found was Singapore [3p summary]. **Ask Stripe support before incorporating anywhere in order to get Stripe.**

### 1.2 Options compared

| Option | Moldova seller? | Model | Fees | Fit and blockers |
|---|---|---|---|---|
| **Polar** | **Yes.** Moldova is in the Europe payout list, paid out through Stripe Connect Express [doc] https://polar.sh/docs/merchant-of-record/supported-countries | MoR | Starter is free at 5% + 50¢. Pro is $20/mo at 3.8% + 40¢. Growth is $100/mo at 3.6% + 35¢. Scale is $400/mo at 3.4% + 30¢. Non-US cards add 1.5%. Payouts cost Stripe's fees ($2 per active month, plus 0.25% + 25¢ per payout). Disputes cost $15 [doc] https://polar.sh/resources/pricing | Native credits feature with optional rollover [doc] https://polar.sh/docs/features/usage-based-billing/credits. **AUP:** advertising, marketplaces, human services and physical goods are prohibited. AI image generation needs closer review. "Services facilitating ... balances for customers" is restricted [doc] https://polar.sh/docs/merchant-of-record/acceptable-use. Photoreal renders made by a deterministic path tracer are not AI generation. If renders are AI-assisted, expect a review. |
| **Paddle** | **Likely yes.** Moldova is not on the unsupported-seller list [doc] https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported-by-paddle | MoR | 5% + 50¢. Products under $10 may need custom pricing [doc] https://www.paddle.com/pricing | **AUP prohibits** virtual currency or stored value, "including store credit" (#10), marketplaces (#6), advertising services (#7) and human services such as design services (#2) [doc] https://paddle.com/support/aup/. Clause #10 could block credit packs unless they are framed as prepaid software usage, so **get written confirmation**. Fine for plain B2B SaaS subscriptions. MDL is not among its visible payment currencies [doc]. |
| **Lemon Squeezy** | N/A | MoR | — | **Closed to new sign-ups. Stops processing on 2027-03-31.** Merchants are steered to Stripe Managed Payments, and Atlas is suggested for unsupported countries [doc] https://www.lemonsqueezy.com/blog/2026-update. **Exclude.** |
| **Stripe Managed Payments** | No. Needs an entity in an eligible country | MoR | Processing fee plus **3.5%** on the full amount including tax [doc] https://support.stripe.com/questions/managed-payments-pricing | Only Checkout and Payment Links. **No Connect or marketplace use**. Products must be fully automated digital products, not human services [doc]. Stripe may refund within 60 days and applies cooling-off periods [doc]. Good scale-path MoR for credit packs. |
| **Stripe Atlas (US entity)** | Open to non-US founders in "most countries". **Moldova not confirmed** [3p] | Entity formation, then normal Stripe | $500 one-time, then the registered agent at about $100/yr [3p citing Stripe] https://docs.stripe.com/atlas | Unlocks Stripe Billing, Stripe Tax and Managed Payments (US is eligible). Cost: US filings each year and a US bank account [inf, general knowledge]. Takes 10–35 business days without an SSN [3p]. |
| **Estonia e-Residency OÜ** | e-Residency itself is likely possible. Moldova not checked against the restricted list | Entity | €150 for e-residency plus €265 registration, then €200–1,000+/yr for a contact person [3p, citing an e-Residency Q&A] | **Does not unlock Stripe while the owner lives in Moldova** (see 1.1). |
| **Romania SRL** | Yes, as an EU entity | Entity | Micro-enterprise tax is **1% of revenue** from 2026, under a **€100k** ceiling. Needs at least one employee. Above the ceiling, the 16% corporate tax applies. Dividend withholding is reportedly 16% from 2026 [3p, EY/PwC/KPMG summaries] https://www.ey.com/en_ro/technical/tax-alerts/ey-tax-alert-1-january-2026 | Stripe-supported country. Whether a Moldova-resident director passes Stripe checks is **unverified**. Adds a second set of accounts and payroll. |
| **FastSpring** | Unknown | MoR | Quote-based. No public self-serve rate [3p] | Not evaluated further. |
| **2Checkout / Verifone** | Unknown | MoR or PSP | **No data retrieved**. Pricing page returned empty | Not evaluated. |
| **PayPal** | Not verified in this research | Wallet / PSP | — | Do not rely on it until the Moldovan account can be confirmed to *receive* payments [inf]. |
| **maib e-commerce** | **Yes** (local) | PSP / acquirer | 200 MDL connection fee, no monthly fee. 1.9% on maib cards, 2.5% on other Moldovan cards, 3.0% on foreign cards. 1 MDL per authorization. 10 MDL minimum. MIA instant payment about 0.7%. Google Pay and Apple Pay included [doc] https://www.maib.md/en/persoane-juridice/e-commerce/e-commerce | You are the merchant, so **you** owe foreign consumer VAT/GST worldwide. Good for MDL B2B and Moldovan consumers. Bad for worldwide B2C. |
| **Victoriabank, Paynet** | Yes (local) | PSP | Not retrieved | Same profile as maib. Get competing quotes. |

### 1.3 MoR or PSP for digital goods sold to consumers worldwide

- **With a PSP** (maib, or Stripe without Managed Payments), you are the seller of record. Consumer digital services are taxed where the **customer** is.
  - EU VAT OSS needs an EU establishment or the non-Union scheme [inf, general knowledge].
  - The UK, Norway, Switzerland, Australia, many US states and others each need their own registration.
  - Moldova itself charges **20% VAT on electronic services that non-residents sell to Moldovan individuals, with no threshold**. This matters if you later sell from a foreign entity into Moldova [3p] https://trykintsugi.com/sales-tax-guides/europe/moldova and [doc] https://www.mf.gov.md/sites/default/files/VAT%20application%20for%20electronic%20services%20provided%20by%20non-resident%20economic%20agents%20to%20resident%20natural%20persons.pdf
- **With an MoR**, the MoR is the legal seller. It collects and remits VAT/GST, handles disputes and fraud, and pays you net. This costs about 3.5–5 percentage points more than a bare PSP.
  - For **B2C credit packs** that is clearly worth it. A solo founder cannot register in 80+ tax jurisdictions [inf].
  - For **B2B SaaS** it matters much less, because EU B2B sales are reverse-charge [inf, general knowledge]. The MoR's main value there is simply being able to take cards at all as a Moldovan seller.

### 1.4 Fee drag on small packs (why the entry pack should not be too small)

Assumptions [inf]: price shown includes VAT at a 20% rate, non-US card, Polar Starter plan.

| Pack price | VAT inside price | Net of VAT | Polar fee (5% + 50¢ + 1.5%) | **Net to you** | Effective take |
|---|---|---|---|---|---|
| $5 | $0.83 | $4.17 | $0.83 | **$3.34** | 33% |
| $12 | $2.00 | $10.00 | $1.28 | **$8.72** | 27% |
| $25 | $4.17 | $20.83 | $2.13 | **$18.70** | 25% |

Notes:
- Polar's fee is applied to the total including tax, the same as Stripe's Managed Payments fee [inf].
- Moving to the Polar **Pro** plan ($20/mo, 3.8% + 40¢) saves about 1.2% + 10¢ per transaction. At an average basket of about $10, that is roughly $0.22 per sale, so it pays for itself above **about 90 sales a month** [inf, my arithmetic].
- Paddle at 5% + 50¢ gives similar drag, and it flags products under $10 for custom pricing [doc].

### 1.5 Recommendation

1. **Now:** keep MDL invoicing and maib for Moldovan B2B. Open **Polar** for worldwide card payments: B2B subscriptions and B2C credit packs.
   - Before you build, email Polar with a description of the product. Ask in writing whether these are acceptable: (a) prepaid usage credits for renders and kitchen slots, and (b) photoreal rendering. Say whether rendering is path-traced or AI-assisted.
2. **Keep Paddle as the backup for B2B SaaS subscriptions only.** Credit packs there depend on Paddle reading clause #10 in your favour.
3. **Bill everything an MoR prohibits yourself, to businesses only:** marketplace lead fees, featured placement, ads and human design review. Use bank-transfer invoices or maib, or put them on the manufacturer's subscription invoice. These are B2B, so the VAT burden is manageable [inf].
4. **Scale trigger.** At roughly $5–10k a month of B2C revenue, form a Stripe Atlas US entity, after confirming Moldova eligibility, and move B2C to Stripe Managed Payments (3.5% plus processing) and B2B to Stripe Billing.
   - Separately, have a Moldovan accountant check whether this SaaS activity qualifies for **Moldova IT Park** taxation: a 7% single tax on revenue, with a per-employee minimum of MDL 17,400 for 2026, guaranteed until 2035 [3p, PwC] https://taxsummaries.pwc.com/Moldova/Corporate/Tax-credits-and-incentives. If it qualifies, it may beat a Romanian SRL for the operating company. **Not verified for this activity.**

---

## 2. Credit system design

### 2.1 Ledger: append-only entries, plus a cached balance

Do **not** keep only a balance column. Use an append-only ledger as the source of truth, and keep a cached balance updated in the same transaction for fast reads [inf, standard practice].

```
credit_accounts      (id, owner_user_id UNIQUE, cached_balance int NOT NULL, status enum[active, frozen, debt], updated_at)

credit_lots          (id, account_id, source enum[purchase, promo, goodwill, migration],
                      granted int, remaining int CHECK (remaining >= 0),
                      unit_price_minor int, currency, expires_at NULL,
                      provider, provider_order_id, created_at)
                      -- one row per purchased or promo pack; used for FIFO spend, unused-credit refunds, and expiry

credit_ledger_entries(id bigserial, account_id, lot_id NULL,
                      delta int NOT NULL,                        -- +grant / -spend
                      kind enum[purchase_grant, promo_grant, spend, spend_reversal,
                                refund_reversal, chargeback_reversal, expiry, admin_adjust],
                      reason_ref_type, reason_ref_id,            -- e.g. render_job:123, kitchen:456
                      idempotency_key text UNIQUE NOT NULL,
                      created_at)
                      -- INSERT-only. Never UPDATE or DELETE.

daily_free_claims    (user_id, utc_day date, action enum[new_kitchen, draft_render], count int,
                      PRIMARY KEY (user_id, utc_day, action))

payment_events       (provider, provider_event_id, type, payload jsonb, received_at, processed_at NULL,
                      PRIMARY KEY (provider, provider_event_id))
```

- **Invariant:** `cached_balance = SUM(delta)` for the account. It is checked by a nightly job and by a property test.
- **Spending:** inside one transaction, run `SELECT … FOR UPDATE` on the account and on its lots, ordered by `expires_at NULLS LAST, created_at`. Decrement `remaining`, insert the `spend` entries with an idempotency key such as `render_job:<id>`, then update `cached_balance`.
  - The render job is created in the same transaction. If the render fails, insert a `spend_reversal` entry. Never delete the spend.
- **Debt state:** a refund or chargeback can arrive after credits are spent. Stripe Managed Payments may refund within 60 days [doc]. So allow `cached_balance < 0`, set `status = debt`, and block paid actions until the balance is back at or above zero [inf].
- **Single source of truth:** the internal ledger is authoritative. A provider's meter or balance (Polar Meter Credits, for example) is at most a mirror. That keeps you portable across providers, as the Lemon Squeezy shutdown shows [inf].
- **Neon:** use a driver mode that supports interactive transactions, such as the WebSocket `Pool` or a TCP connection. Stateless HTTP single-shot queries cannot hold `FOR UPDATE` locks across statements [inf. Confirm against the Neon serverless driver docs at implementation time].

### 2.2 Idempotent webhooks

1. Verify the signature on the raw body.
2. `INSERT INTO payment_events … ON CONFLICT DO NOTHING`. If nothing was inserted, return 200 immediately, because it is a duplicate.
3. In one DB transaction: create the lot and the `purchase_grant` entry, using `idempotency_key = provider:order_id`. Set `processed_at`.
4. Return 2xx quickly. Do the heavy work (emails, analytics) outside the transaction, through an outbox table.
5. Never trust the redirect back from checkout to grant credits. The success page polls the ledger instead.
6. Map the event types: order paid → grant; refund → `refund_reversal` of the lot's *remaining* credits, with any shortfall becoming debt; dispute opened → freeze the account; dispute lost → `chargeback_reversal` and a flag on the account.
7. Run a nightly reconciliation job that lists provider orders from the last 7 days and compares them with the lots [inf, standard practice].

### 2.3 Expiry and EU consumer law

- **Right of withdrawal for digital content.** CRD Art 16(m) removes the 14-day withdrawal right only once performance has begun, with the consumer's **prior express consent** and **acknowledgement** that the right is lost [doc] https://eur-lex.europa.eu/eli/dir/2011/83/eng.
  - Put an unticked checkbox at checkout, and include the acknowledgement in the confirmation email.
  - Pending case **C-234/25 (Sky Österreich)**: the Advocate General's opinion is that *services* with ongoing performance keep the withdrawal right. This is an opinion, not a judgment [3p summary of curia material].
- **Virtual currency guidance.** The EU consumer-protection authorities (CPC Network) published Key Principles on in-game virtual currencies on 2025-03-21. They are guidance, not law, written for games, but they are the closest analogue to credits [3p, Reed Smith summary; the primary PDF would not parse] https://www.reedsmith.com/articles/qas-on-the-eu-consumer-protection-authorities-joint-guidance-paper/:
  - Always show the real-money price next to the credit price (P1).
  - Do not size packs so that users are forced to buy more than they need (P3).
  - The **withdrawal right cannot be waived when buying the currency itself, but lapses once the currency is used within the 14 days** (P5).
  - Use fair, plain-language terms (P6) and protect minors (P7).
- **Design consequences [inf]:**
  - Allow a **self-serve 14-day refund of a fully unused pack**.
  - Make each credit action a separate, explicit "spend N credits (≈ $X)" confirmation.
  - Pick action costs that divide evenly into the pack sizes.
- **Expiry.** I found **no EU rule that specifically governs expiry of prepaid service credits** in this research. Benchmarks:

| Product | Credit expiry rule |
|---|---|
| Floorplanner | Credits "never expire" while the account exists [doc] https://floorplanner.com/credits |
| RoomSketcher | Refill credits are valid while the subscription is active [doc] https://www.roomsketcher.com/credits/ |
| Bark (B2B) | Cut to 3 months for credits bought from 2025-11-01, with no refunds [3p] |

  - Recommendation [inf]:
    - **Paid credits do not expire** while the account is active. Optionally, expire after 24 months of *account inactivity*, with a 30-day email notice.
    - Free or promo credits can expire, and must be labelled as such.
    - On account deletion, offer a refund of unused *paid* credits bought in the last 12 months. That is cheap goodwill and avoids unfair-terms arguments under the Unfair Terms Directive 93/13. This is not legal advice, so have an EU consumer lawyer review the terms.
  - Keep the ledger rows after GDPR erasure (financial records), pseudonymised [inf].

### 2.4 Daily free allowance

- Do not write a grant to the ledger every day. Treat the free allowance as a **separate non-monetary quota**:
  - Claim it with `INSERT … ON CONFLICT (user_id, utc_day, action) DO UPDATE SET count = count + 1 WHERE count < LIMIT RETURNING count`. If no row is returned, the user falls through to paid credits.
  - Spend order: free quota, then promo lots, then paid lots (FIFO by expiry).
- Use a UTC day, or the user's timezone pinned at signup so it cannot be changed daily [inf].
- Unused free allowance lapses every day. It was not purchased, so the withdrawal and refund rules do not apply [inf].
- **Cheap kitchens can stay free.** Kitchen design runs client-side, so a new kitchen costs only storage. Gate it mainly to limit abuse and nudge upgrades.
- **Never make GPU renders part of the unlimited free tier.** At most, give one welcome render after email verification [inf].

### 2.5 Abuse prevention

All of the following are design judgement [inf], ranked by return on effort:
1. **Verified email before any free allowance.** Block disposable domains with a maintained open-source list, refreshed weekly. Normalise Gmail-style addresses (dots and `+tags`) before checking uniqueness.
2. **Bot protection** on signup (a managed challenge such as Cloudflare Turnstile) and rate limits per IP or /24 and per device cookie.
3. **Grant free renders per verified identity, not per account.** Use a payment-method fingerprint (from the MoR), or optionally phone verification, to unlock the welcome render or any referral bonus.
4. **Make freebies worth little.** If the free tier only creates editable kitchens (no GPU spend), multi-accounting has no economic value.
5. **Velocity rules.** More than N renders an hour, or more than M accounts per device, triggers a soft-block and review.
6. **Lead spam (marketplace).** Require a verified phone number, or an email-confirmation click, before a design is sent to manufacturers. Limit sends to K manufacturers per design and L sends per day.

### 2.6 Refunds and chargebacks

- A refund reverses only the **remaining** credits of that lot. If some were spent, the rest becomes debt, or you absorb it as goodwill below a threshold. Report the debt to the user plainly [inf].
- Chargeback: freeze the account immediately. Polar charges $15 per dispute regardless of outcome [doc]. If the dispute is lost, reverse the credits and block repurchase from that payment fingerprint.
- Keep the dispute rate low. Stripe Managed Payments requires "a low historical dispute rate" to stay eligible [doc]. Generous self-serve refunds are cheaper than disputes [inf].

### 2.7 Regional pricing / purchasing-power parity

- Use **three price tiers by billing country**, not dozens [inf]:
  - **A**: US, CA, Western and Northern EU, UK, AU, CH, Nordics. List price.
  - **B**: Central and Eastern EU, Gulf, East Asia. About −30%.
  - **C**: Moldova, Romania (optional), Ukraine, Balkans, LATAM, India, Africa. About −50%.
- Determine the tier from the MoR's **billing country and card country**, not IP alone. VPN users then pay according to their card's country [inf].
- Show local currency where the MoR supports it. Paddle lists 33 payment currencies, and MDL is not among the visible ones [doc]. For Moldovan consumers, MDL through maib is an option, but then you are the seller of record for those sales. That is fine domestically [inf].
- Pack sizes stay the same everywhere. Only the price changes, which keeps the credit-to-action table global and simple.

---

## 3. Consumer benchmarks and the proposed credit price list

### 3.1 What comparable tools charge

| Product | Model | Price points | Render pricing | Source |
|---|---|---|---|---|
| **Floorplanner** | Credits, with or without subscription | 5 cr $8.15; 10 cr $16.30; 30 cr $48.90; 100 cr $163 ($1.63/cr) | 3D export, one-off per project: **SD 2 cr; HD 5 cr (about $8); 4K 10 cr; 8K 20 cr**. Credits never expire. | [doc] https://floorplanner.com/credits |
| **RoomSketcher** | Subscription plus credit packs | Packs: 10 cr $35 … 1,000 cr $2,000 ($3.50 → $2.00/cr). Team $35/mo with 5 users and 20 credits | **3D Photo 1 cr ($2–3.50)**; 360 View 5 cr; AI render 0.1 cr | [doc] https://www.roomsketcher.com/credits/ |
| **Planner 5D** | Subscription | Premium about $4.99/mo billed annually ($59.99/yr), $19.99 month-to-month. Professional about $33/mo | Render allowance not published in sources found | [3p] https://planner5d.com/pricing |
| **HomeByMe** | Freemium plus packs or plans | Conflicting figures ($29 / $65 per month in one review). Packs of Full HD/4K video seconds and 360° images | Unit price not published | [3p] |
| **Coohom** | Subscription, AI credits added in Dec 2026 | Pro is about $24–29/mo, according to sources that conflict | Pro reportedly includes 10 8K renders and 4 1080p videos a month | [3p] https://pricingsaas.com/companies/coohom |
| **RoomGPT** | Credit packs | About $9 for 30 credits; $19 for 100; $29 for 200 | 1 credit per standard design (**about $0.15–0.30 each**) | [3p] |
| **Interior AI** | Subscription | About $32.50–99 a month depending on source and billing term | — | [3p] |
| **ReimagineHome** | Subscription credits, no rollover | $14/mo for 30 credits, up to $99/mo | 5 free designs to start | [3p] |
| **Collov AI** | Subscription | From about $19/mo | — | [3p] |
| **IKEA planners** | Free | — | Free. Funded by product sales | general knowledge |

**Takeaways [inf]:**
- Classic 3D planners charge **about $2–8 per high-quality still** (RoomSketcher, Floorplanner).
- AI room-redesign tools charge **about $0.15–0.50 per image**, because their compute is cheap.
- The positioning here is "democratic photoreal of *your* actual kitchen". **About $0.70–1.00 per Full HD render** undercuts the 3D planners by 2–8× while staying well above compute cost.

### 3.2 Compute-cost assumptions

- Path-traced Full HD kitchen still (Blender Cycles class) on an RTX 4090. Assume **1–3 minutes** per frame with a denoiser [inf]. RunPod 4090 costs $0.34–0.89/hr per pod, or about $0.76–1.12/hr serverless (my arithmetic from per-second rates) [doc/3p] https://www.runpod.io/pricing. That gives **about $0.01–0.06 per render**, plus cold-start overhead.
- An AI-assisted enhancement pass (FLUX-schnell class) costs about **$0.003 per image** on Replicate [3p].
- The brief's envelope of **$0.02–0.30 per render** is comfortable. Price against the **$0.30 worst case**, plus storage and egress of about $0.01 [inf].

### 3.3 Proposed packs (tier-A prices, VAT-inclusive)

| Pack | Price | Credits | $/credit | Net per credit after VAT and Polar fee (§1.4) |
|---|---|---|---|---|
| **Starter** | **$5** | 10 | $0.50 | $0.33 |
| **Standard** ("most popular") | **$12** | 30 | $0.40 | $0.29 |
| **Pro** | **$25** | 75 | $0.33 | $0.25 |

| Action | Credits | Approx. user price | Compute (worst case) | Rationale |
|---|---|---|---|---|
| Draft / real-time screenshot | **0** | free | client-side | Keeps the product useful for free |
| Extra new kitchen beyond 1 a day | **1** | $0.33–0.50 | about $0 | Value-priced. Low, so that it does not feel punitive |
| **Full HD photoreal render** | **2** | $0.67–1.00 | ≤ $0.30 | At least 1.7× worst-case compute after fees, and 5–20× at typical cost |
| 4K render | **4** | $1.33–2.00 | ≤ $0.60 | Floorplanner charges 10 cr (about $16) for 4K |
| 360° panorama | **6** | $2–3 | ≤ $0.90 (six faces) | RoomSketcher charges 5 cr (about $10–17) |
| Video walkthrough (about 10 s, 1080p) | **20** | $6.60–10 | about $2–5 at 240 frames [inf] | Only the Pro pack covers it comfortably |
| PDF build pack (cut list and plan) | **3** | $1–1.50 | about $0 | Pure margin. See §6 |

- Every action costs an even number of credits, apart from the 1-credit kitchen and the 3-credit PDF. So the packs (10, 30, 75) leave little stranded balance, which addresses CPC principle 3 [inf].
- Show "2 credits (≈ $0.80)" at every spend, which addresses CPC principle 1 [3p].
- The **$5 entry pack loses about a third to VAT and fees**. Keep it as the "democratic" entry and anchor, but make $12 the default highlighted pack [inf].

---

## 4. B2B subscription benchmarks and proposed tiers

### 4.1 Benchmarks

| Vendor | Public pricing? | Data |
|---|---|---|
| **Roomle / Rubens** | Partly, conflicting | Third-party figures: entry "Level 1" about €100/mo; Basic Configurator about €850/mo; Full Logic from €1,450/mo; Enterprise custom. The official plan page says yearly billing, 180k views/yr and one domain [3p] https://www.roomle.com/pricing-2024 |
| **Threekit** | No. Quote only | Survey then quote [doc] https://www.threekit.com/pricing. Enterprise-scale [inf] |
| **Cylindo** | No. Quote only | [doc] https://cylindo.com/receive-pricing/ |
| **Planner 5D Professional / Enterprise** | Partly | About $33/mo Professional; Enterprise custom [3p] |
| **Coohom (business)** | Partly | Pro about $24–29/mo; Elite about $69/seat/mo [3p] |
| **Houzz Pro** (closest "software plus leads" analogue) | Partly | Design $99, Pro $199, Teams from $399 a month. +$50 per extra user. Ads add-on from about $499/mo. 12-month contracts [3p] |
| **Configura/CET, 3D Cloud, KitchenDraw, Eastern-European kitchen configurators** | — | **Not retrieved in this research.** Gap |

**Takeaway [inf]:**
- Enterprise 3D configurators (Threekit, Cylindo, Roomle's upper tiers) are **€850–1,500+ a month**, priced for large brands.
- Seat-based design tools are **$25–70 per seat a month**.
- The gap is a **self-serve, white-label kitchen configurator for small and mid-size manufacturers at about €50–400 a month**. That is the positioning to take.

### 4.2 Proposed tiers (EUR list price; Moldovan MDL price about 50–60% of EUR, in line with §2.7)

| | **Starter** | **Pro** | **Business** |
|---|---|---|---|
| Price (monthly / annual) | €49 / €490 | €149 / €1,490 | €399 / €3,990 |
| Domain | `brand.platform.tld` subdomain | **Custom domain** with managed TLS | Custom domain plus several domains or brands |
| Platform branding | "Powered by" badge | **Removable** | Removed. White-label emails |
| Staff seats | 2 | 6 | 20 (+€15 per extra seat) |
| Own price book | 1 catalogue | 3 catalogues and price lists | Unlimited, plus showroom-specific pricing |
| Leads from **own** configurator | Unlimited | Unlimited | Unlimited |
| Leads from the **consumer marketplace** | Listed only. Pay per lead | 10 included per month, then pay per lead | 30 included per month, priority matching |
| Service area | 1 region | 3 regions | Unlimited regions |
| Featured placement in the marketplace | — | Can buy | 1 featured slot included in the home region |
| Renders for staff / client presentations | 20 Full HD a month | 100 | 400 |
| Integrations | CSV export | Webhooks, email to CRM | API, CRM integrations, SSO (later) |
| Support | Email | Priority email | Onboarding call, SLA |

Every row is [inf] design.
- The **differentiators** are custom domain, branding removal, seats, marketplace leads and featured placement, as the brief asked.
- Render quotas protect GPU cost.
- Annual billing gives about 2 months free.

---

## 5. Lead marketplace and ads

### 5.1 How home-improvement lead marketplaces charge

| Platform | Model | Price | Source |
|---|---|---|---|
| **Angi / HomeAdvisor** | Pay per (shared) lead plus annual membership | About $15–100+ per lead; remodelling $50–100+; about $300–350/yr membership | [3p] |
| **Bark** | Pros buy **credits**. Each lead costs N credits, varying by service and job size | About $2.35 per credit [doc] https://help.bark.com/hc/en-us/articles/13346288068892. Credits bought from 2025-11-01 reportedly expire after 3 months [3p] | |
| **Houzz Pro** | Software subscription. Lead visibility rises with tier. Ads add-on | $99–399+/mo; ads from about $499/mo | [3p] |
| **Checkatrade (UK)** | Membership plus lead fees plus sponsored listings | From about £30–59 a month plus VAT; leads about £5–40; sponsored from about £100/mo | [3p] |
| **MyHammer (DE)** | Subscription plus a fee per contact | About €25–49+/mo plus €1–39 per contact | [3p] |

### 5.2 Recommendation for the marketplace [inf]

- **Lead value is high.** A kitchen is a €3k–15k+ order, so a manufacturer can rationally pay **€10–40 per qualified kitchen lead** in Eastern Europe and €30–80 in Western Europe [inf, scaled from the Angi remodelling and Checkatrade large-job ranges].
- **Model:** subscription with included leads (§4.2), then **lead credits** sold to manufacturers in packs. A lead costs 1–4 lead credits depending on the kitchen's size and completeness, as in Bark.
  - These are **B2B credits on a separate ledger account type**, invoiced outside the MoR.
- **Share each lead with at most 3 manufacturers.** The consumer picks them. Show each manufacturer how many others received the lead. **Refund lead credits automatically** for an invalid contact (bounced email, wrong number) within 7 days.
- **Featured placement:** a fixed monthly fee per region slot (for example €29–99), limited to 1–3 slots per region, and **clearly labelled "Sponsored"**. The EU Digital Services Act requires online platforms to label ads and say on whose behalf they are shown (Art 26), and the Unfair Commercial Practices Directive prohibits hidden paid ranking [inf, general legal knowledge. Verify with counsel].

### 5.3 GDPR: sending a consumer's design and contact to a manufacturer [inf, general GDPR knowledge, not legal advice]

- **Lawful basis:** the user's own request to send the design ("send to these manufacturers") supports **Art 6(1)(b), taking steps at the data subject's request before a contract**. To be safe, also take explicit, specific consent at the moment of sending:
  - **Name each recipient manufacturer.**
  - Use an unticked checkbox.
  - Write consent text that says *what* is shared (design, name, phone or email, city, price-relevant dimensions) and *why*.
- **Roles:** the platform is controller of the marketplace data. Each manufacturer becomes an **independent controller** once it receives the lead. Put a data-sharing clause in the manufacturer terms covering purpose limitation, no resale, deletion after N months when no contract follows, and a security baseline.
- **Transparency:** Art 13 notice at the point of sending. Confirmation email listing the recipients. One-click "withdraw my request" that notifies the recipients.
- **Logging:** keep a consent receipt with timestamp, text version, recipient IDs and design version hash.
- **Minimisation:** manufacturers see the design and city first. Contact details are released when the lead is accepted, so a lead credit is spent only on acceptance [inf, a good pattern].
- **Moldova:** also check the current Moldovan personal-data law and any cross-border transfer rules for EU-to-MD flows. **Not researched here.**

### 5.4 Geo-matching [inf]

- Each manufacturer defines **service areas** as a set of (country, region or postal-code prefixes) or a point plus radius in km. They may also define delivery or installation countries.
- The consumer gives a postal code or city at send time. Geocode it once, server-side, and store only city-level precision.
- Matching: area contains the point, filtered by active subscription and capacity (lead cap not exhausted). Rank by featured status (labelled) first, then distance, rating and response time.
- PostGIS is the natural tool for radius and polygon queries. Neon supports Postgres extensions, but **confirm PostGIS availability** on the plan [inf]. Postal-prefix tables are enough to start.

### 5.5 Ads

- **Google AdSense / Ad Manager in the EEA, UK and Switzerland** requires a **Google-certified CMP integrated with IAB TCF** for personalised ads (EEA and UK since 2024-01-16; CH since 2024-07-31). Otherwise traffic gets only non-personalised or limited ads [doc] https://support.google.com/adsense/answer/13554116.
- **RPM:** a low-quality blog benchmark gives home-improvement content sites a page RPM of about $4–18 [3p, methodology undisclosed]. A design *tool* produces few ad-eligible pageviews per session.
  - Illustration [inf]: 10k monthly users × 5 ad pageviews × $3 RPM ≈ **$150 a month**.
- **Costs:** a cookie wall or CMP on first visit, slower load of the 3D page, distraction in the editor, and the reputational risk of showing a competitor's ads to a manufacturer's prospect.
- **Recommendation [inf]:**
  - **No programmatic ads in the editor, and none on white-label org sites, ever.**
  - Monetise attention through **direct-sold, first-party "Sponsored manufacturer" cards**: the featured placement in §5.2, shown on the "send to manufacturers" step and in the gallery.
  - These need no third-party ad tech and no TCF CMP, because no third-party ad cookies are set [inf. Verify with the cookie audit].
  - Revisit AdSense only for a content or blog section, if one exists.

---

## 6. Ten monetization ideas for end users, ranked

Fit (1–5) means how well it matches "democratic, no prices, design-your-kitchen". Effort (1–5) means build cost. All are [inf].

| # | Idea | Fit | Effort | Monetisation | Notes |
|---|---|---|---|---|---|
| 1 | **PDF "build pack"**: dimensioned plan, elevations, cut list, hardware and appliance list | 5 | 2 | 3 credits per design version | Reuses the domain model. Very valuable to self-builders and for comparing quotes |
| 2 | **Extra saved project slots / version history** | 5 | 1 | 1 credit per kitchen beyond the free limit, or a "Plus" pass | Already in the plan |
| 3 | **360° panorama and 4K renders** | 4 | 2 | 4–6 credits | Same render pipeline, different camera |
| 4 | **Affiliate links for appliances, sinks, taps and handles** | 4 | 2 | Affiliate commission, typically a few % [inf] | Must not look like product prices. Label "Affiliate". Varies by geography. Fits "no prices" if shown as links only |
| 5 | **Measurement check / feasibility review** (automatic): flags clearances, appliance openings, worktop joints | 4 | 3 | 2 credits, or a free teaser | Builds trust and improves lead quality for manufacturers |
| 6 | **Printable installation plan** (wall-by-wall heights, outlet and plumbing positions) | 4 | 3 | Bundled with #1 or 3 credits | Higher value for DIY users |
| 7 | **Human designer review** (30-min async review of the design by a partner designer) | 3 | 3 | $15–30, **billed outside the MoR** (human service) or via partner manufacturers | Paddle and Polar both prohibit human services [doc]. Needs operations |
| 8 | **Video walkthrough render** | 3 | 3 | 20 credits | Highest compute. Queue with a progress bar |
| 9 | **AR view on phone** (USDZ/GLB export, place the kitchen in a room) | 3 | 3 | 2 credits per export, or free as marketing | Good for sharing and virality |
| 10 | **AI style suggestions / restyle** (material and colour palettes over the existing layout) | 3 | 3 | 1 credit per suggestion set | Cheap compute (about $0.003 per image [3p]). May trigger MoR "AI generation" review |
| — | Multi-room (pantry, laundry) | 3 | 4 | Higher kitchen-slot cost | Product scope expansion. Defer |
| — | Premium materials and brand libraries | 2 | 4 | Better sold to **manufacturers** (B2B) than consumers | Brand libraries are a B2B sponsorship play |

**Order to build [inf]:** #2 and #1, then #3, then #5 and #6 (they raise marketplace lead quality), then #4. Treat #7–#10 as experiments.

---

## 7. Open questions to settle before building

1. Written confirmation from **Polar**, and Paddle as backup, that prepaid render and kitchen credits are acceptable, plus how they treat AI-assisted renders.
2. **Stripe Atlas eligibility for a Moldovan founder**. Stripe's own page was not retrieved.
3. Whether a **Romanian SRL with a Moldova-resident director** can open a Stripe account. Ask Stripe support.
4. Whether **Moldova IT Park** status applies to this SaaS activity, and how it interacts with foreign MoR payouts. Ask a local accountant.
5. An EU consumer-law review of the credit terms: expiry, refunds of unused credits, withdrawal flow.
6. Pricing of Eastern-European kitchen configurators sold to manufacturers (CET, KitchenDraw, local players). **Not retrieved.**
7. 2Checkout/Verifone and FastSpring quotes, only if Polar declines.

## Sources (primary first)

- Stripe global availability: https://stripe.com/global
- Stripe Managed Payments eligibility: https://docs.stripe.com/payments/managed-payments/eligibility · overview: https://docs.stripe.com/payments/managed-payments · pricing: https://support.stripe.com/questions/managed-payments-pricing
- Stripe and Estonian e-residency: https://support.stripe.com/questions/supporting-companies-that-registered-in-estonia-through-e-residency
- Lemon Squeezy 2026 update: https://www.lemonsqueezy.com/blog/2026-update
- Polar countries: https://polar.sh/docs/merchant-of-record/supported-countries · pricing: https://polar.sh/resources/pricing · AUP: https://polar.sh/docs/merchant-of-record/acceptable-use · credits: https://polar.sh/docs/features/usage-based-billing/credits
- Paddle pricing: https://www.paddle.com/pricing · AUP: https://paddle.com/support/aup/ · seller countries: https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported-by-paddle · currencies: https://developer.paddle.com/concepts/sell/supported-currencies
- maib e-commerce: https://www.maib.md/en/persoane-juridice/e-commerce/e-commerce
- Moldova VAT on non-resident e-services: https://www.mf.gov.md/sites/default/files/VAT%20application%20for%20electronic%20services%20provided%20by%20non-resident%20economic%20agents%20to%20resident%20natural%20persons.pdf
- Moldova IT Park: https://taxsummaries.pwc.com/Moldova/Corporate/Tax-credits-and-incentives
- Romania micro-enterprise 2026: https://www.ey.com/en_ro/technical/tax-alerts/ey-tax-alert-1-january-2026
- Consumer Rights Directive: https://eur-lex.europa.eu/eli/dir/2011/83/eng
- CPC virtual-currency principles (summary): https://www.reedsmith.com/articles/qas-on-the-eu-consumer-protection-authorities-joint-guidance-paper/
- Google CMP requirement: https://support.google.com/adsense/answer/13554116
- Floorplanner credits: https://floorplanner.com/credits · RoomSketcher credits: https://www.roomsketcher.com/credits/ · Bark credits: https://help.bark.com/hc/en-us/articles/13346288068892
- RunPod pricing: https://www.runpod.io/pricing
- Third-party pricing (indicative): Planner 5D https://planner5d.com/pricing · Coohom https://pricingsaas.com/companies/coohom · Roomle https://www.roomle.com/pricing-2024 · Threekit https://www.threekit.com/pricing · Houzz Pro, Angi, Checkatrade, MyHammer, RoomGPT, Interior AI, ReimagineHome via search-result summaries (see the inline [3p] labels).
