import fc from "fast-check";
import { redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProvisioningStoreError } from "@lemnaria/persistence";
import type { LinkReading, ProvisioningOutcome } from "@lemnaria/persistence";

import * as confirmRoute from "@/app/api/signup/verify/confirm/route";
import * as readRoute from "@/app/api/signup/verify/read/route";
import { currentPrivacyNoticeVersion } from "@/account/privacy-notice-version";
import { SIGNUP_VERIFY_BY_BLOCK_CEILING } from "@/lib/server/rate-limit/limit-policy";
import { sha256Hex } from "@/lib/server/sha256-hex";

import { currentPlatformCeilingStore } from "../support/platform-ceiling-store";
import { currentSignUpWorld } from "../support/signup-store";
import {
  captureConsole,
  type ConsoleCapture,
} from "../support/signup-submit-world";
import {
  CONFIRM_URL,
  FIRST_PASSWORD,
  LINK_EMAIL,
  READ_URL,
  scriptedProvisioning,
  stubVerifyEnvironment,
  verifyPost,
} from "../support/signup-verify-world";
import { TENANT_APEX } from "../support/signup-surface-world";

/**
 * M23 W5-S5, plan section 5 (row verify), section 4.2 and SU-4, SU-5, SU-8: what the routes do when a limit refuses, when
 * a guard refuses, and when a port fails, in the order the plan gives. The provisioning store is scripted, so each answer
 * and each failure is the test's; the hasher and the breach corpus are counted.
 */

const steps = vi.hoisted(() => ({
  order: [] as string[],
  hashFails: false,
  hashFailure: undefined as (() => unknown) | undefined,
  breachFails: false,
}));

vi.mock("@/lib/server/account/password-hash", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/server/account/password-hash")>();
  return {
    ...actual,
    hashPassword: (password: string) => {
      steps.order.push("hash");
      if (steps.hashFails) {
        return Promise.reject(
          (steps.hashFailure?.() as Error | undefined) ??
            Object.assign(new Error(password), { name: "HashBoom" }),
        );
      }
      return actual.hashPassword(password);
    },
  };
});
vi.mock("@/lib/server/account/breached-password", () => ({
  isBreachedPassword: () => {
    steps.order.push("breach");
    if (steps.breachFails) {
      return Promise.reject(
        Object.assign(new Error("breach echo"), { name: "BreachBoom" }),
      );
    }
    return Promise.resolve("not-breached");
  },
}));

const FIGURE = SIGNUP_VERIFY_BY_BLOCK_CEILING.figure;
const TOKEN = "B".repeat(43);
const TERMS = currentPrivacyNoticeVersion();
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

let output: ConsoleCapture;

const confirmBody = (overrides: Record<string, unknown> = {}) => ({
  token: TOKEN,
  password: FIRST_PASSWORD,
  hasConsented: true,
  consentVersion: TERMS,
  ...overrides,
});

const answered = (outcome: ProvisioningOutcome) => () =>
  Promise.resolve(outcome);

async function jsonOf(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

function redirectFailure(): unknown {
  try {
    redirect("/elsewhere");
  } catch (signal) {
    return signal;
  }
  return undefined;
}

function isRedirect(thrown: { digest?: string }): boolean {
  return String(thrown.digest).includes("NEXT_REDIRECT");
}

function unsettledLines() {
  return output
    .signUpLines()
    .filter((line) => line.event === "provisioning-unsettled");
}

beforeEach(() => {
  steps.order.length = 0;
  steps.hashFails = false;
  steps.hashFailure = undefined;
  steps.breachFails = false;
  stubVerifyEnvironment();
  output = captureConsole();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the order of the steps, which is the whole safety argument", () => {
  it("counts the network, then reads the link, then asks the breach corpus, then hashes, then provisions", async () => {
    const counter = currentPlatformCeilingStore();
    const record = counter.recordHits.bind(counter);
    vi.spyOn(counter, "recordHits").mockImplementation((...args) => {
      steps.order.push("count");
      return record(...args);
    });
    scriptedProvisioning({
      readLink: () => {
        steps.order.push("readLink");
        return Promise.resolve(READY);
      },
      provisionOrganization: () => {
        steps.order.push("provision");
        return Promise.resolve(LOGGED_IN);
      },
    });

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody()),
    );

    expect(answer.status).toBe(200);
    expect(steps.order).toEqual([
      "count",
      "readLink",
      "breach",
      "hash",
      "provision",
    ]);
  });

  it("counts a made-up token and asks nothing else: no read, no breach call, no hash", async () => {
    const counter = currentPlatformCeilingStore();
    const recorded = vi.spyOn(counter, "recordHits");
    const { readLink, provisionOrganization } = scriptedProvisioning({});

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody({ token: "made-up" })),
    );

    expect(await jsonOf(answer)).toEqual({ outcome: "link-expired" });
    expect(recorded).toHaveBeenCalledTimes(1);
    expect(readLink).not.toHaveBeenCalled();
    expect(provisionOrganization).not.toHaveBeenCalled();
    expect(steps.order).toEqual([]);
  });

  it("hashes only a link the read found live, over every state the read can answer (SU-4)", async () => {
    const states: LinkReading[] = [
      LOGGED_IN,
      { kind: "address-taken" },
      { kind: "link-expired" },
    ];
    for (const state of states) {
      const { provisionOrganization } = scriptedProvisioning({
        readLink: () => Promise.resolve(state),
      });

      const answer = await confirmRoute.POST(
        verifyPost(CONFIRM_URL, confirmBody()),
      );

      expect(answer.status).toBe(200);
      expect(provisionOrganization).not.toHaveBeenCalled();
    }
    expect(steps.order).toEqual([]);
  });
});

