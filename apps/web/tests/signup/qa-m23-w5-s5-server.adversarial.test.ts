import fc from "fast-check";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LinkReading, ProvisioningOutcome } from "@lemnaria/persistence";

import * as confirmRoute from "@/app/api/signup/verify/confirm/route";
import * as readRoute from "@/app/api/signup/verify/read/route";
import * as unmatched from "@/app/api/[...unmatched]/route";
import { currentPrivacyNoticeVersion } from "@/account/privacy-notice-version";
import { checkPassword } from "@/lib/server/account/password-hash";
import { hostNormalForm } from "@/lib/server/organization/host-normal-form";
import { RATE_LIMIT_DEADLINE_MS } from "@/lib/server/rate-limit/enforce-rate-limit";
import { SIGNUP_VERIFY_BY_BLOCK_CEILING } from "@/lib/server/rate-limit/limit-policy";
import { sha256Hex } from "@/lib/server/sha256-hex";

import { currentPlatformCeilingStore } from "../support/platform-ceiling-store";
import { currentSignUpWorld } from "../support/signup-store";
import { captureConsole } from "../support/signup-submit-world";
import {
  ANOTHER_DATABASE,
  SIGNUP_HOST,
  TENANT_APEX,
} from "../support/signup-surface-world";
import {
  CONFIRM_URL,
  FIRST_PASSWORD,
  LINK_EMAIL,
  plantLink,
  READ_URL,
  SECOND_PASSWORD,
  scriptedProvisioning,
  storedPasswordHashes,
  stubVerifyEnvironment,
  useFakeProvisioning,
  verifyPost,
} from "../support/signup-verify-world";

/**
 * M23 W5-S5, adversarial pass (plan section 5 row verify, D6, D8, D9, SU-4, SU-5). The implementer's tests pin examples;
 * these sweep the transitions: what is asked before the ceiling, every spelling of a token that is not a token, the
 * order of the steps across a refusal, two confirmations held at the same point, a login address built from anything a
 * store could say, and a host, method, media type and body in every form that must not reach a store.
 */

const steps = vi.hoisted(() => ({
  order: [] as string[],
  fast: false,
  breach: "not-breached" as "breached" | "not-breached" | "unknown",
  breachFails: false,
  hashFails: false,
}));

const FAST_PHC =
  "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g";

vi.mock("@/lib/server/account/password-hash", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/server/account/password-hash")>();
  return {
    ...actual,
    hashPassword: (password: string) => {
      steps.order.push("hash");
      if (steps.hashFails) {
        return Promise.reject(
          Object.assign(new Error(password), { name: "QaHashBoom" }),
        );
      }
      return steps.fast
        ? Promise.resolve(FAST_PHC)
        : actual.hashPassword(password);
    },
  };
});
vi.mock("@/lib/server/account/breached-password", () => ({
  isBreachedPassword: () => {
    steps.order.push("breach");
    if (steps.breachFails) {
      return Promise.reject(
        Object.assign(new Error("breach echo"), { name: "QaBreachBoom" }),
      );
    }
    return Promise.resolve(steps.breach);
  },
}));

const FIGURE = SIGNUP_VERIFY_BY_BLOCK_CEILING.figure;
const TERMS = currentPrivacyNoticeVersion();
const TOKEN = "Q".repeat(43);
const READY: LinkReading = {
  kind: "ready",
  email: LINK_EMAIL,
  displayName: "Ready SRL",
  host: `ready.${TENANT_APEX}`,
};
const LOGGED_IN: ProvisioningOutcome = {
  kind: "go-to-login",
  host: `ready.${TENANT_APEX}`,
  locale: "ro",
};

let networkCounter = 0;
/** A network block no earlier request of the run has used, so a sweep never meets the ceiling by accident. */
function freshNetwork(): string {
  networkCounter += 1;
  return `10.${String((networkCounter >> 8) & 255)}.${String(networkCounter & 255)}.7`;
}

const confirmBody = (
  token = TOKEN,
  overrides: Record<string, unknown> = {},
) => ({
  token,
  password: FIRST_PASSWORD,
  hasConsented: true,
  consentVersion: TERMS,
  ...overrides,
});

