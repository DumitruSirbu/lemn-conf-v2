import { createHash } from "node:crypto";

import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import {
  THE_PLATFORM,
  type CheckScope,
  type VisitorHost,
} from "@/lib/server/account/account-log";
import { isBreachedPassword } from "@/lib/server/account/breached-password";
import {
  TURNSTILE_SECRET_KEY_VARIABLE,
  verifyTurnstile,
} from "@/lib/server/account/turnstile-verification";
import { FAKE_MAIL_FLAG } from "@/lib/server/mail/fake-mail-flag";
import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import { ACME_ORGANIZATION } from "../../../support/test-organizations";

// W5-S1 adversarial pass: the platform's scope must fail in the direction an organization's does and write lines that
// name "the platform" and nothing of the visitor (plan 7 "W5-S1", 12 SU-8, 14).

const SECRET = "a-secret-that-is-not-a-documented-test-one";
const TEST_SECRET = "1x0000000000000000000000000000000AA";
const HOST = "signup.platform.example";
const ACTION = "register";
const CONFIGURED_ORIGIN = "https://shop.lemnaria.example";

let fetchMock: MockInstance<typeof fetch>;
let written: unknown[][];

beforeEach(() => {
  written = [];
  for (const method of ["error", "warn", "info", "log", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      written.push(args);
    });
  }
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, CONFIGURED_ORIGIN);
  vi.stubEnv(FAKE_MAIL_FLAG, "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function addressOf(target: string | URL | Request): string {
  if (typeof target === "string") return target;
  return target instanceof URL ? target.href : target.url;
}

function respond(status: number, body: string): void {
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(body, { status })),
  );
}

function siteverify(body: unknown): void {
  respond(200, JSON.stringify(body));
}

const GOOD = { success: true, action: ACTION, hostname: HOST };

const ORGANIZATION_HOST: VisitorHost = { kind: "host", hostname: HOST };

const SCENARIOS: readonly (readonly [string, () => void])[] = [
  [
    "a good answer",
    () => {
      siteverify(GOOD);
    },
  ],
  [
    "a refusal by siteverify",
    () => {
      siteverify({ ...GOOD, success: false });
    },
  ],
  [
    "another action",
    () => {
      siteverify({ ...GOOD, action: "login" });
    },
  ],
  [
    "another host",
    () => {
      siteverify({ ...GOOD, hostname: "elsewhere.example" });
    },
  ],
  [
    "no host",
    () => {
      siteverify({ success: true, action: ACTION });
    },
  ],
  [
    "a 500",
    () => {
      respond(500, "");
    },
  ],
  [
    "unreadable text",
    () => {
      respond(200, "<html>");
    },
  ],
  ["a network failure", () => fetchMock.mockRejectedValue(new Error("down"))],
  [
    "a missing secret",
    () => {
      vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, "");
    },
  ],
  [
    "a documented test secret off loopback",
    () => {
      vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, TEST_SECRET);
      siteverify({ success: true });
    },
  ],
];

async function outcomeFor(
  scope: CheckScope,
  token = "a-token",
): Promise<string> {
  return verifyTurnstile({
    scope,
    expectedHost: ORGANIZATION_HOST,
    token,
    expectedAction: ACTION,
  });
}

describe("the platform's scope fails in the direction an organization's does", () => {
  it.each(SCENARIOS)("%s", async (_name, arrange) => {
    arrange();
    const forAnOrganization = await outcomeFor(ACME_ORGANIZATION);
    const linesForOrganization = JSON.stringify(written).replaceAll(
      `"organizationId":${String(ACME_ORGANIZATION)}`,
      `"organizationId":${JSON.stringify(THE_PLATFORM)}`,
    );
    written = [];
    const forThePlatform = await outcomeFor(THE_PLATFORM);

    expect(forThePlatform).toBe(forAnOrganization);
    expect(JSON.stringify(written)).toBe(linesForOrganization);
  });
});

