import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { proxy } from "../../src/proxy";
import {
  buildContentSecurityPolicy,
  CONTENT_SECURITY_POLICY_MODE,
  cspResponseHeaderName,
  CSP_REPORT_PATH,
} from "../../src/lib/security-headers";
import { SIGNUP_PAGE_BY_BLOCK_CEILING } from "../../src/lib/server/rate-limit/limit-policy";
import { listedSignUpPages } from "../../src/lib/server/signup/signup-surface";
import roMessages from "../../src/messages/ro.json";
import { countingDirectory } from "../lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "../lib/server/organization/directory-for-tests";
import { currentPlatformCeilingStore } from "../support/platform-ceiling-store";
import { useOrganizationDirectory } from "../support/request-world";
import {
  APPLICATION_DATABASE_PLACEHOLDER,
  baselineDirectory,
  PROVISIONING_DATABASE_PLACEHOLDER,
  SIGNUP_HOST_VALUE,
  TENANT_APEX_VALUE,
  TENANT_HOST,
  useBaselineDirectoryAndSettings,
} from "../support/signup-surface-baseline";

/**
 * M23 W5-S4b: the form page is listed, so the proxy passes it on under the account pages' headers and a policy without a
 * report address, counts its reads in the platform's table (plan section 5, first row, A7) and sends its Russian twin to
 * the Romanian page. The resolver is never asked for any of it, which a spy on it counts.
 */

const resolverCalls = vi.hoisted(() => ({ count: 0 }));

vi.mock(
  "@/lib/server/organization/organization-of-request",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("@/lib/server/organization/organization-of-request")
      >();
    return {
      ...original,
      resolveOrganizationOfRequest: (
        ...args: Parameters<typeof original.resolveOrganizationOfRequest>
      ) => {
        resolverCalls.count += 1;
        return original.resolveOrganizationOfRequest(...args);
      },
    };
  },
);

const POLICY_HEADER = cspResponseHeaderName(CONTENT_SECURITY_POLICY_MODE);
const FIGURE = SIGNUP_PAGE_BY_BLOCK_CEILING.figure;
const FROM_ONE_NETWORK = { "x-forwarded-for": "192.0.2.77" };
const FROM_ANOTHER_NETWORK = { "x-forwarded-for": "198.51.100.5" };

let directory: CountingDirectory;

function useEnvironment(networkSource: "vercel" | undefined): void {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  vi.stubEnv("CLIENT_NETWORK_SOURCE", networkSource);
  vi.stubEnv("PLATFORM_SIGNUP_HOST", SIGNUP_HOST_VALUE);
  vi.stubEnv("TENANT_APEX", TENANT_APEX_VALUE);
  vi.stubEnv("DATABASE_URL", APPLICATION_DATABASE_PLACEHOLDER);
  vi.stubEnv("PROVISIONING_DATABASE_URL", PROVISIONING_DATABASE_PLACEHOLDER);
}

function answerOf(
  path: string,
  host: string,
  headers: Record<string, string> = {},
): Promise<Response> | Response {
  return proxy(
    new NextRequest(`https://${host}${path}`, {
      headers: { host, ...headers },
    }),
  );
}

const policyOf = (answer: Response): string =>
  answer.headers.get(POLICY_HEADER) ?? "";

beforeEach(() => {
  resolverCalls.count = 0;
  useBaselineDirectoryAndSettings();
  directory = countingDirectory(baselineDirectory());
  useOrganizationDirectory(directory);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the list", () => {
  it("holds the form page and the confirmation page", () => {
    expect(listedSignUpPages()).toEqual([
      { segments: ["signup"], kind: "form" },
      { segments: ["signup", "verify"], kind: "verify" },
    ]);
  });
});

