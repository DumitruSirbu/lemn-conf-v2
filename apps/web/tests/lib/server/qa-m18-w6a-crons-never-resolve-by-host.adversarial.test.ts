import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// M18 W6a plan section 5.5 (c): no function reachable from a cron resolves by host. `backup-never-resolves-by-host.test.ts`
// holds the price-dashboard backup to a list inside `lib/server`; this walks EVERY import under `src` from each of the
// five cron routes, and names the modules that tell an organization from a request. A module that reads `headers()` is
// named too: it is the one primitive every such module ends in, so a module written after this list was.

const SOURCE_ROOT = resolve(__dirname, "../../../src");
const CRON_ROUTES = [
  "app/api/cron/backup-designs/route.ts",
  "app/api/cron/backup-presets/route.ts",
  "app/api/cron/backup-price-dashboard/route.ts",
  "app/api/cron/prune-rate-limits/route.ts",
  "app/api/cron/staff-change-digest/route.ts",
];

const RESOLVES_BY_HOST = [
  "lib/server/organization/request-organization.ts",
  "lib/server/price-stores-of-request.ts",
  "lib/server/active-price-book.ts",
  "lib/server/price-dashboard/new-kitchen-defaults.ts",
  "lib/server/price-notice.ts",
  "lib/server/price-dashboard/deletion-facts.ts",
  "lib/server/price-dashboard/admitted-page-reads.ts",
  "lib/server/price-dashboard/admitted-failure.ts",
];

/**
 * What a route is known to reach without calling. The digest reaches `active-price-book.ts` through
 * `translation-created-rows.ts`, which imports its pure `parseStoredBook`; that module now also holds the request-entry
 * default of `readActivePriceBook`, so the import pulls `price-stores-of-request.ts` and `request-organization.ts` (and
 * `next/headers`) into the digest's graph. No call site of `readActivePriceBook`, `requestOrganizationId`, `priceStoresOfRequest` or
 * `resolveRequestOrganization` lies in the digest's 66 reached modules but their own definitions (read 2026-12-13; W6b's
 * `loadEffectiveMessages(organization)` is to end the import). Pinned exactly, so a second module of the list reaching the digest turns this red.
 */
const KNOWN_STATIC_REACH: Readonly<Record<string, readonly string[]>> = {
  "app/api/cron/staff-change-digest/route.ts": [
    "lib/server/active-price-book.ts",
    "lib/server/organization/request-organization.ts",
    "lib/server/price-stores-of-request.ts",
  ],
};

const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;
const SUFFIXES = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

function fileOf(specifier: string, importer: string): string | undefined {
  const base = specifier.startsWith("@/")
    ? join(SOURCE_ROOT, specifier.slice(2))
    : specifier.startsWith(".")
      ? resolve(dirname(importer), specifier)
      : undefined;
  if (base === undefined) return undefined;
  return SUFFIXES.map((suffix) => `${base}${suffix}`).find(
    (path) => /\.tsx?$/.test(path) && existsSync(path),
  );
}

function reachedFrom(entry: string): Map<string, string> {
  const reached = new Map<string, string>();
  const pending = [join(SOURCE_ROOT, entry)];
  for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
    if (reached.has(path)) continue;
    const text = readFileSync(path, "utf8");
    reached.set(path, text);
    for (const [, specifier] of text.matchAll(SPECIFIER)) {
      const next = fileOf(specifier ?? "", path);
      if (next !== undefined) pending.push(next);
    }
  }
  return reached;
}

describe("no cron route reaches a module that tells an organization from a request", () => {
  it.each(CRON_ROUTES.map((route) => [route] as const))("%s", (route) => {
    const reached = reachedFrom(route);
    const hostResolving = [...reached.keys()]
      .map((path) => path.slice(SOURCE_ROOT.length + 1))
      .filter((path) => RESOLVES_BY_HOST.includes(path));
    const readsHeaders = [...reached]
      .filter(([, text]) => /from\s+["']next\/headers["']/.test(text))
      .map(([path]) => path.slice(SOURCE_ROOT.length + 1));

    const known = KNOWN_STATIC_REACH[route] ?? [];

    expect(reached.size).toBeGreaterThanOrEqual(3);
    expect({ hostResolving: hostResolving.sort(), readsHeaders }).toEqual({
      hostResolving: [...known],
      readsHeaders: known.length === 0 ? [] : [...known.slice(1, 2)],
    });
  });
});
