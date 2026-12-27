import { readdirSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BASELINE_REQUESTS,
  exchangeOf,
  HOST_SCENARIOS,
  LIVE_POLICY_HEADER,
  rawProxyAnswerOf,
  REQUEST_POLICY_HEADER,
  ROMANIAN_ONLY_HOST,
  ROMANIAN_ONLY_SCENARIO,
  SIGNUP_VARIABLE_SETTINGS,
  useEnvironment,
} from "./support/signup-surface-baseline";
import type {
  BaselineRequest,
  RecordedDownstream,
  RecordedProxyAnswer,
  RecordedRouting,
} from "./support/signup-surface-baseline";

/**
 * M23 W5-S2, part 1: what every request of the plan's section 4.4 baseline answers at HEAD, before the sign-up surface
 * exists, on Lemnaria's host with no host source and with the host source `host`, and on another tenant's host. The
 * expected answers below are written out and were read from the code at `1076e83c`; none is computed from the code
 * under test. Each request goes through `proxy()`, then through the route tree's own answer to what the proxy passed
 * on: the `api/[...unmatched]` handler for an `/api/signup/*` address, and the `[locale]/[...unmatched]` page function
 * for a `/{locale}/signup*` address (found at the path the proxy chose, and not at all when the proxy answered itself).
 * A page's rendered 404 document and the account login page's body are not reachable in a unit test, so for those the
 * proxy's answer is what is recorded, and the title of each test says so.
 *
 * Two kinds of test, on purpose. The first records what a browser is sent, what the page is handed and which route
 * answers: an invariant (SU-1) that is replayed with every sign-up variable set or unset (`SIGNUP_VARIABLE_SETTINGS`)
 * and did not change when the sign-up surface was wired, on any host that is not the sign-up host. The second records
 * how the proxy hands each request on, which is the one thing W5-S2 changed (plan section 3a, A3): the three
 * `/{locale}/signup*` pages are rewritten to the same path with `signup` replaced by `_unmatched`, and the exact
 * target is written out. At HEAD (`4839c1f3`) that test asserted a pass-on for all eight requests.
 */

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));

const SITE_POLICY =
  "default-src 'self'; script-src 'self' 'nonce-NONCE' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; media-src 'self'; " +
  "manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; " +
  "frame-src 'none'; upgrade-insecure-requests; report-uri /api/csp-reports";
const CHALLENGE_POLICY = SITE_POLICY.replace(
  "frame-src 'none'",
  "frame-src https://challenges.cloudflare.com",
);

const PASSED_ON_WITH_NO_BODY = 200;

/** What `proxy()` sends a browser and hands the page for a request it passes on, under the page policy it names. */
function passedOnAnswer(
  host: string,
  { policy, isWrite }: { policy: string; isWrite: boolean },
  extraHeaders: Record<string, string> = {},
): RecordedProxyAnswer {
  return {
    status: PASSED_ON_WITH_NO_BODY,
    headers: { [LIVE_POLICY_HEADER]: policy, ...extraHeaders },
    body: "",
    requestHeadersPassedOn: {
      [REQUEST_POLICY_HEADER]: policy,
      host,
      "x-nonce": "NONCE",
      ...(isWrite ? { "content-type": "application/json" } : {}),
    },
  };
}

const CATCH_ALL_PAGE: RecordedDownstream = {
  kind: "catch-all-page-ends-in-not-found",
};
const UNMATCHED_API_ANSWER: RecordedDownstream = {
  kind: "unmatched-api-handler",
  answer: { status: 404, headers: { "cache-control": "no-store" }, body: "" },
};

interface ExpectedExchange {
  readonly proxy: RecordedProxyAnswer;
  readonly downstream: RecordedDownstream;
}

/** The answer of each request, by its label, on `host`: the same on every host and under every variable setting. */
function expectedExchange(label: string, host: string): ExpectedExchange {
  switch (label) {
    case "GET /ro/signup":
    case "GET /ro/signup/verify":
    case "GET /ru/signup/x":
      return {
        proxy: passedOnAnswer(host, { policy: SITE_POLICY, isWrite: false }),
        downstream: CATCH_ALL_PAGE,
      };
    case "GET /api/signup/availability":
      return {
        proxy: passedOnAnswer(host, { policy: SITE_POLICY, isWrite: false }),
        downstream: UNMATCHED_API_ANSWER,
      };
    case "POST /api/signup/availability":
    case "POST /api/signup/submit":
    case "POST /api/signup/verify/confirm":
      return {
        proxy: passedOnAnswer(host, { policy: SITE_POLICY, isWrite: true }),
        downstream: UNMATCHED_API_ANSWER,
      };
    case "GET /ro/account/login":
      return {
        proxy: passedOnAnswer(
          host,
          { policy: CHALLENGE_POLICY, isWrite: false },
          {
            "cache-control": "private, no-store",
            "x-robots-tag": "noindex, nofollow",
          },
        ),
        downstream: { kind: "page-body-not-reachable" },
      };
    default:
      throw new Error(`no expected answer is written for "${label}"`);
  }
}

/** How the proxy hands each request on (plan section 3a, A3): the three pages rewrite `signup` to `_unmatched`. */
function expectedRouting(label: string): RecordedRouting {
  switch (label) {
    case "GET /ro/signup":
      return { kind: "rewrite", pathname: "/ro/_unmatched" };
    case "GET /ro/signup/verify":
      return { kind: "rewrite", pathname: "/ro/_unmatched/verify" };
    case "GET /ru/signup/x":
      return { kind: "rewrite", pathname: "/ru/_unmatched/x" };
    default:
      return { kind: "pass-on" };
  }
}

