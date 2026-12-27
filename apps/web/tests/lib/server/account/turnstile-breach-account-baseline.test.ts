import { createHash } from "node:crypto";

import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type { OrganizationDirectory } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import { refusalOfChallenge } from "@/lib/server/account/account-request";
import { isBreachedPassword } from "@/lib/server/account/breached-password";
import {
  PUBLIC_ORIGIN_MISSING_LINE,
  SECRET_MISSING_LINE,
  TURNSTILE_SECRET_KEY_VARIABLE,
  verifyTurnstile,
} from "@/lib/server/account/turnstile-verification";
import { FAKE_MAIL_FLAG } from "@/lib/server/mail/fake-mail-flag";
import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { probeSettingsStore } from "../../../support/organization-settings-world";
import {
  serveRequestsFrom,
  setRequestHeaders,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { ACME } from "../organization/directory-for-tests";
import { ACME_ORGANIZATION } from "../../../support/test-organizations";

// The baseline of what W5-S1 must leave as it is (plan 7, W5-S1, "first commit, tests only"), beside
// `turnstile-expected-hostname-baseline.test.ts`, which holds today's hostname rule at `verifyTurnstile`. This file holds
// what that one does not: Lemnaria's challenge as the account routes make it (`refusalOfChallenge`, the real
// `verifyTurnstile`, a stubbed network) in every state Lemnaria's rows can be in; the answers siteverify gives that
// cannot be read; the lines both checks write; and the breach check called directly. Nothing here reaches a network.

const ORDINARY_SECRET = "a-secret-that-is-not-a-documented-test-one";
const PUBLIC_ORIGIN = "https://shop.lemnaria.example";
const LEMNARIA_HOST = "shop.lemnaria.example";
const ANOTHER_HOST = "acme.example";
const ACTION = "login";
const BODY = { turnstileToken: "a-token" };
const LONGER_THAN_ANY_READ_WAIT_MS = 10_000;
const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

let fetchMock: MockInstance<typeof fetch>;
let errorLines: MockInstance<typeof console.error>;
let warnLines: MockInstance<typeof console.warn>;
let infoLines: MockInstance<typeof console.info>;

function respondsWith(status: number, text: string): void {
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(text, { status })),
  );
}

function siteverifyAnswers(body: unknown): void {
  respondsWith(200, JSON.stringify(body));
}

function answerForHost(hostname: string, overrides = {}) {
  return { success: true, action: ACTION, hostname, ...overrides };
}

/** Every argument of every line written through `console`, as one text, to look for what must never be in one. */
function everythingWritten(): string {
  return [errorLines, warnLines, infoLines]
    .flatMap((spy) => spy.mock.calls)
    .map((call) => JSON.stringify(call))
    .join("\n");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  errorLines = vi.spyOn(console, "error").mockImplementation(() => undefined);
  infoLines = vi.spyOn(console, "info").mockImplementation(() => undefined);
  warnLines = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, ORDINARY_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, PUBLIC_ORIGIN);
  vi.stubEnv(FAKE_MAIL_FLAG, "");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------------------------------
// Lemnaria's challenge as the account routes make it

/** The status the route would answer, or `undefined` when the request goes on. Any wait a read has is let run out. */
async function statusOfChallenge(
  body: Readonly<Record<string, unknown>> = BODY,
): Promise<number | undefined> {
  const pending = refusalOfChallenge({
    organization: LEMNARIA_ORGANIZATION_ID,
    body,
    expectedAction: ACTION,
  });
  await vi.advanceTimersByTimeAsync(LONGER_THAN_ANY_READ_WAIT_MS);
  return (await pending)?.status;
}

const NEVER_ANSWERS = new Promise<never>(() => undefined);

function directoryWithoutLemnaria(): OrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [ACME],
    domains: [{ host: ANOTHER_HOST, organizationId: ACME.id }],
  });
}

function failingDirectory(): OrganizationDirectory {
  return {
    resolveHost: () => Promise.reject(new Error("directory down")),
    listOrganizations: () => Promise.reject(new Error("directory down")),
    readHostDirectory: () => Promise.reject(new Error("directory down")),
  } as unknown as OrganizationDirectory;
}

function settingsStoreRejects(): void {
  probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
    Promise.reject(new Error("settings down")),
  );
}

