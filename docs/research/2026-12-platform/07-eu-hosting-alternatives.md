# EU hosting alternatives to Vercel for the multi-tenant configurator

Date: 2026-12-11. This is web research, not a decision. A decision exists only once a dated record in
`docs/decisions/` adopts it. Vendor prices change often, and Hetzner changed its prices twice in 2026, so
re-check every figure before you act on it.

**Evidence labels.** Every load-bearing claim carries one of these:

| Label | Meaning |
| --- | --- |
| **[fetched]** | I opened the provider's own page. |
| **[snippet]** | A search result quoted the provider's own page, but I did not open it. |
| **[secondary]** | A third party said it. |
| **[inference]** | My reasoning from the above. |
| **[estimate]** | Arithmetic on labelled inputs. |
| **[unverified]** | No price or fact found. Do not budget on it. |

Several provider pricing pages returned 403 or showed no numbers to this client: Scaleway pricing, the
Clever Cloud calculator and Upsun. Their gaps are marked **[unverified]** rather than filled in.

---

## 0. The answer in brief

1. **The constraint that decides everything is customer custom domains with on-demand TLS at scale**, not where
   Next.js runs. Most EU PaaS fail at it:
   - Clever Cloud issues Let's Encrypt certificates only during a 3-day window after a domain is added, and never
     issues wildcards automatically.
   - Bunny allows 10 hostnames per pull zone by default.
   - Render includes 15 domains on Pro.
   - Koyeb includes 100 domains on Pro and does not clearly support wildcards.

   So the design should be **three layers chosen separately**:
   - a TLS/edge layer that owns every hostname;
   - a compute layer that only has to serve one origin hostname;
   - a cron/jobs layer.
2. **Cloudflare Workers is blocked on the OpenNext adapter and unproven on vinext.** Next 16 `proxy.ts` is
   Node-runtime only, and the OpenNext adapter says Node middleware is "not yet supported". Cloudflare now recommends
   vinext, a Vite reimplementation of Next, which claims proxy support [snippet, unverified]. Its fidelity to Next
   16.4 (RSC, ISR, `next/image`) is a separate, unverified risk. §2.10 has the detail. Cloudflare as a *proxy in
   front of an origin* (Cloudflare for SaaS) is unaffected.
3. **Ranked recommendation (§5):**
   1. **Hetzner VMs + Dokploy, with Caddy on-demand TLS as the edge.** All EU-owned and cheapest. Expect about
      **€15–26/mo at launch** and **€88–144/mo at growth**, plus the database and email. **Its trade-off:** no L7
      WAF or bot protection out of the box. Hetzner's network DDoS mitigation exists but its scope is
      **[unverified]**, and Bunny Shield is the EU add-on (price **[unverified]**).
   2. **The same origin with Cloudflare for SaaS as the edge instead of Caddy.** Best DDoS protection and WAF,
      least TLS work. The edge is US-owned. Expect about **€115–175/mo** at growth.
   3. **Clever Cloud (managed EU PaaS) for compute, with a small Caddy edge pair.** The fewest servers to patch
      for the app itself. The compute price is **[unverified]**.
4. **Staying on Vercel with fra1 pinning is lawful today and is the lowest-effort option.** It does *not* remove
   US CLOUD Act exposure. §7 has the verdict.
5. **Moving compute alone does not reach "EU-owned".** Neon is a Databricks company, US-owned, as report 03 records
   from Neon's DPA [snippet]. The same is true of Resend for email. A real sovereignty move also needs an EU
   Postgres and an EU email provider (§6).

---

## 1. Requirements as evaluated

| Need | Why it matters here |
| --- | --- |
| Next 16.4 App Router: RSC streaming, route handlers, ISR, `next/image` | Core app. |
| `proxy.ts` resolving the tenant from `Host` | Every request. Next 16 `proxy.ts` "defaults to using the Node.js runtime. The runtime config option is not available in Proxy files" [snippet] https://nextjs.org/docs/pages/api-reference/file-conventions/proxy |
| `*.platform-domain` wildcard and customer custom domains, on-demand TLS, add-domain API, hundreds to thousands of domains | White-label roadmap (report 01). |
| 5 cron jobs: nightly backups/exports, rate-limit pruning | Exists today on Vercel. |
| Preview deploys per branch, git-push deploys | The agent workflow depends on them. |
| EU region, EU ownership preferred, DDoS/WAF, low ops, low cost | Owner constraints. |

