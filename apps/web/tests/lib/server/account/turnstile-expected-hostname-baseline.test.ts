import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import {
  TURNSTILE_SECRET_KEY_VARIABLE,
  verifyTurnstile,
  type TurnstileOutcome,
} from "@/lib/server/account/turnstile-verification";
import { FAKE_MAIL_FLAG } from "@/lib/server/mail/fake-mail-flag";
import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import { ACME_ORGANIZATION } from "../../../support/test-organizations";

// The baseline of the rule as it stands before W5 changes it (parent plan 5.6, "after a baseline test of today's rule").
// Today siteverify's `hostname` must equal the host of `LEMNARIA_PUBLIC_ORIGIN`, whichever organization the attempt is
// made in, so on any other host every challenge fails. `turnstile-verification-organization.test.ts` holds only the three
// constant lines of a deployment that cannot judge a challenge; nothing before this file asked siteverify, so none named
// the comparison itself. When W5 makes the expected hostname per organization, the tests that say "today" change with it,
// each one named in that wave's handoff; the ones about the secret, the action and the token's size are meant to stay.

const ORDINARY_SECRET = "a-secret-that-is-not-a-documented-test-one";
const DOCUMENTED_TEST_SECRETS = [
  "1x0000000000000000000000000000000AA",
  "2x0000000000000000000000000000000AA",
  "3x0000000000000000000000000000000AA",
] as const;
const PUBLIC_ORIGIN = "https://shop.lemnaria.example";
const PUBLIC_HOST = "shop.lemnaria.example";
const ACTION = "register";
const REQUEST = {
  organization: ACME_ORGANIZATION,
  token: "a-token",
  expectedAction: ACTION,
} as const;

let fetchMock: MockInstance<typeof fetch>;

/** What siteverify answers, as a fresh response each time it is asked. */
function siteverifyAnswers(body: unknown): void {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ),
  );
}

function answerOf(overrides: Record<string, unknown> = {}) {
  return { success: true, action: ACTION, hostname: PUBLIC_HOST, ...overrides };
}

function verdictOfAnswer(
  overrides: Record<string, unknown> = {},
): Promise<TurnstileOutcome> {
  siteverifyAnswers(answerOf(overrides));
  return verifyTurnstile(REQUEST);
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, ORDINARY_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, PUBLIC_ORIGIN);
  vi.stubEnv(FAKE_MAIL_FLAG, "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("today's rule, before W5 changes it: siteverify's hostname must equal the host of LEMNARIA_PUBLIC_ORIGIN", () => {
  it("passes a challenge answered for the very host of the public origin", async () => {
    expect(await verdictOfAnswer()).toBe("passed");
  });

  it("asks siteverify once, with the secret and the token and nothing about the host it expects", async () => {
    await verdictOfAnswer();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [address, init] = fetchMock.mock.calls[0] ?? [];
    expect(address).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    expect(JSON.parse(init?.body as string)).toEqual({
      secret: ORDINARY_SECRET,
      response: "a-token",
    });
  });

  it.each([
    ["another organization's host", "acme.example"],
    ["a subdomain of the host", `www.${PUBLIC_HOST}`],
    ["a subdomain two labels deep", `a.b.${PUBLIC_HOST}`],
    ["a parent domain of the host", "lemnaria.example"],
    ["the bare top-level domain", "example"],
    ["a host that only ends in the host's letters", `evil${PUBLIC_HOST}`],
    ["the host with a trailing dot", `${PUBLIC_HOST}.`],
    ["the host with a port", `${PUBLIC_HOST}:443`],
    ["the host with a path", `${PUBLIC_HOST}/`],
    ["the host with a leading space", ` ${PUBLIC_HOST}`],
    ["the placeholder host of Cloudflare's test answers", "example.com"],
    ["the empty string", ""],
  ])("fails a challenge answered for %s", async (_name, hostname) => {
    expect(await verdictOfAnswer({ hostname })).toBe("failed");
  });

  it("fails a challenge whose answer has no hostname", async () => {
    siteverifyAnswers({ success: true, action: ACTION });

    expect(await verifyTurnstile(REQUEST)).toBe("failed");
  });

  it.each([
    ["a number", 7],
    ["null", null],
    ["a boolean", true],
    ["a list that holds the host", [PUBLIC_HOST]],
    ["an object", { host: PUBLIC_HOST }],
  ])(
    "fails a challenge whose hostname is %s, not a string",
    async (_name, hostname) => {
      expect(await verdictOfAnswer({ hostname })).toBe("failed");
    },
  );

  it.each([
    ["upper case", PUBLIC_HOST.toUpperCase()],
    ["mixed case", "Shop.Lemnaria.Example"],
  ])(
    "ignores the case of the hostname siteverify answers: %s",
    async (_name, hostname) => {
      expect(await verdictOfAnswer({ hostname })).toBe("passed");
    },
  );

  it("does not take the request's organization into account: the same host passes for every organization", async () => {
    siteverifyAnswers(answerOf());

    const verdicts = await Promise.all(
      [3, 4, 9].map((organization) =>
        verifyTurnstile({
          ...REQUEST,
          organization: organization as typeof ACME_ORGANIZATION,
        }),
      ),
    );

    expect(verdicts).toEqual(["passed", "passed", "passed"]);
  });

  it("fails a challenge that siteverify refused, however well the host and the action match", async () => {
    expect(await verdictOfAnswer({ success: false })).toBe("failed");
  });
});