async function jsonOf(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

function scriptedLive(
  provision: () => Promise<ProvisioningOutcome> = () =>
    Promise.resolve(LOGGED_IN),
) {
  return scriptedProvisioning({
    readLink: () => Promise.resolve(READY),
    provisionOrganization: provision,
  });
}

beforeEach(() => {
  steps.order.length = 0;
  steps.fast = false;
  steps.breach = "not-breached";
  steps.breachFails = false;
  steps.hashFails = false;
  stubVerifyEnvironment();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("what is asked before the ceiling has counted the request", () => {
  const REFUSED_BEFORE_COUNTING: readonly [
    string,
    Parameters<typeof verifyPost>[2],
    number,
  ][] = [
    [
      "Sec-Fetch-Site same-site (a tenant shop is a sibling)",
      { headers: { "sec-fetch-site": "same-site" } },
      403,
    ],
    ["Sec-Fetch-Site none", { headers: { "sec-fetch-site": "none" } }, 403],
    [
      "Sec-Fetch-Site cross-site",
      { headers: { "sec-fetch-site": "cross-site" } },
      403,
    ],
    [
      "Origin of a tenant shop with no fetch metadata",
      { headers: { origin: `https://acme.${TENANT_APEX}` } },
      403,
    ],
    ["Origin null", { headers: { origin: "null" } }, 403],
    [
      "content type text/plain",
      { headers: { "content-type": "text/plain" } },
      415,
    ],
    [
      "content type form-urlencoded",
      { headers: { "content-type": "application/x-www-form-urlencoded" } },
      415,
    ],
    [
      "content type multipart",
      { headers: { "content-type": "multipart/form-data; boundary=x" } },
      415,
    ],
    [
      "content type application/jsonp",
      { headers: { "content-type": "application/jsonp" } },
      415,
    ],
    [
      "content type application/problem+json",
      { headers: { "content-type": "application/problem+json" } },
      415,
    ],
    ["content type empty", { headers: { "content-type": "" } }, 415],
    [
      "body of 8193 bytes",
      { text: `{"token":"${"x".repeat(8193 - 12)}"}` },
      413,
    ],
  ];

  it.each(REFUSED_BEFORE_COUNTING)(
    "%s: no hit counted, no store asked, nothing hashed, on both routes",
    async (_name, options, status) => {
      const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
      const { readLink, provisionOrganization } = scriptedLive();
      for (const [route, url] of [
        [readRoute, READ_URL],
        [confirmRoute, CONFIRM_URL],
      ] as const) {
        const answer = await route.POST(
          verifyPost(url, confirmBody(), options),
        );
        expect(answer.status).toBe(status);
      }
      expect(counter).not.toHaveBeenCalled();
      expect(readLink).not.toHaveBeenCalled();
      expect(provisionOrganization).not.toHaveBeenCalled();
      expect(steps.order).toEqual([]);
    },
  );

  it("a body of invalid UTF-8 is read as replacement characters: one counted hit, a gone link, no read, never a 5xx", async () => {
    const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    const { readLink } = scriptedLive();
    for (const [route, url] of [
      [readRoute, READ_URL],
      [confirmRoute, CONFIRM_URL],
    ] as const) {
      const request = new NextRequest(url, {
        method: "POST",
        headers: {
          host: SIGNUP_HOST,
          "content-type": "application/json",
          "x-forwarded-for": freshNetwork(),
        },
        body: new Uint8Array([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x3a, 0x31, 0x7d]),
      });
      const answer = await route.POST(request);
      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ outcome: "link-expired" });
    }
    expect(counter).toHaveBeenCalledTimes(2);
    expect(readLink).not.toHaveBeenCalled();
  });

  it("accepts a body of exactly 8192 bytes and counts it", async () => {
    const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    const { readLink } = scriptedProvisioning({
      readLink: () => Promise.resolve({ kind: "link-expired" }),
    });
    const padding = "x".repeat(
      8192 - JSON.stringify({ token: TOKEN, pad: "" }).length,
    );
    const text = JSON.stringify({ token: TOKEN, pad: padding });
    expect(new TextEncoder().encode(text).length).toBe(8192);

    const answer = await readRoute.POST(verifyPost(READ_URL, {}, { text }));

    expect(answer.status).toBe(200);
    expect(counter).toHaveBeenCalledTimes(1);
    expect(readLink).toHaveBeenCalledTimes(1);
  });

  it("stops reading an endless body at its bound and counts nothing", async () => {
    const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new TextEncoder().encode("x".repeat(1024)));
      },
    });
    const request = new Request(READ_URL, {
      method: "POST",
      headers: {
        host: SIGNUP_HOST,
        "content-type": "application/json",
        "x-forwarded-for": freshNetwork(),
      },
      body: endless,
      duplex: "half",
    } as RequestInit);

    const answer = await readRoute.POST(request as never);

    expect(answer.status).toBe(413);
    expect(pulled).toBeLessThan(64);
    expect(counter).not.toHaveBeenCalled();
  });

  it("answers the ceiling before it parses: past the figure a body that is no JSON is 429, not 400", async () => {
    scriptedProvisioning({
      readLink: () => Promise.resolve({ kind: "link-expired" }),
    });
    for (let hit = 0; hit < FIGURE; hit += 1) {
      await readRoute.POST(verifyPost(READ_URL, {}, { text: "{not json" }));
    }

    const garbled = await readRoute.POST(
      verifyPost(READ_URL, {}, { text: "{not json" }),
    );
    const made = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody("made-up")),
    );

    expect(garbled.status).toBe(429);
    expect(made.status).toBe(429);
  });

  it("answers a refused ceiling the same for a live link and a dead one: no read, no password rule, no hash", async () => {
    const { readLink, provisionOrganization } = scriptedLive();
    for (let hit = 0; hit < FIGURE; hit += 1) {
      await readRoute.POST(verifyPost(READ_URL, { token: "x" }));
    }

    const answers = await Promise.all([
      confirmRoute.POST(verifyPost(CONFIRM_URL, confirmBody())),
      confirmRoute.POST(
        verifyPost(
          CONFIRM_URL,
          confirmBody(TOKEN, { password: "", hasConsented: false }),
        ),
      ),
      confirmRoute.POST(verifyPost(CONFIRM_URL, confirmBody("short"))),
    ]);

    expect(answers.map((answer) => answer.status)).toEqual([429, 429, 429]);
    expect(await Promise.all(answers.map((answer) => answer.text()))).toEqual([
      '{"status":"rate-limited"}',
      '{"status":"rate-limited"}',
      '{"status":"rate-limited"}',
    ]);
    expect(readLink).not.toHaveBeenCalled();
    expect(provisionOrganization).not.toHaveBeenCalled();
    expect(steps.order).toEqual([]);
  });
});

