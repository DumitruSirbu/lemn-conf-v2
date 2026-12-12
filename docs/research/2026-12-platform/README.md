# Platform expansion research, 2026-12-11

Web-research reports (01–07) and one review commissioned by the owner before planning the platform expansion: multi-tenant white
label for furniture manufacturers, a consumer platform paid in credits, a marketing site, and photoreal renders.
Each report labels its claims (fetched / snippet / primary / secondary / repo / estimate / inference). **They are
research, not decisions**: a decision exists only once a dated record in `docs/decisions/` adopts it. Vendor prices
and availability move; re-check them before acting.

| File | Question |
| --- | --- |
| [`01-multitenancy-and-custom-domains.md`](01-multitenancy-and-custom-domains.md) | Subdomains and custom domains on Vercel, Next 16 `proxy.ts`, Postgres RLS on Neon, migrating to `organization_id`, tenant lifecycle. **Its migration sketch backfills to org 1; the owner later ruled Lemnaria is its own org, so that default is wrong for this repo.** Its Neon HTTP-driver `set_config` claim is unverified. |
| [`02-billing-credits-and-monetization.md`](02-billing-credits-and-monetization.md) | Payment providers for a Moldova-based owner, credit ledger, EU consumer law, consumer and B2B price points, lead marketplace, ads, end-user upsells. |
| [`03-gdpr-and-security.md`](03-gdpr-and-security.md) | Personal-data inventory, controller/processor roles, Moldova Law 195/2024, EU entity, artefacts, data residency, a prioritised security checklist. |
| [`04-photoreal-rendering.md`](04-photoreal-rendering.md) | In-browser path tracing vs Blender Cycles on serverless GPU vs AI enhancement; camera planning; job and credit architecture. |
| [`05-domain-names.md`](05-domain-names.md) | Short brandable names checked by registry RDAP on 2026-12-11; trademark notes are web searches only. Raw lookup files referenced in its appendix were not kept. |
| [`06-maib-payments.md`](06-maib-payments.md) | maib e-commerce v1/v2 APIs, saved-card recurring, MDL/EUR/USD, fees (17.03.2026 tariff), onboarding, webhooks, VAT of selling abroad without a merchant of record. Corrects 02's "10 MDL minimum" and "1 MDL per authorization" (unverified). maib API calls only work from registered server IPs. Added after the owner asked about maib (2026-12-11). |
| [`07-eu-hosting-alternatives.md`](07-eu-hosting-alternatives.md) | EU alternatives to Vercel: custom-domain TLS at scale as the deciding factor; Hetzner + Dokploy + Caddy on-demand TLS, Cloudflare for SaaS, Clever Cloud; whether staying on Vercel fra1 is lawful. Many prices are from search snippets; re-check. Added after the owner asked (2026-12-11). |
| [`08-international-payments.md`](08-international-payments.md) | International payments beside maib (the owner's default, 2026-12-11): Polar for consumer credit packs and B2B abroad (fallbacks Dodo Payments, Paddle), no merchant of record for lead fees or placement (maib PayByLink / SWIFT, PayPal fallback); what an EU entity unlocks; questions to put to Polar in writing. Several provider pages blocked automated fetching; those claims are search snippets. |
| [`review-2026-12-11-adr-0197-0198-m18.md`](review-2026-12-11-adr-0197-0198-m18.md) | Independent Fable review of ADRs 0197, 0198, M18 and the roadmap at `50753805`: four blocking findings (RLS as the only layer; expand/contract keys; shared preview DB; Neon branch limit). |

Known disagreements: report 08 corrects 02 — Polar's acceptable-use item 19(a) "balances for customers" is under Prohibited, not Restricted (confirm credits in writing with Polar). Also: report 02 prices a Full-HD render at 2 credits, report 04 at 1 credit. Unresolved; owner decision.
