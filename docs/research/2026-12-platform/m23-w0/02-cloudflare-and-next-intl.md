# M23 W0: Cloudflare, next-intl and Next.js facts

Installed: next 16.4.6, next-intl 4.14.2, react 19.2.0 (`apps/web/node_modules/{next,next-intl,react}/package.json`).
Read 2026-12-23, branch HEAD `2bdb50af`.

Labels: **doc-quoted / doc-read** (paraphrase of the named section), **source-verified** (file:line), **measured** (probe),
**inference**.

Path prefixes: `NI` = `apps/web/node_modules/next-intl/dist/esm/development`; `N` = `apps/web/node_modules/next/dist`;
`D` = `N/docs/01-app/03-api-reference`; `W` = `apps/web/src`.

Quotation: one verbatim sentence from Cloudflare's site is given (1b). The other Cloudflare facts are paraphrases with URL and
section, because my copyright rule allows one web quote per response. Next's docs are quoted from the installed package.

**Probe.** A throwaway app in the session scratchpad (not committed), installed packages copied in, Turbopack `next build` + `next start`, one
process, `Host: a.example.com`, ports 4517-4519, all stopped. Its logs were not committed. In the first log
the sections "redirects" and "RSC" were void (a shell quoting fault sent every request to `/`) and were re-measured; the figures here are the second run.
Not measured: `next dev`, any hosted deployment, this repository's own app.

## 0. What contradicts the plan

1. **§5.2 "redirect in the `[locale]` layout" cannot meet W2-2.**
   - A layout sees neither path nor query.
   - `/[locale]` and `/[locale]/configurator/configure` are route handlers, so no layout runs for them.
   - The redirect belongs in `proxy.ts` (2b).
2. **§5.2 "enabling `domains` makes next-intl read `x-forwarded-host`": it reads it today, without `domains`.** The `Link`
   alternates header is built from it. Measured: a forged `X-Forwarded-Host: evil.example.net` came back in all three alternates.
   That header also lists every `routing.locales` entry, so it would advertise locales an organization does not offer (2a).
3. **§5.2 "`/` is then corrected by the same rule" fails if the rule is in the layout**: `/` goes to `/ro`, a route handler.
4. **§5.1 "own root layout, so no organization is resolved" is not enough.** `i18n/request.ts` is app-wide, and it resolves
   the organization for any `getTranslations` or inheriting provider, whatever the layout (2d).
5. **§5.4 step 3 / W1-1 `invalidate`: module scope will not do.** A value set in a route handler was seen by other route handlers,
   but **not by the proxy and not by pages**. `globalThis` was seen by all three, in one process (2e).
6. **W2-2 "same query" holds for the parameters, not the bytes**: Next re-serializes the query before the proxy sees it (2b).

## 1. Cloudflare

### 1a. Universal SSL
- Full setup: covers the apex and first-level subdomains. **doc-read**,
  https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/limitations/ (*Hostname coverage > Full setup*)
- `a.b.example.com` is not covered on a full setup. It needs Advanced Certificate Manager (Total TLS or an advanced certificate)
  or an uploaded custom certificate. **doc-read**, same section.
- Partial (CNAME) setup: each proxied subdomain gets its own certificate at any depth. **doc-read**, same page, *CNAME setup*.
  That setup needs Business or Enterprise. **doc-read**, https://developers.cloudflare.com/dns/zone-setups/partial-setup/
- No plan limit on hostname coverage was found. Free gets an ECDSA certificate only; paid plans get RSA too. **doc-read**,
  limitations page.
- Issued 15 minutes to 24 hours after activation, and presented only for proxied records. **doc-read** (Context7),
  https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/enable-universal-ssl/
- **Not confirmed:** the literal SAN `*.example.com`. The pages say "first-level subdomains" in effect; a wildcard SAN is inference.
  Also not confirmed: whether a proxied wildcard works on a partial setup.