describe("a counter that never answers", () => {
  it.each([
    ["read", readRoute, READ_URL],
    ["confirm", confirmRoute, CONFIRM_URL],
  ] as const)(
    "the %s route is 503 unavailable once the counter's own deadline passes, and asks the store, the corpus and the hasher nothing",
    async (_name, route, url) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      captureConsole();
      vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockReturnValue(
        new Promise(() => undefined),
      );
      const { readLink, provisionOrganization } = scriptedLive();

      const pending = route.POST(verifyPost(url, confirmBody()));
      await vi.advanceTimersByTimeAsync(RATE_LIMIT_DEADLINE_MS + 1);
      const answer = await pending;

      expect(answer.status).toBe(503);
      expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
      expect(readLink).not.toHaveBeenCalled();
      expect(provisionOrganization).not.toHaveBeenCalled();
      expect(steps.order).toEqual([]);
    },
  );

  it("is not answered a moment before the deadline", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockReturnValue(
      new Promise(() => undefined),
    );
    scriptedLive();
    let isAnswered = false;

    const pending = readRoute
      .POST(verifyPost(READ_URL, { token: TOKEN }))
      .then(() => (isAnswered = true));
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_DEADLINE_MS - 1);
    expect(isAnswered).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    await pending;
    expect(isAnswered).toBe(true);
  });
});

describe("a token that is not a token", () => {
  const LOOKALIKES = [
    "A".repeat(42),
    "A".repeat(44),
    `${"A".repeat(43)}\n`,
    `\n${"A".repeat(43)}`,
    ` ${"A".repeat(43)}`,
    `${"A".repeat(43)} `,
    `${"A".repeat(42)}=`,
    `${"A".repeat(42)}+`,
    `${"A".repeat(42)}/`,
    `${"A".repeat(42)}\u0410`,
    `${"A".repeat(42)}\u0000`,
    `${"A".repeat(21)}%41${"A".repeat(19)}`,
    "A".repeat(43).toLowerCase() + "\u200b",
    "",
    "A".repeat(100_000).slice(0, 4000),
  ];

  it.each(LOOKALIKES.map((value, index) => [index, value] as const))(
    "variant %i is a link that is gone, and asks nobody",
    async (_index, token) => {
      const { readLink, provisionOrganization } = scriptedLive();
      for (const [route, url] of [
        [readRoute, READ_URL],
        [confirmRoute, CONFIRM_URL],
      ] as const) {
        const answer = await route.POST(verifyPost(url, confirmBody(token)));
        expect(answer.status).toBe(200);
        expect(await jsonOf(answer)).toEqual({ outcome: "link-expired" });
      }
      expect(readLink).not.toHaveBeenCalled();
      expect(provisionOrganization).not.toHaveBeenCalled();
      expect(steps.order).toEqual([]);
    },
  );

  it("is a gone link whatever else the body is made of (any JSON), and never a throw", async () => {
    const { readLink } = scriptedLive();
    await fc.assert(
      fc.asyncProperty(fc.jsonValue(), async (value) => {
        const text = JSON.stringify(value);
        for (const [route, url] of [
          [readRoute, READ_URL],
          [confirmRoute, CONFIRM_URL],
        ] as const) {
          const answer = await route.POST(
            verifyPost(url, {}, { text, network: freshNetwork() }),
          );
          const isObject =
            typeof value === "object" &&
            value !== null &&
            !Array.isArray(value);
          expect(answer.status).toBe(isObject ? 200 : 400);
          if (isObject)
            expect(await jsonOf(answer)).toEqual({ outcome: "link-expired" });
        }
      }),
      { numRuns: 120 },
    );
    expect(readLink).not.toHaveBeenCalled();
  });

  it("is a gone link for a token that is only inherited, or nested, or a list", async () => {
    const { readLink } = scriptedLive();
    const hostile = [
      `{"__proto__":{"token":"${TOKEN}"}}`,
      `{"constructor":{"token":"${TOKEN}"}}`,
      `{"nested":{"token":"${TOKEN}"}}`,
      `{"token":["${TOKEN}"]}`,
      `{"token":{"toString":"${TOKEN}"}}`,
      `{"Token":"${TOKEN}"}`,
      `{"token ":"${TOKEN}"}`,
    ];
    for (const text of hostile) {
      const answer = await confirmRoute.POST(
        verifyPost(CONFIRM_URL, {}, { text, network: freshNetwork() }),
      );
      expect(await jsonOf(answer)).toEqual({ outcome: "link-expired" });
    }
    expect(readLink).not.toHaveBeenCalled();
  });

  it("hands the store the digest of a well-formed token, never the token, whatever its characters", async () => {
    const seen: string[] = [];
    scriptedProvisioning({
      readLink: (tokenHash) => {
        seen.push(tokenHash);
        return Promise.resolve({ kind: "link-expired" });
      },
    });
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        async (token) => {
          seen.length = 0;
          const answer = await readRoute.POST(
            verifyPost(READ_URL, { token }, { network: freshNetwork() }),
          );
          expect(seen).toEqual([sha256Hex(token)]);
          expect(await answer.text()).not.toContain(token);
        },
      ),
      { numRuns: 60 },
    );
  });

  it("answers a gone link, an unknown one and a malformed one byte for byte alike, read and confirmation", async () => {
    const expired = plantLink({ expiresInMs: -5_000 });
    useFakeProvisioning();
    const unknown = "U".repeat(43);
    const answers: string[] = [];
    for (const token of [expired.token, unknown, "malformed"]) {
      for (const [route, url, body] of [
        [readRoute, READ_URL, { token }],
        [
          confirmRoute,
          CONFIRM_URL,
          confirmBody(token, { password: "", hasConsented: "no" }),
        ],
      ] as const) {
        const answer = await route.POST(
          verifyPost(url, body, { network: freshNetwork() }),
        );
        answers.push(
          `${String(answer.status)}|${JSON.stringify([...answer.headers].sort())}|${await answer.text()}`,
        );
      }
    }
    expect(new Set(answers).size).toBe(1);
    expect(steps.order).toEqual([]);
  });
});

