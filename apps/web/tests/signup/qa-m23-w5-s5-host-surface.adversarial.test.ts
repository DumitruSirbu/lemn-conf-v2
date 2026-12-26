// M23 W5-S5, adversarial QA: the host surface once the confirmation page is listed (plan A2, A4, A6, D3, SU-1, SU-2, SU-9).
// Through `proxy()` with the baseline's hosts: exactly `/ro/signup/verify` is the verify page (token-page headers, no
// frame, no report address, counted once), exactly `/ru/signup/verify` is sent to it, every near spelling is the empty
// 404, the form's page keeps its own headers, and a shop's or Lemnaria's host never reaches the page or a handler.
import { NextRequest } from "next/server";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { proxy } from "../../src/proxy";
import {
  CONTENT_SECURITY_POLICY_MODE,
  cspResponseHeaderName,
} from "../../src/lib/security-headers";
import { SIGNUP_PAGE_BY_BLOCK_CEILING } from "../../src/lib/server/rate-limit/limit-policy";
import { countingDirectory } from "../lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "../lib/server/organization/directory-for-tests";
import { currentPlatformCeilingStore } from "../support/platform-ceiling-store";
import { useOrganizationDirectory } from "../support/request-world";
import {
  APPLICATION_DATABASE_PLACEHOLDER,
  baselineDirectory,
  LEMNARIA_HOST,
  PROVISIONING_DATABASE_PLACEHOLDER,
  SIGNUP_HOST_VALUE,
  TENANT_APEX_VALUE,
  TENANT_HOST,
  useBaselineDirectoryAndSettings,
} from "../support/signup-surface-baseline";

const POLICY_HEADER = cspResponseHeaderName(CONTENT_SECURITY_POLICY_MODE);
const VERIFY_PATH = "/ro/signup/verify";
const FORM_PATH = "/ro/signup";
const TURNSTILE_FRAME = "https://challenges.cloudflare.com";
const FIGURE = SIGNUP_PAGE_BY_BLOCK_CEILING.figure;

let directory: CountingDirectory;

function useSettings(networkSource: "vercel" | undefined): void {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  vi.stubEnv("CLIENT_NETWORK_SOURCE", networkSource);
  vi.stubEnv("PLATFORM_SIGNUP_HOST", SIGNUP_HOST_VALUE);
  vi.stubEnv("TENANT_APEX", TENANT_APEX_VALUE);
  vi.stubEnv("DATABASE_URL", APPLICATION_DATABASE_PLACEHOLDER);
  vi.stubEnv("PROVISIONING_DATABASE_URL", PROVISIONING_DATABASE_PLACEHOLDER);
}

