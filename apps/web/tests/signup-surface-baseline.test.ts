import { readdirSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BASELINE_REQUESTS,
  exchangeOf,
  HOST_SCENARIOS,
  rawProxyAnswerOf,
  SIGNUP_VARIABLE_SETTINGS,
  useEnvironment,
} from "./support/signup-surface-baseline";
import type {
  BaselineRequest,
  RecordedDownstream,
  RecordedProxyAnswer,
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
 * and must not change when the sign-up surface is wired, on any host that is not the sign-up host. The second records
 * only that the proxy passed each request on unchanged, which is HEAD's routing and not an invariant: once a sign-up
 * host can be recognised, the three `/{locale}/signup*` pages are expected to be rewritten on the other hosts, and
 * W5-S2 replaces that test (and nothing in the first kind) when it does.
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
    headers: { "content-security-policy": policy, ...extraHeaders },
    body: "",
    requestHeadersPassedOn: {
      "content-security-policy": policy,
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

const REQUESTS_BY_TITLE = BASELINE_REQUESTS.map(
  (baseline) => [titleOf(baseline), baseline] as const,
);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each(HOST_SCENARIOS)("at HEAD, on $name", (scenario) => {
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
      "HEAD ONLY, W5-S2 replaces this: %s is passed on unchanged and never rewritten",
      async (_title, baseline) => {
        const { routing } = await exchangeOf(baseline, scenario.host);

        expect(routing).toEqual({ kind: "pass-on" });
      },
    );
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

    expect(first.headers.get("content-security-policy")).not.toBe(
      second.headers.get("content-security-policy"),
    );
    expect(first.headers.get("x-middleware-request-x-nonce")).toMatch(
      /^[A-Za-z0-9+/=]{20,}$/,
    );
    expect(await exchangeOf(signUpPage, scenario.host)).toEqual(
      await exchangeOf(signUpPage, scenario.host),
    );
  });
});

describe("the route tree at HEAD", () => {
  const APP_DIRECTORY = join(import.meta.dirname, "../src/app");
  const ROUTE_FILES = /(^|\/)(page\.tsx|route\.ts)$/;

  it("holds no page or route handler under a `signup` segment, so every sign-up address falls to a catch-all", () => {
    const entries = readdirSync(APP_DIRECTORY, { recursive: true }).map(String);

    const signUpRoutes = entries.filter(
      (entry) =>
        ROUTE_FILES.test(entry) &&
        entry.split("/").some((segment) => segment === "signup"),
    );

    expect(signUpRoutes).toEqual([]);
  });

  it("holds the two catch-alls those addresses fall to", () => {
    const entries = readdirSync(APP_DIRECTORY, { recursive: true }).map(String);

    expect(entries).toContain("[locale]/[...unmatched]/page.tsx");
    expect(entries).toContain("api/[...unmatched]/route.ts");
  });
});
