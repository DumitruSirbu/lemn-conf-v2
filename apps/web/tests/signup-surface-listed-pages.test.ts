import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { proxy } from "../src/proxy";
import { countingDirectory } from "./lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "./lib/server/organization/directory-for-tests";
import { useOrganizationDirectory } from "./support/request-world";
import {
  baselineDirectory,
  LIVE_POLICY_HEADER,
  SIGNUP_HOST_VALUE,
  SIGNUP_VARIABLE_SETTINGS,
  TENANT_HOST,
  useEnvironment,
} from "./support/signup-surface-baseline";
import type { HostScenario } from "./support/signup-surface-baseline";

/**
 * M23 W5-S2: what the sign-up host does with a page once the page is listed. Since W5-S4b the form page is listed in
 * production (`listedSignUpPages()`), and this file still stands its own list in place of the module's, for these tests
 * only, so that the verify page the plan adds later is covered too: the proxy reads the list as data, and judges with
 * whatever list it is handed, so there is no switch in production code. The two pages' headers, the `307` of the
 * Russian twin and the exact-path rule are what is recorded. Page counting is written (W5-S4b) and is tested in
 * `signup/signup-form-page-proxy.test.ts`; no network source is named here, so nothing is counted.
 */

vi.mock("@/lib/server/signup/signup-surface", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/lib/server/signup/signup-surface")
  >()),
  listedSignUpPages: () => [
    { segments: ["signup"], kind: "form" },
    { segments: ["signup", "verify"], kind: "verify" },
  ],
}));

const POLICY_FRAME_OF_FORM = "frame-src https://challenges.cloudflare.com";
const POLICY_FRAME_OF_VERIFY = "frame-src 'none'";

let directory: CountingDirectory;

function answerOf(
  path: string,
  host: string,
  method = "GET",
): Promise<Response> | Response {
  return proxy(
    new NextRequest(`https://${host}${path}`, { method, headers: { host } }),
  );
}

const SIGN_UP_HOST_SCENARIO: HostScenario = {
  name: "the sign-up host, host source `host`",
  hostSource: "host",
  host: SIGNUP_HOST_VALUE,
};

beforeEach(() => {
  const everyVariableSet = SIGNUP_VARIABLE_SETTINGS.find(
    ({ name }) => name === "every sign-up variable set",
  );
  if (everyVariableSet === undefined) {
    throw new Error("the baseline has no such variable setting");
  }
  useEnvironment(SIGN_UP_HOST_SCENARIO, everyVariableSet);
  directory = countingDirectory(baselineDirectory());
  useOrganizationDirectory(directory);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the form page, once listed", () => {
  it("is passed on with the account page headers and the challenge's frame in its policy, and no referrer rule", async () => {
    const answer = await answerOf("/ro/signup", SIGNUP_HOST_VALUE);

    expect(answer.status).toBe(200);
    expect(answer.headers.get("x-middleware-next")).toBe("1");
    expect(answer.headers.get("x-middleware-rewrite")).toBeNull();
    expect(answer.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(answer.headers.get("cache-control")).toBe("private, no-store");
    expect(answer.headers.get("referrer-policy")).toBeNull();
    expect(answer.headers.get(LIVE_POLICY_HEADER)).toContain(
      POLICY_FRAME_OF_FORM,
    );
    expect(directory.askedHosts).toEqual([]);
  });
});

describe("the verify page, once listed", () => {
  it("is passed on with the account page headers, no referrer, and no frame in its policy", async () => {
    const answer = await answerOf("/ro/signup/verify", SIGNUP_HOST_VALUE);

    expect(answer.status).toBe(200);
    expect(answer.headers.get("x-middleware-next")).toBe("1");
    expect(answer.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(answer.headers.get("cache-control")).toBe("private, no-store");
    expect(answer.headers.get("referrer-policy")).toBe("no-referrer");
    expect(answer.headers.get(LIVE_POLICY_HEADER)).toContain(
      POLICY_FRAME_OF_VERIFY,
    );
    expect(directory.askedHosts).toEqual([]);
  });
});

describe("the Russian twin of a listed page", () => {
  it.each([
    ["/ru/signup", "/ro/signup"],
    ["/ru/signup/verify", "/ro/signup/verify"],
  ])("answers 307 from %s to %s with the query kept", async (path, target) => {
    const answer = await answerOf(`${path}?a=1&a=2&b=%20x`, SIGNUP_HOST_VALUE);

    const location = new URL(answer.headers.get("location") ?? "");
    expect(answer.status).toBe(307);
    expect(location.pathname).toBe(target);
    expect(location.searchParams.getAll("a")).toEqual(["1", "2"]);
    expect(location.searchParams.get("b")).toBe(" x");
    expect(directory.askedHosts).toEqual([]);
  });
});

describe("what stays an empty 404 on the sign-up host with two pages listed", () => {
  it.each([
    "/ro/signup/x",
    "/ru/signup/x",
    "/ro/signup/verify/x",
    "/ro/signup/",
    "/RO/signup",
    "/xx/signup",
    "/ro/%73ignup",
    "/ro",
    "/ru",
  ])("%s", async (path) => {
    const answer = await answerOf(path, SIGNUP_HOST_VALUE);

    expect(answer.status).toBe(404);
    expect(await answer.text()).toBe("");
    expect(answer.headers.get("x-middleware-next")).toBeNull();
    expect(directory.askedHosts).toEqual([]);
  });
});

describe("another host, with two pages listed", () => {
  it("still rewrites the pages' addresses, and never serves them", async () => {
    const answer = await answerOf("/ro/signup/verify", TENANT_HOST);

    expect(answer.headers.get("x-middleware-rewrite")).toBe(
      `https://${TENANT_HOST}/ro/_unmatched/verify`,
    );
    expect(answer.headers.get("referrer-policy")).toBeNull();
  });
});