### 1b. Proxied wildcard DNS
- "Customers on all plans can create and proxy wildcard DNS records." **doc-quoted**,
  https://developers.cloudflare.com/dns/manage-dns-records/reference/wildcard-dns-records/ (*Availability*), text via Context7;
  the page itself was not fetched, and the same holds for the rest of 1b
- An exact record of **any type** at a name turns the wildcard off for that name and everything below it; the page's example is a
  TXT record. **doc-read**, same page.
- The wildcard matches several levels, so `a.b.example.com` resolves although 1a leaves it without a certificate. **doc-read**.
- **Consequence (inference):** a slug equal to any existing record's name (including a TXT or MX host) would not reach the app.
  The reserved list must contain every explicit name in the zone. `signup` may be explicit or left to the wildcard.

### 1c. Turnstile
https://developers.cloudflare.com/turnstile/additional-configuration/hostname-management/ and https://developers.cloudflare.com/turnstile/plans/
(both read via Context7, not fetched; the siteverify page was fetched)
- Listing `example.com` covers it and every subdomain at any depth. **doc-read** (*Subdomain behavior*). E5 needs one entry.
- `*`, schemes, ports and paths are not accepted. **doc-read** (*Hostname format requirements*).
- 10 hostnames per widget on Free, 200 on Enterprise; Free allows 20 widgets; the any-hostname widget is Enterprise. **doc-read**.
- siteverify's `hostname` is where the challenge was served. **doc-read**,
  https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
- **Not confirmed by an example:** that a subdomain returns its full name (`a.example.com`) and not the listed one. The definition
  implies it (**inference**). Check one real answer before W5-5 relies on it.

### 1d. `Host` at the origin
- **Not confirmed for a plain proxied record.** The HTTP-headers reference names neither `Host` nor `X-Forwarded-Host`; the
  Origin Rules and load-balancing pages do not state the default either. **doc-read**,
  https://developers.cloudflare.com/fundamentals/reference/http-headers/
- **Inference:** the visitor's `Host` passes unchanged. Support: that page says request headers are passed to the origin, and
  changing `Host` is described as something an Origin Rule does, https://developers.cloudflare.com/rules/origin-rules/features/
- What can rewrite it: an Origin Rule, a load-balancer Host override, or a Worker (last one inference). A search summary, not a page
  I read, says the Origin Rules Host override is Enterprise only.
- `X-Forwarded-Proto` is overwritten by Cloudflare. Nothing found says `X-Forwarded-Host` is stripped, so treat it as forgeable.
- **Do at E4:** request a wildcard host once and log the `Host` the origin receives.

## 2. next-intl and Next.js

### 2a. Locale routing without `domains`
- **A locale in `routing.locales` that the organization does not offer is served normally.** The middleware knows only
  `routing.locales`; an exact prefix goes to `next()`. source-verified `NI/middleware/middleware.js:127-144`; measured.
- **Order of negotiation:** prefix, cookie (only if in `routing.locales`), accept-language, `defaultLocale`. source-verified
  `NI/middleware/resolveLocale.js:34-65`. `/` then redirects to `/<locale>` with the query kept (`middleware.js:119-123`).
  Measured: `Accept-Language: ru` gives `/ru`; cookie `ru` beats `Accept-Language: ro`; cookie `de` with `fr` gives `/ro`.
- **Per-request config works.** `createMiddleware(routing)` only normalizes its argument and returns a function
  (`middleware.js:10-12`), so it can be called per request or cached per locale list. Trap, measured with `locales: ["ru"]`:
  - `/ro/plain?a=1` gives `/ru/ro/plain?a=1`, and `/ro` gives `/ru/ro`. A dropped prefix is not recognized as one.
  - `/` with cookie `ro` gives `/ru` and resets the cookie, which is what we want.
  So narrowing is correct only **after** our own rule has redirected dropped prefixes.