describe("a live link and what is judged, in which order", () => {
  beforeEach(() => {
    steps.fast = true;
  });

  it("judges the password before the terms version, the terms before the breach corpus, the corpus before the hash", async () => {
    const { provisionOrganization } = scriptedLive();
    steps.breach = "breached";
    const body = (overrides: Record<string, unknown>) =>
      verifyPost(CONFIRM_URL, confirmBody(TOKEN, overrides), {
        network: freshNetwork(),
      });

    const shortAndOldTerms = await confirmRoute.POST(
      body({ password: "short", consentVersion: "old" }),
    );
    const noConsentAndOldTerms = await confirmRoute.POST(
      body({ hasConsented: false, consentVersion: "old" }),
    );
    const oldTermsAndBreached = await confirmRoute.POST(
      body({ consentVersion: "old" }),
    );
    const breached = await confirmRoute.POST(body({}));

    expect(shortAndOldTerms.status).toBe(400);
    expect((await jsonOf(shortAndOldTerms)).issues).toEqual([
      { field: "password", code: "PASSWORD_TOO_SHORT" },
    ]);
    expect(noConsentAndOldTerms.status).toBe(400);
    expect((await jsonOf(noConsentAndOldTerms)).issues).toEqual([
      { field: "consent", code: "NOT_GIVEN" },
    ]);
    expect(oldTermsAndBreached.status).toBe(409);
    expect(await jsonOf(oldTermsAndBreached)).toEqual({
      status: "terms-changed",
      consentVersion: TERMS,
    });
    expect(breached.status).toBe(400);
    expect((await jsonOf(breached)).issues).toEqual([
      { field: "password", code: "PASSWORD_BREACHED" },
    ]);
    expect(steps.order).toEqual(["breach"]);
    expect(provisionOrganization).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    null,
    "",
    ` ${TERMS}`,
    `${TERMS} `,
    TERMS.toUpperCase() + "x",
    TERMS.slice(0, -1),
    `${TERMS}\u200b`,
    1,
    [TERMS],
    { version: TERMS },
    true,
  ])(
    "a terms version of %j is terms-changed, and asks the corpus nothing",
    async (consentVersion) => {
      const { provisionOrganization } = scriptedLive();

      const answer = await confirmRoute.POST(
        verifyPost(CONFIRM_URL, confirmBody(TOKEN, { consentVersion })),
      );

      expect(answer.status).toBe(409);
      expect(steps.order).toEqual([]);
      expect(provisionOrganization).not.toHaveBeenCalled();
    },
  );

  it.each([false, "true", 1, "yes", null, [], {}, [true], "on"])(
    "terms accepted as %j are not accepted: 400, nothing hashed",
    async (hasConsented) => {
      scriptedLive();
      const answer = await confirmRoute.POST(
        verifyPost(CONFIRM_URL, confirmBody(TOKEN, { hasConsented })),
      );
      expect(answer.status).toBe(400);
      expect((await jsonOf(answer)).issues).toEqual([
        { field: "consent", code: "NOT_GIVEN" },
      ]);
      expect(steps.order).toEqual([]);
    },
  );

  it("judges the password against the link's own address, never against one the body names", async () => {
    scriptedLive();

    const own = await confirmRoute.POST(
      verifyPost(
        CONFIRM_URL,
        confirmBody(TOKEN, {
          password: LINK_EMAIL,
          email: "elsewhere@example.md",
        }),
        {
          network: freshNetwork(),
        },
      ),
    );
    const shouted = await confirmRoute.POST(
      verifyPost(
        CONFIRM_URL,
        confirmBody(TOKEN, { password: LINK_EMAIL.toUpperCase() }),
        { network: freshNetwork() },
      ),
    );
    const named = await confirmRoute.POST(
      verifyPost(
        CONFIRM_URL,
        confirmBody(TOKEN, {
          password: "elsewhere@example.md",
          email: "elsewhere@example.md",
        }),
        {
          network: freshNetwork(),
        },
      ),
    );

    expect(own.status).toBe(400);
    expect((await jsonOf(own)).issues).toEqual([
      { field: "password", code: "PASSWORD_IS_EMAIL" },
    ]);
    expect(shouted.status).toBe(400);
    expect(named.status).toBe(200);
  });

  it("is a 400 or a go-to-login for every password, never another status, never an echo, and hashes only what it accepts", async () => {
    scriptedLive();
    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: "binary", maxLength: 300 }),
        async (password) => {
          steps.order.length = 0;
          const answer = await confirmRoute.POST(
            verifyPost(CONFIRM_URL, confirmBody(TOKEN, { password }), {
              network: freshNetwork(),
            }),
          );
          const text = await answer.text();
          expect([200, 400]).toContain(answer.status);
          if (password.length > 3)
            expect(text).not.toContain(JSON.stringify(password).slice(1, -1));
          expect(steps.order.includes("hash")).toBe(answer.status === 200);
          expect(steps.order.includes("breach")).toBe(answer.status === 200);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("refuses a password past the rule's length once it has been folded to NFKC, without a corpus call or a hash", async () => {
    scriptedLive();
    const expanding = "\ufdfa".repeat(8);
    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody(TOKEN, { password: expanding })),
    );
    expect(answer.status).toBe(400);
    expect(steps.order).toEqual([]);
  });

  it("goes on when the corpus cannot say, as the account forms do, and refuses nothing for it", async () => {
    steps.breach = "unknown";
    scriptedLive();
    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody()),
    );
    expect(answer.status).toBe(200);
  });

  it("answers 503 unavailable, never unsettled, for a corpus that throws, and writes one closed line", async () => {
    const output = captureConsole();
    steps.breachFails = true;
    const { provisionOrganization } = scriptedLive();

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody()),
    );

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(provisionOrganization).not.toHaveBeenCalled();
    expect(JSON.stringify(output.linesWritten())).not.toContain("breach echo");
  });
});

