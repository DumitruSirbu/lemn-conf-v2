import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { proxy } from "../src/proxy";
import { hostNormalForm } from "../src/lib/server/organization/host-normal-form";
import { normalizedHostOrUndefined } from "../src/lib/server/organization/organization-of-request";
import {
  FOLDERS_WITH_THEIR_OWN_CATCH_ALL,
  judgeSignUpRequest,
  SIGNUP_HANDLER_PATHS,
  unmatchedPathOf,
} from "../src/lib/server/signup/signup-surface";
import { countingDirectory } from "./lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "./lib/server/organization/directory-for-tests";
import { useOrganizationDirectory } from "./support/request-world";
import {
  APPLICATION_DATABASE_PLACEHOLDER,
  baselineDirectory,
  LIVE_POLICY_HEADER,
  LEMNARIA_HOST,
  PROVISIONING_DATABASE_PLACEHOLDER,
  routingOf,
  SIGNUP_HOST_VALUE,
  TENANT_APEX_VALUE,
  TENANT_HOST,
  useBaselineDirectoryAndSettings,
} from "./support/signup-surface-baseline";
import type { RecordedRouting } from "./support/signup-surface-baseline";

/**
 * M23 W5-S2: the proxy's sign-up host branch and its path rule (plan section 3a, A2 to A6; D2, D3; section 4.4; SU-2's
 * proxy half). Since W5-S4b the form page is listed, so on the sign-up host the four handlers and `/ro/signup` pass; the
 * pages' own headers, the `307` and the listed list are in `signup-surface-listed-pages.test.ts` and
 * `signup/signup-form-page-proxy.test.ts`. Fakes only: no database, no network.
 */

const SIGNUP_HOST = SIGNUP_HOST_VALUE;
const HOST_SOURCE = "TRUSTED_HOST_SOURCE";

interface Environment {
  /** `TRUSTED_HOST_SOURCE`; `undefined` is absent. */
  readonly source: string | undefined;
  readonly signUpHost: string | undefined;
  readonly apex: string | undefined;
  readonly provisioning: ProvisioningState;
}

type ProvisioningState = "configured" | "not configured" | "mismatch";

const ALL_SET: Environment = {
  source: "host",
  signUpHost: SIGNUP_HOST,
  apex: TENANT_APEX_VALUE,
  provisioning: "configured",
};

let directory: CountingDirectory;

function useEnvironment(environment: Environment): void {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv(HOST_SOURCE, environment.source);
  vi.stubEnv("CLIENT_NETWORK_SOURCE", undefined);
  vi.stubEnv("PLATFORM_SIGNUP_HOST", environment.signUpHost);
  vi.stubEnv("TENANT_APEX", environment.apex);
  vi.stubEnv("DATABASE_URL", APPLICATION_DATABASE_PLACEHOLDER);
  vi.stubEnv(
    "PROVISIONING_DATABASE_URL",
    provisioningUrlOf(environment.provisioning),
  );
}

function provisioningUrlOf(state: ProvisioningState): string | undefined {
  if (state === "not configured") return undefined;
  return state === "configured"
    ? PROVISIONING_DATABASE_PLACEHOLDER
    : "postgres://provisioning:placeholder@database.baseline.invalid/another";
}

function requestAt(
  path: string,
  host: string | undefined,
  {
    method = "GET",
    headers = {},
  }: { method?: string; headers?: HeadersInit } = {},
): NextRequest {
  const request = new NextRequest(new URL(path, "https://request.example"), {
    method,
    headers,
  });
  request.headers.delete("host");
  if (host !== undefined) request.headers.set("host", host);
  return request;
}

async function answerOf(
  path: string,
  host: string | undefined,
  options: { method?: string; headers?: HeadersInit } = {},
): Promise<Response> {
  return proxy(requestAt(path, host, options));
}

/** What an answer is, in the words of section 4.4: `404`, `503`, passed on, or rewritten to a path. */
type Outcome =
  | "empty 404"
  | "empty 503"
  | "passed on"
  | "307 to the Romanian page"
  | `rewritten to ${string}`;

