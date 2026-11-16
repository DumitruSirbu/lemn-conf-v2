/**
 * Every file under `src` that asks the customer limits' exemption (ADR 0187), named once for the scans that read the
 * source: the routes that reach a limiter through the helpers, the one route that asks the exemption itself, the
 * services behind the staff reads and the account's own limits, the helpers and the interceptor.
 */

const HELPERS = "limits-unless-exempt";
export const HELPERS_FILE = `lib/server/rate-limit/${HELPERS}.ts`;

interface ExemptRoute {
  /** The unless-exempt helper calls the route makes: one per limiter it reaches. */
  readonly helperCalls: number;
  /** The only rate-limit modules the route may import; any other is a way round the exemption. */
  readonly allowedModules: readonly string[];
}

/** Routes under `app/api`, named relative to it. */
export const EXEMPT_ROUTES: Readonly<Record<string, ExemptRoute>> = {
  "designs/[id]/route.ts": { helperCalls: 2, allowedModules: [HELPERS] },
  "designs/[id]/share/route.ts": { helperCalls: 3, allowedModules: [HELPERS] },
  "designs/[id]/price-notice/route.ts": {
    helperCalls: 1,
    allowedModules: [HELPERS],
  },
  "designs/[id]/price-notice/acknowledge/route.ts": {
    helperCalls: 1,
    allowedModules: [HELPERS],
  },
  "designs/[id]/preset/route.ts": {
    helperCalls: 1,
    allowedModules: [HELPERS, "judge-preset-creation", "rate-limited-response"],
  },
  "account/profile/route.ts": { helperCalls: 1, allowedModules: [HELPERS] },
};

/** The design mint asks the exemption itself, under its own deadline (ADR 0187 decision 4). */
export const MINT_ROUTE = "designs/route.ts";

export const STAFF_READ_SERVICES = [
  "lib/server/price-dashboard/price-dashboard-service.ts",
  "lib/server/staff/staff-kitchens.ts",
  "lib/server/staff/staff-audit-log.ts",
  "lib/server/staff/staff-changed-count.ts",
];

export const OWN_ACCOUNT_SERVICES = [
  "lib/server/account/update-profile.ts",
  "lib/server/account/export-account.ts",
];

/** Relative to `src`, sorted. */
export const FILES_ASKING_THE_EXEMPTION: readonly string[] = [
  ...[...Object.keys(EXEMPT_ROUTES), MINT_ROUTE].map(
    (route) => `app/api/${route}`,
  ),
  ...STAFF_READ_SERVICES,
  ...OWN_ACCOUNT_SERVICES,
  HELPERS_FILE,
  "proxy.ts",
].sort();
