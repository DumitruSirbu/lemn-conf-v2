# Platform expansion research, 2026-12-11

Five web-research reports commissioned by the owner before planning the platform expansion: multi-tenant white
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

Known disagreement: report 02 prices a Full-HD render at 2 credits, report 04 at 1 credit. Unresolved; owner decision.