**Self-hosted Next 16 behaviour on more than one instance.** This applies to *every* non-Vercel option:

- **The cache is per instance.** By default the ISR/data cache lives in each instance's memory and "revalidation
  events don't propagate across instances". To share it, set a `cacheHandler` and `cacheMaxMemorySize: 0`.
  `images.customCacheHandler: true` puts the image cache in the same handler (16.2+). [snippet]
  https://nextjs.org/docs/app/guides/self-hosting
- **Server Actions break across instances without a shared key.** Every instance needs the same Server Actions
  encryption key, or you get "Failed to find Server Action" errors. [snippet] same URL.
- **Image optimisation works under `next start`.** `sharp` is recommended. [snippet] same URL.
- **Consequence [inference]:** with one instance, nothing extra is needed. With two or more, which you need for
  zero-downtime rolling deploys and for HA, add a small Redis/Valkey and a cache handler. Upstash documents one:
  https://upstash.com/docs/redis/tutorials/nextjs_self_hosted_caching.md. `@neshca/cache-handler` is the community
  library.

---

## 2. Compute options (PaaS)

**Ownership key:** **EU** = EU-headquartered parent. **UK** = UK company, which has a GDPR adequacy decision but
is not EU. **US** = US parent, so the CLOUD Act applies regardless of region.

| # | Provider | Owner | Next 16 incl. `proxy.ts` | Custom domains and TLS at scale | Cron | Previews | Git push | Small-scale price | Lock-in |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2.1 | **Scaleway Serverless Containers** | EU (FR, Iliad) | Yes: any container on `$PORT`, with a Next.js tutorial [snippet] | Let's Encrypt certs, custom domains supported, no own certs [snippet]. Per-container domain limit and add-domain API at scale **[unverified]** (FAQ returned 403). Edge Services only fronts Object Storage and Load Balancers [snippet] | Container cron triggers **[unverified]** | No native previews; build with CI **[inference]** | Via CI (registry push) | €0.10/100k GB-s, €1.00/100k vCPU-s, free tier 400k GB-s + 200k vCPU-s per month [snippet] https://www.scaleway.com/en/pricing/serverless/ | Low (plain container) |
| 2.2 | **Clever Cloud** | EU (FR) | Yes: "SSR mode (Node.js server)" [snippet] | Automatic Let's Encrypt, but attempts run **only in the first 3 days** after a domain is added, and **no wildcard** certs automatically [snippet] https://www.clever.cloud/developers/doc/administrate/ssl/ | Yes: `clevercloud/cron.json`, but **not in the Docker runtime** [snippet] https://www.clever.cloud/developers/doc/administrate/cron | Yes: official `clever-cloud-review-app` GitHub Action creates an app per PR and deletes it on close [snippet] | Yes | Billed per second, with no per-instance price on the page [fetched] https://www.clever.cloud/pricing. XS from about €4–5.60/mo [secondary] **[unverified]** | Low–medium |
| 2.3 | **Upsun (ex-Platform.sh)** | EU (FR) | Yes (Node container) **[inference]** | Per-environment domains. At-scale API and limits **[unverified]** | Yes: `crons` in config [snippet] https://developer.upsun.com/docs/configure-apps/image-properties/crons | Yes: preview environment per branch, its core feature | Yes | $9/project/mo fee plus resources [secondary] **[unverified]** | Medium (`.upsun/config.yaml`) |
| 2.4 | **Koyeb** | EU (FR). **Bought by Mistral AI, Feb 2026**; the team moves to Mistral Compute, though Koyeb says the platform continues [snippet] https://www.koyeb.com/blog/koyeb-is-joining-mistral-ai-to-build-the-future-of-ai-infrastructure | Yes (container) | Pro includes 100 domains, Scale 500, extras "will be $0.20/mo" [snippet] https://www.koyeb.com/docs/faq/pricing. Wildcard per app historically "not (yet) supported" [secondary] | **[unverified]** | **[unverified]** | Yes | **[unverified]** | Low. **Continuity risk** after the acquisition **[inference]** |
| 2.5 | **Northflank** | **UK** | Yes (container) | **[unverified]** | Yes (cron jobs are a product feature) **[unverified detail]** | Yes (preview environments) **[unverified detail]** | Yes | $12/vCPU/mo, about $6/GB RAM/mo [snippet] https://northflank.com/pricing. EU regions include Frankfurt, Paris, Amsterdam [snippet] | Low–medium |
| 2.6 | **Sliplane** | EU (DE). Runs on Hetzner [snippet] | Yes (Docker) | Custom domains and auto-SSL included. On-demand/API at scale **[unverified]** | Not found **[unverified]** | Not found **[unverified]** | Yes | From €9/mo per server (1 vCPU/1 GB), several services per server [snippet] https://sliplane.io/pricing | Low |
| 2.7 | **Render** (Frankfurt) | **US** | Yes (Node) | Pro includes **15** domains, then **$0.25/domain/mo**; wildcards on all plans if the apex points to Render [snippet] https://render.com/docs/custom-domains. Add-domain API exists [snippet] https://api-docs.render.com/reference/create-custom-domain | Yes (cron jobs) | Yes (preview environments) | Yes | 500 domains costs about **$121/mo in domain fees alone** [estimate: 485 × $0.25] | Low–medium |
| 2.8 | **Fly.io** | **US** | Yes (container) | Certificates API [snippet] https://fly.io/docs/networking/custom-domain-api/. $0.10/mo per hostname cert, $1/mo per wildcard [secondary; docs PR] | Via machines/scheduler **[inference]** | DIY | `fly deploy` | **[unverified]** | Low |
| 2.9 | **Railway**, **Netlify** | **US** | Railway: container. Netlify: own Next adapter | Not researched in depth. Both are US-owned, so neither improves sovereignty over Vercel **[inference]** | — | Yes | Yes | — | — |
| 2.10 | **Cloudflare Workers** (OpenNext/vinext) | **US** | **Blocked on OpenNext, unproven on vinext.** OpenNext: "Node.js middleware introduced in Next.js 15.2 is not yet supported", and Cloudflare now recommends vinext for new apps [fetched] https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/. Next 16 `proxy.ts` is Node-only (§1). One project worked around it by renaming `proxy.ts` back to the deprecated `middleware.ts` [secondary] https://github.com/FrkAk/mymir/pull/86. vinext claims middleware/proxy support [snippet, unverified]; as a Vite reimplementation, its fidelity to Next 16.4 RSC/ISR/`next/image` is unverified | Cloudflare for SaaS (§3.2) is native | Cron Triggers | Yes | Yes | Cheap | **High** (Workers runtime, KV/R2 bindings) |
| 2.11 | **AWS Amplify / SST / OpenNext on eu-central-1** | **US** | OpenNext-AWS (Lambda) | CloudFront + ACM, or Amplify domains. Possible, but a lot of moving parts **[inference]** | EventBridge | Amplify yes; SST DIY | Yes | Usage-based | Medium–high. **The highest ops burden in this table for a one-person team [inference]** |

