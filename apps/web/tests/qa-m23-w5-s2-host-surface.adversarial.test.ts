import { readFileSync } from "node:fs";

import { fc } from "@fast-check/vitest";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import LocaleLayout from "../src/app/[locale]/layout";
import { normalizedHostOrUndefined } from "../src/lib/server/organization/organization-of-request";
import {
  judgeSignUpRequest,
  listedSignUpPages,
  unmatchedPathOf,
} from "../src/lib/server/signup/signup-surface";
import { cspResponseHeaderName } from "../src/lib/security-headers";
import { config, proxy } from "../src/proxy";
import { countingDirectory } from "./lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "./lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "./support/request-world";
import {
  APPLICATION_DATABASE_PLACEHOLDER,
  baselineDirectory,
  exchangeOf,
  LEMNARIA_HOST,
  PROVISIONING_DATABASE_PLACEHOLDER,
  ROMANIAN_ONLY_HOST,
  routingOf,
  SIGNUP_HOST_VALUE,
  SIGNUP_VARIABLE_SETTINGS,
  TENANT_APEX_VALUE,
  TENANT_HOST,
  useBaselineDirectoryAndSettings,
} from "./support/signup-surface-baseline";

vi.mock("next-intl/server", () => ({ getTranslations: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));

/**
 * M23 W5-S2, adversarial QA (plan section 3 D1 to D4, section 3a A1 to A8, section 4.4, SU-1, SU-2, SU-9, section 14's
 * W5-S2 row). Written against the production files only: every expected answer below is written out or comes from the
 * platform (`URL`, `decodeURIComponent`), never from `signup-surface.ts`. What a unit test cannot see (Next's own router
 * and `x-forwarded-proto`) was measured on two production builds and is reported, not asserted, here.
 */

const SIGNUP_HOST = SIGNUP_HOST_VALUE;
const UNRELATED_HOST = "stranger.example";
const ENFORCED_POLICY_HEADER = cspResponseHeaderName("enforce").toLowerCase();

// ---------------------------------------------------------------------------------------------------------------------
// The 108 combinations of section 4.4, as a literal table: 36 rows of (source, sign-up host, apex) times 3 provisioning
// states, each row naming the column of section 4.4 that applies. Nothing here is computed.
// ---------------------------------------------------------------------------------------------------------------------

type Column =
  | "503 for everything"
  | "as at HEAD"
  | "empty 404 on the sign-up host"
  | "the four handlers only";
type ProvisioningState = "configured" | "not configured" | "mismatch";

interface Row {
  readonly source: string | undefined;
  readonly signUpHost: string | undefined;
  readonly apex: string | undefined;
  readonly column: Column;
}

const MALFORMED_SIGN_UP_HOST = "Signup.Tenants!";
const ONE_LABEL_APEX = "tenants";

const row = (
  source: string | undefined,
  signUpHost: string | undefined,
  apex: string | undefined,
  column: Column,
): Row => ({ source, signUpHost, apex, column });

const SOURCE_ABSENT_ROWS: readonly Row[] = [
  row(undefined, undefined, undefined, "as at HEAD"),
  row(undefined, undefined, ONE_LABEL_APEX, "as at HEAD"),
  row(undefined, undefined, TENANT_APEX_VALUE, "as at HEAD"),
  row(undefined, "", undefined, "as at HEAD"),
  row(undefined, "", ONE_LABEL_APEX, "as at HEAD"),
  row(undefined, "", TENANT_APEX_VALUE, "as at HEAD"),
  row(undefined, MALFORMED_SIGN_UP_HOST, undefined, "as at HEAD"),
  row(undefined, MALFORMED_SIGN_UP_HOST, ONE_LABEL_APEX, "as at HEAD"),
  row(undefined, MALFORMED_SIGN_UP_HOST, TENANT_APEX_VALUE, "as at HEAD"),
  row(undefined, SIGNUP_HOST, undefined, "as at HEAD"),
  row(undefined, SIGNUP_HOST, ONE_LABEL_APEX, "as at HEAD"),
  row(undefined, SIGNUP_HOST, TENANT_APEX_VALUE, "as at HEAD"),
];

const SOURCE_HOST_ROWS: readonly Row[] = [
  row("host", undefined, undefined, "as at HEAD"),
  row("host", undefined, ONE_LABEL_APEX, "as at HEAD"),
  row("host", undefined, TENANT_APEX_VALUE, "as at HEAD"),
  row("host", "", undefined, "as at HEAD"),
  row("host", "", ONE_LABEL_APEX, "as at HEAD"),
  row("host", "", TENANT_APEX_VALUE, "as at HEAD"),
  row("host", MALFORMED_SIGN_UP_HOST, undefined, "as at HEAD"),
  row("host", MALFORMED_SIGN_UP_HOST, ONE_LABEL_APEX, "as at HEAD"),
  row("host", MALFORMED_SIGN_UP_HOST, TENANT_APEX_VALUE, "as at HEAD"),
  row("host", SIGNUP_HOST, undefined, "empty 404 on the sign-up host"),
  row("host", SIGNUP_HOST, ONE_LABEL_APEX, "empty 404 on the sign-up host"),
  row("host", SIGNUP_HOST, TENANT_APEX_VALUE, "the four handlers only"),
];

const SOURCE_MISCONFIGURED_ROWS: readonly Row[] = [
  row("forwarded", undefined, undefined, "503 for everything"),
  row("forwarded", undefined, ONE_LABEL_APEX, "503 for everything"),
  row("forwarded", undefined, TENANT_APEX_VALUE, "503 for everything"),
  row("forwarded", "", undefined, "503 for everything"),
  row("forwarded", "", ONE_LABEL_APEX, "503 for everything"),
  row("forwarded", "", TENANT_APEX_VALUE, "503 for everything"),
  row("forwarded", MALFORMED_SIGN_UP_HOST, undefined, "503 for everything"),
  row(
    "forwarded",
    MALFORMED_SIGN_UP_HOST,
    ONE_LABEL_APEX,
    "503 for everything",
  ),
  row(
    "forwarded",
    MALFORMED_SIGN_UP_HOST,
    TENANT_APEX_VALUE,
    "503 for everything",
  ),
  row("forwarded", SIGNUP_HOST, undefined, "503 for everything"),
  row("forwarded", SIGNUP_HOST, ONE_LABEL_APEX, "503 for everything"),
  row("forwarded", SIGNUP_HOST, TENANT_APEX_VALUE, "503 for everything"),
];

const PROVISIONING_STATES: readonly ProvisioningState[] = [
  "configured",
  "not configured",
  "mismatch",
];

const ROWS: readonly Row[] = [
  ...SOURCE_ABSENT_ROWS,
  ...SOURCE_HOST_ROWS,
  ...SOURCE_MISCONFIGURED_ROWS,
];

interface Combination extends Row {
  readonly provisioning: ProvisioningState;
}

const COMBINATIONS: readonly Combination[] = ROWS.flatMap((each) =>
  PROVISIONING_STATES.map((provisioning) => ({ ...each, provisioning })),
);

function provisioningUrlOf(state: ProvisioningState): string | undefined {
  if (state === "not configured") return undefined;
  return state === "configured"
    ? PROVISIONING_DATABASE_PLACEHOLDER
    : "postgres://provisioning:placeholder@database.baseline.invalid/another";
}

function useCombination(combination: Combination): void {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TRUSTED_HOST_SOURCE", combination.source);
  vi.stubEnv("CLIENT_NETWORK_SOURCE", undefined);
  vi.stubEnv("PLATFORM_SIGNUP_HOST", combination.signUpHost);
  vi.stubEnv("TENANT_APEX", combination.apex);
  vi.stubEnv("DATABASE_URL", APPLICATION_DATABASE_PLACEHOLDER);
  vi.stubEnv(
    "PROVISIONING_DATABASE_URL",
    provisioningUrlOf(combination.provisioning),
  );
}

const ALL_SET: Combination = {
  source: "host",
  signUpHost: SIGNUP_HOST,
  apex: TENANT_APEX_VALUE,
  provisioning: "configured",
  column: "the four handlers only",
};

// ---------------------------------------------------------------------------------------------------------------------
// Asking the proxy
// ---------------------------------------------------------------------------------------------------------------------

interface AskOptions {
  readonly method?: string;
  readonly headers?: Record<string, string>;
  /** The host of the request's own URL, which the rewrite's target is written under; the `Host` header is separate. */
  readonly urlHost?: string;
}

function requestAt(
  path: string,
  host: string | undefined,
  {
    method = "GET",
    headers = {},
    urlHost = "request.example",
  }: AskOptions = {},
): NextRequest {
  const request = new NextRequest(new URL(path, `https://${urlHost}`), {
    method,
    headers,
  });
  request.headers.delete("host");
  if (host !== undefined) request.headers.set("host", host);
  return request;
}

function answerOf(
  path: string,
  host: string | undefined,
  options: AskOptions = {},
): Promise<Response> {
  return Promise.resolve(proxy(requestAt(path, host, options)));
}

type Outcome =
  | "empty 404"
  | "empty 503"
  | "passed on"
  | "307 to the Romanian page"
  | `rewritten to ${string}`;

async function outcomeOf(answer: Response): Promise<Outcome> {
  const routing = routingOf(answer);
  if (routing.kind === "rewrite") return `rewritten to ${routing.pathname}`;
  if (routing.kind === "pass-on") return "passed on";
  if (answer.status === 307) return "307 to the Romanian page";
  expect(await answer.text()).toBe("");
  if (answer.status === 404) return "empty 404";
  if (answer.status === 503) return "empty 503";
  throw new Error(`an answer of ${String(answer.status)} is no outcome`);
}

let directory: CountingDirectory;

beforeEach(() => {
  useBaselineDirectoryAndSettings();
  directory = countingDirectory(baselineDirectory());
  useOrganizationDirectory(directory);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the 108 combinations of section 4.4 are a literal, exhaustive table", () => {
  it("has 108 distinct tuples, 36 rows by 3 provisioning states", () => {
    const keys = COMBINATIONS.map((each) =>
      JSON.stringify([
        each.source,
        each.signUpHost,
        each.apex,
        each.provisioning,
      ]),
    );

    expect(COMBINATIONS).toHaveLength(108);
    expect(new Set(keys).size).toBe(108);
  });

  it("covers every value of every axis, and the four columns in the counts section 4.4 implies", () => {
    const valuesOf = (pick: (each: Combination) => string | undefined) =>
      new Set(COMBINATIONS.map(pick));
    expect(valuesOf((each) => each.source)).toEqual(
      new Set([undefined, "host", "forwarded"]),
    );
    expect(valuesOf((each) => each.signUpHost)).toEqual(
      new Set([undefined, "", MALFORMED_SIGN_UP_HOST, SIGNUP_HOST]),
    );
    expect(valuesOf((each) => each.apex)).toEqual(
      new Set([undefined, ONE_LABEL_APEX, TENANT_APEX_VALUE]),
    );
    const count = (column: Column) =>
      COMBINATIONS.filter((each) => each.column === column).length;
    expect(count("503 for everything")).toBe(36);
    expect(count("as at HEAD")).toBe(63);
    expect(count("empty 404 on the sign-up host")).toBe(6);
    expect(count("the four handlers only")).toBe(3);
  });
});

describe("at the proxy, over the 108 combinations", () => {
  interface Ask {
    readonly path: string;
    readonly method: string;
  }

  const ASKS: readonly Ask[] = [
    { path: "/api/signup/submit", method: "POST" },
    { path: "/api/signup/verify/confirm", method: "POST" },
    { path: "/ro/signup", method: "GET" },
    { path: "/ro/signup/x", method: "GET" },
    { path: "/ru/signup", method: "GET" },
    { path: "/ro/account/login", method: "GET" },
  ];

  /** What an unrecognised host answers, as at HEAD (A3, A4): sign-up addresses are rewritten, the rest is passed on. */
  const AS_AT_HEAD: Readonly<Record<string, Outcome>> = {
    "/api/signup/submit": "passed on",
    "/api/signup/verify/confirm": "passed on",
    "/ro/signup": "rewritten to /ro/_unmatched",
    "/ro/signup/x": "rewritten to /ro/_unmatched/x",
    "/ru/signup": "rewritten to /ru/_unmatched",
    "/ro/account/login": "passed on",
  };

  function expectedOn(
    host: "sign-up host" | "tenant host",
    column: Column,
    { path }: Ask,
  ): Outcome {
    if (column === "503 for everything") return "empty 503";
    const isHandler = path.startsWith("/api/signup/");
    if (host === "sign-up host" && column === "empty 404 on the sign-up host") {
      return "empty 404";
    }
    if (host === "sign-up host" && column === "the four handlers only") {
      return outcomeOnTheSignUpHost(path, isHandler);
    }
    return AS_AT_HEAD[path] ?? "passed on";
  }

  /** The form page is listed (W5-S4b): it is passed on, its Russian twin goes to it, and every other path is refused. */
  function outcomeOnTheSignUpHost(path: string, isHandler: boolean): Outcome {
    if (isHandler || path === "/ro/signup") return "passed on";
    return path === "/ru/signup" ? "307 to the Romanian page" : "empty 404";
  }

  it.each(COMBINATIONS)(
    "answers as the column says: %j",
    async (combination) => {
      useCombination(combination);

      for (const ask of ASKS) {
        for (const host of ["sign-up host", "tenant host"] as const) {
          const hostName = host === "sign-up host" ? SIGNUP_HOST : TENANT_HOST;
          const answer = await answerOf(ask.path, hostName, ask);

          expect(
            await outcomeOf(answer),
            `${ask.method} ${ask.path} on the ${host}`,
          ).toBe(expectedOn(host, combination.column, ask));
        }
      }
    },
  );

  it.each(
    COMBINATIONS.filter(
      (each) =>
        each.column !== "as at HEAD" && each.column !== "503 for everything",
    ),
  )(
    "never hands the sign-up host to the resolver when the host is recognised: %j",
    async (combination) => {
      useCombination(combination);

      for (const ask of ASKS) await answerOf(ask.path, SIGNUP_HOST, ask);

      expect(directory.askedHosts).toEqual([]);
    },
  );

  it("is not moved by the provisioning variable: the three states answer alike", async () => {
    const answers = new Map<string, string>();
    for (const provisioning of PROVISIONING_STATES) {
      useCombination({ ...ALL_SET, provisioning });
      const seen: string[] = [];
      for (const ask of ASKS) {
        seen.push(await outcomeOf(await answerOf(ask.path, SIGNUP_HOST, ask)));
      }
      answers.set(provisioning, seen.join("|"));
      vi.unstubAllEnvs();
    }

    expect(new Set(answers.values()).size).toBe(1);
  });
});

describe("judgeSignUpRequest, over the same 108 combinations", () => {
  const JUDGEMENT_OF_A_HANDLER: Readonly<Record<Column, string>> = {
    "503 for everything": "not-the-sign-up-host",
    "as at HEAD": "not-the-sign-up-host",
    "empty 404 on the sign-up host": "refused",
    "the four handlers only": "handler",
  };

  const factsOf = (
    combination: Combination,
    host: string,
    pathname: string,
  ) => ({
    environment: {
      ...(combination.source === undefined
        ? {}
        : { TRUSTED_HOST_SOURCE: combination.source }),
      ...(combination.signUpHost === undefined
        ? {}
        : { PLATFORM_SIGNUP_HOST: combination.signUpHost }),
      ...(combination.apex === undefined
        ? {}
        : { TENANT_APEX: combination.apex }),
    },
    headers: { get: (name: string) => (name === "host" ? host : null) },
    pathname,
    listedPages: [],
  });

  it.each(COMBINATIONS)(
    "judges a handler as its column says: %j",
    (combination) => {
      const handler = judgeSignUpRequest(
        factsOf(combination, SIGNUP_HOST, "/api/signup/submit"),
      );
      const page = judgeSignUpRequest(
        factsOf(combination, SIGNUP_HOST, "/ro/signup"),
      );
      const other = judgeSignUpRequest(
        factsOf(combination, TENANT_HOST, "/api/signup/submit"),
      );

      expect(handler.kind).toBe(JUDGEMENT_OF_A_HANDLER[combination.column]);
      expect(page.kind).toBe(
        combination.column === "the four handlers only" ||
          combination.column === "empty 404 on the sign-up host"
          ? "refused"
          : "not-the-sign-up-host",
      );
      expect(other.kind).toBe("not-the-sign-up-host");
    },
  );

  it("lists the form page and the confirmation page and no other, so nothing but the four handlers and those two pages can ever pass on the host", () => {
    expect(listedSignUpPages()).toEqual([
      { segments: ["signup"], kind: "form" },
      { segments: ["signup", "verify"], kind: "verify" },
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Spelling: the judge and the resolver read a host one way (D2)
// ---------------------------------------------------------------------------------------------------------------------

describe("host spelling", () => {
  const SPELLING_PARTS = [
    "signup",
    "tenants",
    "example",
    "SIGNUP",
    "Example",
    ".",
    "..",
    ":",
    ":80",
    ":443",
    "@",
    "/",
    "\\",
    "?",
    "#",
    "%73",
    "%2e",
    " ",
    "\t",
    "\u00ad",
    "\uff53",
    "\u0131",
    "xn--",
    "-",
    "evil",
  ];

  const hostsNearTheSignUpHost = fc.oneof(
    fc
      .array(fc.constantFrom(...SPELLING_PARTS), { maxLength: 7 })
      .map((parts) => parts.join("")),
    fc
      .tuple(
        fc.array(fc.boolean(), {
          minLength: SIGNUP_HOST.length,
          maxLength: SIGNUP_HOST.length,
        }),
        fc.constantFrom("", ":", ":80", ":4330", ".", ".:443"),
        fc.constantFrom("", "/", "/evil", " ", "\t"),
      )
      .map(
        ([upper, port, tail]) =>
          Array.from(SIGNUP_HOST, (character, index) =>
            upper[index] === true ? character.toUpperCase() : character,
          ).join("") +
          port +
          tail,
      ),
  );

  function recognises(host: string): boolean {
    const verdict = judgeSignUpRequest({
      environment: {
        TRUSTED_HOST_SOURCE: "host",
        PLATFORM_SIGNUP_HOST: SIGNUP_HOST,
        TENANT_APEX: TENANT_APEX_VALUE,
      },
      headers: { get: (name) => (name === "host" ? host : null) },
      pathname: "/api/signup/submit",
      listedPages: [],
    });
    return verdict.kind !== "not-the-sign-up-host";
  }

  it("recognises a host exactly when the resolver reads it as the sign-up host (swept)", () => {
    fc.assert(
      fc.property(hostsNearTheSignUpHost, (host) => {
        expect(recognises(host)).toBe(
          normalizedHostOrUndefined(host) === SIGNUP_HOST,
        );
      }),
      { numRuns: 2000 },
    );
  });

  it.each([
    "SIGNUP.tenants.example",
    "signup.tenants.example.",
    "signup.tenants.example:4330",
    "signup.tenants.example:",
    "SiGnUp.TeNaNts.ExAmPlE.:443",
  ])("recognises the spelling %j", (host) => {
    expect(recognises(host)).toBe(true);
  });

  it.each([
    "signup.tenants.example..",
    "signup.tenants.example:80:80",
    "xsignup.tenants.example",
    "signup.tenants.example.evil.example",
    "signup.tenants.example@evil.example",
    "tenants.example",
    "signup.tenants",
    "",
  ])("does not recognise the spelling %j", (host) => {
    expect(recognises(host)).toBe(false);
  });

  it("answers a spelling it does not recognise as any other host, never as the sign-up host's 404", async () => {
    useCombination(ALL_SET);

    const answer = await answerOf("/ro/signup/x", "signup.tenants.example..");

    expect(await outcomeOf(answer)).toBe("rewritten to /ro/_unmatched/x");
  });

  it("reads Host and nothing else: x-forwarded-host, forwarded and x-original-host never name the sign-up host", async () => {
    useCombination(ALL_SET);
    for (const header of [
      "x-forwarded-host",
      "forwarded",
      "x-original-host",
      "x-host",
      "x-forwarded-server",
    ]) {
      const answer = await answerOf("/api/signup/submit", TENANT_HOST, {
        method: "POST",
        headers: { [header]: SIGNUP_HOST },
      });

      expect(await outcomeOf(answer), header).toBe("passed on");
    }
    expect(new Set(directory.askedHosts)).toEqual(new Set([TENANT_HOST]));
  });

  it("answers a request with two Host values as one malformed value, not as the sign-up host", async () => {
    useCombination(ALL_SET);
    const request = requestAt("/ro/signup/x", undefined);
    request.headers.append("host", SIGNUP_HOST);
    request.headers.append("host", TENANT_HOST);

    expect(await outcomeOf(await Promise.resolve(proxy(request)))).toBe(
      "rewritten to /ro/_unmatched/x",
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Paths, methods, and request headers on the sign-up host
// ---------------------------------------------------------------------------------------------------------------------

describe("the sign-up host, swept over paths, methods and queries", () => {
  const FOUR_HANDLERS = [
    "/api/signup/availability",
    "/api/signup/submit",
    "/api/signup/verify/read",
    "/api/signup/verify/confirm",
  ];

  const SEGMENT_PARTS = [
    "api",
    "API",
    "signup",
    "%73ignup",
    "%2573ignup",
    "Signup",
    "submit",
    "availability",
    "verify",
    "read",
    "confirm",
    "cron",
    "x",
    "ro",
    "ru",
    "RO",
    "internal",
    "..",
    ".",
    "%2e%2e",
    "%2E",
    "%2F",
    "",
    "submit.png",
    "submit;a",
    "submit%00",
  ];

  const NON_EMPTY_SEGMENT_PARTS = SEGMENT_PARTS.filter((part) => part !== "");

  const NEAR_THE_HANDLERS = [
    "/api/signup",
    "/api/signup/",
    "/api/signup/verify",
    "/api/signup/verify/",
    "/api/signup/submit/",
    "/api/signup/submit/x",
    "/api/signup/availability/x",
    "/api/signup/verify/read/x",
    "/api/signup/verify/confirm/x",
    "/api/signup/Submit",
    "/api/signups/submit",
    "/api/signup/submit.json",
    "/api/signup/submit%2F",
    "/api//signup/submit",
    "/ro/api/signup/submit",
  ];

  const LISTED_PAGES = ["/ro/signup", "/ro/signup/verify"];
  const RUSSIAN_TWINS = ["/ru/signup", "/ru/signup/verify"];

  /** Never starts with two slashes: `//x` is no path to the platform's URL parser, it is a network-path reference. */
  const generatedPaths = fc
    .tuple(
      fc.constantFrom(...NON_EMPTY_SEGMENT_PARTS),
      fc.array(fc.constantFrom(...SEGMENT_PARTS), { maxLength: 7 }),
      fc.constantFrom(
        "",
        "?a=1",
        "?a=1&a=2",
        "?%2e%2e",
        "#frag",
        "?x=/api/signup/submit",
      ),
    )
    .map(([first, rest, tail]) => `/${[first, ...rest].join("/")}${tail}`);

  const pathsNearTheHandlers = fc.oneof(
    generatedPaths,
    fc.constantFrom(
      ...FOUR_HANDLERS,
      ...NEAR_THE_HANDLERS,
      ...LISTED_PAGES,
      ...RUSSIAN_TWINS,
    ),
  );

  const METHODS = ["GET", "POST", "HEAD", "OPTIONS", "PUT", "DELETE", "PATCH"];

  /** The platform's own reading of the path (dot segments resolved, query and fragment cut), as the proxy is handed it. */
  const pathnameOf = (path: string) =>
    new URL(path, "https://request.example").pathname;

  const isCronPath = (pathname: string) => /^\/api\/cron\/[^/]/.test(pathname);

  /** The two listed pages are passed on and their Russian twins go to them (SU-9); nothing else is, but the handlers and cron. */
  function sweptOutcomeOf(pathname: string): Outcome {
    if (FOUR_HANDLERS.includes(pathname) || isCronPath(pathname)) {
      return "passed on";
    }
    if (LISTED_PAGES.includes(pathname)) return "passed on";
    return RUSSIAN_TWINS.includes(pathname)
      ? "307 to the Romanian page"
      : "empty 404";
  }

  it("passes on exactly the four handlers, the two listed pages and a cron path (which skips every host check), for every method", async () => {
    useCombination(ALL_SET);
    await fc.assert(
      fc.asyncProperty(
        pathsNearTheHandlers,
        fc.constantFrom(...METHODS),
        async (path, method) => {
          const pathname = pathnameOf(path);
          const answer = await answerOf(path, SIGNUP_HOST, { method });

          expect(await outcomeOf(answer), `${method} ${path}`).toBe(
            sweptOutcomeOf(pathname),
          );
        },
      ),
      { numRuns: 1500 },
    );
    expect(directory.askedHosts).toEqual([]);
  });

  it("answers an empty 404 to every path of the sign-up host when TENANT_APEX is not a configured apex", async () => {
    useCombination({ ...ALL_SET, apex: ONE_LABEL_APEX });
    await fc.assert(
      fc.asyncProperty(
        pathsNearTheHandlers,
        fc.constantFrom(...METHODS),
        async (path, method) => {
          const answer = await answerOf(path, SIGNUP_HOST, { method });

          expect(await outcomeOf(answer), `${method} ${path}`).toBe(
            isCronPath(pathnameOf(path)) ? "passed on" : "empty 404",
          );
        },
      ),
      { numRuns: 500 },
    );
  });

  it("carries no sign-up page's headers on a handler: no account page headers, no Turnstile frame source", async () => {
    useCombination(ALL_SET);

    const answer = await answerOf("/api/signup/submit", SIGNUP_HOST, {
      method: "POST",
    });
    const policy = [...answer.headers]
      .filter(([name]) => name.startsWith(ENFORCED_POLICY_HEADER))
      .map(([, value]) => value)
      .join(" ");

    expect(policy).toContain("frame-src 'none'");
    expect(policy).not.toContain("challenges.cloudflare.com");
    expect(answer.headers.get("cache-control") ?? "").not.toContain("no-store");
  });
});

describe("request headers a client chooses, on the sign-up host", () => {
  const HOSTILE_HEADERS: Readonly<Record<string, string>> = {
    "x-middleware-subrequest": "proxy:proxy:proxy:proxy:proxy",
    "x-middleware-rewrite": "/ro/account/login",
    "x-middleware-next": "1",
    "x-middleware-override-headers": "x-lemnaria-organization-id",
    "x-middleware-request-x-lemnaria-organization-id": "3",
    "x-lemnaria-organization-id": "3",
    "x-lemnaria-organization": "acme",
    "x-forwarded-host": "acme.tenants.example",
    "x-forwarded-proto": "http",
    "x-nonce": "forged",
    "x-matched-path": "/ro/account/login",
    "x-nextjs-data": "1",
    rsc: "1",
    "next-router-prefetch": "1",
    "next-router-segment-prefetch": "/_tree",
    "next-action": "00deadbeef",
  };

  it("passes the listed form page on whatever headers are sent, and asks no directory", async () => {
    useCombination(ALL_SET);

    for (const method of ["GET", "POST", "HEAD", "OPTIONS"]) {
      const answer = await answerOf("/ro/signup", SIGNUP_HOST, {
        method,
        headers: HOSTILE_HEADERS,
      });

      expect(await outcomeOf(answer), `${method} /ro/signup`).toBe("passed on");
    }
    expect(directory.askedHosts).toEqual([]);
  });

  it.each(["/ro/account/login", "/ro/signup/x", "/", "/ro/d/abc"])(
    "answers %s with an empty 404 whatever headers are sent",
    async (path) => {
      useCombination(ALL_SET);

      for (const method of ["GET", "POST", "HEAD", "OPTIONS"]) {
        const answer = await answerOf(path, SIGNUP_HOST, {
          method,
          headers: HOSTILE_HEADERS,
        });

        expect(await outcomeOf(answer), `${method} ${path}`).toBe("empty 404");
      }
      expect(directory.askedHosts).toEqual([]);
    },
  );

  it("hands a handler on without the headers an organization could be read from, and with its own nonce", async () => {
    useCombination(ALL_SET);

    const answer = await answerOf("/api/signup/submit", SIGNUP_HOST, {
      method: "POST",
      headers: HOSTILE_HEADERS,
    });

    expect(await outcomeOf(answer)).toBe("passed on");
    const overridden = (
      answer.headers.get("x-middleware-override-headers") ?? ""
    )
      .split(",")
      .map((name) => name.trim());
    expect(overridden).not.toContain("x-lemnaria-organization-id");
    expect(overridden).not.toContain("x-lemnaria-organization");
    expect(overridden).not.toContain("x-forwarded-host");
    expect(
      answer.headers.get("x-middleware-request-x-lemnaria-organization-id"),
    ).toBeNull();
    expect(
      answer.headers.get("x-middleware-request-x-forwarded-host"),
    ).toBeNull();
    const nonce = answer.headers.get("x-middleware-request-x-nonce");
    expect(nonce).not.toBe("forged");
    expect(
      answer.headers.get(ENFORCED_POLICY_HEADER) ??
        answer.headers.get(cspResponseHeaderName("report-only")),
    ).toContain(`'nonce-${String(nonce)}'`);
    expect(answer.headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("answers a tenant's host as it would without the client's x-middleware-* and forwarded headers", async () => {
    useCombination(ALL_SET);
    for (const path of [
      "/ro/signup/x",
      "/ro/account/login",
      "/api/signup/submit",
    ]) {
      const plain = await outcomeOf(await answerOf(path, TENANT_HOST));
      const hostile = await outcomeOf(
        await answerOf(path, TENANT_HOST, { headers: HOSTILE_HEADERS }),
      );

      expect(hostile, path).toBe(plain);
    }
  });
});

describe("a cron path on the sign-up host (plan A6's order: cron before the sign-up branch)", () => {
  it("is passed on only for /api/cron/<name>, and every near-miss spelling is the sign-up host's empty 404", async () => {
    useCombination(ALL_SET);
    const passedOn = ["/api/cron/prune-rate-limits", "/api/cron/x"];
    const refused = [
      "/api/cron",
      "/api/cron/",
      "/API/cron/x",
      "/api/Cron/x",
      "/api/%63ron/x",
      "/ro/api/cron/x",
      "/api/cronx",
    ];

    for (const path of passedOn) {
      expect(await outcomeOf(await answerOf(path, SIGNUP_HOST)), path).toBe(
        "passed on",
      );
    }
    for (const path of refused) {
      expect(await outcomeOf(await answerOf(path, SIGNUP_HOST)), path).toBe(
        "empty 404",
      );
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Every other host answers as before, and the sign-up variables move nothing there (SU-1)
// ---------------------------------------------------------------------------------------------------------------------

describe("SU-1, swept: on any host that is not the sign-up host the answer is the same with every sign-up variable set or unset", () => {
  const SEGMENTS = [
    "ro",
    "ru",
    "xx",
    "RO",
    "%72o",
    "configurator",
    "d",
    "s",
    "internal",
    "api",
    "signup",
    "%73ignup",
    "Signup",
    "verify",
    "account",
    "login",
    "x",
    "abc",
    "..",
    "",
  ];

  /** The first segment is never empty: `//x` is a network-path reference to the URL parser, not a path. */
  const paths = fc
    .tuple(
      fc.constantFrom(...SEGMENTS.filter((segment) => segment !== "")),
      fc.array(fc.constantFrom(...SEGMENTS), { maxLength: 4 }),
      fc.constantFrom("", "?a=1", "?a=1&a=2", "?_rsc=abc"),
    )
    .map(([first, rest, tail]) => `/${[first, ...rest].join("/")}${tail}`);

  const scenarios = [
    { hostSource: "host", host: LEMNARIA_HOST },
    { hostSource: "host", host: TENANT_HOST },
    { hostSource: "host", host: ROMANIAN_ONLY_HOST },
    { hostSource: "host", host: UNRELATED_HOST },
    { hostSource: undefined, host: LEMNARIA_HOST },
    { hostSource: undefined, host: SIGNUP_HOST },
  ] as const;

  it("names the baseline's settings in the order this test relies on", () => {
    expect(SIGNUP_VARIABLE_SETTINGS[0]?.setVariables).toEqual([]);
    expect(SIGNUP_VARIABLE_SETTINGS[1]?.setVariables).toHaveLength(3);
  });

  function useScenario(
    scenario: (typeof scenarios)[number],
    areVariablesSet: boolean,
  ): void {
    useCombination({
      source: scenario.hostSource,
      signUpHost: areVariablesSet ? SIGNUP_HOST : undefined,
      apex: areVariablesSet ? TENANT_APEX_VALUE : undefined,
      provisioning: areVariablesSet ? "configured" : "not configured",
      column: "as at HEAD",
    });
  }

  it("is the same exchange: status, headers, body, request headers handed on, route and rewrite target", async () => {
    await fc.assert(
      fc.asyncProperty(
        paths,
        fc.constantFrom(...scenarios),
        fc.constantFrom("GET", "POST"),
        async (path, scenario, method) => {
          const request = { label: `${method} ${path}`, method, path } as const;

          useScenario(scenario, false);
          const without = await exchangeOf(request, scenario.host);
          vi.unstubAllEnvs();
          useScenario(scenario, true);
          const withVariables = await exchangeOf(request, scenario.host);
          vi.unstubAllEnvs();

          expect(
            withVariables,
            `${method} ${path} on ${scenario.host}`,
          ).toEqual(without);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe("the order of the rules on another host: misspelled locale 404, language 307, then the rewrite", () => {
  it.each(["/RO/signup", "/%72o/signup", "/r%4F/signup/x", "/Ru/signup"])(
    "answers the misspelled locale of %s with the empty 404 and no rewrite",
    async (path) => {
      useCombination(ALL_SET);

      expect(await outcomeOf(await answerOf(path, TENANT_HOST))).toBe(
        "empty 404",
      );
    },
  );

  it.each(["/ru/signup", "/ru/signup/x", "/ru/signup/verify"])(
    "answers %s on a Romanian-only tenant with the language rule's 307 to /ro, not a rewrite",
    async (path) => {
      useCombination(ALL_SET);

      const answer = await answerOf(path, ROMANIAN_ONLY_HOST);

      expect(answer.status).toBe(307);
      expect(answer.headers.get("x-middleware-rewrite")).toBeNull();
      expect(new URL(answer.headers.get("location") ?? "").pathname).toBe(
        path.replace("/ru/", "/ro/"),
      );
    },
  );

  it.each(["API", "Api", "INTERNAL", "Internal", "%61pi", "%69nternal"])(
    "rewrites a first segment %s, which is neither api nor internal as the router reads it (A4)",
    (first) => {
      expect(unmatchedPathOf(`/${first}/signup/x`)).toBe(
        `/${first}/_unmatched/x`,
      );
    },
  );
});

describe("the rewrite of a sign-up address, swept", () => {
  const FIRST_SEGMENTS = ["ro", "ru", "xx", "configurator", "ro%2Fx"];
  const SECOND_SEGMENTS = [
    "signup",
    "%73ignup",
    "sign%75p",
    "%73%69%67%6E%75%70",
  ];
  const TAILS = ["", "/", "/verify", "/x/y", "/%2Fx", "//z"];
  const QUERIES = ["", "?a=1&a=2", "?b=%20x", "?signup=1"];

  it("rewrites to the same path with only the second segment replaced, and keeps the query", async () => {
    useCombination(ALL_SET);
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...FIRST_SEGMENTS),
        fc.constantFrom(...SECOND_SEGMENTS),
        fc.constantFrom(...TAILS),
        fc.constantFrom(...QUERIES),
        fc.constantFrom("GET", "HEAD", "OPTIONS", "POST"),
        async (first, second, tail, query, method) => {
          const answer = await answerOf(
            `/${first}/${second}${tail}${query}`,
            TENANT_HOST,
            { method, urlHost: TENANT_HOST },
          );

          const rewritten = answer.headers.get("x-middleware-rewrite");
          expect(rewritten, `${first}/${second}${tail}`).not.toBeNull();
          const target = new URL(rewritten ?? "");
          const original = new URL(
            `/${first}/${second}${tail}${query}`,
            `https://${TENANT_HOST}`,
          );
          const originalSegments = original.pathname.split("/");
          const targetSegments = target.pathname.split("/");
          expect(target.search).toBe(original.search);
          expect(target.host).toBe(TENANT_HOST);
          expect(targetSegments[2]).toBe("_unmatched");
          expect(targetSegments[1]).toBe(originalSegments[1]);
          expect(targetSegments.slice(3)).toEqual(originalSegments.slice(3));
        },
      ),
      { numRuns: 400 },
    );
  });

  it("never rewrites a path whose second segment is not exactly signup once decoded once", () => {
    const SECONDS = [
      "Signup",
      "SIGNUP",
      "signup.png",
      "signup%2Fverify",
      "%2573ignup",
      "signup%00",
      "signup ",
      "signu",
      "",
      "%",
      "%E0%A4%A",
    ];
    for (const second of SECONDS) {
      expect(unmatchedPathOf(`/ro/${second}/x`), second).toBeUndefined();
    }
  });

  it("never rewrites under /api or /internal, whatever the second segment", () => {
    for (const first of ["api", "internal"]) {
      for (const second of ["signup", "%73ignup"]) {
        expect(unmatchedPathOf(`/${first}/${second}/x`)).toBeUndefined();
      }
    }
  });

  it("is decided from the path alone under no host source: no Host header at all is still rewritten", async () => {
    useCombination({ ...ALL_SET, source: undefined });

    expect(await outcomeOf(await answerOf("/ro/signup/x", undefined))).toBe(
      "rewritten to /ro/_unmatched/x",
    );
  });

  it("is answered after the host check under a host source: no Host header is an unmapped host's empty 404", async () => {
    useCombination({ ...ALL_SET, signUpHost: undefined });

    expect(await outcomeOf(await answerOf("/ro/signup/x", undefined))).toBe(
      "empty 404",
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// proxy() stays synchronous where it was, and imports nothing new at run time
// ---------------------------------------------------------------------------------------------------------------------

describe("proxy() is neither async nor awaiting before the sign-up branch", () => {
  const proxySource = readFileSync(
    new URL("../src/proxy.ts", import.meta.url),
    "utf8",
  );

  it("is a plain function", () => {
    expect(proxy.constructor.name).toBe("Function");
  });

  it("has no await and no dynamic import in its own body", () => {
    const body =
      /export function proxy\([\s\S]*?\n\}\n/.exec(proxySource)?.[0] ?? "";

    expect(body.length).toBeGreaterThan(100);
    expect(body).not.toMatch(/\bawait\b/);
    expect(body).not.toMatch(/\bimport\(/);
  });

  it("imports the sign-up surface statically and never by a dynamic import", () => {
    expect(proxySource).toMatch(
      /from "@\/lib\/server\/signup\/signup-surface"/,
    );
    expect(proxySource).not.toMatch(/import\(\s*["']@\/lib\/server\/signup/);
  });

  it("answers a sign-up host request, refused or passed on, as a value and not a promise", () => {
    useCombination(ALL_SET);

    for (const path of [
      "/api/signup/submit",
      "/ro/signup",
      "/ro/account/login",
    ]) {
      const answer = proxy(requestAt(path, SIGNUP_HOST));

      expect(answer instanceof Promise, path).toBe(false);
    }
  });

  it("answers every request as a value under no host source, as at HEAD", () => {
    useCombination({ ...ALL_SET, source: undefined });

    for (const path of ["/api/signup/submit", "/ro/signup", "/ro"]) {
      expect(proxy(requestAt(path, SIGNUP_HOST)) instanceof Promise, path).toBe(
        false,
      );
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The matcher: which sign-up host requests never reach the proxy at all
// ---------------------------------------------------------------------------------------------------------------------

describe("the proxy's matcher", () => {
  const reaches = (url: string) =>
    unstable_doesMiddlewareMatch({ config, url });

  it.each([
    "/api/signup/availability",
    "/api/signup/submit",
    "/api/signup/verify/read",
    "/api/signup/verify/confirm",
    "/api/signup/submit?x=1",
    "/api/signup/anything",
    "/ro/signup",
    "/ro/signup/verify",
    "/ru/signup",
    "/ro/signup/x",
    "/ro/%73ignup",
    "/RO/signup",
    "/",
    "/ro",
    "/robots.txt",
    "/sitemap.xml",
    "/api/cron/x",
    "/ro/d/abc.png",
    "/ro/s/abcdefghijkl.png",
    "/ro/staff/kitchens/abc.png",
    "/ro/staff/catalog/cabinets/abc.png",
  ])("hands %s to the proxy", (url) => {
    expect(reaches(url)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A request the matcher skips still reaches the tenant tree, whose layout resolves an organization (REPORTED DEFECT).
// The proxy never sees `/ro/x.png` on the sign-up host, so the only code that can keep the sign-up host away from the
// resolver and from a tenant's page is the page tree itself (plan D4: "every sign-up page and handler checks the
// surface itself"; section 14: "zero calls to the resolver on the sign-up host"). Measured on a production build with
// the sign-up variables set: `/ro/x.png` with Host: <sign-up host> renders the fallback organization's 404 document
// when the sign-up host is not under the apex, and asks the directory for the sign-up host when it is.
// ---------------------------------------------------------------------------------------------------------------------

describe("a sign-up host request that skips the proxy (matcher exclusion) must not reach the organization resolver", () => {
  const reaches = (url: string) =>
    unstable_doesMiddlewareMatch({ config, url });

  async function layoutOutcomeOnTheSignUpHost(): Promise<{
    readonly asked: readonly string[];
    readonly outcome: string;
  }> {
    useCombination(ALL_SET);
    serveRequestsFrom(SIGNUP_HOST);
    const asked = countingDirectory(baselineDirectory());
    useOrganizationDirectory(asked);
    const outcome = await LocaleLayout({
      children: "child",
      params: Promise.resolve({ locale: "ro" }),
    }).then(
      () => "rendered a tenant document",
      (failure: unknown) =>
        failure instanceof Error && "digest" in failure
          ? String(failure.digest)
          : "failed",
    );
    return { asked: asked.askedHosts, outcome };
  }

  it.each([
    "/ro/x.png",
    "/ro/account/x.png",
    "/ro/signup/x.png",
    "/ro/x.woff2",
  ])(
    "answers %s on the sign-up host through the proxy's empty 404, or through a layout that asks no directory",
    async (path) => {
      if (reaches(path)) {
        expect(await outcomeOf(await answerOf(path, SIGNUP_HOST))).toBe(
          "empty 404",
        );
        return;
      }

      const { asked, outcome } = await layoutOutcomeOnTheSignUpHost();

      expect(asked, "the resolver was asked for the sign-up host").toEqual([]);
      expect(outcome).toBe("NEXT_HTTP_ERROR_FALLBACK;404");
    },
  );
});