describe("the call to provisioning is the one that can have committed", () => {
  beforeEach(() => {
    steps.fast = true;
  });

  const HOSTILE_REJECTIONS: readonly [string, () => unknown][] = [
    ["an Error", () => new Error(`${TOKEN} ${LINK_EMAIL} ${FIRST_PASSWORD}`)],
    ["a string", () => `${TOKEN} ${LINK_EMAIL}`],
    ["null", () => null],
    ["undefined", () => undefined],
    ["a number", () => 7],
    [
      "a proxy that refuses every trap",
      () =>
        new Proxy(
          {},
          new Proxy(
            {},
            {
              get: () => () => {
                throw new Error("trap");
              },
            },
          ),
        ),
    ],
    [
      "an Error whose name is a getter that throws",
      () =>
        Object.defineProperty(new Error("x"), "name", {
          get() {
            throw new Error("name");
          },
        }),
    ],
    [
      "an Error whose cause loops",
      () => {
        const e: Error & { cause?: unknown } = new Error("loop");
        e.cause = e;
        return e;
      },
    ],
  ];

  it.each(HOSTILE_REJECTIONS)(
    "%s is told as 503 unsettled, which never says nothing happened",
    async (_name, makeFailure) => {
      const output = captureConsole();
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the point is a rejection that is no Error.
      scriptedLive(() => Promise.reject(makeFailure()));

      const answer = await confirmRoute.POST(
        verifyPost(CONFIRM_URL, confirmBody()),
      );

      expect(answer.status).toBe(503);
      expect(await jsonOf(answer)).toEqual({ status: "unsettled" });
      const written = JSON.stringify(output.linesWritten());
      for (const secret of [TOKEN, LINK_EMAIL, FIRST_PASSWORD, FAST_PHC]) {
        expect(written).not.toContain(secret);
      }
    },
  );

  it("a store that throws synchronously from the call is unsettled, not unavailable", async () => {
    scriptedProvisioning({
      readLink: () => Promise.resolve(READY),
      provisionOrganization: () => {
        throw new Error("sync");
      },
    });
    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody()),
    );
    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unsettled" });
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a go-to-login with no host", { kind: "go-to-login", locale: "ro" }],
    [
      "a go-to-login with a host that is not text",
      { kind: "go-to-login", host: 7, locale: "ro" },
    ],
    [
      "a go-to-login with no locale",
      { kind: "go-to-login", host: `ready.${TENANT_APEX}` },
    ],
  ])(
    "an answer of %s cannot be told, so it is unsettled",
    async (_name, outcome) => {
      scriptedLive(() =>
        Promise.resolve(outcome as unknown as ProvisioningOutcome),
      );
      const answer = await confirmRoute.POST(
        verifyPost(CONFIRM_URL, confirmBody()),
      );
      expect(answer.status).toBe(503);
      expect(await jsonOf(answer)).toEqual({ status: "unsettled" });
    },
  );

  it("an answer of try-again is told as a 200 try-again, and never as go-to-login", async () => {
    scriptedLive(() => Promise.resolve({ kind: "try-again" }));
    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody()),
    );
    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ outcome: "try-again" });
  });

  it("is unsettled, then the same link read again is go-to-login, when the first call committed and lost its reply", async () => {
    const store = useFakeProvisioning();
    const { token } = plantLink();
    const real = store.provisionOrganization.bind(store);
    scriptedProvisioning({
      readLink: (hash) => store.readLink(hash),
      provisionOrganization: async (request) => {
        await real(request);
        throw new Error("reply lost");
      },
    });

    const first = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody(token)),
    );
    const read = await readRoute.POST(
      verifyPost(READ_URL, { token }, { network: freshNetwork() }),
    );

    expect(first.status).toBe(503);
    expect(await jsonOf(first)).toEqual({ status: "unsettled" });
    expect(await jsonOf(read)).toEqual({
      outcome: "go-to-login",
      loginUrl: `https://verifyslug.${TENANT_APEX}/ro/account/login`,
    });
  });

  it("a late answer from provisioning is still the answer: the route sets no deadline of its own over the store's", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    scriptedLive(
      () =>
        new Promise((resolve) =>
          setTimeout(() => {
            resolve(LOGGED_IN);
          }, 29_000),
        ),
    );
    const pending = confirmRoute.POST(verifyPost(CONFIRM_URL, confirmBody()));
    await vi.advanceTimersByTimeAsync(29_001);

    const answer = await pending;

    expect(answer.status).toBe(200);
  });
});