describe("today's rule, before W5 changes it: what the public origin's port and path do to the host it expects", () => {
  it("expects the host without its port when the origin has a port, so a hostname never carries one", async () => {
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, `https://${PUBLIC_HOST}:8443`);

    expect(await verdictOfAnswer({ hostname: PUBLIC_HOST })).toBe("passed");
    expect(await verdictOfAnswer({ hostname: `${PUBLIC_HOST}:8443` })).toBe(
      "failed",
    );
  });

  it.each([
    ["a trailing slash", `${PUBLIC_ORIGIN}/`],
    ["a path", `${PUBLIC_ORIGIN}/ro`],
    ["a query", `${PUBLIC_ORIGIN}?x=1`],
    ["a fragment", `${PUBLIC_ORIGIN}#x`],
    ["userinfo", "https://me@shop.lemnaria.example"],
    ["upper case", "https://Shop.Lemnaria.example"],
    ["plain http", "http://shop.lemnaria.example"],
    ["an explicit default port", `${PUBLIC_ORIGIN}:443`],
    ["a trailing dot", `${PUBLIC_ORIGIN}.`],
    ["a wildcard", "https://*.lemnaria.example"],
    ["a space", ` ${PUBLIC_ORIGIN}`],
    ["port 0", `${PUBLIC_ORIGIN}:0`],
  ])(
    "reads an origin with %s as unusable and refuses as not configured without asking siteverify",
    async (_name, origin) => {
      vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, origin);
      siteverifyAnswers(answerOf());

      expect(await verifyTurnstile(REQUEST)).toBe("not-configured");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("refuses as not configured without asking siteverify while the public origin is unset or empty", async () => {
    for (const value of [undefined, ""]) {
      vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, value);

      expect(await verifyTurnstile(REQUEST)).toBe("not-configured");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses as not configured without asking siteverify for a loopback origin when the e2e flag is not set", async () => {
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "http://localhost:3000");

    expect(await verifyTurnstile(REQUEST)).toBe("not-configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("today's rule, before W5 changes it: the action is compared as well as the host", () => {
  it.each([
    ["another action", "login"],
    ["the same action in upper case", "REGISTER"],
    ["the action with a space", "register "],
    ["the empty string", ""],
    ["a number", 7],
    ["null", null],
    ["no action", undefined],
  ])("fails a challenge that carries %s", async (_name, action) => {
    expect(await verdictOfAnswer({ action })).toBe("failed");
  });

  it("fails an answer with no action member at all, though the host matches", async () => {
    siteverifyAnswers({ success: true, hostname: PUBLIC_HOST });

    expect(await verifyTurnstile(REQUEST)).toBe("failed");
  });

  it("compares the action the route asked for, not a fixed one", async () => {
    siteverifyAnswers(answerOf({ action: "login" }));

    expect(await verifyTurnstile({ ...REQUEST, expectedAction: "login" })).toBe(
      "passed",
    );
    expect(await verifyTurnstile(REQUEST)).toBe("failed");
  });
});

describe("today's rule, before W5 changes it: the documented test secrets skip the comparison only on a loopback origin with the e2e flag", () => {
  const LOOPBACK_ORIGIN = "http://localhost:3000";

  function inTheLoopbackE2eEnvironment(): void {
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, LOOPBACK_ORIGIN);
    vi.stubEnv(FAKE_MAIL_FLAG, "1");
  }

  it.each(DOCUMENTED_TEST_SECRETS)(
    "passes %s on `success` alone there: neither the host nor the action is compared",
    async (secret) => {
      inTheLoopbackE2eEnvironment();
      vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, secret);
      siteverifyAnswers({ success: true, hostname: "example.com" });

      expect(await verifyTurnstile(REQUEST)).toBe("passed");
    },
  );

  it("still fails a test secret there when siteverify says no", async () => {
    inTheLoopbackE2eEnvironment();
    vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, DOCUMENTED_TEST_SECRETS[1]);
    siteverifyAnswers({ success: false, hostname: "example.com" });

    expect(await verifyTurnstile(REQUEST)).toBe("failed");
  });

  it.each(DOCUMENTED_TEST_SECRETS)(
    "refuses %s as not configured, without asking siteverify, on a public origin",
    async (secret) => {
      vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, secret);
      siteverifyAnswers({
        success: true,
        hostname: PUBLIC_HOST,
        action: ACTION,
      });

      expect(await verifyTurnstile(REQUEST)).toBe("not-configured");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["an unset flag", undefined],
    ["an empty flag", ""],
    ["a flag that is not exactly 1", "true"],
  ])(
    "refuses a test secret as not configured on a loopback origin with %s",
    async (_name, flag) => {
      vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, LOOPBACK_ORIGIN);
      vi.stubEnv(FAKE_MAIL_FLAG, flag);
      vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, DOCUMENTED_TEST_SECRETS[0]);

      expect(await verifyTurnstile(REQUEST)).toBe("not-configured");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("compares the host and the action under an ordinary secret even in the loopback e2e environment, where the host is `localhost`", async () => {
    inTheLoopbackE2eEnvironment();

    expect(await verdictOfAnswer({ hostname: "localhost" })).toBe("passed");
    expect(await verdictOfAnswer({ hostname: "example.com" })).toBe("failed");
    expect(
      await verdictOfAnswer({ hostname: "localhost", action: "login" }),
    ).toBe("failed");
  });
});

describe("today's rule, before W5 changes it: what is decided before the host is compared", () => {
  it("fails an empty token and a token over 2,048 characters without asking siteverify", async () => {
    siteverifyAnswers(answerOf());

    const verdicts = [
      await verifyTurnstile({ ...REQUEST, token: "" }),
      await verifyTurnstile({ ...REQUEST, token: "t".repeat(2_049) }),
    ];

    expect(verdicts).toEqual(["failed", "failed"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts a token of exactly 2,048 characters to the comparison", async () => {
    siteverifyAnswers(answerOf());

    expect(
      await verifyTurnstile({ ...REQUEST, token: "t".repeat(2_048) }),
    ).toBe("passed");
  });

  it("refuses as not configured without asking siteverify while the secret is unset or empty", async () => {
    for (const value of [undefined, ""]) {
      vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, value);

      expect(await verifyTurnstile(REQUEST)).toBe("not-configured");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers unreachable, and not failed, when siteverify cannot be asked, whatever host the origin names", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));

    expect(await verifyTurnstile(REQUEST)).toBe("unreachable");
  });
});