describe("the lines of the platform's scope", () => {
  it("each holds the platform as its organization and only the fields of an account line, and never what the visitor typed (property)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...SCENARIOS),
        fc.stringMatching(/^[A-Za-z0-9_-]{12,64}$/),
        fc.stringMatching(/^[a-z]{6,12}\.[a-z]{6,12}@[a-z]{6,12}\.test$/),
        async ([, arrange], token, address) => {
          written = [];
          vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, SECRET);
          arrange();
          await verifyTurnstile({
            scope: THE_PLATFORM,
            expectedHost: ORGANIZATION_HOST,
            token,
            expectedAction: ACTION,
          });
          fetchMock.mockImplementation((_url, init) =>
            Promise.reject(
              new Error(`boom ${JSON.stringify(init?.body)} ${address}`),
            ),
          );
          await verifyTurnstile({
            scope: THE_PLATFORM,
            expectedHost: ORGANIZATION_HOST,
            token,
            expectedAction: ACTION,
          });
          const text = JSON.stringify(written);
          const lineObjects = written
            .map((entry) => entry[1])
            .filter((entry) => typeof entry === "object" && entry !== null);
          return (
            !text.includes(token) &&
            !text.includes(address) &&
            !text.includes(SECRET) &&
            lineObjects.every((line) =>
              Object.keys(line).every((key) =>
                ["organizationId", "event", "outcome", "policy"].includes(key),
              ),
            ) &&
            lineObjects.every(
              (line) =>
                (line as { organizationId: unknown }).organizationId ===
                THE_PLATFORM,
            )
          );
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("the breach check under the platform's scope", () => {
  const PASSWORD = "sentinel passphrase for the platform 4821";
  const DIGEST = createHash("sha1")
    .update(PASSWORD, "utf8")
    .digest("hex")
    .toUpperCase();
  const PREFIX = DIGEST.slice(0, 5);
  const SUFFIX = DIGEST.slice(5);

  const ANSWERS: readonly (readonly [string, () => void, string])[] = [
    [
      "a listing that holds it",
      () => {
        respond(200, `${SUFFIX}:12\r\n`);
      },
      "breached",
    ],
    [
      "a listing that does not",
      () => {
        respond(200, `${"0".repeat(35)}:3\r\n`);
      },
      "not-breached",
    ],
    [
      "a padding entry for it",
      () => {
        respond(200, `${SUFFIX}:0\r\n`);
      },
      "not-breached",
    ],
    [
      "a 500",
      () => {
        respond(500, "");
      },
      "unknown",
    ],
    [
      "a 429",
      () => {
        respond(429, "");
      },
      "unknown",
    ],
    [
      "a network failure",
      () => fetchMock.mockRejectedValue(new Error("down")),
      "unknown",
    ],
    [
      "an unreadable listing",
      () => {
        respond(200, "not a listing");
      },
      "not-breached",
    ],
  ];

  it.each(ANSWERS)(
    "%s: the same verdict as for an organization, and a line only for 'unknown'",
    async (_name, arrange, verdict) => {
      arrange();
      const forAnOrganization = await isBreachedPassword(
        ACME_ORGANIZATION,
        PASSWORD,
      );
      written = [];
      const forThePlatform = await isBreachedPassword(THE_PLATFORM, PASSWORD);

      expect(forThePlatform).toBe(forAnOrganization);
      expect(forThePlatform).toBe(verdict);
      expect(written).toEqual(
        verdict === "unknown"
          ? [
              [
                "[account]",
                {
                  organizationId: THE_PLATFORM,
                  event: "breach-check",
                  outcome: "unavailable",
                },
              ],
            ]
          : [],
      );
    },
  );

  it("asks the service for the five-character prefix alone and writes none of the password, its digest or its suffix", async () => {
    fetchMock.mockRejectedValue(new Error(`boom ${PASSWORD} ${DIGEST}`));

    await isBreachedPassword(THE_PLATFORM, PASSWORD);

    const asked = fetchMock.mock.calls.map(([url]) => addressOf(url));
    expect(asked.every((url) => url.endsWith(`/range/${PREFIX}`))).toBe(true);
    const text = JSON.stringify(written);
    for (const secret of [PASSWORD, DIGEST, SUFFIX, DIGEST.toLowerCase()]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe("the host a caller names is compared as a host: letter case on either side does not matter", () => {
  it("passes siteverify's lower-case answer for a caller that wrote its host in upper case, and an upper-case answer for a lower-case one", async () => {
    siteverify(GOOD);
    const upperCaller = await verifyTurnstile({
      scope: THE_PLATFORM,
      expectedHost: { kind: "host", hostname: HOST.toUpperCase() },
      token: "a-token",
      expectedAction: ACTION,
    });
    siteverify({ ...GOOD, hostname: HOST.toUpperCase() });
    const upperAnswer = await outcomeFor(THE_PLATFORM);

    expect([upperCaller, upperAnswer]).toEqual(["passed", "passed"]);
  });
});