**Summary [inference].** No EU PaaS here owns the "thousands of customer domains with on-demand TLS" problem the
way Vercel does. Vercel Pro lists domains per project as unlimited, with a 100,000 soft limit [snippet]
https://vercel.com/docs/multi-tenant/limits. Once the domain problem moves to an edge layer (§3), any of
Scaleway, Clever Cloud, Upsun or Sliplane can serve the single origin hostname.

### 2.12 Self-managed VMs with a PaaS layer

| Item | Evidence |
| --- | --- |
| **Hetzner prices after 15 June 2026** (DE/FI, excl. VAT and IPv4) | CX23 €5.49, CX33 €8.49, CX43 €15.99, CAX11 €5.99, CAX21 €10.49, CAX31 €20.99. **CPX rose about 2.5x**: CPX22 €19.49, CPX32 €35.49 [secondary, table from Northflank] https://northflank.com/blog/hetzner-cloud-server-price-increases. The official page (https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/) returned 404 to this client. **Use CX or CAX lines, not CPX.** |
| OVHcloud, Scaleway Instances | EU-owned alternatives. Prices not fetched **[unverified]**. |
| **Dokploy** | Preview deployments per PR [snippet] https://docs.dokploy.com/docs/core/applications/preview-deployments. Cron "Schedule Jobs" with cron expressions, plus an API [snippet] https://docs.dokploy.com/docs/core/schedule-jobs. Uses Traefik. |
| **Coolify** | PR preview deployments [snippet] https://coolify.io/docs/applications/deployments/preview-deployments. Its Traefik proxy "won't be able to issue SSL certificates for catch-all domains" [snippet] https://coolify.io/docs/knowledge-base/domains. **No built-in on-demand TLS.** |
| **Kamal** (37signals) | Zero-downtime deploys via kamal-proxy. Hosts are declared in config and change on redeploy **[inference]**. Put Caddy in front for customer domains. |