describe("the limit", () => {
  it.each([
    ["read", readRoute, READ_URL, {}],
    ["confirm", confirmRoute, CONFIRM_URL, confirmBody()],
  ] as const)(
    "refuses the %s past %j an hour for a network block, before anything is read",
    async (_name, route, url, body) => {
      const { readLink } = scriptedProvisioning({
        readLink: () => Promise.resolve({ kind: "link-expired" }),
      });
      for (let hit = 0; hit < FIGURE; hit += 1) {
        const allowed = await route.POST(verifyPost(url, body));
        expect(allowed.status).toBe(200);
      }
      readLink.mockClear();

      const refused = await route.POST(verifyPost(url, body));

      expect(refused.status).toBe(429);
      expect(await jsonOf(refused)).toEqual({ status: "rate-limited" });
      expect(Number(refused.headers.get("retry-after"))).toBeGreaterThanOrEqual(
        1,
      );
      expect(readLink).not.toHaveBeenCalled();
      expect(steps.order).toEqual([]);
    },
  );

  it("counts a read and a confirmation as one hit each, in one bucket", async () => {
    scriptedProvisioning({
      readLink: () => Promise.resolve({ kind: "link-expired" }),
    });
    for (let hit = 0; hit < FIGURE; hit += 1) {
      const route = hit % 2 === 0 ? readRoute : confirmRoute;
      const url = hit % 2 === 0 ? READ_URL : CONFIRM_URL;
      expect((await route.POST(verifyPost(url, confirmBody()))).status).toBe(
        200,
      );
    }

    const refused = await readRoute.POST(verifyPost(READ_URL, confirmBody()));

    expect(refused.status).toBe(429);
  });

  it("keeps another network block's allowance to itself", async () => {
    scriptedProvisioning({
      readLink: () => Promise.resolve({ kind: "link-expired" }),
    });
    for (let hit = 0; hit <= FIGURE; hit += 1) {
      await readRoute.POST(verifyPost(READ_URL, confirmBody()));
    }

    const other = await readRoute.POST(
      verifyPost(READ_URL, confirmBody(), { network: "198.51.100.77" }),
    );

    expect(other.status).toBe(200);
  });

  it.each([
    [
      "a counter that is down",
      () => {
        vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockRejectedValue(
          new Error("counter down"),
        );
      },
    ],
    [
      "a network source that is misconfigured",
      () => {
        vi.stubEnv("CLIENT_NETWORK_SOURCE", "somewhere-else");
      },
    ],
  ])(
    "answers 503 for %s, and reads, judges and hashes nothing",
    async (_name, arrange) => {
      const { readLink } = scriptedProvisioning({});
      arrange();

      const answer = await confirmRoute.POST(
        verifyPost(CONFIRM_URL, confirmBody()),
      );

      expect(answer.status).toBe(503);
      expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
      expect(readLink).not.toHaveBeenCalled();
      expect(steps.order).toEqual([]);
      expect(
        output
          .signUpLines()
          .some(
            (line) =>
              line.event === "signup-ceiling-unavailable" &&
              line.purpose === "signup-verify-by-block",
          ),
      ).toBe(true);
    },
  );
});

describe("the guards, which count nothing and read nothing", () => {
  const GUARDED: readonly [string, Parameters<typeof verifyPost>[2], number][] =
    [
      [
        "a request from another site",
        { headers: { "sec-fetch-site": "cross-site" } },
        403,
      ],
      [
        "a body that is not JSON",
        { headers: { "content-type": "text/plain" } },
        415,
      ],
      [
        "a body past 8 KiB",
        { text: JSON.stringify({ token: "x".repeat(8193) }) },
        413,
      ],
    ];

  it.each(GUARDED)("%s", async (_name, options, status) => {
    const recorded = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    const { readLink } = scriptedProvisioning({});

    for (const [route, url] of [
      [readRoute, READ_URL],
      [confirmRoute, CONFIRM_URL],
    ] as const) {
      const answer = await route.POST(verifyPost(url, confirmBody(), options));
      expect(answer.status).toBe(status);
    }

    expect(recorded).not.toHaveBeenCalled();
    expect(readLink).not.toHaveBeenCalled();
  });
});