describe("two confirmations of one link held at the same point", () => {
  it("both read the link live, both hash, both go to login, and exactly one password is kept", async () => {
    const store = useFakeProvisioning();
    const { token } = plantLink();
    let arrived = 0;
    let release: () => void = () => undefined;
    const bothHaveRead = new Promise<void>((resolve) => (release = resolve));
    scriptedProvisioning({
      readLink: async (hash) => {
        const reading = await store.readLink(hash);
        arrived += 1;
        if (arrived === 2) release();
        await bothHaveRead;
        return reading;
      },
      provisionOrganization: (request) => store.provisionOrganization(request),
    });
    const { database } = currentSignUpWorld();

    const answers = await Promise.all([
      confirmRoute.POST(
        verifyPost(
          CONFIRM_URL,
          confirmBody(token, { password: FIRST_PASSWORD }),
          { network: freshNetwork() },
        ),
      ),
      confirmRoute.POST(
        verifyPost(
          CONFIRM_URL,
          confirmBody(token, { password: SECOND_PASSWORD }),
          { network: freshNetwork() },
        ),
      ),
    ]);

    expect(arrived).toBe(2);
    expect(steps.order.filter((step) => step === "hash")).toHaveLength(2);
    for (const answer of answers) {
      expect(answer.status).toBe(200);
      expect(await jsonOf(answer)).toEqual({
        outcome: "go-to-login",
        loginUrl: `https://verifyslug.${TENANT_APEX}/ro/account/login`,
      });
    }
    const stored = storedPasswordHashes(database);
    expect(stored).toHaveLength(1);
    const matches = await Promise.all(
      [FIRST_PASSWORD, SECOND_PASSWORD].map((password) =>
        checkPassword({ password, phc: stored[0] ?? "" }),
      ),
    );
    expect(matches.filter((match) => match === "match")).toHaveLength(1);
    expect(database.committed().organizations.size).toBe(1);
  });

  it("a replay after success with another password, another terms version or a breached one changes and hashes nothing", async () => {
    const store = useFakeProvisioning();
    const { token } = plantLink();
    const first = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody(token), { network: freshNetwork() }),
    );
    expect(first.status).toBe(200);
    const { database } = currentSignUpWorld();
    const hashesAfterFirst = steps.order.filter(
      (step) => step === "hash",
    ).length;
    const stored = storedPasswordHashes(database);
    const batches = database.batchesSent();
    steps.breach = "breached";
    void store;

    const replays = await Promise.all(
      [
        { password: SECOND_PASSWORD },
        { password: "x" },
        { consentVersion: "old" },
        { hasConsented: false },
      ].map((overrides) =>
        confirmRoute.POST(
          verifyPost(CONFIRM_URL, confirmBody(token, overrides), {
            network: freshNetwork(),
          }),
        ),
      ),
    );

    for (const replay of replays) {
      expect(await jsonOf(replay)).toEqual({
        outcome: "go-to-login",
        loginUrl: `https://verifyslug.${TENANT_APEX}/ro/account/login`,
      });
    }
    expect(steps.order.filter((step) => step === "hash")).toHaveLength(
      hashesAfterFirst,
    );
    expect(storedPasswordHashes(database)).toEqual(stored);
    expect(database.batchesSent()).toBe(batches);
  });

  it("a refused breached password consumes nothing: the same link then succeeds with another", async () => {
    useFakeProvisioning();
    const { token } = plantLink();
    steps.breach = "breached";
    const refused = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody(token), { network: freshNetwork() }),
    );
    steps.breach = "not-breached";
    const accepted = await confirmRoute.POST(
      verifyPost(
        CONFIRM_URL,
        confirmBody(token, { password: SECOND_PASSWORD }),
        { network: freshNetwork() },
      ),
    );
    expect(refused.status).toBe(400);
    expect(accepted.status).toBe(200);
    expect(currentSignUpWorld().database.committed().organizations.size).toBe(
      1,
    );
  });
});