- **Who reads `x-forwarded-host`** (`getHost`, `NI/middleware/utils.js:156-158`: that header first, then `host`):
  - `resolveLocale.js:5-11`, only when `routing.domains` is set (`:119-122`);
  - `getAlternateLinksHeaderValue.js:15-18`, **with or without `domains`**, whenever `alternateLinks` is on, there are 2+ locales
    and the answer is not a redirect (`middleware.js:159`). On by default (`NI/routing/config.js:7`); `W/i18n/routing.ts` does not set it.
  - `middleware.js:70` tests it on a redirect to another domain (needs `domains`).
  - Next itself fills it from `Host` when absent (`N/server/base-server.js:601`).
- Measured: a forged value changes `Link` but not `Location`; `alternateLinks: false` removes the header.
- **Fix options:** delete `x-forwarded-host` where `proxy.ts:263-268` already rebuilds the headers and pass the organization's
  locales, or set `alternateLinks: false`. The second breaks `tests/proxy.test.ts:288-289,441-442` and
  `tests/e2e/locale-routing.qa.e2e.spec.ts:118-119`, which expect the header.
- **next-intl does not run on every page here**: only on `isCustomerPath` (`W/proxy.ts:272-274, 618-633`), i.e. `/`, the configurator,
  `d/` and `s/`. Account, staff and `privacy-notice` pages never pass through it.

### 2b. Where the 307 belongs
- **A layout sees no path or query.** doc-quoted: "Layouts do not re-render on navigation, so they do not access pathname"
  (`D/03-file-conventions/layout.md:240`); search parameters: `:182`. It can read `headers()`, so only a path header set by the proxy
  would reach it.
- **Route handlers skip layouts.** doc-read `N/docs/01-app/01-getting-started/15-route-handlers.md:154`; measured: `/ro` under the
  layout rule answered 200 from its handler.
- **Status of `redirect()`**, all measured:

| Thrown from | Document request | RSC (soft navigation) request |
| --- | --- | --- |
| `[locale]` root layout, also with `loading.js` below | 307 | 200, redirect inside the payload |
| Page under a `loading.js` | **200** + `<meta http-equiv="refresh">` | not concluded |
| Nested layout under a parent's `loading.js` | **200** + meta refresh | not measured |
| `proxy.ts` | 307 | 307 |

  Docs agree: streaming fixes the status at 200 (`D/03-file-conventions/loading.md:103,122-124`; `D/04-functions/redirect.md:12`).
- **This app has no such boundary**: no `loading.*` file under `W/app`, and no `<Suspense` in `W` (`rtk proxy grep`, exit 1).
- **Query:** `/ro/plain?a=1&b=%20x&a=2` redirected from the proxy to `/ru/plain?a=1&a=2&b=+x`. Same parameters, but repeated keys are
  grouped and `%20` becomes `+`. measured; cause `N/server/next-server.js:1162-1164`. W2-2 should compare parsed parameters.
- **A relative `Location` built in the proxy answers 500** (`ERR_INVALID_URL`). Use `request.nextUrl.clone()` and
  `NextResponse.redirect(url, 307)`; Next then sends a relative `Location`. measured.

**Recommendation: the proxy owns the redirect; the layout and the two `[locale]` handlers keep a backstop.**
1. In `proxy.ts`, before `handleLocaleRouting` and for every page path (not only `isCustomerPath`): if the first segment is in
   `routing.locales` but not offered, 307 to the default locale. Then run next-intl with the organization's own locales.
   It must still pass through `applyPageHeaders`, or a share redirect loses `SHARE_VIEW_HEADERS` (`W/proxy.ts:276`).
2. Reason: only the proxy has path and query, covers handlers, and runs before any streaming.
3. The backstop is needed because the proxy serves the request when its resolver fails (`W/proxy.ts:185-205`). Make it `notFound()`,
   not a second redirect: a proxy and a layout holding different snapshots could redirect `/ro` and `/ru` to each other (inference).