async function outcomeOf(answer: Response): Promise<Outcome> {
  const routing: RecordedRouting = routingOf(answer);
  if (routing.kind === "rewrite") return `rewritten to ${routing.pathname}`;
  if (routing.kind === "pass-on") return "passed on";
  if (answer.status === 307) return "307 to the Romanian page";
  expect(await answer.text()).toBe("");
  expect(answer.headers.get("x-middleware-next")).toBeNull();
  if (answer.status === 404) return "empty 404";
  if (answer.status === 503) return "empty 503";
  throw new Error(
    `an answer of ${String(answer.status)} is none of section 4.4's`,
  );
}

beforeEach(() => {
  useBaselineDirectoryAndSettings();
  directory = countingDirectory(baselineDirectory());
  useOrganizationDirectory(directory);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the sign-up host, every sign-up variable configured and the form page listed", () => {
  beforeEach(() => {
    useEnvironment(ALL_SET);
  });

  it.each([
    "/ro/signup/x",
    "/ro/signup/verify/x",
    "/ru/signup/x",
    "/RO/signup",
    "/ro/%73ignup",
    "/ro/signup%2Fverify",
    "/ro/signup/",
    "/api/signup/availability/",
    "/api/signup",
    "/api/signup/verify",
    "/api/signup/submitx",
    "/API/signup/submit",
    "/",
    "/ro",
    "/ru",
    "/ro/account/login",
    "/ro/signup/../account/login",
    "/ro/d/V1StGXR8Z5jdHi6BmyT_a",
    "/ro/staff/kitchens",
    "/api/presets",
    "/api/csp-reports",
    "/internal/anything",
    "/unknown",
  ])("answers an empty 404 for %s and asks no directory", async (path) => {
    expect(await outcomeOf(await answerOf(path, SIGNUP_HOST))).toBe(
      "empty 404",
    );
    expect(directory.askedHosts).toEqual([]);
  });

  it("passes the form page on and sends its Russian twin to it, with no directory read", async () => {
    expect(await outcomeOf(await answerOf("/ro/signup", SIGNUP_HOST))).toBe(
      "passed on",
    );
    expect(await outcomeOf(await answerOf("/ru/signup", SIGNUP_HOST))).toBe(
      "307 to the Romanian page",
    );
    expect(directory.askedHosts).toEqual([]);
  });

  it.each(SIGNUP_HANDLER_PATHS)(
    "passes %s on, GET and POST, with the page policy and no directory read",
    async (path) => {
      for (const method of ["GET", "POST"]) {
        const answer = await answerOf(path, SIGNUP_HOST, { method });

        expect(await outcomeOf(answer)).toBe("passed on");
        expect(answer.headers.get(LIVE_POLICY_HEADER)).toContain(
          "frame-src 'none'",
        );
      }
      expect(directory.askedHosts).toEqual([]);
    },
  );

  it("lists exactly the four handlers", () => {
    expect([...SIGNUP_HANDLER_PATHS]).toEqual([
      "/api/signup/availability",
      "/api/signup/submit",
      "/api/signup/verify/read",
      "/api/signup/verify/confirm",
    ]);
  });

  it.each([
    "SIGNUP.tenants.example",
    "Signup.Tenants.Example",
    "signup.tenants.example.",
    "signup.tenants.example:4330",
    "SIGNUP.tenants.example.:443",
  ])("recognises the host written as %s", async (host) => {
    const answer = await answerOf("/ro/signup/x", host);

    expect(await outcomeOf(answer)).toBe("empty 404");
    expect(directory.askedHosts).toEqual([]);
  });

  it.each([
    "xsignup.tenants.example",
    "signup.tenants.example.evil.example",
    "signup.tenants.example@evil.example",
    "tenants.example",
    "other.tenants.example",
    "signup.other.example",
    "",
  ])("does not recognise the host written as %j", async (host) => {
    const answer = await answerOf("/ro/signup/x", host);

    expect(await outcomeOf(answer)).toBe("rewritten to /ro/_unmatched/x");
  });

  it("does not recognise a request with no Host header, even with a forwarded one naming the sign-up host", async () => {
    const answer = await answerOf("/ro/signup/x", undefined, {
      headers: { "x-forwarded-host": SIGNUP_HOST },
    });

    expect(await outcomeOf(answer)).toBe("empty 404");
    expect(directory.askedHosts).toEqual([]);
  });

  it("is not moved by x-forwarded-host on a tenant's host, where the tenant's own catch-all answers", async () => {
    const answer = await answerOf("/ro/signup/x", TENANT_HOST, {
      headers: { "x-forwarded-host": SIGNUP_HOST },
    });

    expect(await outcomeOf(answer)).toBe("rewritten to /ro/_unmatched/x");
    expect(directory.askedHosts).toEqual([TENANT_HOST]);
  });

  it("is not moved by x-forwarded-host on a tenant's host for a handler either: the resolver is asked for the tenant", async () => {
    const answer = await answerOf("/api/signup/submit", TENANT_HOST, {
      method: "POST",
      headers: { "x-forwarded-host": SIGNUP_HOST },
    });

    expect(await outcomeOf(answer)).toBe("passed on");
    expect(directory.askedHosts).toEqual([TENANT_HOST]);
  });
});