beforeEach(() => {
  useBaselineDirectoryAndSettings();
  directory = countingDirectory(baselineDirectory());
  useOrganizationDirectory(directory);
  useSettings(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

interface Sent {
  readonly request: NextRequest;
  readonly answer: Response;
}

async function send(
  target: string,
  {
    host = SIGNUP_HOST_VALUE,
    method = "GET",
    headers = {},
  }: {
    host?: string;
    method?: string;
    headers?: Record<string, string>;
  } = {},
): Promise<Sent> {
  const request = new NextRequest(`https://${host}${target}`, {
    method,
    headers: { host, ...headers },
  });
  return { request, answer: await proxy(request) };
}

const isPassedOn = ({ answer }: Sent): boolean =>
  answer.status === 200 && answer.headers.get("x-middleware-next") === "1";
const policyOf = ({ answer }: Sent): string =>
  answer.headers.get(POLICY_HEADER) ?? "";

describe("which paths of the sign-up host are the verify page", () => {
  const NEAR_SPELLINGS = [
    "/ro/signup/verify/",
    "/ro/signup/verify//",
    "/ro/signup//verify",
    "/ro//signup/verify",
    "//ro/signup/verify",
    "/RO/signup/verify",
    "/ro/SIGNUP/verify",
    "/ro/signup/Verify",
    "/ro/signup/VERIFY",
    "/ro/%73ignup/verify",
    "/ro/%53ignup/verify",
    "/ro/signup/%76erify",
    "/ro/signup/%56erify",
    "/%72o/signup/verify",
    "/ro/signup%2Fverify",
    "/ro/signup%2fverify",
    "/ro/signup/verify%2F",
    "/ro/signup/verify%00",
    "/ro/signup/verify%20",
    "/ro/signup/verify%09",
    "/ro/signup/verify;a=b",
    "/ro/signup/verify.",
    "/ro/signup/verify.json",
    "/ro/signup/verify.rsc",
    "/ro/signup/verifyx",
    "/ro/signup/xverify",
    "/ro/signup/verify/x",
    "/ro/signup/verify/read",
    "/ro/signup/verify/confirm",
    "/ro/signup/verify%E2%80%8B",
    "/ro/signup/verify\\x",
    "/ro/signup/verif",
    "/ro/signup/verify/..%2Fx",
    "/ro/signup/_unmatched",
    "/ro/_unmatched/verify",
    "/ro/signup/x/verify",
    "/ro/signup/verify/verify",
    "/ru/signup/verify/",
    "/RU/signup/verify",
    "/ru/signup/verify/x",
    "/xx/signup/verify",
    "/en/signup/verify",
    "/signup/verify",
    "/api/signup/verify",
    "/api/signup/verify/",
    "/api/signup/verify/read/",
    "/api/signup/verify/read/x",
    "/api/signup/verify/Read",
    "/api/signup/verify/confirm/",
    "/api/signup/verify/confirm.json",
    "/api/signup/verify//read",
    "/internal/signup/verify",
    "/d/signup/verify",
    "/s/signup/verify",
    "/configurator/signup/verify",
  ];

  it.each(NEAR_SPELLINGS)(
    "answers %s with the proxy's empty 404: no page, no policy, no resolver",
    async (target) => {
      const sent = await send(target);

      expect(isPassedOn(sent), target).toBe(false);
      expect(sent.answer.status, target).toBe(404);
      expect(await sent.answer.text()).toBe("");
      expect(sent.answer.headers.get("location")).toBeNull();
      expect(directory.askedHosts).toEqual([]);
    },
  );

  it("passes on every spelling that reaches the proxy as exactly /ro/signup/verify, and only those", async () => {
    for (const target of [
      VERIFY_PATH,
      `${VERIFY_PATH}?`,
      `${VERIFY_PATH}?a=1&a=2`,
      `${VERIFY_PATH}?next=//evil.example`,
      `${VERIFY_PATH}#t=${"A".repeat(43)}`,
      "/ro/signup/../signup/verify",
      "/ro/./signup/verify",
      "/ro/x/../signup/verify",
      "/ro/signup/verify/../verify",
    ]) {
      const sent = await send(target);
      expect(sent.request.nextUrl.pathname, target).toBe(VERIFY_PATH);
      expect(isPassedOn(sent), target).toBe(true);
    }
  });

  it("is served exactly for /ro/signup/verify and /ro/signup, redirected exactly for their Russian twins, over generated paths", async () => {
    const segment = fc.oneof(
      fc.constantFrom(
        "ro",
        "ru",
        "RO",
        "signup",
        "SIGNUP",
        "verify",
        "Verify",
        "read",
        "confirm",
        "api",
        "",
        ".",
        "..",
        "%73ignup",
        "%76erify",
        "%2e",
        "%2F",
        "x",
        "_unmatched",
      ),
      fc.string({ maxLength: 6 }),
    );
    await fc.assert(
      fc.asyncProperty(
        fc.array(segment, { minLength: 0, maxLength: 5 }),
        async (segments) => {
          const target = `/${segments.join("/")}`;
          let request: NextRequest;
          try {
            request = new NextRequest(`https://${SIGNUP_HOST_VALUE}${target}`, {
              headers: { host: SIGNUP_HOST_VALUE },
            });
          } catch {
            return;
          }
          const answer = await proxy(request);
          const { pathname } = request.nextUrl;
          const isPassed =
            answer.status === 200 &&
            answer.headers.get("x-middleware-next") === "1";
          const isListed = pathname === FORM_PATH || pathname === VERIFY_PATH;
          const isHandler = [
            "/api/signup/availability",
            "/api/signup/submit",
            "/api/signup/verify/read",
            "/api/signup/verify/confirm",
          ].includes(pathname);
          if (isListed || isHandler) expect(isPassed, target).toBe(true);
          else {
            expect(isPassed, target).toBe(false);
            const isTwin =
              pathname === "/ru/signup" || pathname === "/ru/signup/verify";
            expect(answer.status, target).toBe(isTwin ? 307 : 404);
          }
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe("what the verify page is given, and what the form page keeps", () => {
  it("gives the verify page the token page's headers and the form page its challenge frame, and never the other's", async () => {
    const verify = await send(VERIFY_PATH);
    const form = await send(FORM_PATH);

    expect(verify.answer.headers.get("referrer-policy")).toBe("no-referrer");
    expect(policyOf(verify)).not.toContain(TURNSTILE_FRAME);
    expect(policyOf(verify)).toContain("frame-src 'none'");
    expect(policyOf(verify)).not.toContain("report-uri");
    expect(policyOf(form)).toContain(`frame-src ${TURNSTILE_FRAME}`);
    expect(policyOf(form)).not.toContain("report-uri");
    for (const sent of [verify, form]) {
      expect(sent.answer.headers.get("x-robots-tag")).toBe("noindex, nofollow");
      expect(sent.answer.headers.get("cache-control")).toContain("no-store");
      expect(policyOf(sent)).toContain("frame-ancestors 'none'");
      expect(/script-src[^;]*'unsafe-inline'/.test(policyOf(sent))).toBe(false);
      expect(policyOf(sent)).toContain("connect-src 'self'");
    }
  });

  it.each([
    ["an RSC request", { rsc: "1" }],
    [
      "a router prefetch",
      {
        rsc: "1",
        "next-router-prefetch": "1",
        "next-router-state-tree": "%5B%22%22%5D",
      },
    ],
    ["a browser prefetch", { purpose: "prefetch", "sec-purpose": "prefetch" }],
    ["a middleware prefetch", { "x-middleware-prefetch": "1" }],
    ["a forged forwarded host", { "x-forwarded-host": "evil.example" }],
    [
      "a forged organization",
      {
        "x-lemnaria-organization-id": "org-1",
        "x-lemnaria-organization-slug": "acme",
      },
    ],
    ["a referrer from a shop", { referer: `https://${TENANT_HOST}/ro` }],
  ])(
    "serves the verify page for %s as for a navigation: no-referrer, no frame, no organization header handed on",
    async (_label, headers) => {
      const sent = await send(VERIFY_PATH, { headers });

      expect(isPassedOn(sent)).toBe(true);
      expect(sent.answer.headers.get("referrer-policy")).toBe("no-referrer");
      expect(policyOf(sent)).not.toContain(TURNSTILE_FRAME);
      const overridden =
        sent.answer.headers.get("x-middleware-override-headers") ?? "";
      expect(overridden).not.toContain("x-forwarded-host");
      expect(overridden).not.toMatch(/x-lemnaria-organization/);
      expect(directory.askedHosts).toEqual([]);
    },
  );

  it.each(["HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])(
    "treats %s on the verify page as the framework's to answer: passed on under the token headers, never a redirect",
    async (method) => {
      const sent = await send(VERIFY_PATH, { method });

      expect(isPassedOn(sent)).toBe(true);
      expect(sent.answer.headers.get("location")).toBeNull();
      expect(sent.answer.headers.get("referrer-policy")).toBe("no-referrer");
    },
  );

  it("sends /ru/signup/verify to /ro/signup/verify and nowhere else, with the query's every entry and no fragment", async () => {
    const { answer } = await send(
      "/ru/signup/verify?a=1&a=2&b=%C3%A9&c=&redirect=https://evil.example",
    );

    const location = new URL(answer.headers.get("location") ?? "");
    expect(answer.status).toBe(307);
    expect(location.origin).toBe(`https://${SIGNUP_HOST_VALUE}`);
    expect(location.pathname).toBe(VERIFY_PATH);
    expect(location.hash).toBe("");
    expect(location.searchParams.getAll("a")).toEqual(["1", "2"]);
    expect(location.searchParams.get("redirect")).toBe("https://evil.example");
  });

  it.each([
    "//evil.example/ru/signup/verify",
    "/ru/signup/verify//evil.example",
    "/ru/signup/verify%2F%2Fevil.example",
  ])(
    "does not turn %s into a redirect that leaves the host",
    async (target) => {
      const { answer } = await send(target);
      const location = answer.headers.get("location");
      if (location !== null)
        expect(new URL(location).origin).toBe(`https://${SIGNUP_HOST_VALUE}`);
    },
  );
});

describe("the sign-up host's spellings, for the verify page", () => {
  it.each([
    ["upper case", SIGNUP_HOST_VALUE.toUpperCase()],
    ["a port", `${SIGNUP_HOST_VALUE}:4330`],
    ["a trailing dot", `${SIGNUP_HOST_VALUE}.`],
  ])("serves the page under a Host in %s", async (_label, host) => {
    const sent = await send(VERIFY_PATH, { host });
    expect(isPassedOn(sent)).toBe(true);
    expect(sent.answer.headers.get("referrer-policy")).toBe("no-referrer");
  });
});

describe("a shop's host, Lemnaria's host and every host that is not the sign-up host", () => {
  it.each([
    ["a shop", TENANT_HOST],
    ["Lemnaria", LEMNARIA_HOST],
    ["the apex", TENANT_APEX_VALUE],
    ["a lookalike", `${SIGNUP_HOST_VALUE}.evil.example`],
    ["a name under the sign-up host", `x.${SIGNUP_HOST_VALUE}`],
  ])(
    "falls to the unmatched tree for the verify page and its Russian twin on %s, with the host's own policy",
    async (_label, host) => {
      for (const target of [
        VERIFY_PATH,
        "/ru/signup/verify",
        "/ro/signup/verify/x",
      ]) {
        const sent = await send(target, { host });
        expect(
          sent.answer.headers.get("referrer-policy"),
          `${host}${target}`,
        ).not.toBe("no-referrer");
        expect(
          sent.answer.headers.get("location"),
          `${host}${target}`,
        ).toBeNull();
        expect(
          sent.answer.headers.get("x-middleware-rewrite") ?? "",
          `${host}${target}`,
        ).toContain("_unmatched");
        expect(policyOf(sent)).not.toContain(TURNSTILE_FRAME);
      }
    },
  );

  it.each([
    ["a shop", TENANT_HOST],
    ["Lemnaria", LEMNARIA_HOST],
  ])(
    "lets %s's host reach neither handler through a rewrite of the sign-up kind",
    async (_label, host) => {
      for (const target of [
        "/api/signup/verify/read",
        "/api/signup/verify/confirm",
      ]) {
        const sent = await send(target, { host, method: "POST" });
        expect(
          sent.answer.headers.get("x-middleware-rewrite") ?? "",
        ).not.toContain("_unmatched");
        expect(sent.answer.headers.get("referrer-policy")).not.toBe(
          "no-referrer",
        );
      }
    },
  );

  it("does not make the verify page of a host that names the sign-up host only in a forwarded header", async () => {
    const sent = await send(VERIFY_PATH, {
      host: TENANT_HOST,
      headers: {
        "x-forwarded-host": SIGNUP_HOST_VALUE,
        forwarded: `host=${SIGNUP_HOST_VALUE}`,
      },
    });
    expect(sent.answer.headers.get("x-middleware-rewrite") ?? "").toContain(
      "_unmatched",
    );
  });

  it.each([
    ["TRUSTED_HOST_SOURCE", () => vi.stubEnv("TRUSTED_HOST_SOURCE", undefined)],
    [
      "PLATFORM_SIGNUP_HOST",
      () => vi.stubEnv("PLATFORM_SIGNUP_HOST", undefined),
    ],
    ["TENANT_APEX", () => vi.stubEnv("TENANT_APEX", undefined)],
  ])("is no page of its own while %s is missing", async (_name, arrange) => {
    arrange();
    const sent = await send(VERIFY_PATH);
    expect(sent.answer.headers.get("referrer-policy")).not.toBe("no-referrer");
    expect(policyOf(sent)).not.toContain(TURNSTILE_FRAME);
  });
});

describe("counted only where a network source is named", () => {
  beforeEach(() => {
    useSettings("vercel");
  });

  it("counts one hit for the page, one for a repeat, and the figure's next one is a 429 that no other path shares", async () => {
    const recorded = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    const network = { "x-forwarded-for": "192.0.2.201" };

    for (let hit = 0; hit < FIGURE; hit += 1) {
      expect(
        (await send(VERIFY_PATH, { headers: network })).answer.status,
      ).toBe(200);
    }
    const refused = await send(VERIFY_PATH, { headers: network });
    const other = await send(VERIFY_PATH, {
      headers: { "x-forwarded-for": "198.51.100.9" },
    });

    expect(recorded).toHaveBeenCalledTimes(FIGURE + 2);
    expect(refused.answer.status).toBe(429);
    expect(refused.answer.headers.get("referrer-policy")).toBe("no-referrer");
    expect(other.answer.status).toBe(200);
  });

  it("counts a page and its sibling page in one bucket per block, and a spelling that is not the page in none", async () => {
    const recorded = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    const network = { "x-forwarded-for": "192.0.2.202" };

    await send(VERIFY_PATH, { headers: network });
    await send(FORM_PATH, { headers: network });
    expect(recorded).toHaveBeenCalledTimes(2);
    recorded.mockClear();

    for (const target of [
      "/ro/signup/verify/",
      "/RO/signup/verify",
      "/ru/signup/verify",
      "/api/signup/verify/read",
      "/ro/signup/Verify",
    ]) {
      await send(target, { headers: network });
    }
    await send(VERIFY_PATH, { host: TENANT_HOST, headers: network });
    await send(VERIFY_PATH, { host: LEMNARIA_HOST, headers: network });

    expect(recorded).not.toHaveBeenCalled();
  });

  it("serves the page and writes nothing about it when the counter is down", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockRejectedValue(
      new Error("down"),
    );

    const sent = await send(VERIFY_PATH, {
      headers: { "x-forwarded-for": "192.0.2.203" },
    });

    expect(isPassedOn(sent)).toBe(true);
  });
});