**Shape that works [inference].** Run Caddy on ports 80/443 as the edge. It owns the platform wildcard and all
customer domains. Dokploy (or Kamal) manages the app containers behind it on a private port. Dokploy's Traefik binds
80/443 by default, so rebind it to internal ports (for example 8080/8443). Caddy then reverse-proxies the dashboard
and preview hostnames to Traefik. Alternatively, check whether Dokploy lets you replace Traefik **[unverified]**.
**Build images in CI** (GitHub Actions to a registry), not on the production VM. A Next 16 and three.js build on a
CX33 can starve the live app, and on-box preview builds make that worse.

---

## 3. The custom-domain/TLS layer, off Vercel

### 3.1 Caddy on-demand TLS (self-hosted, EU, free)

- **How it works.** On the first handshake for an unknown name, Caddy asks your `ask` endpoint whether it may get
  a certificate. It sends `GET <ask>?domain=<name>`, and only a 200 response allows issuance [snippet]
  https://caddyserver.com/docs/caddyfile/options and [secondary] community threads. Since 2.7, Caddy refuses to run
  on-demand TLS without `ask` [secondary].
- **Issuers and limits.** Let's Encrypt with ZeroSSL fallback by default. Caddy's internal limit is 10 attempts per
  ACME account per 10 s, and failed issuance backs off exponentially for up to 30 days [fetched]
  https://caddyserver.com/docs/automatic-https.
- **Several Caddy instances.** Instances that share the same storage coordinate as a cluster [fetched] same URL.
  So two edge nodes need shared certificate storage: a Redis, S3 or Postgres storage module, or a shared volume.
- **Platform wildcard `*.platform-domain`.** Needs DNS-01, which means a custom Caddy build with a DNS-provider
  module (`xcaddy`), for example Bunny DNS or Hetzner DNS **[inference]**. Alternatively, let on-demand issue one
  certificate per tenant subdomain, since the subdomain count is small.
- **Failure mode to design out.** A community thread reports a *total outage* when Caddy restarted while the
  `ask` endpoint was down [secondary]
  https://caddy.community/t/caddy-with-on-demand-tls-total-outage-after-an-unattended-restart-when-ask-endpoint-is-down/33898.
  Another reports that a slow `ask` (about 10 s) silently stopped issuance [secondary]. Mitigation [inference]:
  - Serve `ask` from a local, cached list of verified tenant domains. Use a tiny sidecar or a file refreshed by
    cron, not a live database query through Next.
  - Keep certificate storage persistent.
  - Monitor certificate expiry.
- **Verification flow.** The app stores the domain as `pending` and shows the CNAME target (or A record for apexes).
  It checks DNS, marks the domain `verified`, and adds it to the allow-list. Caddy issues the certificate on the
  first request. That is the same customer experience as Vercel's.
- **Cost.** A VM; CX23 is €5.49 [secondary]. No per-domain fee.

### 3.2 Cloudflare for SaaS (managed edge, US)

- **Price.** 100 hostnames included on Free/Pro/Business, then **$0.10 per hostname per month**, up to 50,000 on
  non-Enterprise plans [snippet] https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/.
  Pending hostnames count until you delete them [snippet]
  https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/quotas-and-billing/.
- **Standard setup.** A proxied fallback origin on any plan, including Free [snippet]. **Apex proxying**, which
  serves bare `theirshop.md` by IP rather than CNAME, is an **Enterprise add-on** [snippet]
  https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/advanced-settings/apex-proxying/.
  Customers must therefore use a subdomain such as `configurator.theirshop.md`, which matches the brief.
