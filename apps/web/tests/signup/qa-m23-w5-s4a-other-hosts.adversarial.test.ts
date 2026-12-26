import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as unmatched from "@/app/api/[...unmatched]/route";

import { forgetAfterTasks, pendingAfterTasks } from "../support/after-queue";
import {
  captureConsole,
  stubSubmitEnvironment,
  VALID_FORM,
  wholeOf,
} from "../support/signup-submit-world";
import {
  ANOTHER_DATABASE,
  PROVISIONING_DATABASE,
  SIGNUP_HOST,
  spyOnEveryStore,
  TENANT_HOST,
  type CallSpies,
} from "../support/signup-surface-world";
import {
  forgetMintedTokens,
  forgetSenders,
  mintedTokens,
  senders,
} from "../support/signup-submit-mocks";

vi.mock("next/server", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.nextServerWithRefusableAfter(
    await original<typeof import("next/server")>(),
  );
});
vi.mock("@/lib/server/account/email-token", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.emailTokenModule(
    await original<typeof import("@/lib/server/account/email-token")>(),
  );
});
vi.mock("@/lib/server/mail/fake-mail-sender", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.fakeMailSenderModule(
    await original<typeof import("@/lib/server/mail/fake-mail-sender")>(),
  );
});

const route = await import("@/app/api/signup/submit/route");

/**
 * M23 W5-S4a (QA), plan section 4.4 and D4 (SU-1, SU-2 for this handler): with the surface off, or the request for
 * another host, every method answers what `api/[...unmatched]` answers, byte for byte, and asks no store, directory,
 * limiter, token generator or sender.
 */

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;

type Environment = readonly (readonly [string, () => void])[];

/** Each way the surface can be off, and the one way it is on with the request for another host. */
const SURFACE_OFF: Environment = [
  ["no host source", () => vi.stubEnv("TRUSTED_HOST_SOURCE", undefined)],
  [
    "a misconfigured host source",
    () => vi.stubEnv("TRUSTED_HOST_SOURCE", "forwarded"),
  ],
  ["no sign-up host", () => vi.stubEnv("PLATFORM_SIGNUP_HOST", undefined)],
  ["an empty sign-up host", () => vi.stubEnv("PLATFORM_SIGNUP_HOST", "")],
  [
    "a malformed sign-up host",
    () => vi.stubEnv("PLATFORM_SIGNUP_HOST", "Signup.Tenants.Example"),
  ],
  ["no apex", () => vi.stubEnv("TENANT_APEX", undefined)],
  ["a one-label apex", () => vi.stubEnv("TENANT_APEX", "example")],
  [
    "no provisioning connection",
    () => vi.stubEnv("PROVISIONING_DATABASE_URL", undefined),
  ],
  [
    "a provisioning connection to another database",
    () => vi.stubEnv("PROVISIONING_DATABASE_URL", ANOTHER_DATABASE),
  ],
  [
    "the application database missing",
    () => vi.stubEnv("DATABASE_URL", undefined),
  ],
];

let spies: CallSpies;

beforeEach(() => {
  stubSubmitEnvironment();
  captureConsole();
  forgetSenders();
  forgetMintedTokens();
  forgetAfterTasks();
  spies = spyOnEveryStore();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("a request that is not served reached the network");
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function request(method: (typeof METHODS)[number], host: string | undefined) {
  const hasBody = method !== "GET" && method !== "OPTIONS";
  return new NextRequest(`https://${SIGNUP_HOST}/api/signup/submit`, {
    method,
    headers: {
      ...(host === undefined ? {} : { host }),
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.9",
    },
    ...(hasBody ? { body: JSON.stringify(VALID_FORM) } : {}),
  });
}

async function answerOf(
  method: (typeof METHODS)[number],
  host: string | undefined,
) {
  const handler = route[method] as (
    request: NextRequest,
  ) => Promise<Response> | Response;
  return wholeOf(await handler(request(method, host)));
}

async function unmatchedAnswerOf(method: (typeof METHODS)[number]) {
  return wholeOf((unmatched[method] as () => Response)());
}

function expectAskedNothing(): void {
  expect(spies.totalCalls()).toBe(0);
  expect(mintedTokens).toEqual([]);
  expect(senders.made).toEqual([]);
  expect(pendingAfterTasks()).toBe(0);
}

describe("the route's exports", () => {
  it("serve every method the catch-all serves, each as a function, and the catch-all's own five unchanged", () => {
    for (const method of METHODS) {
      expect(typeof route[method], method).toBe("function");
    }
    for (const method of [
      "GET",
      "PUT",
      "PATCH",
      "DELETE",
      "OPTIONS",
    ] as const) {
      expect(route[method]).toBe(unmatched[method]);
    }
    expect(
      Object.keys(route)
        .filter((name) => /^[A-Z]+$/.test(name))
        .sort(),
    ).toEqual(Object.keys(unmatched).sort());
    expect("HEAD" in route).toBe("HEAD" in unmatched);
  });

  it("runs on the Node runtime, never cached", () => {
    expect(route.runtime).toBe("nodejs");
    expect(route.dynamic).toBe("force-dynamic");
  });
});

describe.each(SURFACE_OFF)("with %s", (_name, arrange) => {
  it.each(METHODS)(
    "%s, for the sign-up host, a shop and no host, is the catch-all's answer and asks nothing",
    async (method) => {
      arrange();
      const expected = await unmatchedAnswerOf(method);

      for (const host of [SIGNUP_HOST, TENANT_HOST, undefined]) {
        expect(
          await answerOf(method, host),
          `${method} ${String(host)}`,
        ).toEqual(expected);
      }
      expectAskedNothing();
    },
  );
});

describe("with the surface on, for another host", () => {
  it.each(METHODS)(
    "%s for a shop, an apex, a sibling and a lookalike is the catch-all's answer and asks nothing",
    async (method) => {
      const expected = await unmatchedAnswerOf(method);

      for (const host of [
        TENANT_HOST,
        "tenants.example",
        "other.tenants.example",
        `${SIGNUP_HOST}.evil.test`,
        "signup.tenants.example.evil.test",
        `x${SIGNUP_HOST}`,
        "[::1]",
        "",
      ]) {
        expect(await answerOf(method, host), `${method} ${host}`).toEqual(
          expected,
        );
      }
      expectAskedNothing();
    },
  );

  it("serves only POST on the sign-up host itself; the other five are still the catch-all's answer", async () => {
    for (const method of [
      "GET",
      "PUT",
      "PATCH",
      "DELETE",
      "OPTIONS",
    ] as const) {
      expect(await answerOf(method, SIGNUP_HOST), method).toEqual(
        await unmatchedAnswerOf(method),
      );
    }
    expectAskedNothing();
  });

  it("answers the catch-all's 404 with no body, no content type and no store of the answer", async () => {
    const answer = await unmatchedAnswerOf("POST");

    expect(answer.status).toBe(404);
    expect(answer.body).toBe("");
    expect(answer.headers).toEqual([["cache-control", "no-store"]]);
    expect(PROVISIONING_DATABASE).toBeDefined();
  });
});
