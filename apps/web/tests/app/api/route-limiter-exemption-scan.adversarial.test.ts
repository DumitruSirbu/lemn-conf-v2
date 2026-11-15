import { describe, expect, it } from "vitest";

import {
  routeNames,
  sourceOf,
  sourceUnderSrc,
} from "../../support/route-source-scan";

/**
 * A route handler reaches a customer limiter only through `limits-unless-exempt` (ADR 0187 decisions 2 to 4), so that an
 * exempt session is never judged or counted. The scan reads the text of every `route.ts` under `app/api`; it is not
 * transitive, so a judge reached through a module under `lib/` is not caught, and the sign-in, account-protection,
 * contact and CSP-report limiters are outside the names it looks for (ADR 0187 keeps them for everyone).
 */

const HELPERS = "limits-unless-exempt";
const HELPERS_FILE = `lib/server/rate-limit/${HELPERS}.ts`;

interface ExemptRoute {
  /** The unless-exempt helper calls the route makes: one per limiter it reaches. */
  readonly helperCalls: number;
  /** The only rate-limit modules the route may import; any other is a way round the exemption. */
  readonly allowedModules: readonly string[];
}

const EXEMPT_ROUTES: Readonly<Record<string, ExemptRoute>> = {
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
};

const STAFF_KEEP_PUBLIC_PRESET_READS =
  "owner 2026-11-15: staff keep the customer limit on public preset reads (ADR 0187)";

/** Routes that name a judge directly, each for a stated reason. */
const JUDGES_NAMED_ON_PURPOSE: Readonly<Record<string, string>> = {
  "designs/route.ts":
    "the mint asks the exemption itself, under its own deadline (ADR 0187 decision 4)",
  "account/kitchens/route.ts":
    "client-only: gated on design.read.own, which only a client holds (ADR 0187)",
  "presets/route.ts": STAFF_KEEP_PUBLIC_PRESET_READS,
  "presets/[id]/image/route.ts": STAFF_KEEP_PUBLIC_PRESET_READS,
  "account/profile/route.ts":
    "ADR 0187 exempts it, but it still judges directly until that change lands; delete this entry with it",
};

const RATE_LIMIT_MODULE = /@\/lib\/server\/rate-limit\/([a-z-]+)"/g;
const HELPER_CALL = /\brefusalOf(Read|Save|ShareWrite)LimitUnlessExempt\(/g;
const PRESET_CREATION_CAP_CALL = /\brefusalOfPresetCreationCap\(/g;
/** The judges and refusals under the helpers: naming one in a route is a limiter reached without the exemption. */
const JUDGE_LEVEL_NAMES =
  /\b(judge(Preset)?(Read|Save|ShareWrite|Mint)Request|judgeShareWrite|judgeBlockBucket|enforceRateLimit|refusalOfWriteLimit|refusalOf(Read|PresetRead|Save|ShareWrite)Limit)\b/;

const routes = routeNames();

describe("the scan reads every route handler", () => {
  it("finds the routes it expects, so it is not scanning nothing", () => {
    expect(routes).toEqual(
      expect.arrayContaining([
        ...Object.keys(EXEMPT_ROUTES),
        ...Object.keys(JUDGES_NAMED_ON_PURPOSE),
      ]),
    );
  });

  it("every route in either table still exists", () => {
    const named = [
      ...Object.keys(EXEMPT_ROUTES),
      ...Object.keys(JUDGES_NAMED_ON_PURPOSE),
    ];

    expect(named.filter((route) => !routes.includes(route))).toEqual([]);
  });
});

describe("a route names no judge, guard or direct refusal, but those it names on purpose", () => {
  it("no other route under app/api does", () => {
    const offenders = routes.filter(
      (route) =>
        JUDGES_NAMED_ON_PURPOSE[route] === undefined &&
        JUDGE_LEVEL_NAMES.test(sourceOf(route)),
    );

    expect(offenders).toEqual([]);
  });

  it.each(Object.entries(JUDGES_NAMED_ON_PURPOSE))(
    "%s still names one, so its entry is still owed (%s)",
    (route) => {
      expect(JUDGE_LEVEL_NAMES.test(sourceOf(route))).toBe(true);
    },
  );
});

describe("the routes under the exemption ask it at each limiter they reach", () => {
  it.each(Object.entries(EXEMPT_ROUTES))(
    "%s imports no rate-limit module beyond the ones it needs",
    (route, { allowedModules }) => {
      const imported = [...sourceOf(route).matchAll(RATE_LIMIT_MODULE)].map(
        ([, moduleName]) => moduleName ?? "",
      );

      expect(imported.filter((name) => !allowedModules.includes(name))).toEqual(
        [],
      );
    },
  );

  it.each(Object.entries(EXEMPT_ROUTES))(
    "%s calls the unless-exempt helpers once per limiter it reaches",
    (route, { helperCalls }) => {
      expect([...sourceOf(route).matchAll(HELPER_CALL)]).toHaveLength(
        helperCalls,
      );
    },
  );

  it("the preset save route asks the day's creation cap directly, once: staff stay under it", () => {
    const source = sourceOf("designs/[id]/preset/route.ts");

    expect([...source.matchAll(PRESET_CREATION_CAP_CALL)]).toHaveLength(1);
  });
});

describe("the public preset reads give staff the customer limit", () => {
  const EXEMPTION_MODULE =
    /@\/lib\/server\/rate-limit\/(limits-unless-exempt|limit-exemption)"/;

  it.each(["presets/route.ts", "presets/[id]/image/route.ts"])(
    "%s imports neither the unless-exempt helpers nor the exemption",
    (route) => {
      expect(sourceOf(route)).not.toMatch(EXEMPTION_MODULE);
    },
  );
});

describe("the helpers file", () => {
  const helpers = sourceUnderSrc(HELPERS_FILE);

  it("is where the three wrapped refusals are imported and called", () => {
    for (const name of [
      "refusalOfReadLimit",
      "refusalOfSaveLimit",
      "refusalOfShareWriteLimit",
    ]) {
      expect(helpers, name).toMatch(new RegExp(`\\b${name}\\(`));
    }
  });

  it("asks one exemption check, which refuses a cross-site request before it reads the session cookie", () => {
    const asks = [...helpers.matchAll(/\blimitExemptionOf\(/g)];

    expect(asks).toHaveLength(1);
    expect(helpers.indexOf("!isCrossSiteRequest(request)")).toBeGreaterThan(-1);
    expect(helpers.indexOf("!isCrossSiteRequest(request)")).toBeLessThan(
      asks[0]?.index ?? 0,
    );
  });
});
