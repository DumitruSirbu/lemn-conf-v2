import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { proxy } from "../../src/proxy";
import {
  CONTENT_SECURITY_POLICY_MODE,
  cspResponseHeaderName,
  CSP_REPORT_PATH,
} from "../../src/lib/security-headers";
import { SIGNUP_PAGE_BY_BLOCK_CEILING } from "../../src/lib/server/rate-limit/limit-policy";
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
  useBaselineDirectoryAndSettings,
} from "../support/signup-surface-baseline";

/**
 * M23 W5-S5: the confirmation page is listed, so the proxy passes it on under the account pages' headers with the
 * token pages' `no-referrer` rule and a policy with no frame and no report address, counts its reads in the platform's
 * table, and sends its Russian twin to the Romanian page. The resolver and the directory are never asked for any of it.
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
const VERIFY_PATH = "/ro/signup/verify";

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
  headers: Record<string, string> = {},
): Promise<Response> | Response {
  return proxy(
    new NextRequest(`https://${SIGNUP_HOST_VALUE}${path}`, {
      headers: { host: SIGNUP_HOST_VALUE, ...headers },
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
  vi.restoreAllMocks();
});

describe("the confirmation page through the proxy, no network source named", () => {
  beforeEach(() => {
    useEnvironment(undefined);
  });

  it("is passed on as a token page: noindex, no store, no referrer, no frame, and no report address", () => {
    const answer = answerOf(VERIFY_PATH);

    expect(answer).not.toBeInstanceOf(Promise);
    const served = answer as Response;
    expect(served.status).toBe(200);
    expect(served.headers.get("x-middleware-next")).toBe("1");
    expect(served.headers.get("x-middleware-rewrite")).toBeNull();
    expect(served.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(served.headers.get("cache-control")).toBe("private, no-store");
    expect(served.headers.get("referrer-policy")).toBe("no-referrer");
    expect(policyOf(served)).toContain("frame-src 'none'");
    expect(policyOf(served)).not.toContain("challenges.cloudflare.com");
    expect(policyOf(served)).not.toContain("report-uri");
    expect(policyOf(served)).not.toContain(CSP_REPORT_PATH);
    expect(policyOf(served)).toContain("frame-ancestors 'none'");
  });

  it("sends its Russian twin to the Romanian page with every parameter of the query kept, referrer rule and all", () => {
    const answer = answerOf("/ru/signup/verify?a=1&a=2&b=%20x") as Response;

    const location = new URL(answer.headers.get("location") ?? "");
    expect(answer.status).toBe(307);
    expect(location.pathname).toBe(VERIFY_PATH);
    expect(location.searchParams.getAll("a")).toEqual(["1", "2"]);
    expect(location.searchParams.get("b")).toBe(" x");
  });

  it.each([
    "/ro/signup/verify/",
    "/ro/signup/verify/x",
    "/ru/signup/verify/x",
    "/RO/signup/verify",
    "/ro/signup%2Fverify",
    "/ro/signup/Verify",
  ])("answers %s with the host's empty 404", async (path) => {
    const answer = await answerOf(path);

    expect(answer.status).toBe(404);
    expect(await answer.text()).toBe("");
  });

  it("never asks the resolver or the directory, and counts nothing where no network source is named", async () => {
    const recorded = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

    await answerOf(VERIFY_PATH);
    await answerOf("/ru/signup/verify");
    await answerOf("/api/signup/verify/read");
    await answerOf("/api/signup/verify/confirm");

    expect(resolverCalls.count).toBe(0);
    expect(directory.askedHosts).toEqual([]);
    expect(recorded).not.toHaveBeenCalled();
  });
});

describe("the confirmation page's reads, counted where a network source is named", () => {
  beforeEach(() => {
    useEnvironment("vercel");
  });

  it("counts one hit in the platform's table for a served read, under no organization", async () => {
    const recorded = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

    const answer = await answerOf(VERIFY_PATH, FROM_ONE_NETWORK);

    expect(answer.status).toBe(200);
    expect(answer.headers.get("referrer-policy")).toBe("no-referrer");
    expect(recorded).toHaveBeenCalledTimes(1);
    expect(resolverCalls.count).toBe(0);
    expect(directory.askedHosts).toEqual([]);
  });

  it("counts neither the Russian twin's redirect, nor a handler's path, nor a path the host does not list", async () => {
    const recorded = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

    await answerOf("/ru/signup/verify", FROM_ONE_NETWORK);
    await answerOf("/api/signup/verify/read", FROM_ONE_NETWORK);
    await answerOf("/ro/signup/verify/x", FROM_ONE_NETWORK);

    expect(recorded).not.toHaveBeenCalled();
  });

  it("refuses the read past the ceiling with a 429 page that is noindex, never stored, and told in whole seconds", async () => {
    for (let read = 0; read < FIGURE; read += 1) {
      expect((await answerOf(VERIFY_PATH, FROM_ONE_NETWORK)).status).toBe(200);
    }

    const refused = await answerOf(VERIFY_PATH, FROM_ONE_NETWORK);

    expect(refused.status).toBe(429);
    const wait = Number(refused.headers.get("retry-after"));
    expect(Number.isInteger(wait)).toBe(true);
    expect(wait).toBeGreaterThanOrEqual(1);
    expect(refused.headers.get("cache-control")).toContain("no-store");
    expect(refused.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(policyOf(refused)).not.toContain("report-uri");
    expect(resolverCalls.count).toBe(0);
  });

  it("serves the page when the counter cannot answer", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockRejectedValue(
      new Error("the counter is down"),
    );

    const answer = await answerOf(VERIFY_PATH, FROM_ONE_NETWORK);

    expect(answer.status).toBe(200);
    expect(answer.headers.get("x-middleware-next")).toBe("1");
  });
});