4. **Dependencies for the plan:**
   - The proxy needs `locales` and `default_locale`, so W1's snapshot should carry them.
   - With `TRUSTED_HOST_SOURCE` absent the proxy resolves no organization except for counted reads (`W/proxy.ts:148-150`).
     Harmless for a `{ro,ru}` fallback organization; wrong for any other.
   - `default_locale` outside `locales` would loop forever. Keep §5.2's check in the table, not only in the writer (inference).

**Cookie: no loop, no permanent stick.** Measured with cookie `ro` and `{ru}` offered: `/` to `/ro`, `/ro/plain` to `/ru/plain`, then
`/ru/plain` sets the cookie to `ru`. `syncCookie` writes only when next-intl runs and only for document requests
(`NI/middleware/syncCookie.js:18-30`), so a visitor who opens only account or staff pages keeps the old value; that costs one extra
hop from `/`. Narrowing next-intl removes the hop.

**Handlers and server actions.** There are no server actions (`"use server"`: no match in `W`). `[locale]` handlers read `params`
(`W/lib/server/visitor-resume.ts:43`); API routes have no locale segment. `next/root-params` cannot be used in route handlers
(`D/04-functions/next-root-params.md:49`), so in one, `getTranslations` must be given a locale.

**Places that need the organization's list or default** (source-verified, `rtk proxy grep` for `routing.locales|defaultLocale`):
- **Three switchers, not one:** `W/i18n/use-locale-menu.ts:49` (design page only), `W/account/account-shell.tsx:88`,
  `W/staff/staff-shell.tsx:234`. W2-2's switcher property must cover all three.
- Locale accepted from a body: registration `W/lib/server/account/register-account.ts:119` (and `W/account/judge-registration.ts:44`),
  contact `W/lib/server/contact/contact-production-ports.ts:96,151` (and `W/contact/contact-form-model.ts:459`).
- **Falls back to `ro`, which a `{ru}` organization does not offer:** account mail `W/lib/server/mail/account-mail-messages.ts:272`,
  `W/lib/server/preset/redirect-update-candidate.ts:33-35`, the 429 page `W/lib/server/rate-limit/page-limit-page.ts:22`,
  `W/account/account-not-found.tsx:27-29`, the translation panel's default `W/lib/server/translations/translation-requests.ts:239,278`.
- Also read the list: `W/lib/server/mail/lead-notification.ts:191`, `W/account/return-path.ts:44`, `W/contact/contact-screen.tsx:406`.
- The translation panel (`W/staff/translations/*`, `W/lib/server/translations/*`) uses the whole list; whether it should narrow is a
  product choice the plan does not state.

### 2c. A second root layout
- **Supported; no existing route has to move, and §5.1's fallback (non-localized path, locale as a parameter) is not needed.** measured: `app/[locale]/layout` and `app/(platform)/[locale]/signup/layout` built and
  served side by side with the same segment name.
- **`app/[locale]/layout.tsx` is a root layout today**, and so is `app/internal/layout.tsx`; there is no `app/layout.tsx`.
  doc-quoted: "Any layout without a `layout.js` above it is a root layout." (`D/03-file-conventions/layout.md:142`)
- **`/ro/signup` goes to the sign-up page**, not to `[locale]/[...unmatched]`. measured.
- **Conflict only for the same final path.** doc-quoted: "Routes in different groups should not resolve to the same URL path."
  (`D/03-file-conventions/route-groups.md:31`). measured: a duplicate `plain` page in both groups fails the build.
- The docs' note about the home route `/` (`route-groups.md:32`) does not bite: `/` has no page and is redirected by the proxy.
- **The route exists on every host.** The host rule must be in `proxy.ts` and again in the sign-up pages and handlers.
- **not-found:**
  - An unknown path under `/ro/signup/` falls to the **tenant** catch-all, whose layout resolves an organization, so the proxy must
    404 it first on the sign-up host. measured: a 404 with Next's bare page; that the catch-all answers it is inference
    (it is the only matching route).
  - `notFound()` inside sign-up gives 404 with Next's bare page. Add `signup/not-found.tsx` (inference: it then renders in that layout).