describe("the sign-up host with TENANT_APEX missing or malformed", () => {
  it.each([undefined, "tenants", "", "Tenants.Example", "tenants.example:80"])(
    "answers an empty 404 for every path, the four handlers included, when the apex is %j",
    async (apex) => {
      useEnvironment({ ...ALL_SET, apex });

      for (const path of [...SIGNUP_HANDLER_PATHS, "/ro/signup", "/ro", "/"]) {
        expect(await outcomeOf(await answerOf(path, SIGNUP_HOST))).toBe(
          "empty 404",
        );
      }
      expect(directory.askedHosts).toEqual([]);
    },
  );

  it("leaves another host as it is", async () => {
    useEnvironment({ ...ALL_SET, apex: undefined });

    expect(await outcomeOf(await answerOf("/ro/signup", LEMNARIA_HOST))).toBe(
      "rewritten to /ro/_unmatched",
    );
    expect(
      await outcomeOf(await answerOf("/api/signup/submit", TENANT_HOST)),
    ).toBe("passed on");
  });
});

describe("a misconfigured TRUSTED_HOST_SOURCE", () => {
  it.each(["", "Host", "forwarded", "x-forwarded-host", " host"])(
    "answers an empty 503 to every request, the sign-up host's and a tenant's, when the source is %j",
    async (source) => {
      useEnvironment({ ...ALL_SET, source });

      for (const host of [SIGNUP_HOST, TENANT_HOST, LEMNARIA_HOST]) {
        for (const path of ["/ro/signup", "/api/signup/submit", "/ro"]) {
          expect(await outcomeOf(await answerOf(path, host))).toBe("empty 503");
        }
      }
      expect(directory.askedHosts).toEqual([]);
    },
  );
});

describe("a cron path on the sign-up host", () => {
  it("skips the sign-up branch and the host check, as it does on every host", async () => {
    useEnvironment(ALL_SET);

    const answer = await answerOf("/api/cron/prune-rate-limits", SIGNUP_HOST);

    expect(await outcomeOf(answer)).toBe("passed on");
    expect(directory.askedHosts).toEqual([]);
  });
});