function titleOf(baseline: BaselineRequest): string {
  const { label, path } = baseline;
  if (path.startsWith("/api/")) {
    return `${label}: proxy answer, then the unmatched-api handler's empty 404`;
  }
  if (path.endsWith("/account/login")) {
    return `${label}: proxy answer only (the rendered page body is not reachable in a unit test)`;
  }
  return `${label}: proxy answer, then the catch-all page ends in notFound() (the rendered 404 document is not reachable in a unit test)`;
}

function requestNamed(label: string): BaselineRequest {
  const found = BASELINE_REQUESTS.find((baseline) => baseline.label === label);
  if (found === undefined) throw new Error(`no baseline request "${label}"`);
  return found;
}

const REQUESTS_BY_TITLE = BASELINE_REQUESTS.map(
  (baseline) => [titleOf(baseline), baseline] as const,
);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each(HOST_SCENARIOS)("baseline, on $name", (scenario) => {
  describe.each(SIGNUP_VARIABLE_SETTINGS)("with $name", (setting) => {
    beforeEach(() => {
      useEnvironment(scenario, setting);
    });

    it.each(REQUESTS_BY_TITLE)("%s", async (_title, baseline) => {
      const { proxy, downstream } = await exchangeOf(baseline, scenario.host);

      expect({ proxy, downstream }).toEqual(
        expectedExchange(baseline.label, scenario.host),
      );
    });

    it.each(REQUESTS_BY_TITLE)(
      "%s: routing marker, a rewrite of the second segment for a sign-up page and a pass-on otherwise",
      async (_title, baseline) => {
        const { routing } = await exchangeOf(baseline, scenario.host);

        expect(routing).toEqual(expectedRouting(baseline.label));
      },
    );
  });
});

describe(`baseline, on ${ROMANIAN_ONLY_SCENARIO.name}`, () => {
  describe.each(SIGNUP_VARIABLE_SETTINGS)("with $name", (setting) => {
    beforeEach(() => {
      useEnvironment(ROMANIAN_ONLY_SCENARIO, setting);
    });

    it("GET /ru/signup/x: the language rule answers 307 to the same path in Romanian, before any routing", async () => {
      const baseline = requestNamed("GET /ru/signup/x");

      const recorded = await exchangeOf(baseline, ROMANIAN_ONLY_HOST);

      expect(recorded).toEqual({
        proxy: {
          status: 307,
          headers: {
            [LIVE_POLICY_HEADER]: SITE_POLICY,
            location: `https://${ROMANIAN_ONLY_HOST}/ro/signup/x`,
          },
          body: "",
          requestHeadersPassedOn: undefined,
        },
        routing: { kind: "answered-by-proxy" },
        downstream: { kind: "not-reached" },
      });
    });
  });
});

describe("the recording itself", () => {
  const [scenario] = HOST_SCENARIOS;
  const [setting] = SIGNUP_VARIABLE_SETTINGS;
  const [signUpPage] = BASELINE_REQUESTS;

  beforeEach(() => {
    if (scenario === undefined || setting === undefined) {
      throw new Error("the baseline has no scenario");
    }
    useEnvironment(scenario, setting);
  });

  it("is made of answers whose nonces differ, so the normal form hides one fresh value and nothing else", async () => {
    if (scenario === undefined || signUpPage === undefined) {
      throw new Error("the baseline has no request");
    }

    const first = await rawProxyAnswerOf(signUpPage, scenario.host);
    const second = await rawProxyAnswerOf(signUpPage, scenario.host);

    expect(first.headers.get(LIVE_POLICY_HEADER)).not.toBe(
      second.headers.get(LIVE_POLICY_HEADER),
    );
    expect(first.headers.get("x-middleware-request-x-nonce")).toMatch(
      /^[A-Za-z0-9+/=]{20,}$/,
    );
    expect(await exchangeOf(signUpPage, scenario.host)).toEqual(
      await exchangeOf(signUpPage, scenario.host),
    );
  });
});

describe("the route tree", () => {
  const APP_DIRECTORY = join(import.meta.dirname, "../src/app");
  const ROUTE_FILES = /(^|\/)(page\.tsx|route\.ts)$/;

  it("holds the two pages and four route handlers under a `signup` segment: the availability, submit and two verify routes, which answer as the catch-all off the sign-up host, and the form and confirmation pages, which the proxy rewrites away from every other host", () => {
    const entries = readdirSync(APP_DIRECTORY, { recursive: true }).map(String);

    const signUpRoutes = entries.filter(
      (entry) =>
        ROUTE_FILES.test(entry) &&
        entry.split("/").some((segment) => segment === "signup"),
    );

    expect(signUpRoutes.sort()).toEqual([
      "(platform)/[locale]/signup/page.tsx",
      "(platform)/[locale]/signup/verify/page.tsx",
      "api/signup/availability/route.ts",
      "api/signup/submit/route.ts",
      "api/signup/verify/confirm/route.ts",
      "api/signup/verify/read/route.ts",
    ]);
  });

  it("holds the two catch-alls those addresses fall to", () => {
    const entries = readdirSync(APP_DIRECTORY, { recursive: true }).map(String);

    expect(entries).toContain("[locale]/[...unmatched]/page.tsx");
    expect(entries).toContain("api/[...unmatched]/route.ts");
  });
});