- **global-error:** one file for the whole app at the root of `app/`; none exists today. Unaffected. `global-not-found` is
  experimental and meant for multiple root layouts (`D/03-file-conventions/not-found.md:49-60`); not needed.
- **generateStaticParams:** the tenant layout's does not apply to the other group. Do not add one to sign-up: measured, a sign-up page
  with it was prerendered and served from cache (`x-nextjs-cache: HIT`), which cannot carry the per-request CSP nonce (inference).
- Moving between the two layouts is a full page load (`layout.md:145`).

### 2d. Messages on the sign-up host
- `request.ts` takes the locale from `next/root-params` (`W/i18n/request.ts:27`), not from next-intl's header, so it works where
  next-intl's middleware is skipped. The sign-up `[locale]` is a root param too. measured.
- It then **always** calls `resolveRequestOrganization()` (`:53-63`). With no fallback, an unmapped sign-up host is `notFound()`.
- `NextIntlClientProvider` calls it for each of `formats`, `locale`, `messages`, `now`, `timeZone` left out
  (`NI/react-server/NextIntlClientProviderServer.js:20-31`). measured: all five given, 0 config calls; none given, 1 call.
- **Files only is possible, two ways:**
  - **A, recommended:** a branch in `request.ts`, before the resolver, for the host `PLATFORM_SIGNUP_HOST`, returning the deployed file.
    It covers `getTranslations`, metadata and the provider. Reading the host also keeps the route dynamic.
  - **B:** no `request.ts` path at all: five explicit props (`null` counts as given only for `formats` and `messages`), `createTranslator` for server text, and `await connection()`. One stray
    `getTranslations` brings the resolver back; W5-2's zero-calls test would catch it.
- `deployedCatalogueOf(locale)` already returns the files (`W/lib/server/translations/translation-deployed.ts:40`).
  Do not reuse `loadDeployedMessagesAfterDirectoryFailure`: it logs a directory failure (`effective-messages.ts:629-635`).
- The verification mail needs the same care: `loadEffectiveMessages` takes an organization (`effective-messages.ts:551-556`).

### 2e. Proxy runtime and shared memory
- **Node.js, and not configurable.** doc-quoted: "Proxy defaults to using the Node.js runtime." (`D/03-file-conventions/proxy.md:257`).
  Under `next start` it is `require`d into the server process (`N/server/next-server.js:1101-1109, 1220-1230`).
- It can hold memory across requests; the repo already does (`W/proxy.ts:116, 209`).
- **At least two module instances in one process; neither the page nor the proxy shares the route handlers'.** measured after a route handler set a value (same pid throughout):

| Reader | Module-scope value | `globalThis[Symbol.for(..)]` |
| --- | --- | --- |
| Another route handler | seen | seen |
| Page | **not seen** | seen |
| Proxy | **not seen** | seen |

- Today's directory and its host cache are module scope (`W/lib/server/organization/organization-directory-instance.ts:6`;
  `host-resolution-cache.ts:20`, 30 s, 500 hosts), so there are already separate copies.
- **Pattern to copy:** `W/lib/server/price-stores.ts:132-154` (`Symbol.for` key on `globalThis`). **Share plain data only**: class
  instances fail `instanceof` across module graphs (`W/lib/server/translations/translation-stores.ts:41-49`).
- **Limit:** Next warns that in the proxy "you should not attempt relying on shared modules or globals" (`proxy.md:19`). On a hosted
  platform the proxy and handlers may be separate processes (inference; not measured). `invalidate` is therefore an optimization, and
  §5.4 step 4's miss path is what makes a new host resolve. That path must run in the proxy too, or the proxy 404s first.

## 3. Still open
1. The origin's `Host` behind a proxied record (1d): observe at E4.
2. siteverify's `hostname` for a subdomain (1c): observe one answer.
3. Process sharing on the real deployment (2e).
