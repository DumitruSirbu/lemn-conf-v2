// M23 W5-S4b, adversarial QA: the host surface once the form page is listed (plan A2, A8, D3, D15, SU-1, SU-9). Through
// `proxy()` with the baseline's hosts: exactly `/ro/signup` is passed on, exactly `/ru/signup` is sent to it and never off
// the host, every other path of the sign-up host is the empty 404, and no other host's answer or policy moved.
import { NextRequest } from "next/server";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { proxy } from "../../src/proxy";
import {
  CONTENT_SECURITY_POLICY_MODE,
  cspResponseHeaderName,
} from "../../src/lib/security-headers";
import { countingDirectory } from "../lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "../lib/server/organization/directory-for-tests";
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
const FORM_PATH = "/ro/signup";
const TURNSTILE_FRAME = "https://challenges.cloudflare.com";

let directory: CountingDirectory;

beforeEach(() => {
  useBaselineDirectoryAndSettings();
  directory = countingDirectory(baselineDirectory());
  useOrganizationDirectory(directory);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  vi.stubEnv("CLIENT_NETWORK_SOURCE", undefined);
  vi.stubEnv("PLATFORM_SIGNUP_HOST", SIGNUP_HOST_VALUE);
  vi.stubEnv("TENANT_APEX", TENANT_APEX_VALUE);
  vi.stubEnv("DATABASE_URL", APPLICATION_DATABASE_PLACEHOLDER);
  vi.stubEnv("PROVISIONING_DATABASE_URL", PROVISIONING_DATABASE_PLACEHOLDER);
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

describe("which paths of the sign-up host are served", () => {
  const SPELLINGS = [
    "/ro/signup/",
    "/RO/signup",
    "/Ro/signup",
    "/ro/SIGNUP",
    "/ro/Signup",
    "//ro/signup",
    "/ro//signup",
    "/ro/signup//",
    "///ro/signup",
    "/ro/%73ignup",
    "/ro/%53ignup",
    "/%72o/signup",
    "/ro/signup%2F",
    "/ro/signup%2f",
    "/ro/signup%2F..",
    "/ro/signup%00",
    "/ro/signup%20",
    "/ro/signup%09",
    "/ro/signup;a=b",
    "/ro/signup.",
    "/ro/signup.json",
    "/ro/signup.rsc",
    "/ro/signup/verify/x",
    "/ro/signup/x",
    "/ro/signup/__nextjs",
    "/ro/_unmatched",
    "/ro/_unmatched/verify",
    "/ro/signupx",
    "/ro/xsignup",
    "/ro/signup%E2%80%8B",
    "/ro/signup\\x",
    "/ru/signup/",
    "/RU/signup",
    "/ru/signup/verify/x",
    "/xx/signup",
    "/signup",
    "/ro",
    "/",
    "/d/signup",
    "/s/signup",
    "/configurator/signup",
    "/internal/signup",
    "/ro/account/login",
    "/ro/d/abc",
    "/api/csp-reports",
    "/robots.txt",
  ];

  it.each(SPELLINGS)(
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

  it("passes on every spelling that reaches the proxy as exactly /ro/signup, and only those", async () => {
    const reachingTheForm = [
      FORM_PATH,
      `${FORM_PATH}?`,
      `${FORM_PATH}?a=1&a=2`,
      `${FORM_PATH}?next=//evil.example`,
      `${FORM_PATH}#fragment`,
      "/ro/signup/../signup",
      "/ro/./signup",
      "/ro/x/../signup",
    ];
    for (const target of reachingTheForm) {
      const sent = await send(target);
      expect(sent.request.nextUrl.pathname, target).toBe(FORM_PATH);
      expect(isPassedOn(sent), target).toBe(true);
    }
  });

  it("holds the same answer over generated paths: served exactly when the pathname is /ro/signup, sent on exactly for /ru/signup", async () => {
    const segment = fc.oneof(
      fc.constantFrom(
        "ro",
        "ru",
        "RO",
        "signup",
        "SIGNUP",
        "verify",
        "",
        ".",
        "..",
        "%73ignup",
        "%2e",
        "%2F",
        "x",
        "api",
        "_unmatched",
      ),
      fc.string({ maxLength: 6 }),
    );
    await fc.assert(
      fc.asyncProperty(
        fc.array(segment, { minLength: 0, maxLength: 4 }),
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
          if (pathname === FORM_PATH) expect(isPassed, target).toBe(true);
          else {
            expect(isPassed, target).toBe(false);
            expect(answer.status, target).toBe(
              pathname === "/ru/signup" ? 307 : 404,
            );
          }
        },
      ),
      { numRuns: 400 },
    );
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
    ["a data request header", { "x-nextjs-data": "1" }],
    ["a forged forwarded host", { "x-forwarded-host": "evil.example" }],
    [
      "a forged organization",
      {
        "x-lemnaria-organization-id": "org-1",
        "x-lemnaria-organization-slug": "acme",
      },
    ],
  ])(
    "serves the form for %s exactly as for a navigation, with the same policy and no organization header handed on",
    async (_label, headers) => {
      const plain = await send(FORM_PATH);
      const sent = await send(FORM_PATH, { headers });

      expect(isPassedOn(sent)).toBe(true);
      expect(policyOf(sent)).toContain(`frame-src ${TURNSTILE_FRAME}`);
      expect(policyOf(sent)).not.toContain("report-uri");
      expect(policyOf(sent).replace(/nonce-[^']+/, "N")).toBe(
        policyOf(plain).replace(/nonce-[^']+/, "N"),
      );
      const overridden =
        sent.answer.headers.get("x-middleware-override-headers") ?? "";
      expect(overridden.split(",")).toContain("x-nonce");
      expect(overridden).not.toContain("x-forwarded-host");
      expect(overridden).not.toMatch(/x-lemnaria-organization/);
      expect(directory.askedHosts).toEqual([]);
    },
  );

  it.each(["HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])(
    "treats %s on the form as the framework's to answer: passed on under the page's headers, and never a redirect",
    async (method) => {
      const sent = await send(FORM_PATH, { method });

      expect(isPassedOn(sent)).toBe(true);
      expect(sent.answer.headers.get("location")).toBeNull();
      expect(sent.answer.headers.get("cache-control")).toContain("no-store");
    },
  );

  it("answers the Romanian page's every other method on the Russian twin with the 307 too, or 404 for a path that is not listed", async () => {
    for (const method of ["GET", "HEAD", "POST"]) {
      const sent = await send("/ru/signup", { method });
      expect(sent.answer.status, method).toBe(307);
    }
  });
});

describe("the sign-up host's spellings", () => {
  const SPELLINGS: readonly [string, string][] = [
    ["lower case", SIGNUP_HOST_VALUE],
    ["upper case", SIGNUP_HOST_VALUE.toUpperCase()],
    ["a port", `${SIGNUP_HOST_VALUE}:4330`],
    ["a trailing dot", `${SIGNUP_HOST_VALUE}.`],
  ];

  it.each(SPELLINGS)(
    "serves the form under a Host in %s",
    async (_label, host) => {
      const sent = await send(FORM_PATH, { host });

      expect(isPassedOn(sent)).toBe(true);
      expect(directory.askedHosts).toEqual([]);
    },
  );

  it.each([
    ["a name under it", `x.${SIGNUP_HOST_VALUE}`],
    ["a name with it as a prefix", `${SIGNUP_HOST_VALUE}.evil.example`],
    ["a lookalike", "signup.tenants.example.evil.example"],
    ["the apex", TENANT_APEX_VALUE],
    ["a tenant", TENANT_HOST],
  ])("does not serve the form under %s", async (_label, host) => {
    const sent = await send(FORM_PATH, { host });

    expect(policyOf(sent)).not.toContain(`frame-src ${TURNSTILE_FRAME}`);
    expect(sent.answer.headers.get("x-middleware-rewrite") ?? "").not.toBe("");
  });

  it("does not serve the form for a forwarded host when the Host is another's", async () => {
    const sent = await send(FORM_PATH, {
      host: TENANT_HOST,
      headers: { "x-forwarded-host": SIGNUP_HOST_VALUE },
    });

    expect(sent.answer.headers.get("x-middleware-rewrite") ?? "").toContain(
      "_unmatched",
    );
    expect(policyOf(sent)).toContain("report-uri /api/csp-reports");
  });
});

describe("the Russian twin and its redirect", () => {
  async function redirectOf(
    target: string,
    host = SIGNUP_HOST_VALUE,
    headers: Record<string, string> = {},
  ) {
    const sent = await send(target, { host, headers });
    return { sent, location: sent.answer.headers.get("location") };
  }

  it("sends /ru/signup to /ro/signup with the query carried over entry for entry, and nothing else changed", async () => {
    const { sent, location } = await redirectOf(
      "/ru/signup?a=1&a=2&b=%C3%A9&c=",
    );

    expect(sent.answer.status).toBe(307);
    const target = new URL(location ?? "");
    expect(target.origin).toBe(`https://${SIGNUP_HOST_VALUE}`);
    expect(target.pathname).toBe(FORM_PATH);
    expect([...target.searchParams]).toEqual([
      ["a", "1"],
      ["a", "2"],
      ["b", "é"],
      ["c", ""],
    ]);
    expect(target.hash).toBe("");
  });

  it("cannot be turned into an open redirect by anything in the query, the host spelling or a forwarding header", async () => {
    const queries = fc.oneof(
      fc.string({ maxLength: 40 }),
      fc.constantFrom(
        "//evil.example",
        "https://evil.example",
        "\\\\evil.example",
        "next=//evil.example/%2e%2e",
        "u=%0d%0aLocation:%20https://evil.example",
        "@evil.example",
        "a=1#@evil.example",
        "/\\evil.example",
      ),
    );
    const hosts = fc.constantFrom(
      SIGNUP_HOST_VALUE,
      SIGNUP_HOST_VALUE.toUpperCase(),
      `${SIGNUP_HOST_VALUE}:4330`,
      `${SIGNUP_HOST_VALUE}.`,
    );
    const forwarding = fc.constantFrom<Record<string, string>>(
      {},
      { "x-forwarded-host": "evil.example" },
      { "x-forwarded-proto": "http" },
      { forwarded: "host=evil.example;proto=http" },
      { "x-original-url": "https://evil.example/" },
    );
    await fc.assert(
      fc.asyncProperty(
        queries,
        hosts,
        forwarding,
        async (query, host, headers) => {
          let request: NextRequest;
          try {
            request = new NextRequest(`https://${host}/ru/signup?${query}`, {
              headers: { host, ...headers },
            });
          } catch {
            return;
          }
          const answer = await proxy(request);

          expect(answer.status).toBe(307);
          const target = new URL(answer.headers.get("location") ?? "");
          expect(target.protocol).toBe("https:");
          expect(target.hostname.replace(/\.$/, "").toLowerCase()).toBe(
            SIGNUP_HOST_VALUE,
          );
          expect(target.pathname).toBe(FORM_PATH);
          expect(target.username).toBe("");
          expect([...target.searchParams]).toEqual([
            ...request.nextUrl.searchParams,
          ]);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("never sends a path that is not the listed Russian page: a twin of an unlisted page, a trailing slash, another case", async () => {
    for (const target of [
      "/ru/signup/",
      "/ru/signup/verify/x",
      "/RU/signup",
      "/ru//signup",
      "/ru/signup%2F",
      "/ru/signupx",
    ]) {
      const { sent } = await redirectOf(target);
      expect(sent.answer.status, target).toBe(404);
      expect(sent.answer.headers.get("location"), target).toBeNull();
    }
  });
});

describe("the sign-up host's policy", () => {
  it("names no report address on the form, on its redirect, on any answer: no browser is told to post to a dead address", async () => {
    for (const target of [
      FORM_PATH,
      "/ru/signup",
      "/api/signup/submit",
      "/api/signup/availability",
      "/ro/signup/x",
      "/",
    ]) {
      const sent = await send(target, {
        method: target.startsWith("/api") ? "POST" : "GET",
      });
      expect(policyOf(sent), target).not.toContain("report-uri");
      expect(policyOf(sent), target).not.toContain("csp-reports");
    }
  });

  it("is the site policy and nothing more or less but the report address and the challenge's frame", async () => {
    const sent = await send(FORM_PATH);
    const nonce = /'nonce-([^']+)'/.exec(policyOf(sent))?.[1] ?? "";

    expect(nonce.length).toBeGreaterThanOrEqual(16);
    expect(policyOf(sent)).toBe(
      [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' blob: data:",
        "font-src 'self'",
        "connect-src 'self'",
        "worker-src 'self' blob:",
        "media-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        `frame-src ${TURNSTILE_FRAME}`,
        "upgrade-insecure-requests",
      ].join("; "),
    );
  });

  it("carries a fresh nonce for every read, and the same nonce in the request handed to the page", async () => {
    const nonces = new Set<string>();
    for (let read = 0; read < 20; read += 1) {
      const sent = await send(FORM_PATH);
      const nonce = /'nonce-([^']+)'/.exec(policyOf(sent))?.[1] ?? "";
      nonces.add(nonce);
      expect(sent.answer.headers.get("x-middleware-request-x-nonce")).toBe(
        nonce,
      );
    }
    expect(nonces.size).toBe(20);
  });

  it("is never cacheable or indexable: the account page headers on the form", async () => {
    const sent = await send(FORM_PATH);

    expect(sent.answer.headers.get("cache-control")).toContain("no-store");
    expect(sent.answer.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(sent.answer.headers.get("referrer-policy") ?? "").not.toBe(
      "unsafe-url",
    );
  });
});

describe("every other host, byte for byte as before", () => {
  const SITE_POLICY = (nonce: string, frame: string): string =>
    [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' blob: data:",
      "font-src 'self'",
      "connect-src 'self'",
      "worker-src 'self' blob:",
      "media-src 'self'",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      `frame-src ${frame}`,
      "upgrade-insecure-requests",
      "report-uri /api/csp-reports",
    ].join("; ");

  const VARIABLE_SETTINGS: readonly (readonly string[])[] = [
    [],
    ["PLATFORM_SIGNUP_HOST"],
    ["PLATFORM_SIGNUP_HOST", "TENANT_APEX"],
    ["PLATFORM_SIGNUP_HOST", "TENANT_APEX", "PROVISIONING_DATABASE_URL"],
  ];

  it.each(VARIABLE_SETTINGS)(
    "keeps the report address on a shop's pages with these sign-up variables set: %s",
    async (...set) => {
      for (const name of [
        "PLATFORM_SIGNUP_HOST",
        "TENANT_APEX",
        "PROVISIONING_DATABASE_URL",
      ]) {
        if (!set.includes(name)) vi.stubEnv(name, undefined);
      }
      for (const host of [LEMNARIA_HOST, TENANT_HOST]) {
        const home = await send("/ro", { host });
        const nonce = /'nonce-([^']+)'/.exec(policyOf(home))?.[1] ?? "";
        expect(policyOf(home), host).toBe(SITE_POLICY(nonce, "'none'"));

        const login = await send("/ro/account/login", { host });
        const loginNonce = /'nonce-([^']+)'/.exec(policyOf(login))?.[1] ?? "";
        expect(policyOf(login), host).toBe(
          SITE_POLICY(loginNonce, TURNSTILE_FRAME),
        );
      }
    },
  );

  it("keeps the report address on a handler of a shop's host, the report route's own path included", async () => {
    for (const target of [
      "/api/account/login",
      "/api/signup/submit",
      "/api/csp-reports",
    ]) {
      const sent = await send(target, { host: TENANT_HOST, method: "POST" });
      if (sent.answer.status === 200) {
        expect(policyOf(sent), target).toContain("report-uri /api/csp-reports");
      }
    }
  });

  it("serves /ro/signup on a shop's host as the shop's own missing page: rewritten away from the sign-up page, never listed, never counted", async () => {
    for (const host of [LEMNARIA_HOST, TENANT_HOST]) {
      const sent = await send(FORM_PATH, { host });

      expect(
        sent.answer.headers.get("x-middleware-rewrite") ?? "",
        host,
      ).toContain("/ro/_unmatched");
      expect(policyOf(sent), host).toContain("report-uri /api/csp-reports");
      expect(policyOf(sent), host).not.toContain(TURNSTILE_FRAME);
    }
  });

  it("answers the sign-up host as any host when the surface is not configured: the rewrite, and the shop's policy", async () => {
    vi.stubEnv("PLATFORM_SIGNUP_HOST", undefined);

    const sent = await send(FORM_PATH, { host: SIGNUP_HOST_VALUE });

    expect(sent.answer.headers.get("x-middleware-rewrite") ?? "").toContain(
      "/ro/_unmatched",
    );
    expect(policyOf(sent)).toContain("report-uri /api/csp-reports");
  });

  it("answers an empty 404 on the sign-up host when the apex is missing, with no sign-up page served", async () => {
    vi.stubEnv("TENANT_APEX", undefined);

    const sent = await send(FORM_PATH);

    expect(sent.answer.status).toBe(404);
    expect(await sent.answer.text()).toBe("");
  });

  it("does not recognise the sign-up host at all when no host source is named, and reads no host header then", async () => {
    vi.stubEnv("TRUSTED_HOST_SOURCE", undefined);
    const request = new NextRequest(`https://${SIGNUP_HOST_VALUE}${FORM_PATH}`);
    const read = vi.spyOn(request.headers, "get");

    const answer = await proxy(request);

    expect(answer.headers.get("x-middleware-rewrite") ?? "").toContain(
      "/ro/_unmatched",
    );
    expect(read.mock.calls.map(([name]) => name.toLowerCase())).not.toContain(
      "host",
    );
    expect(read.mock.calls.map(([name]) => name.toLowerCase())).not.toContain(
      "x-forwarded-host",
    );
  });

  it("answers 503 for everything, the form included, when the host source is misconfigured", async () => {
    vi.stubEnv("TRUSTED_HOST_SOURCE", "x-not-a-source");

    const sent = await send(FORM_PATH);

    expect(sent.answer.status).toBe(503);
  });
});