describe("the login address is built only for one label under the apex and a served language", () => {
  beforeEach(() => {
    steps.fast = true;
  });

  // `host.slice(0, -len)` yields a valid label for any host of the right length, so the suffix itself is what is checked.
  const SUFFIX_LENGTH = `.${TENANT_APEX}`.length;
  const BAD_HOSTS = [
    `ok${"x".repeat(SUFFIX_LENGTH)}`,
    `ok${"-".repeat(SUFFIX_LENGTH - 1)}x`,
    `ok.${"x".repeat(SUFFIX_LENGTH - 1)}`,
    `ok${TENANT_APEX.replace(".", "-")}.`,
    `ok.${TENANT_APEX.slice(0, -1)}x`,
    `ok${`.${TENANT_APEX}`.toUpperCase()}`,

    TENANT_APEX,
    `.${TENANT_APEX}`,
    `a.b.${TENANT_APEX}`,
    `-a.${TENANT_APEX}`,
    `a-.${TENANT_APEX}`,
    `A.${TENANT_APEX}`,
    `a_b.${TENANT_APEX}`,
    `${"a".repeat(64)}.${TENANT_APEX}`,
    `a.${TENANT_APEX}.evil.example`,
    `a${TENANT_APEX}`,
    `a.${TENANT_APEX}\n`,
    `a\n.${TENANT_APEX}`,
    `a.${TENANT_APEX}:443`,
    `a@evil.example#.${TENANT_APEX}`,
    `a/../x.${TENANT_APEX}`,
    `a.${TENANT_APEX}/`,
    `a\\.${TENANT_APEX}`,
    `a%2e.${TENANT_APEX}`,
    `\u0430.${TENANT_APEX}`,
    `evil.example`,
    "",
  ];

  it.each(BAD_HOSTS.map((host) => [JSON.stringify(host), host] as const))(
    "a store naming the host %s is 503 unsettled on a confirmation and 503 unavailable on a read",
    async (_name, host) => {
      scriptedProvisioning({
        readLink: () =>
          Promise.resolve({ kind: "go-to-login", host, locale: "ro" }),
        provisionOrganization: () =>
          Promise.resolve({ kind: "go-to-login", host, locale: "ro" }),
      });
      const read = await readRoute.POST(verifyPost(READ_URL, { token: TOKEN }));
      expect(read.status).toBe(503);
      expect(await jsonOf(read)).toEqual({ status: "unavailable" });

      scriptedProvisioning({
        readLink: () => Promise.resolve(READY),
        provisionOrganization: () =>
          Promise.resolve({ kind: "go-to-login", host, locale: "ro" }),
      });
      const confirmed = await confirmRoute.POST(
        verifyPost(CONFIRM_URL, confirmBody()),
      );
      expect(confirmed.status).toBe(503);
      expect(await jsonOf(confirmed)).toEqual({ status: "unsettled" });
    },
  );

  it.each([
    "xx",
    "RO",
    "r",
    "ro/../x",
    "ro?x=1",
    "ro#",
    "",
    "ru ",
    "rom",
    "\u0440\u0443",
    "en",
  ])(
    "a store naming the language %j is 503 unsettled (only the platform's languages are followed)",
    async (locale) => {
      scriptedProvisioning({
        readLink: () => Promise.resolve(READY),
        provisionOrganization: () =>
          Promise.resolve({
            kind: "go-to-login",
            host: `ok.${TENANT_APEX}`,
            locale,
          }),
      });
      const confirmed = await confirmRoute.POST(
        verifyPost(CONFIRM_URL, confirmBody()),
      );
      expect(confirmed.status).toBe(503);
      expect(await jsonOf(confirmed)).toEqual({ status: "unsettled" });
    },
  );

  it("builds, for any host and language a store names, an address of one shape or none at all", async () => {
    const shape = new RegExp(
      `^https://[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.${TENANT_APEX.replaceAll(".", "\\.")}/(ro|ru)/account/login$`,
    );
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string({ unit: "binary", maxLength: 80 }),
          fc.stringMatching(/^[a-z0-9.@:%\\/#?-]{0,30}$/),
        ),
        fc.constantFrom("ro", "ru", "xx", "", "RO"),
        fc.boolean(),
        async (label, locale, isOverRead) => {
          const host = `${label}.${TENANT_APEX}`;
          scriptedProvisioning({
            readLink: () =>
              Promise.resolve(
                isOverRead ? { kind: "go-to-login", host, locale } : READY,
              ),
            provisionOrganization: () =>
              Promise.resolve({ kind: "go-to-login", host, locale }),
          });
          const answer = isOverRead
            ? await readRoute.POST(
                verifyPost(
                  READ_URL,
                  { token: TOKEN },
                  { network: freshNetwork() },
                ),
              )
            : await confirmRoute.POST(
                verifyPost(CONFIRM_URL, confirmBody(), {
                  network: freshNetwork(),
                }),
              );
          const body = await jsonOf(answer);
          if (answer.status === 200) {
            expect(body.outcome).toBe("go-to-login");
            expect(String(body.loginUrl)).toMatch(shape);
            expect(new URL(String(body.loginUrl)).hostname).toBe(host);
          } else {
            expect(answer.status).toBe(503);
            expect(body.loginUrl).toBeUndefined();
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe("what a method, a host and the surface's settings decide before any store is asked", () => {
  const OTHER_METHODS = ["GET", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;

  it.each(
    OTHER_METHODS.flatMap((method) => [
      [method, "read", readRoute] as const,
      [method, "confirm", confirmRoute] as const,
    ]),
  )(
    "%s on the %s route is the catch-all's answer and asks nobody",
    async (method, _name, route) => {
      const { readLink, provisionOrganization } = scriptedLive();
      const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
      const handler = route[method] as (
        ...args: unknown[]
      ) => Response | Promise<Response>;
      const expected = unmatched[method] as (
        ...args: unknown[]
      ) => Response | Promise<Response>;

      const answer = await handler(
        verifyPost(READ_URL, confirmBody(), { method }),
      );
      const reference = await expected();

      expect(answer.status).toBe(reference.status);
      expect(await answer.text()).toBe(await reference.text());
      expect([...answer.headers].sort()).toEqual([...reference.headers].sort());
      expect(readLink).not.toHaveBeenCalled();
      expect(provisionOrganization).not.toHaveBeenCalled();
      expect(counter).not.toHaveBeenCalled();
      expect(steps.order).toEqual([]);
    },
  );

  const HOSTS = [
    SIGNUP_HOST,
    SIGNUP_HOST.toUpperCase(),
    `${SIGNUP_HOST}.`,
    `${SIGNUP_HOST}:443`,
    `${SIGNUP_HOST}:`,
    `${SIGNUP_HOST}:443:443`,
    `${SIGNUP_HOST}.evil.example`,
    `x${SIGNUP_HOST}`,
    `x.${SIGNUP_HOST}`,
    `evil@${SIGNUP_HOST}`,
    `${SIGNUP_HOST}@evil.example`,
    `acme.${TENANT_APEX}`,
    TENANT_APEX,
    "evil.example",
    "",
  ];

  it.each(HOSTS.map((host) => [JSON.stringify(host), host] as const))(
    "a Host of %s serves the route exactly when it is the sign-up host in the resolver's own form",
    async (_name, host) => {
      const { readLink } = scriptedProvisioning({
        readLink: () => Promise.resolve({ kind: "link-expired" }),
      });
      const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

      const answer = await readRoute.POST(
        verifyPost(
          READ_URL,
          { token: TOKEN },
          { host: "x", headers: { host } },
        ),
      );

      const isServed = hostNormalForm(host) === SIGNUP_HOST;
      expect(answer.status === 200).toBe(isServed);
      expect(readLink).toHaveBeenCalledTimes(isServed ? 1 : 0);
      expect(counter).toHaveBeenCalledTimes(isServed ? 1 : 0);
      if (!isServed) expect(answer.status).toBe(404);
    },
  );

  it("takes the host from the trusted header alone: a forwarded one changes nothing in either direction", async () => {
    const { readLink } = scriptedProvisioning({
      readLink: () => Promise.resolve({ kind: "link-expired" }),
    });

    const asked = await readRoute.POST(
      verifyPost(
        READ_URL,
        { token: TOKEN },
        {
          host: `acme.${TENANT_APEX}`,
          headers: {
            "x-forwarded-host": SIGNUP_HOST,
            forwarded: `host=${SIGNUP_HOST}`,
          },
        },
      ),
    );
    expect(asked.status).toBe(404);
    expect(readLink).not.toHaveBeenCalled();

    const served = await readRoute.POST(
      verifyPost(
        READ_URL,
        { token: TOKEN },
        { headers: { "x-forwarded-host": "evil.example" } },
      ),
    );
    expect(served.status).toBe(200);
  });

  it.each([
    [
      "TRUSTED_HOST_SOURCE is not set",
      () => vi.stubEnv("TRUSTED_HOST_SOURCE", undefined),
    ],
    [
      "PLATFORM_SIGNUP_HOST is not set",
      () => vi.stubEnv("PLATFORM_SIGNUP_HOST", undefined),
    ],
    [
      "PLATFORM_SIGNUP_HOST is malformed",
      () => vi.stubEnv("PLATFORM_SIGNUP_HOST", "not a host"),
    ],
    ["TENANT_APEX is not set", () => vi.stubEnv("TENANT_APEX", undefined)],
    [
      "the provisioning database is not set",
      () => vi.stubEnv("PROVISIONING_DATABASE_URL", undefined),
    ],
    [
      "the provisioning database is another database than the application's",
      () => vi.stubEnv("PROVISIONING_DATABASE_URL", ANOTHER_DATABASE),
    ],
  ])(
    "%s: the catch-all's answer on both routes, and nobody is asked",
    async (_name, arrange) => {
      const { readLink } = scriptedLive();
      const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
      arrange();
      for (const [route, url] of [
        [readRoute, READ_URL],
        [confirmRoute, CONFIRM_URL],
      ] as const) {
        const answer = await route.POST(verifyPost(url, confirmBody()));
        expect(answer.status).toBe(404);
        expect(await answer.text()).toBe("");
      }
      expect(readLink).not.toHaveBeenCalled();
      expect(counter).not.toHaveBeenCalled();
    },
  );

  it("a GET of either route, with a live link planted, asks the store nothing and provisions nothing", () => {
    const store = useFakeProvisioning();
    const { token } = plantLink();
    const provision = vi.spyOn(store, "provisionOrganization");
    const read = vi.spyOn(store, "readLink");

    for (const route of [readRoute, confirmRoute]) {
      route.GET();
    }

    expect(provision).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(token).toHaveLength(43);
  });
});

describe("every answer is private, never cached, and holds no secret", () => {
  beforeEach(() => {
    steps.fast = true;
  });

  it("carries Cache-Control private, no-store and a JSON type on every status the routes give", async () => {
    scriptedLive();
    const answers: Response[] = [];
    const post = (
      route: { POST: (request: NextRequest) => Promise<Response> },
      url: string,
      body: Record<string, unknown>,
      options = {},
    ) =>
      route.POST(
        verifyPost(url, body, { network: freshNetwork(), ...options }),
      );
    answers.push(await post(readRoute, READ_URL, { token: TOKEN }));
    answers.push(await post(confirmRoute, CONFIRM_URL, confirmBody()));
    answers.push(
      await post(
        confirmRoute,
        CONFIRM_URL,
        confirmBody(TOKEN, { password: "x" }),
      ),
    );
    answers.push(
      await post(
        confirmRoute,
        CONFIRM_URL,
        confirmBody(TOKEN, { consentVersion: "old" }),
      ),
    );
    answers.push(
      await post(confirmRoute, CONFIRM_URL, confirmBody(), {
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );
    answers.push(
      await post(confirmRoute, CONFIRM_URL, confirmBody(), {
        headers: { "content-type": "text/plain" },
      }),
    );
    answers.push(await post(confirmRoute, CONFIRM_URL, {}, { text: "[" }));
    scriptedLive(() => Promise.reject(new Error("x")));
    answers.push(await post(confirmRoute, CONFIRM_URL, confirmBody()));
    scriptedLive(() => Promise.resolve({ kind: "try-again" }));
    answers.push(await post(confirmRoute, CONFIRM_URL, confirmBody()));

    expect(new Set(answers.map((answer) => answer.status))).toEqual(
      new Set([200, 400, 409, 403, 415, 503]),
    );
    for (const answer of answers) {
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      expect(answer.headers.get("content-type")).toContain("application/json");
      expect(answer.headers.get("set-cookie")).toBeNull();
      const text = await answer.text();
      for (const secret of [
        TOKEN,
        sha256Hex(TOKEN),
        FIRST_PASSWORD,
        FAST_PHC,
      ]) {
        expect(text).not.toContain(secret);
      }
    }
  });

  it("writes no line that holds a token, digest, password, address or company name, whatever a failing step says", async () => {
    const output = captureConsole();
    const shout = `${TOKEN} ${sha256Hex(TOKEN)} ${FIRST_PASSWORD} ${LINK_EMAIL} Ready SRL`;
    const failing = Object.assign(new Error(shout), {
      name: "PgBoomError",
      code: LINK_EMAIL,
      cause: Object.assign(new Error(shout), {
        name: "InnerBoom",
        code: "08006",
        detail: shout,
      }),
    });
    scriptedProvisioning({ readLink: () => Promise.reject(failing) });
    await readRoute.POST(verifyPost(READ_URL, { token: TOKEN }));
    scriptedProvisioning({
      readLink: () => Promise.resolve(READY),
      provisionOrganization: () => Promise.reject(failing),
    });
    await confirmRoute.POST(verifyPost(CONFIRM_URL, confirmBody()));
    steps.hashFails = true;
    scriptedLive();
    await confirmRoute.POST(verifyPost(CONFIRM_URL, confirmBody()));

    const written = output.linesWritten().join("\n");
    expect(written).toContain("provisioning-unsettled");
    for (const secret of [
      TOKEN,
      sha256Hex(TOKEN),
      FIRST_PASSWORD,
      LINK_EMAIL,
      "Ready SRL",
      FAST_PHC,
    ]) {
      expect(written).not.toContain(secret);
    }
  });
});