describe("the form page through the proxy, no network source named", () => {
  beforeEach(() => {
    useEnvironment(undefined);
  });

  it("is passed on as the account challenge pages are: noindex, no store, the challenge's frame, and the site's referrer rule", () => {
    const answer = answerOf("/ro/signup", SIGNUP_HOST_VALUE);

    expect(answer).not.toBeInstanceOf(Promise);
    const served = answer as Response;
    expect(served.status).toBe(200);
    expect(served.headers.get("x-middleware-next")).toBe("1");
    expect(served.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(served.headers.get("cache-control")).toBe("private, no-store");
    expect(served.headers.get("referrer-policy")).toBeNull();
    expect(policyOf(served)).toContain(
      "frame-src https://challenges.cloudflare.com",
    );
  });

  it("carries a policy with no report address, so no browser posts to a path the host answers with an empty 404", () => {
    const served = answerOf("/ro/signup", SIGNUP_HOST_VALUE) as Response;

    expect(policyOf(served)).not.toContain("report-uri");
    expect(policyOf(served)).not.toContain(CSP_REPORT_PATH);
    expect(policyOf(served)).toContain("frame-ancestors 'none'");
  });

  it("changes nothing of another host's policy, which keeps its report address", () => {
    const served = answerOf("/ro/account/register", TENANT_HOST);

    return Promise.resolve(served).then((answer) => {
      expect(policyOf(answer)).toContain(`report-uri ${CSP_REPORT_PATH}`);
    });
  });

  it("is built by the same function with the report address by default and without it when none is named", () => {
    const policy = { nonce: "n", isDevelopment: false };

    expect(buildContentSecurityPolicy(policy)).toContain(
      `report-uri ${CSP_REPORT_PATH}`,
    );
    expect(
      buildContentSecurityPolicy({ ...policy, reportPaths: [] }),
    ).not.toContain("report-uri");
    expect(buildContentSecurityPolicy({ ...policy, reportPaths: [] })).toBe(
      buildContentSecurityPolicy(policy)
        .split("; ")
        .filter((directive) => !directive.startsWith("report-uri"))
        .join("; "),
    );
  });

  it("sends its Russian twin to the Romanian page, with every parameter of the query kept", () => {
    const answer = answerOf(
      "/ru/signup?a=1&a=2&b=%20x",
      SIGNUP_HOST_VALUE,
    ) as Response;

    const location = new URL(answer.headers.get("location") ?? "");
    expect(answer.status).toBe(307);
    expect(location.pathname).toBe("/ro/signup");
    expect(location.searchParams.getAll("a")).toEqual(["1", "2"]);
    expect(location.searchParams.get("b")).toBe(" x");
  });

  it.each([
    "/ro/signup/x",
    "/ro/signup/verify/x",
    "/ru/signup/x",
    "/RO/signup",
    "/ro/signup/",
  ])(
    "answers %s with the host's empty 404, as before the page existed",
    async (path) => {
      const answer = await answerOf(path, SIGNUP_HOST_VALUE);

      expect(answer.status).toBe(404);
      expect(await answer.text()).toBe("");
    },
  );

  it("never asks the resolver or the directory, and counts nothing where no network source is named", async () => {
    const recorded = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

    await answerOf("/ro/signup", SIGNUP_HOST_VALUE);
    await answerOf("/ru/signup", SIGNUP_HOST_VALUE);
    await answerOf("/api/signup/availability", SIGNUP_HOST_VALUE);

    expect(resolverCalls.count).toBe(0);
    expect(directory.askedHosts).toEqual([]);
    expect(recorded).not.toHaveBeenCalled();
  });
});

describe("the form page's reads, counted where a network source is named", () => {
  beforeEach(() => {
    useEnvironment("vercel");
  });

  it("counts one hit in the platform's table for a served read, under no organization", async () => {
    const recorded = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

    const answer = await answerOf(
      "/ro/signup",
      SIGNUP_HOST_VALUE,
      FROM_ONE_NETWORK,
    );

    expect(answer.status).toBe(200);
    expect(recorded).toHaveBeenCalledTimes(1);
    expect(resolverCalls.count).toBe(0);
    expect(directory.askedHosts).toEqual([]);
  });

  it("counts neither the Russian twin's redirect nor a handler's path, nor a path the host does not list", async () => {
    const recorded = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

    await answerOf("/ru/signup", SIGNUP_HOST_VALUE, FROM_ONE_NETWORK);
    await answerOf("/api/signup/submit", SIGNUP_HOST_VALUE, FROM_ONE_NETWORK);
    await answerOf("/ro/signup/x", SIGNUP_HOST_VALUE, FROM_ONE_NETWORK);

    expect(recorded).not.toHaveBeenCalled();
  });

  it("refuses the read past the ceiling with a 429 page that is noindex, never stored, and told in whole seconds", async () => {
    for (let read = 0; read < FIGURE; read += 1) {
      const allowed = await answerOf(
        "/ro/signup",
        SIGNUP_HOST_VALUE,
        FROM_ONE_NETWORK,
      );
      expect(allowed.status).toBe(200);
    }

    const refused = await answerOf(
      "/ro/signup",
      SIGNUP_HOST_VALUE,
      FROM_ONE_NETWORK,
    );

    expect(refused.status).toBe(429);
    const wait = Number(refused.headers.get("retry-after"));
    expect(Number.isInteger(wait)).toBe(true);
    expect(wait).toBeGreaterThanOrEqual(1);
    expect(wait).toBeLessThanOrEqual(3600);
    expect(refused.headers.get("content-type")).toContain("text/html");
    expect(refused.headers.get("cache-control")).toContain("no-store");
    expect(refused.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(policyOf(refused)).not.toContain("report-uri");
    const sentence = roMessages.accountForm.rateLimitedFallback.replace(
      /<\/?strong>/g,
      "",
    );
    expect(await refused.text()).toContain(sentence);
    expect(resolverCalls.count).toBe(0);
  });

  it("keeps each network block's count to itself", async () => {
    for (let read = 0; read <= FIGURE; read += 1) {
      await answerOf("/ro/signup", SIGNUP_HOST_VALUE, FROM_ONE_NETWORK);
    }

    const other = await answerOf(
      "/ro/signup",
      SIGNUP_HOST_VALUE,
      FROM_ANOTHER_NETWORK,
    );

    expect(other.status).toBe(200);
  });

  it("serves the page when the counter cannot answer, and no line carries the counter's own error text", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockRejectedValue(
      new Error("the counter is down"),
    );

    const answer = await answerOf(
      "/ro/signup",
      SIGNUP_HOST_VALUE,
      FROM_ONE_NETWORK,
    );

    expect(answer.status).toBe(200);
    expect(answer.headers.get("x-middleware-next")).toBe("1");
    expect(
      [...warn.mock.calls, ...error.mock.calls].flat().join(" "),
    ).not.toContain("the counter is down");
  });
});

describe("the count's own failures", () => {
  beforeEach(() => {
    vi.resetModules();
    useEnvironment("vercel");
  });

  afterEach(() => {
    vi.doUnmock("@/lib/server/rate-limit/signup-page-count");
  });

  it("serves the page and writes one line naming no organization when the counter's module cannot load", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.doMock("@/lib/server/rate-limit/signup-page-count", () => {
      throw new SyntaxError("cannot load");
    });
    const { proxy: freshProxy } = await import("../../src/proxy");
    const read = () =>
      freshProxy(
        new NextRequest(`https://${SIGNUP_HOST_VALUE}/ro/signup`, {
          headers: { host: SIGNUP_HOST_VALUE, ...FROM_ONE_NETWORK },
        }),
      );

    const first = await read();
    const second = await read();

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const lines = warn.mock.calls.filter(([label]) => label === "[signup]");
    expect(lines).toHaveLength(1);
    expect(lines[0]?.[1]).toEqual({
      event: "page-count-unavailable",
      errorType: expect.any(String) as string,
    });
  });

  it("writes one line for the process whatever the kind of the failure", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const failures = [new TypeError("one"), new RangeError("two")];
    vi.doMock("@/lib/server/rate-limit/signup-page-count", () => ({
      refusalOfSignUpPageRead: () =>
        Promise.reject(failures.shift() ?? new Error("none left")),
    }));
    const { proxy: freshProxy } = await import("../../src/proxy");
    const read = () =>
      freshProxy(
        new NextRequest(`https://${SIGNUP_HOST_VALUE}/ro/signup`, {
          headers: { host: SIGNUP_HOST_VALUE, ...FROM_ONE_NETWORK },
        }),
      );

    expect((await read()).status).toBe(200);
    expect((await read()).status).toBe(200);

    const lines = warn.mock.calls.filter(([label]) => label === "[signup]");
    expect(lines).toEqual([
      ["[signup]", { event: "page-count-unavailable", errorType: "TypeError" }],
    ]);
  });

  it("serves the page uncounted when the counter's module does not even load within the read deadline", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.doMock(
      "@/lib/server/rate-limit/signup-page-count",
      () => new Promise(() => undefined),
    );
    const { proxy: freshProxy } = await import("../../src/proxy");

    const pending = freshProxy(
      new NextRequest(`https://${SIGNUP_HOST_VALUE}/ro/signup`, {
        headers: { host: SIGNUP_HOST_VALUE, ...FROM_ONE_NETWORK },
      }),
    );
    await vi.advanceTimersByTimeAsync(300);
    const answer = await pending;

    expect(answer.status).toBe(200);
    expect(answer.headers.get("x-middleware-next")).toBe("1");
    expect(
      warn.mock.calls.filter(([label]) => label === "[signup]"),
    ).toHaveLength(1);
  });

  it("serves the page uncounted when the judgement does not come within the read deadline", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.doMock("@/lib/server/rate-limit/signup-page-count", () => ({
      refusalOfSignUpPageRead: () => new Promise(() => undefined),
    }));
    const { proxy: freshProxy } = await import("../../src/proxy");

    const pending = freshProxy(
      new NextRequest(`https://${SIGNUP_HOST_VALUE}/ro/signup`, {
        headers: { host: SIGNUP_HOST_VALUE, ...FROM_ONE_NETWORK },
      }),
    );
    await vi.advanceTimersByTimeAsync(300);
    const answer = await pending;

    expect(answer.status).toBe(200);
    expect(answer.headers.get("x-middleware-next")).toBe("1");
  });
});
