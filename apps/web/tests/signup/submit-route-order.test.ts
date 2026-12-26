import { FakeProvisioningSignUpStore } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SIGNUP_SUBMIT_BY_ADDRESS_CEILING,
  SIGNUP_SUBMIT_BY_BLOCK_CEILING,
} from "@/lib/server/rate-limit/limit-policy";

import {
  drainAfterTasks,
  forgetAfterTasks,
  pendingAfterTasks,
} from "../support/after-queue";
import { currentPlatformCeilingStore } from "../support/platform-ceiling-store";
import { currentSignUpWorld } from "../support/signup-store";
import {
  forgetMintedTokens,
  forgetSenders,
  mintedTokens,
  order,
  scheduling,
  senders,
  sentMails,
} from "../support/signup-submit-mocks";
import {
  captureConsole,
  stubSiteverify,
  stubSubmitEnvironment,
  submitPost,
  VALID_FORM,
  VALID_NORMAL_FORM,
  type ConsoleCapture,
  type SiteverifyStub,
} from "../support/signup-submit-world";

vi.mock("next/server", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.nextServerWithRefusableAfter(
    await original<typeof import("next/server")>(),
  );
});
vi.mock("@/lib/server/mail/fake-mail-sender", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.fakeMailSenderModule(
    await original<typeof import("@/lib/server/mail/fake-mail-sender")>(),
  );
});
vi.mock("@/lib/server/account/email-token", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.emailTokenModule(
    await original<typeof import("@/lib/server/account/email-token")>(),
  );
});
const hashings = vi.hoisted(() => ({ count: 0 }));
vi.mock("@/lib/server/account/password-hash", async (original) => {
  const actual =
    await original<typeof import("@/lib/server/account/password-hash")>();
  return {
    ...actual,
    hashPassword: (...args: Parameters<typeof actual.hashPassword>) => {
      hashings.count += 1;
      return actual.hashPassword(...args);
    },
  };
});

const route = await import("@/app/api/signup/submit/route");

/**
 * M23 W5-S4a, plan section 5 and SU-3: the submit route runs its steps in the order the plan fixes, and a step that
 * refuses leaves every later step uncalled, counted on spies. Nothing is minted, held or sent before both ceilings, and
 * nothing is hashed at all.
 */

const BLOCK_FIGURE = SIGNUP_SUBMIT_BY_BLOCK_CEILING.figure;
const ADDRESS_FIGURE = SIGNUP_SUBMIT_BY_ADDRESS_CEILING.figure;
const SPENT = 1_000_000;

let output: ConsoleCapture;
let siteverify: SiteverifyStub;