- **Cost.** 500 domains costs **$40/mo** [estimate: 400 × $0.10]. Cloudflare's DDoS protection and WAF come with
  it (WAF for SaaS: https://blog.cloudflare.com/waf-for-saas/).
- **Sovereignty.** TLS terminates on a US company's edge, so Cloudflare sees plaintext requests **[inference]**.

### 3.3 Bunny.net (EU, Slovenia)

- **API.** `POST /pullzone/{id}/addHostname`, then `GET /pullzone/loadFreeCertificate?hostname=…`. HTTP-01 is the
  default; DNS-01 applies only if the zone is in Bunny DNS, and wildcards are DNS-01 only [fetched]
  https://bunny.net/docs/api-reference/core/pull-zone/load-free-certificate.md.
- **Limit: 10 custom hostnames per pull zone by default.** "All limits can be increased upon request" [fetched]
  https://bunny.net/docs/cdn/limits.
- **Bunny for Platforms** (Aug 2024) targets exactly this case: "up to millions of hostnames" and per-domain
  pricing. It is sales-only, with no public price [fetched]
  https://bunny.net/blog/introducing-bunny-for-platforms-simplify-domain-management-at-scale/.
- **Verdict [inference].** It works as the EU edge only after a sales conversation. Ask Bunny for the per-hostname
  price before choosing it over Caddy. Use plain Bunny CDN today for static assets and images on the *platform*
  domain.

### 3.4 Approximated.app (managed, specialised)

- **Price.** $0.20 per domain per month on the pricing page, with a monthly minimum [snippet]
  https://approximated.app/pricing/. Another Approximated page says $0.25 with a $50 minimum [snippet]. Treat
  $100–125/mo for 500 domains as the range [estimate].
- **Fit.** It runs Caddy-style on-demand TLS as a service in front of any origin.
- **Ownership and region.** Not verified **[unverified]**.

### 3.5 Traefik + Let's Encrypt

- **How it differs.** Traefik needs a router or TLS entry *naming* each domain. There is no ask-style on-demand
  issuance [secondary] https://community.traefik.io/t/serve-arbitrary-customer-domains/25294.
- **Workable but awkward.** You can write a file-provider config per domain [secondary]. That is more moving
  parts than Caddy **[inference]**.

### 3.6 Host-header gotcha when an edge sits in front of a PaaS

- **The problem.** Most PaaS route by `Host` and reject unknown hosts. The edge therefore has to rewrite `Host` to
  the origin's own hostname, which loses the tenant domain **[inference]**.
- **The fix.** Have the edge set `X-Forwarded-Host` (Caddy and Cloudflare do), and have `proxy.ts` resolve the
  tenant from it.
- **Trust that header only from the edge.** Use a shared secret header injected by the edge, an IP allow-list, or
  a private network. Otherwise anyone who hits the origin directly can spoof a tenant.
- **When it does not apply.** On self-managed VMs with Caddy in front of the container, `Host` is preserved and
  the problem disappears.

---

## 4. What leaving Vercel loses, and the replacements

| Vercel feature | Replacement |
| --- | --- |
| Domains API with automatic TLS, 100k soft limit per project [snippet] | Caddy on-demand TLS (§3.1), or Cloudflare for SaaS / Approximated |
| Firewall (40 custom rules on Pro, rate-limit rules), BotID basic included, Deep Analysis $1 per 1k [fetched] https://vercel.com/pricing | Cloudflare WAF and Turnstile (US); Bunny Shield (EU) **[unverified price]**; Scaleway Edge Services WAF, which only fronts LB/Object Storage [snippet]; the app's own rate limiting, which already exists |
| Preview URL per branch | Dokploy/Coolify PR previews; Clever Cloud review-app Action; Upsun environments |
| Image optimisation at the edge | `next/image` under `next start` with `sharp` and a cache handler, plus a CDN (Bunny) in front |
| Observability and logs | EU options: Grafana Cloud EU region or self-hosted (Loki/Prometheus), Better Stack, or GlitchTip/Sentry self-hosted **[unverified prices]** |
| Cron (`vercel.json`) | Dokploy Schedule Jobs, host `systemd` timers, Clever `cron.json`, or a CLI script run inside the container; see the cron section below |
| Zero-config scale-to-many | Fixed VMs. You size and patch them; this is the real ops cost |

### Cron and background jobs off Vercel

- **Keep the jobs as authenticated route handlers.** The five jobs already sit behind `CRON_SECRET`. Any scheduler
  can then call them with `curl` **[inference]**:
  - a Dokploy Schedule Job;
  - a host `systemd` timer;
  - Clever `cron.json`;
  - Scaleway container cron triggers **[unverified]**.
- **Run long exports outside the request path.** Better still, run them as a one-off container (`node scripts/…`)
  so a request timeout cannot cut them short. Database backups (`pg_dump`) belong on a different provider from the
  database.
- **Queue for the GPU render worker.** Use a Postgres-backed queue such as `pg-boss` or Graphile Worker. That
  avoids adding Redis or SQS **[inference]**.

---

## 5. Ranked recommendation, with migration sketch and costs

Costs exclude VAT. Hetzner figures use the post-June-2026 table [secondary]. The database line is shown separately
because it applies to every option; see §6.

### #1: Hetzner + Dokploy + Caddy edge (+ Bunny CDN). EU-owned and cheapest.

**Why it ranks first:**
- Every layer is EU-owned.
- No per-domain fees.
- It controls `proxy.ts`/`Host` behaviour fully.
- Previews and cron come from Dokploy.

**Cost of the choice:**
- You own patching, backups and monitoring. With agents writing the runbooks, this is manageable for a
  single-region setup **[inference]**.
- **No L7 WAF or bot protection** comes with it. The app's own rate limiting stays the main defence. Hetzner's
  network-level DDoS mitigation has an **[unverified]** scope. Bunny Shield can be added in front, price
  **[unverified]**. This gap is the main reason option #2 exists.

**Migration sketch:**
1. Containerise. Use `output: 'standalone'`, Node 24 and `sharp`. Build in GitHub Actions and push to a
   registry.
2. Provision one VM. Install Dokploy and move its Traefik to internal ports. Run a custom `xcaddy` build with a
   DNS module on 80/443, proxying to the app container and to Traefik for the dashboard and preview hosts.
3. Add an `ask` sidecar that serves the verified-domain list.
4. Move the 5 crons to Dokploy Schedule Jobs that `curl` the existing route handlers.
5. Point the platform wildcard DNS at the VM. Test on a staging subdomain.
6. Cut DNS over. Keep Vercel as a warm fallback for a week.
7. At growth:
   - Add a second app VM and a Hetzner Load Balancer or a second Caddy node with shared certificate storage.
   - Add Valkey for the Next `cacheHandler` and a shared Server Actions key.
   - Add Bunny CDN for `/_next/static` and images.

| Line | Launch (1k MAU, 5 tenants) | Growth (50k MAU, 200 tenants, 500 domains) |
| --- | --- | --- |
| App VM(s) | 1 × CX33 €8.49 | 2 × CX43 = €31.98 |
| Edge/Caddy | Same VM (€0) | 2 × CX23 = €10.98 (shared cert storage in Valkey) |
| Valkey (cache handler, Caddy storage) | — | 1 × CX23 €5.49 |
| Dokploy control plane | Same VM | Same as an edge VM, or 1 × CX23 €5.49 |
| Backups/snapshots | about €2 **[estimate; Hetzner backup % unverified]** | about €10 **[estimate]** |
| Object storage (EU) | Hetzner Object Storage or Scaleway: price **[unverified]**; assume €5 | assume €10–20 |
| Bunny CDN | — | Pay-as-you-go: price **[unverified]**; assume €10–30 |
| Monitoring and uptime | €0–10 | €10–30 |
| **Total excluding DB and email** | **about €15–26/mo [estimate]** | **about €88–144/mo [estimate]** |

### #2: Same origin, with Cloudflare for SaaS as the edge instead of Caddy

**Why it ranks second:**
- Strongest DDoS protection and WAF.
- Managed custom-hostname TLS, with an API and a verification UI.
- No Caddy `ask` failure mode.

**Cost of the choice:**
- A US company terminates TLS. That only partly meets the sovereignty goal; data at rest stays EU and EU-owned.
- Apex domains need Enterprise.

**Migration:** as in #1 steps 1–6. Skip Caddy and the `ask` service. Create custom hostnames via the Cloudflare
API from the tenant-domain admin flow.

| Line | Launch | Growth |
| --- | --- | --- |
| Origin (from #1, minus the edge VMs) | about €15–26 | about €77–133 |
| Cloudflare zone plan | Free $0, or Pro **[unverified price]** | Pro or Business **[unverified]** |
| Custom hostnames | 0 (≤100 included) | 400 × $0.10 = **$40** [estimate from snippet] |
| **Total excluding DB and email** | **about €15–26/mo** | **about €115–175/mo [estimate, $≈€]** |

### #3: Clever Cloud for compute, plus a Caddy edge pair. Managed EU PaaS.

**Why it ranks third:**
- Clever handles git-push deploys, PR review apps (the official Action), `cron.json`, the runtime and patching.
- The 2-VM Caddy edge handles all hostnames, which sidesteps Clever's 3-day, no-wildcard certificate behaviour.

**Cost of the choice:**
- Two vendors to operate.
- The Host-header rewrite gotcha (§3.6).
- `cron.json` is not available in Clever's Docker runtime; use the Node runtime.
- **Compute prices could not be read [unverified].**

**Alternatives in this slot:**
- **Scaleway Serverless Containers.** Cheap at low traffic: the free tier covers about 400k GB-s per month
  [snippet]. Cold starts and the cron/domain limits are **[unverified]**.
- **Upsun.** Strongest per-branch environments; price **[unverified]**.

| Line | Launch | Growth |
| --- | --- | --- |
| Clever Cloud Node instances | 1 × XS–S, about €5–20 **[secondary/unverified]** | 2–4 × M, **[unverified]**; budget €80–200 |
| Caddy edge | 1 × CX23 €5.49 | 2 × CX23 €10.98 (shared storage needed) |
| Object storage (Cellar), Redis add-on | **[unverified]** | **[unverified]** |
| **Total excluding DB and email** | **about €15–35/mo [estimate]** | **about €100–250/mo [estimate, wide]** |

### Baseline: stay on Vercel Pro (fra1) for comparison

- **Pro pricing.** $20 per developer seat, with a $20 included usage credit. 1 TB transfer and 10M CDN requests
  included. Fluid Active CPU from $0.128/h. Function invocations $0.60 per 1M. Image transformations $0.05 per 1k
  [fetched] https://vercel.com/pricing.
- **Custom domains.** No per-domain fee on Pro [snippet].
- **Estimated cost [estimate, traffic-dependent]:**
  - Launch: about $20–30/mo.
  - Growth: about $50–150/mo, plus BotID Deep Analysis and rate-limit requests if used.

**Not ranked: Cloudflare Workers.** OpenNext is blocked by `proxy.ts`. vinext is unproven. Both mean high lock-in
with a US owner (§2.10).

**Not ranked: Render, Fly, Railway, Netlify, AWS.** All are US-owned, so none improves the sovereignty position
over Vercel. Render also adds per-domain fees.

---

## 6. Database, storage and email: the half of sovereignty that compute doesn't fix

| Service | Today | EU-owned option |
| --- | --- | --- |
| Postgres | Neon (Databricks, US) on AWS Frankfurt [snippet, report 03] | Scaleway Managed PostgreSQL, Clever Cloud PostgreSQL, OVHcloud, or self-hosted on Hetzner with off-site `pg_dump` and WAL archiving (pgBackRest). Prices **[unverified]** |
| Object storage | Not used | Hetzner Object Storage, Scaleway Object Storage, Clever Cellar, Bunny Storage. Prices **[unverified]** |
| Email | Resend (US) per report 03 | Brevo (FR), Scaleway Transactional Email, Lettermint (NL). **[unverified prices and features]** |
| GPU renders | Modal (US) planned | Scaleway GPU instances (FR). Covered in report 04 |

**Reasoning [inference]:**
- Moving compute to Hetzner while keeping Neon still leaves the personal data with a US-owned processor.
- Moving the database is the step that actually changes CLOUD Act exposure.
- A move to self-hosted Postgres adds backup, restore and upgrade drills. Those are the highest-risk ops for a
  one-person team. A managed EU Postgres (Scaleway or Clever) is the safer step.

---

## 7. Is staying on Vercel (fra1) reasonable for GDPR?

**Yes, it is lawful today. The trade-off is about risk appetite and positioning, not legality.**

- **The transfer basis holds.** The EU–US Data Privacy Framework adequacy decision was **upheld by the EU General
  Court on 3 Sept 2025** (Latombe, T-553/23) [snippet]
  https://iapp.org/news/a/european-general-court-dismisses-latombe-challenge-upholds-eu-us-data-privacy-framework.
  The appeal, **C-703/25 P, is pending at the CJEU**, with no judgment found as of today [snippet]
  https://www.wilmerhale.com/en/insights/blogs/wilmerhale-privacy-and-cybersecurity-law/20251201-european-court-of-justice-to-review-challenge-to-eu-us-data-privacy-framework.
- **Vercel is covered.** It states DPF certification [snippet]
  https://vercel.com/kb/guide/is-vercel-certified-under-dpf. Its DPA covers GDPR and provides SCCs as a fallback
  [secondary] https://vercel.com/legal/dpa.
- **What fra1 pinning does.** It pins *where functions execute*, next to Neon Frankfurt.
- **What fra1 pinning does not do [inference]:**
  - It does not change *who* can be compelled to hand data over. Vercel Inc. is a US company, so the CLOUD Act
    reach is unchanged.
  - Logs, analytics and edge caching may not follow the region setting. Ask Vercel in writing which data types
    stay in the EU.
- **Vercel is the strongest option on the binding constraint.** Its multi-tenant domains have API-driven TLS and a
  100k soft limit per project [snippet]. Every alternative here rebuilds that piece.

**Owner decision framing [inference]:**
- Stay on Vercel unless one of these applies:
  - (a) EU ownership is a **selling point** to manufacturers, for example public-sector buyers or tenders.
  - (b) You want to **hedge** against the CJEU striking down the DPF (a "Schrems III").
  - (c) Cost at scale diverges, particularly function CPU and image transformations.
- If one applies, the lowest-regret sequence is:
  1. Design the custom-domain flow now so that it is provider-neutral: a `tenant_domain` table with
     `pending/verified` states, DNS verification in the app, and the provider call behind one interface.
  2. Keep `proxy.ts` reading `X-Forwarded-Host ?? Host`.
  3. Migrate later to option #1 or #2 with little rework.
- A CJEU ruling against the DPF would also hit Neon, Resend and Modal. The hedge is only real if the database and
  email move too (§6).

---

## Sources (primary unless marked)

- Next.js self-hosting: https://nextjs.org/docs/app/guides/self-hosting
- Next.js `proxy`: https://nextjs.org/docs/pages/api-reference/file-conventions/proxy
- Cloudflare OpenNext guide: https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/
- Cloudflare for SaaS plans: https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/
- Cloudflare for SaaS quotas: https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/quotas-and-billing/
- Cloudflare apex proxying: https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/advanced-settings/apex-proxying/
- Caddy automatic HTTPS / on-demand TLS: https://caddyserver.com/docs/automatic-https
- Caddy global options: https://caddyserver.com/docs/caddyfile/options
- Bunny Load Free Certificate: https://bunny.net/docs/api-reference/core/pull-zone/load-free-certificate.md
- Bunny limits: https://bunny.net/docs/cdn/limits
- Bunny for Platforms: https://bunny.net/blog/introducing-bunny-for-platforms-simplify-domain-management-at-scale/
- Vercel pricing: https://vercel.com/pricing
- Vercel multi-tenant limits: https://vercel.com/docs/multi-tenant/limits
- Vercel DPF: https://vercel.com/kb/guide/is-vercel-certified-under-dpf
- Scaleway serverless pricing: https://www.scaleway.com/en/pricing/serverless/
- Scaleway Next.js tutorial: https://www.scaleway.com/en/docs/tutorials/hosting-nextjs-webapp-serverless-containers
- Scaleway Edge Services: https://www.scaleway.com/en/docs/edge-services/reference-content/understanding-pricing/
- Clever Cloud SSL: https://www.clever.cloud/developers/doc/administrate/ssl/
- Clever Cloud cron: https://www.clever.cloud/developers/doc/administrate/cron
- Clever Cloud GitHub review apps: https://www.clever.cloud/developers/doc/ci-cd/github/
- Clever Cloud pricing: https://www.clever.cloud/pricing
- Upsun pricing: https://developer.upsun.com/docs/administration/pricing
- Koyeb pricing: https://www.koyeb.com/docs/faq/pricing
- Koyeb joining Mistral: https://www.koyeb.com/blog/koyeb-is-joining-mistral-ai-to-build-the-future-of-ai-infrastructure
- Northflank pricing: https://northflank.com/pricing
- Sliplane pricing: https://sliplane.io/pricing
- Render custom domains: https://render.com/docs/custom-domains
- Fly.io custom domain API: https://fly.io/docs/networking/custom-domain-api/
- Dokploy preview deployments: https://docs.dokploy.com/docs/core/applications/preview-deployments
- Dokploy schedule jobs: https://docs.dokploy.com/docs/core/schedule-jobs
- Coolify domains: https://coolify.io/docs/knowledge-base/domains
- Approximated pricing: https://approximated.app/pricing/
- Hetzner price table [secondary]: https://northflank.com/blog/hetzner-cloud-server-price-increases
- DPF / Latombe [secondary, legal press]: https://iapp.org/news/a/european-general-court-dismisses-latombe-challenge-upholds-eu-us-data-privacy-framework