describe("a body that is no JSON object", () => {
  it.each(["{not json", "[1]", "null"])(
    "%s is counted, answered 400 and read by nobody",
    async (text) => {
      const recorded = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
      const { readLink } = scriptedProvisioning({});

      const answer = await confirmRoute.POST(
        verifyPost(CONFIRM_URL, {}, { text }),
      );

      expect(answer.status).toBe(400);
      expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
      expect(recorded).toHaveBeenCalledTimes(1);
      expect(readLink).not.toHaveBeenCalled();
    },
  );
});

describe("a port that fails before the attempt is 503 unavailable, and nothing was changed", () => {
  it("a read that rejects, with one line naming the step and the type and nothing of the error", async () => {
    const { provisionOrganization } = scriptedProvisioning({
      readLink: () =>
        Promise.reject(
          new ProvisioningStoreError(
            "read a link",
            Object.assign(new Error("driver text"), {
              name: "NeonDbError",
              code: "08006",
            }),
          ),
        ),
    });

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody()),
    );

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(provisionOrganization).not.toHaveBeenCalled();
    expect(steps.order).toEqual([]);
    expect(unsettledLines()).toEqual([
      {
        event: "provisioning-unsettled",
        operation: "read-link",
        errorType: "NeonDbError",
      },
    ]);
  });

  it("a provisioning store that cannot be made is the read's failure", async () => {
    currentSignUpWorld().provisioning = undefined;

    const answer = await readRoute.POST(verifyPost(READ_URL, { token: TOKEN }));

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(unsettledLines()).toHaveLength(1);
  });

  it("a hash that cannot be made, which provisions nothing", async () => {
    steps.hashFails = true;
    const { provisionOrganization } = scriptedProvisioning({
      readLink: () => Promise.resolve(READY),
    });

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody()),
    );

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(provisionOrganization).not.toHaveBeenCalled();
    expect(unsettledLines()).toEqual([
      {
        event: "provisioning-unsettled",
        operation: "hash",
        errorType: "HashBoom",
      },
    ]);
    expect(output.linesWritten().join("\n")).not.toContain(FIRST_PASSWORD);
  });

  it("a step that no line was written for, which is written once under the closed step `other`", async () => {
    steps.breachFails = true;
    const { provisionOrganization } = scriptedProvisioning({
      readLink: () => Promise.resolve(READY),
    });

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody()),
    );

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(provisionOrganization).not.toHaveBeenCalled();
    expect(unsettledLines()).toEqual([
      {
        event: "provisioning-unsettled",
        operation: "other",
        errorType: "BreachBoom",
      },
    ]);
    expect(steps.order).not.toContain("hash");
  });

  it("a login address that is not under the apex, told by the read as a failure and never followed", async () => {
    scriptedProvisioning({
      readLink: () =>
        Promise.resolve({
          kind: "go-to-login",
          host: "evil.example",
          locale: "ro",
        }),
    });

    const answer = await readRoute.POST(verifyPost(READ_URL, { token: TOKEN }));

    expect(answer.status).toBe(503);
    expect(JSON.stringify(await jsonOf(answer))).not.toContain("evil.example");
  });

  it("rethrows the framework's own signal and does not turn it into a 503", async () => {
    scriptedProvisioning({
      readLink: () => {
        redirect("/elsewhere");
      },
    });

    await expect(
      readRoute.POST(verifyPost(READ_URL, { token: TOKEN })),
    ).rejects.toSatisfy((thrown: { digest?: string }) =>
      String(thrown.digest).includes("NEXT_REDIRECT"),
    );
    expect(unsettledLines()).toEqual([]);
  });

  it("passes the framework's own signal on from the hash, writing no line for it", async () => {
    steps.hashFails = true;
    steps.hashFailure = () => redirectFailure();
    scriptedProvisioning({ readLink: () => Promise.resolve(READY) });

    await expect(
      confirmRoute.POST(verifyPost(CONFIRM_URL, confirmBody())),
    ).rejects.toSatisfy(isRedirect);

    expect(unsettledLines()).toEqual([]);
  });

  it("does not pass a framework signal on from the call to provisioning, which may follow a commit: it is unsettled, with its line", async () => {
    scriptedProvisioning({
      readLink: () => Promise.resolve(READY),
      provisionOrganization: () => {
        redirect("/elsewhere");
      },
    });

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody()),
    );

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unsettled" });
    expect(unsettledLines()).toHaveLength(1);
  });
});