describe("the rewrite on every host that is not the sign-up host", () => {
  beforeEach(() => {
    useEnvironment(ALL_SET);
  });

  it("keeps the query and writes the target's URL out in full", async () => {
    const answer = await proxy(
      new NextRequest(
        `https://${TENANT_HOST}/ro/signup/verify?a=1&a=2&b=%20x`,
        { headers: { host: TENANT_HOST } },
      ),
    );

    expect(answer.headers.get("x-middleware-rewrite")).toBe(
      `https://${TENANT_HOST}/ro/_unmatched/verify?a=1&a=2&b=%20x`,
    );
    expect(answer.headers.get("x-middleware-next")).toBeNull();
  });

  it.each([
    ["/ro/signup", "/ro/_unmatched"],
    ["/ro/signup/verify", "/ro/_unmatched/verify"],
    ["/ru/signup/x", "/ru/_unmatched/x"],
    ["/ro/%73ignup", "/ro/_unmatched"],
    ["/ro/%73ignup/verify", "/ro/_unmatched/verify"],
    ["/xx/signup", "/xx/_unmatched"],
    ["/configurator/signup", "/configurator/_unmatched"],
    ["/d/signup/verify", "/d/_unmatched/verify"],
  ])("rewrites %s to %s on a tenant's host", async (path, target) => {
    expect(await outcomeOf(await answerOf(path, TENANT_HOST))).toBe(
      `rewritten to ${target}`,
    );
  });

  it.each([
    "/ro/Signup",
    "/ro/signupx",
    "/ro/%2573ignup",
    "/ro/signup%2Fverify",
    "/ro/%E0%A4%A",
    "/ro/x/signup",
    "/signup",
    "/api/signup/submit",
    "/internal/signup",
    "/ro/account/login",
    "/ro/%S",
  ])("passes %s on unchanged", async (path) => {
    const outcome = await outcomeOf(await answerOf(path, TENANT_HOST));

    expect(outcome).toBe("passed on");
  });

  it("answers the misspelled locale's 404 first, so /RO/signup is not rewritten", async () => {
    expect(await outcomeOf(await answerOf("/RO/signup", TENANT_HOST))).toBe(
      "empty 404",
    );
    expect(await outcomeOf(await answerOf("/%72o/signup", TENANT_HOST))).toBe(
      "empty 404",
    );
  });

  it("lets a customer path keep its locale middleware: /d/signup is a design's page", async () => {
    const answer = await answerOf("/d/signup", TENANT_HOST);

    expect(answer.status).toBe(307);
    expect(answer.headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("leaves the language rule's 307 of a Romanian-only tenant before the rewrite", async () => {
    const answer = await answerOf("/ru/signup/x", "beta.tenants.example");

    expect(answer.status).toBe(307);
    expect(new URL(answer.headers.get("location") ?? "").pathname).toBe(
      "/ro/signup/x",
    );
  });

  it("rewrites with no host source and with no sign-up host configured, from the path alone", async () => {
    for (const environment of [
      { ...ALL_SET, source: undefined },
      { ...ALL_SET, signUpHost: undefined },
      { ...ALL_SET, signUpHost: "" },
      { ...ALL_SET, signUpHost: "Signup.Tenants.Example" },
    ]) {
      useEnvironment(environment);

      expect(await outcomeOf(await answerOf("/ro/signup/x", SIGNUP_HOST))).toBe(
        "rewritten to /ro/_unmatched/x",
      );
    }
  });
});

describe("the sign-up host's answers over the 108 combinations of section 4.4, at the proxy", () => {
  const SOURCES = [undefined, "host", "forwarded"] as const;
  const SIGN_UP_HOSTS = [
    undefined,
    "",
    "Signup.Tenants!",
    SIGNUP_HOST,
  ] as const;
  const APEXES = [undefined, "tenants", TENANT_APEX_VALUE] as const;
  const PROVISIONING: readonly ProvisioningState[] = [
    "configured",
    "not configured",
    "mismatch",
  ];

  /** The three requests that tell the columns apart, each on the would-be sign-up host and on a tenant's host. */
  const REQUESTS = [
    { path: "/api/signup/submit", method: "POST" },
    { path: "/ro/signup", method: "GET" },
    { path: "/ro/account/login", method: "GET" },
  ] as const;

  /** Section 4.4, by column: what the request on the would-be sign-up host and on another host answers. */
  function expectedOutcome(
    environment: Environment,
    request: (typeof REQUESTS)[number],
    isSignUpHost: boolean,
  ): Outcome {
    if (environment.source === "forwarded") return "empty 503";
    const isRewritten = request.path === "/ro/signup";
    const unrecognised = isRewritten
      ? "rewritten to /ro/_unmatched"
      : "passed on";
    const isRecognised =
      environment.source === "host" && environment.signUpHost === SIGNUP_HOST;
    if (!isSignUpHost || !isRecognised) return unrecognised;
    if (environment.apex !== TENANT_APEX_VALUE) return "empty 404";
    return request.path === "/api/signup/submit" ||
      request.path === "/ro/signup"
      ? "passed on"
      : "empty 404";
  }

  const COMBINATIONS: Environment[] = SOURCES.flatMap((source) =>
    SIGN_UP_HOSTS.flatMap((signUpHost) =>
      APEXES.flatMap((apex) =>
        PROVISIONING.map((provisioning) => ({
          source,
          signUpHost,
          apex,
          provisioning,
        })),
      ),
    ),
  );

  it("is 108 combinations", () => {
    expect(COMBINATIONS).toHaveLength(108);
  });

  it.each(COMBINATIONS)(
    "answers as the section's column says: %j",
    async (environment) => {
      useEnvironment(environment);

      for (const request of REQUESTS) {
        for (const isSignUpHost of [true, false]) {
          const host = isSignUpHost ? SIGNUP_HOST : TENANT_HOST;
          const outcome = await outcomeOf(
            await answerOf(request.path, host, { method: request.method }),
          );

          expect(outcome, `${request.method} ${request.path} on ${host}`).toBe(
            expectedOutcome(environment, request, isSignUpHost),
          );
        }
      }
    },
  );

  it("asks the resolver nothing on the sign-up host when the surface is recognised, whatever provisioning says", async () => {
    for (const provisioning of PROVISIONING) {
      useEnvironment({ ...ALL_SET, provisioning });

      await answerOf("/api/signup/submit", SIGNUP_HOST, { method: "POST" });
      await answerOf("/ro/signup", SIGNUP_HOST);
    }

    expect(directory.askedHosts).toEqual([]);
  });
});

describe("hostNormalForm", () => {
  it.each([
    ["SIGNUP.Tenants.Example", "signup.tenants.example"],
    ["signup.tenants.example.", "signup.tenants.example"],
    ["signup.tenants.example:4330", "signup.tenants.example"],
    ["signup.tenants.example.:443", "signup.tenants.example"],
    ["bücher.example", "xn--bcher-kva.example"],
    ["", ""],
    ["a b.example", ""],
  ])("reads %j as %j", (written, normalForm) => {
    expect(hostNormalForm(written)).toBe(normalForm);
  });

  it("is what the resolver's own reading is made of: a stored-shape host is the same, anything else is empty", () => {
    expect(normalizedHostOrUndefined("SIGNUP.Tenants.Example:80")).toBe(
      "signup.tenants.example",
    );
    expect(normalizedHostOrUndefined("a b.example")).toBe("");
    expect(normalizedHostOrUndefined(7)).toBeUndefined();
  });
});

describe("unmatchedPathOf", () => {
  it("never throws on a malformed escape and finds no sign-up address in it", () => {
    expect(unmatchedPathOf("/ro/%")).toBeUndefined();
    expect(unmatchedPathOf("/ro/%E0%A4%A")).toBeUndefined();
  });

  it.each(["", "/", "/ro", "//signup", "ro/signup", "/ro/Signup"])(
    "finds no sign-up address in %j",
    (path) => {
      expect(unmatchedPathOf(path)).toBeUndefined();
    },
  );

  it("holds the two top-level folders with a catch-all of their own to the pair the proxy names", () => {
    expect([...FOLDERS_WITH_THEIR_OWN_CATCH_ALL].sort()).toEqual([
      "api",
      "internal",
    ]);
  });
});

describe("judgeSignUpRequest, asked directly", () => {
  const facts = (environment: Environment, host: string | null) => ({
    environment: {
      TRUSTED_HOST_SOURCE: environment.source,
      PLATFORM_SIGNUP_HOST: environment.signUpHost,
      TENANT_APEX: environment.apex,
    },
    headers: { get: (name: string) => (name === "host" ? host : null) },
    pathname: "/api/signup/submit",
    listedPages: [],
  });

  it("recognises the host only under the source `host`", () => {
    expect(judgeSignUpRequest(facts(ALL_SET, SIGNUP_HOST)).kind).toBe(
      "handler",
    );
    for (const source of [undefined, "", "forwarded"]) {
      expect(
        judgeSignUpRequest(facts({ ...ALL_SET, source }, SIGNUP_HOST)).kind,
      ).toBe("not-the-sign-up-host");
    }
  });

  it("reads a Host header that is not there as no sign-up host", () => {
    expect(judgeSignUpRequest(facts(ALL_SET, null)).kind).toBe(
      "not-the-sign-up-host",
    );
  });
});