beforeEach(() => {
  stubSubmitEnvironment();
  siteverify = stubSiteverify();
  output = captureConsole();
  forgetSenders();
  forgetMintedTokens();
  forgetAfterTasks();
  scheduling.isRefused = false;
  hashings.count = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** How the platform's counter answers its nth call (counted from one): by the store, past the figure, or not at all. */
type CounterAnswer = "refuse" | "down";

function counterAnswering(answers: Readonly<Record<number, CounterAnswer>>) {
  const store = currentPlatformCeilingStore();
  const real = store.recordHits.bind(store);
  let calls = 0;
  return vi.spyOn(store, "recordHits").mockImplementation((buckets) => {
    calls += 1;
    order.push("count");
    const answer = answers[calls];
    if (answer === "down") return Promise.reject(new Error("counter down"));
    if (answer === "refuse") return Promise.resolve(buckets.map(() => SPENT));
    return real(buckets);
  });
}

interface Observed {
  readonly counts: number;
  readonly availabilityReads: number;
  readonly holds: number;
  readonly minted: number;
  readonly sendersMade: number;
  readonly queuedMails: number;
  readonly siteverifyCalls: number;
  readonly hashed: number;
}

/** Spies on everything a later step would touch, and gives what was touched once the request has been answered. */
function observing() {
  const counter = counterAnswering({});
  return observedWith(counter);
}

function observedWith(counter: ReturnType<typeof counterAnswering>) {
  const { store, liveNames } = currentSignUpWorld();
  const nameChecks = vi.spyOn(store, "isNameHeld");
  const directoryChecks = vi.spyOn(liveNames, "holdsSlugOrHost");
  const holds = vi.spyOn(store, "holdName").mockImplementation((row) => {
    order.push("hold");
    return FakeProvisioningSignUpStore.prototype.holdName.call(store, row);
  });
  return {
    holds,
    observed: (): Observed => ({
      counts: counter.mock.calls.length,
      availabilityReads:
        nameChecks.mock.calls.length + directoryChecks.mock.calls.length,
      holds: holds.mock.calls.length,
      minted: mintedTokens.length,
      sendersMade: senders.made.length,
      queuedMails: pendingAfterTasks(),
      siteverifyCalls: siteverify.calls.length,
      hashed: hashings.count,
    }),
  };
}

const NOTHING: Observed = {
  counts: 0,
  availabilityReads: 0,
  holds: 0,
  minted: 0,
  sendersMade: 0,
  queuedMails: 0,
  siteverifyCalls: 0,
  hashed: 0,
};

describe("a request that a guard refuses reaches nothing", () => {
  it.each([
    [
      "from another site",
      () =>
        submitPost(VALID_FORM, { headers: { "sec-fetch-site": "cross-site" } }),
      403,
      "cross-site",
    ],
    [
      "with a body that is not JSON",
      () =>
        submitPost(VALID_FORM, { headers: { "content-type": "text/plain" } }),
      415,
      "unsupported-media-type",
    ],
    [
      "with a body of 8 KiB and one byte",
      () => submitPost(VALID_FORM, { body: "x".repeat(8 * 1024 + 1) }),
      413,
      "body-too-large",
    ],
  ])(
    "%s: counts nothing and calls nothing",
    async (_name, request, status, code) => {
      const { observed } = observing();

      const response = await route.POST(request());

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ status: code });
      expect(observed()).toEqual(NOTHING);
    },
  );
});