/** Every state Lemnaria's rows can be in when its visitor's challenge is judged. */
const STATES: readonly (readonly [string, () => void])[] = [
  ["settings and entry both readable", () => undefined],
  ["settings unreadable (the store rejects)", settingsStoreRejects],
  [
    "settings unreadable (the store never answers)",
    () => {
      probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () => NEVER_ANSWERS);
    },
  ],
  [
    "the directory does not hold the organization",
    () => {
      useOrganizationDirectory(directoryWithoutLemnaria());
    },
  ],
  [
    "the directory fails",
    () => {
      useOrganizationDirectory(failingDirectory());
    },
  ],
  [
    "settings unreadable and the directory failing",
    () => {
      settingsStoreRejects();
      useOrganizationDirectory(failingDirectory());
    },
  ],
];

describe.each(STATES)(
  "Lemnaria's challenge, with %s: today's rule, the host of LEMNARIA_PUBLIC_ORIGIN",
  (_state, arrange) => {
    beforeEach(arrange);

    it("lets the request go on for a challenge answered for the public origin's host", async () => {
      siteverifyAnswers(answerForHost(LEMNARIA_HOST));

      expect(await statusOfChallenge()).toBeUndefined();
    });

    it("answers 403 for a challenge answered for another host", async () => {
      siteverifyAnswers(answerForHost(ANOTHER_HOST));

      expect(await statusOfChallenge()).toBe(403);
    });

    it("answers 403 for the right host with another action, and for a refusal by siteverify", async () => {
      siteverifyAnswers(answerForHost(LEMNARIA_HOST, { action: "register" }));
      const wrongAction = await statusOfChallenge();
      siteverifyAnswers(answerForHost(LEMNARIA_HOST, { success: false }));
      const refused = await statusOfChallenge();

      expect([wrongAction, refused]).toEqual([403, 403]);
    });

    it("answers 403 with no network call for a token that is missing, empty or not text", async () => {
      siteverifyAnswers(answerForHost(LEMNARIA_HOST));

      const statuses = [
        await statusOfChallenge({}),
        await statusOfChallenge({ turnstileToken: "" }),
        await statusOfChallenge({ turnstileToken: 7 }),
      ];

      expect(statuses).toEqual([403, 403, 403]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("lets the request go on when siteverify cannot be reached, as the owner's ruling of 2026-10-18 says", async () => {
      fetchMock.mockRejectedValue(new Error("network down"));

      expect(await statusOfChallenge()).toBeUndefined();
    });

    it("answers 503 without asking siteverify while LEMNARIA_PUBLIC_ORIGIN is unset or unusable", async () => {
      for (const value of [undefined, "", "http://shop.lemnaria.example"]) {
        vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, value);

        expect(await statusOfChallenge()).toBe(503);
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("answers 503 without asking siteverify while the secret is unset", async () => {
      vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, "");

      expect(await statusOfChallenge()).toBe(503);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  },
);

describe("Lemnaria's challenge never takes the expected host from the request", () => {
  it.each([
    ["a Host of another organization", { host: ANOTHER_HOST }, ANOTHER_HOST],
    [
      "an x-forwarded-host of another organization",
      { host: LEMNARIA_HOST, "x-forwarded-host": ANOTHER_HOST },
      ANOTHER_HOST,
    ],
    [
      "a Host that is the sign-up host",
      { host: "signup.lemnaria.example" },
      "signup.lemnaria.example",
    ],
  ])(
    "expects the public origin's host for a request with %s",
    async (_name, headers, hostTheRequestNames) => {
      setRequestHeaders(headers);

      siteverifyAnswers(answerForHost(LEMNARIA_HOST));
      const forTheDeploymentsHost = await statusOfChallenge();
      siteverifyAnswers(answerForHost(hostTheRequestNames));
      const forTheRequestsHost = await statusOfChallenge();

      expect([forTheDeploymentsHost, forTheRequestsHost]).toEqual([
        undefined,
        403,
      ]);
    },
  );

  it("expects it under a trusted host source too", async () => {
    serveRequestsFrom(ANOTHER_HOST);
    siteverifyAnswers(answerForHost(ANOTHER_HOST));

    expect(await statusOfChallenge()).toBe(403);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// verifyTurnstile: answers that cannot be read, and the lines

const REQUEST = {
  scope: ACME_ORGANIZATION,
  expectedHost: { kind: "public-origin" },
  token: "a-sentinel-token",
  expectedAction: ACTION,
} as const;

const OVERSIZED_ANSWER = JSON.stringify({
  ...answerForHost(LEMNARIA_HOST),
  padding: "x".repeat(70 * 1024),
});

describe("verifyTurnstile answers unreachable, and not failed or passed, for an answer it cannot read", () => {
  it.each([
    [
      "a status other than 200",
      () => {
        respondsWith(503, "{}");
      },
    ],
    [
      "a 200 that is not JSON",
      () => {
        respondsWith(200, "<html>not siteverify</html>");
      },
    ],
    [
      "a JSON value that is not an object",
      () => {
        respondsWith(200, "[true]");
      },
    ],
    [
      "an answer whose success is not a boolean",
      () => {
        siteverifyAnswers({ ...answerForHost(LEMNARIA_HOST), success: "true" });
      },
    ],
    [
      "an answer far past the size a siteverify answer has",
      () => {
        respondsWith(200, OVERSIZED_ANSWER);
      },
    ],
    [
      "a network error",
      () => {
        fetchMock.mockRejectedValue(new Error("network down"));
      },
    ],
  ])("when siteverify gives %s", async (_name, arrange) => {
    arrange();

    expect(await verifyTurnstile(REQUEST)).toBe("unreachable");
  });

  it("asks siteverify with a deadline and refuses a redirect", async () => {
    siteverifyAnswers(answerForHost(LEMNARIA_HOST));

    await verifyTurnstile(REQUEST);

    const [address, init] = fetchMock.mock.calls[0] ?? [];
    expect(address).toBe(SITEVERIFY_URL);
    expect(init?.redirect).toBe("error");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("the lines verifyTurnstile writes", () => {
  it("writes one warning of outcome refused for a challenge siteverify refused, and nothing for a pass", async () => {
    siteverifyAnswers(answerForHost(LEMNARIA_HOST));
    await verifyTurnstile(REQUEST);
    expect(warnLines).not.toHaveBeenCalled();
    expect(errorLines).not.toHaveBeenCalled();

    siteverifyAnswers(answerForHost(ANOTHER_HOST));
    await verifyTurnstile(REQUEST);

    expect(warnLines.mock.calls).toEqual([
      [
        "[account]",
        {
          organizationId: ACME_ORGANIZATION,
          event: "turnstile",
          outcome: "refused",
        },
      ],
    ]);
  });

  it("writes one error of outcome unavailable when siteverify cannot be reached", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));

    await verifyTurnstile(REQUEST);

    expect(errorLines.mock.calls).toEqual([
      [
        "[account]",
        {
          organizationId: ACME_ORGANIZATION,
          event: "turnstile",
          outcome: "unavailable",
        },
      ],
    ]);
  });

  it("writes the constant line naming the gap and then the unavailable event, for a missing secret and a missing origin", async () => {
    vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, "");
    await verifyTurnstile(REQUEST);
    vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, ORDINARY_SECRET);
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "");
    await verifyTurnstile(REQUEST);

    const unavailable = {
      organizationId: ACME_ORGANIZATION,
      event: "turnstile",
      outcome: "unavailable",
    };
    expect(errorLines.mock.calls).toEqual([
      [SECRET_MISSING_LINE, { organizationId: ACME_ORGANIZATION }],
      ["[account]", unavailable],
      [PUBLIC_ORIGIN_MISSING_LINE, { organizationId: ACME_ORGANIZATION }],
      ["[account]", unavailable],
    ]);
  });

  it("holds neither the token nor the secret, whatever the verdict", async () => {
    siteverifyAnswers(answerForHost(ANOTHER_HOST));
    await verifyTurnstile(REQUEST);
    fetchMock.mockRejectedValue(new Error(`boom ${REQUEST.token}`));
    await verifyTurnstile(REQUEST);
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "");
    await verifyTurnstile(REQUEST);

    expect(everythingWritten()).not.toContain(REQUEST.token);
    expect(everythingWritten()).not.toContain(ORDINARY_SECRET);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// isBreachedPassword, called directly

const PASSWORD = "a-sentinel-password-for-the-breach-check";
const DIGEST = createHash("sha1").update(PASSWORD, "utf8").digest("hex");
const PREFIX = DIGEST.slice(0, 5).toUpperCase();
const SUFFIX = DIGEST.slice(5).toUpperCase();
const RANGE_ENDPOINT = "https://api.pwnedpasswords.com/range/";

function listing(...lines: string[]): string {
  return [
    "0018A45C4D1DEF81644B54AB7F969B88D65:0",
    ...lines,
    "00D4F6E8FA6EECAD2A3AA415EEC418D38EC:2",
  ].join("\r\n");
}

describe("isBreachedPassword, today's rule", () => {
  it("answers breached when the listing holds the suffix with a count above 0", async () => {
    respondsWith(200, listing(`${SUFFIX}:3861493`));

    expect(await isBreachedPassword(ACME_ORGANIZATION, PASSWORD)).toBe(
      "breached",
    );
  });

  it("answers not-breached when the suffix is absent, or listed only as padding with a count of 0", async () => {
    respondsWith(200, listing());
    const absent = await isBreachedPassword(ACME_ORGANIZATION, PASSWORD);
    respondsWith(200, listing(`${SUFFIX}:0`));
    const padded = await isBreachedPassword(ACME_ORGANIZATION, PASSWORD);

    expect([absent, padded]).toEqual(["not-breached", "not-breached"]);
    expect(errorLines).not.toHaveBeenCalled();
    expect(warnLines).not.toHaveBeenCalled();
  });

  it("does not take a line that merely contains or only resembles the suffix for a listing", async () => {
    respondsWith(
      200,
      listing(
        `${SUFFIX.toLowerCase()}:5`,
        `${SUFFIX}5:5`,
        `${SUFFIX} 5`,
        `X${SUFFIX}:5`,
        `${SUFFIX}:-5`,
      ),
    );

    expect(await isBreachedPassword(ACME_ORGANIZATION, PASSWORD)).toBe(
      "not-breached",
    );
  });

  it("sends the first five hexadecimal characters of the SHA-1 and nothing else of the password", async () => {
    respondsWith(200, listing());

    await isBreachedPassword(ACME_ORGANIZATION, PASSWORD);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [address, init] = fetchMock.mock.calls[0] ?? [];
    expect(address).toBe(`${RANGE_ENDPOINT}${PREFIX}`);
    expect(typeof address).toBe("string");
    expect(init?.method).toBe("GET");
    expect(init?.headers).toEqual({ "Add-Padding": "true" });
    expect(init?.body).toBeUndefined();
    expect(init?.redirect).toBe("error");
    expect(address).not.toContain(SUFFIX);
    expect(address).not.toContain(PASSWORD);
  });

  it.each([
    [
      "a status other than 200",
      () => {
        respondsWith(429, listing());
      },
    ],
    [
      "a network error",
      () => {
        fetchMock.mockRejectedValue(new Error(`boom ${PREFIX}`));
      },
    ],
    [
      "an answer far past the size the service gives",
      () => {
        respondsWith(
          200,
          `${listing(`${SUFFIX}:9`)}\r\n${"A".repeat(600 * 1024)}`,
        );
      },
    ],
  ])(
    "answers unknown, never breached, and writes one line, for %s",
    async (_name, arrange) => {
      arrange();

      const outcome = await isBreachedPassword(ACME_ORGANIZATION, PASSWORD);

      expect(outcome).toBe("unknown");
      expect(errorLines.mock.calls).toEqual([
        [
          "[account]",
          {
            organizationId: ACME_ORGANIZATION,
            event: "breach-check",
            outcome: "unavailable",
          },
        ],
      ]);
    },
  );

  it("holds neither the password, its digest, its prefix nor its suffix in any line", async () => {
    respondsWith(200, listing(`${SUFFIX}:9`));
    await isBreachedPassword(ACME_ORGANIZATION, PASSWORD);
    fetchMock.mockRejectedValue(new Error(`boom ${PASSWORD} ${PREFIX}`));
    await isBreachedPassword(ACME_ORGANIZATION, PASSWORD);

    const written = everythingWritten().toUpperCase();
    expect(written).not.toContain(PASSWORD.toUpperCase());
    expect(written).not.toContain(DIGEST.toUpperCase());
    expect(written).not.toContain(PREFIX);
    expect(written).not.toContain(SUFFIX);
  });
});