describe("what the call to provisioning can come to (SU-5)", () => {
  it.each([
    [
      "go-to-login",
      LOGGED_IN,
      {
        outcome: "go-to-login",
        loginUrl: `https://ready.${TENANT_APEX}/ro/account/login`,
      },
    ],
    ["address-taken", { kind: "address-taken" }, { outcome: "address-taken" }],
    ["link-expired", { kind: "link-expired" }, { outcome: "link-expired" }],
    ["try-again", { kind: "try-again" }, { outcome: "try-again" }],
  ] as const)("%s is a 200 with its word", async (_name, outcome, body) => {
    scriptedProvisioning({
      readLink: () => Promise.resolve(READY),
      provisionOrganization: answered(outcome),
    });

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody()),
    );

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual(body);
  });

  it("a rejection is 503 unsettled, never unavailable, with one line naming the step", async () => {
    scriptedProvisioning({
      readLink: () => Promise.resolve(READY),
      provisionOrganization: () =>
        Promise.reject(
          new ProvisioningStoreError(
            "provision an organization",
            Object.assign(new Error("late"), {
              name: "SettlementDeadlineError",
            }),
          ),
        ),
    });

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody()),
    );

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unsettled" });
    expect(unsettledLines()).toEqual([
      {
        event: "provisioning-unsettled",
        operation: "provision",
        errorType: "SettlementDeadlineError",
      },
    ]);
  });

  it.each([
    [
      "a host outside the apex",
      { kind: "go-to-login", host: "evil.example", locale: "ro" },
    ],
    [
      "a host with two labels",
      { kind: "go-to-login", host: `a.b.${TENANT_APEX}`, locale: "ro" },
    ],
    [
      "the apex itself",
      { kind: "go-to-login", host: TENANT_APEX, locale: "ro" },
    ],
    [
      "a language no one serves",
      { kind: "go-to-login", host: `ready.${TENANT_APEX}`, locale: "xx" },
    ],
    [
      "a language that climbs the path",
      { kind: "go-to-login", host: `ready.${TENANT_APEX}`, locale: "../x" },
    ],
  ] as const)(
    "%s after the attempt is unsettled, and no address is given",
    async (_name, outcome) => {
      scriptedProvisioning({
        readLink: () => Promise.resolve(READY),
        provisionOrganization: answered(outcome),
      });

      const answer = await confirmRoute.POST(
        verifyPost(CONFIRM_URL, confirmBody()),
      );

      expect(answer.status).toBe(503);
      expect(await jsonOf(answer)).toEqual({ status: "unsettled" });
    },
  );

  it("is told once for a call that is repeated with the same failure", async () => {
    scriptedProvisioning({
      readLink: () => Promise.resolve(READY),
      provisionOrganization: () =>
        Promise.reject(
          Object.assign(new Error("again"), { name: "AgainBoom" }),
        ),
    });

    for (let call = 0; call < 3; call += 1) {
      await confirmRoute.POST(
        verifyPost(CONFIRM_URL, confirmBody(), {
          network: `192.0.2.${String(call)}`,
        }),
      );
    }

    expect(
      unsettledLines().filter((line) => line.errorType === "AgainBoom"),
    ).toHaveLength(1);
  });
});

describe("what never reaches a log or an answer (SU-8)", () => {
  it("holds for generated passwords and tokens when the store fails with a message that echoes them", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 12, maxLength: 40 }),
        fc.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        async (password, token) => {
          output = captureConsole();
          const failure = new ProvisioningStoreError(
            "provision",
            Object.assign(new Error("x"), { name: "NeonDbError" }),
          );
          const echoing = Object.assign(failure, {
            message: `${password} ${token} ${sha256Hex(token)} ${LINK_EMAIL}`,
          });
          scriptedProvisioning({
            readLink: () => Promise.resolve(READY),
            provisionOrganization: () => Promise.reject(echoing),
          });

          const answer = await confirmRoute.POST(
            verifyPost(CONFIRM_URL, confirmBody({ token, password }), {
              network: "203.0.113.200",
            }),
          );

          const shown = [
            ...output.linesWritten(),
            await answer.text(),
            JSON.stringify(Object.fromEntries(answer.headers)),
          ].join("\n");
          expect(shown).not.toContain(token);
          expect(shown).not.toContain(sha256Hex(token));
          expect(shown).not.toContain(LINK_EMAIL);
          if (password.length >= 3) expect(shown).not.toContain(password);
        },
      ),
      { numRuns: 25 },
    );
  });
});