describe("each step that refuses leaves the later ones uncalled", () => {
  it("the network's ceiling spent: 429 with a wait, and no challenge, no rule, no read, no token, no hold, no mail", async () => {
    const { observed } = observedWith(counterAnswering({ 1: "refuse" }));

    const response = await route.POST(submitPost());

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(await response.json()).toEqual({ status: "rate-limited" });
    expect(observed()).toEqual({ ...NOTHING, counts: 1 });
  });

  it("the network's ceiling unjudgeable: 503 and the same nothing, with one line naming the ceiling and the cause", async () => {
    const { observed } = observedWith(counterAnswering({ 1: "down" }));

    const response = await route.POST(submitPost());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
    expect(observed()).toEqual({ ...NOTHING, counts: 1 });
    expect(output.signUpLines()).toEqual([
      {
        event: "signup-ceiling-unavailable",
        purpose: "signup-submit-by-block",
        cause: expect.any(String) as string,
      },
    ]);
  });

  it("a body that is not an object: 400, counted once, and nothing after it", async () => {
    const { observed } = observing();

    const response = await route.POST(submitPost(VALID_FORM, { body: "[1]" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ status: "invalid-request" });
    expect(observed()).toEqual({ ...NOTHING, counts: 1 });
  });

  it("the challenge failed: 403, no rule, no read, no second count, no token, no hold, no mail", async () => {
    stubSiteverify({ success: false });
    const { observed } = observing();

    const response = await route.POST(submitPost());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ status: "challenge-failed" });
    expect(observed()).toMatchObject({
      ...NOTHING,
      counts: 1,
    });
  });

  it("a form that breaks a rule: 400 with the field and the code, no read of a name, no second count, nothing after", async () => {
    const { observed } = observing();

    const response = await route.POST(
      submitPost({ ...VALID_FORM, companyName: "" }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      status: "invalid-input",
      issues: [{ field: "companyName", code: "REQUIRED" }],
    });
    expect(observed()).toEqual({ ...NOTHING, counts: 1, siteverifyCalls: 1 });
  });

  it("an address the mail cannot be written to: 400 as a malformed address, the same for everyone, nothing after", async () => {
    const label = "a".repeat(64);
    const { observed } = observing();

    const response = await route.POST(
      submitPost({ ...VALID_FORM, email: `owner@${label}.example.test` }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      status: "invalid-input",
      issues: [{ field: "email", code: "MALFORMED" }],
    });
    expect(observed()).toEqual({ ...NOTHING, counts: 1, siteverifyCalls: 1 });
  });

  it("the name is the sign-up host's own: 400 reserved, with nothing held and no second count", async () => {
    const { observed } = observing();

    const response = await route.POST(
      submitPost({ ...VALID_FORM, subdomain: "signup" }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      status: "invalid-input",
      issues: [{ field: "subdomain", code: "RESERVED" }],
    });
    expect(observed()).toMatchObject({ counts: 1, holds: 0, minted: 0 });
  });

  it("a name that is taken: 409 taken, and the address is not counted, nothing is minted, held or sent", async () => {
    currentSignUpWorld().liveNames.slugs.add("freshname");
    const { observed } = observing();

    const response = await route.POST(submitPost());

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ status: "taken" });
    expect(observed()).toMatchObject({
      counts: 1,
      holds: 0,
      minted: 0,
      sendersMade: 0,
      queuedMails: 0,
    });
    expect(observed().availabilityReads).toBeGreaterThan(0);
  });

  it("a name that cannot be asked about: 503, the address is not counted, nothing is minted, held or sent", async () => {
    currentSignUpWorld().liveNames.holdsSlugOrHost = () =>
      Promise.reject(new Error("directory down"));
    const { observed } = observing();

    const response = await route.POST(submitPost());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
    expect(observed()).toMatchObject({
      counts: 1,
      holds: 0,
      minted: 0,
      sendersMade: 0,
      queuedMails: 0,
    });
  });

  it("the address's ceiling spent: 429 with a wait, with the token and sender made before it and nothing held or sent, and the platform not counted", async () => {
    const { observed } = observedWith(counterAnswering({ 2: "refuse" }));

    const response = await route.POST(submitPost());

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toMatch(/^[1-9]\d*$/);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ status: "rate-limited" });
    expect(observed()).toMatchObject({
      counts: 2,
      holds: 0,
      minted: 1,
      sendersMade: 1,
      queuedMails: 0,
    });
    expect(output.signUpLines()).toEqual([]);
  });

  it("the address's ceiling unjudgeable: 503 with one line, the token and sender made before it, nothing held or sent, and the platform not counted", async () => {
    const { observed } = observedWith(counterAnswering({ 2: "down" }));

    const response = await route.POST(submitPost());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
    expect(observed()).toMatchObject({
      counts: 2,
      holds: 0,
      minted: 1,
      sendersMade: 1,
      queuedMails: 0,
    });
    expect(output.signUpLines()).toEqual([
      {
        event: "signup-ceiling-unavailable",
        purpose: "signup-submit-by-address",
        cause: expect.any(String) as string,
      },
    ]);
  });

  it("no sender can be made: 503, and the name is not held, though the token was minted for the mail that could not be made", async () => {
    vi.stubEnv("LEMNARIA_E2E_FAKE_MAIL", undefined);
    const { observed } = observing();

    const response = await route.POST(submitPost());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
    expect(observed()).toMatchObject({ holds: 0, queuedMails: 0 });
    expect(currentSignUpWorld().database.committed().signUps.size).toBe(0);
    expect(output.signUpLines()).toEqual([
      { event: "verification-mail-not-sent", reason: "no-sender" },
    ]);
  });
});

describe("the whole order", () => {
  it("counts the network, asks Cloudflare, reads the name, mints, makes the sender, counts the address and the platform, holds the name, and only then sends", async () => {
    const counter = counterAnswering({});
    const store = currentSignUpWorld().store;
    const real = store.isNameHeld.bind(store);
    vi.spyOn(store, "isNameHeld").mockImplementation((slug) => {
      order.push("availability");
      return real(slug);
    });
    observedWith(counter);
    const real2 = globalThis.fetch;
    vi.stubGlobal("fetch", (...args: Parameters<typeof fetch>) => {
      order.push("siteverify");
      return real2(...args);
    });

    await route.POST(submitPost());
    order.push("response");
    await drainAfterTasks();

    const beforeResponse = order.slice(0, order.indexOf("response"));
    // The token and the sender are made from memory, between the name's read and the address's count: nothing else
    // happens between them (no count, no read, and no request, since the stubbed fetch records every one it is given).
    expect(beforeResponse).toEqual([
      "count",
      "siteverify",
      "availability",
      "mint",
      "sender",
      "count",
      "count",
      "hold",
    ]);
    expect(order.slice(order.indexOf("response") + 1)).toEqual(["count"]);
  });

  it("counts the block once, the address once and the platform once, and hashes nothing", async () => {
    const { observed } = observing();

    await route.POST(submitPost());

    expect(observed()).toMatchObject({ counts: 3, hashed: 0 });
  });

  it("counts under the figures the plan names: five for a network block and three for an address in a Chisinau day", () => {
    expect(BLOCK_FIGURE).toBe(5);
    expect(ADDRESS_FIGURE).toBe(3);
  });
});

describe("the two ceilings, counted for real", () => {
  it("lets five sign-ups of one network block through and answers the sixth 429, before it asks Cloudflare", async () => {
    for (let attempt = 1; attempt <= BLOCK_FIGURE; attempt += 1) {
      const response = await route.POST(
        submitPost(
          {
            ...VALID_FORM,
            subdomain: `name-${String(attempt)}`,
            email: `owner${String(attempt)}@acme-mobila.example.test`,
          },
          { network: "203.0.113.9" },
        ),
      );
      expect(response.status, `attempt ${String(attempt)}`).toBe(202);
    }
    const askedBefore = siteverify.calls.length;

    const sixth = await route.POST(
      submitPost(
        { ...VALID_FORM, subdomain: "sixth", email: "sixth@acme.example.test" },
        { network: "203.0.113.200" },
      ),
    );

    expect(sixth.status).toBe(429);
    expect(siteverify.calls.length).toBe(askedBefore);
    expect(currentSignUpWorld().database.committed().signUps.size).toBe(
      BLOCK_FIGURE,
    );
  });

  it("keeps another network block's count apart", async () => {
    for (let attempt = 1; attempt <= BLOCK_FIGURE; attempt += 1) {
      await route.POST(
        submitPost(
          {
            ...VALID_FORM,
            subdomain: `name-${String(attempt)}`,
            email: `owner${String(attempt)}@acme-mobila.example.test`,
          },
          { network: "203.0.113.9" },
        ),
      );
    }

    const other = await route.POST(
      submitPost(
        { ...VALID_FORM, subdomain: "elsewhere", email: "e@acme.example.test" },
        { network: "198.51.100.77" },
      ),
    );

    expect(other.status).toBe(202);
  });

  it("answers the fourth sign-up for one address, in whatever case it is written, 429 with the wait where the first three were 202: nothing more is held or sent", async () => {
    const spellings = ["A@x.md", "a@x.md", "A@X.MD", "a@x.md"];
    const networks = ["10.1.1.1", "10.2.2.2", "10.3.3.3", "10.4.4.4"];
    const answers: unknown[] = [];

    for (const [index, email] of spellings.entries()) {
      const response = await route.POST(
        submitPost(
          { ...VALID_FORM, email, subdomain: `name-${String(index)}` },
          { network: networks[index] ?? "10.9.9.9" },
        ),
      );
      answers.push([response.status, await response.json()]);
      await drainAfterTasks();
    }

    expect(answers).toEqual([
      [202, { status: "check-inbox" }],
      [202, { status: "check-inbox" }],
      [202, { status: "check-inbox" }],
      [429, { status: "rate-limited" }],
    ]);
    expect(currentSignUpWorld().database.committed().signUps.size).toBe(
      ADDRESS_FIGURE,
    );
    // The sender is made before the address's ceiling counts (A10), so the fourth has one too; it sends nothing.
    expect(senders.made).toHaveLength(ADDRESS_FIGURE + 1);
    expect(sentMails()).toHaveLength(ADDRESS_FIGURE);
    expect(VALID_NORMAL_FORM).toBe("owner@acme-mobila.example.test");
  });
});
