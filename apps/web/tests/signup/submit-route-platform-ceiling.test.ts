import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SIGNUP_SUBMIT_BY_PLATFORM_CEILING } from "@/lib/server/rate-limit/limit-policy";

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
  scheduling,
  sentMails,
} from "../support/signup-submit-mocks";
import {
  captureConsole,
  stubSiteverify,
  stubSubmitEnvironment,
  submitPost,
  VALID_FORM,
  type ConsoleCapture,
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

const route = await import("@/app/api/signup/submit/route");

/**
 * M23 W5-S4a review M1 (plan A10): the platform's share of sign-up mails, counted for the whole platform in a UTC day,
 * judged after the address's ceiling allows and before the hold. A line is written once for the process, so the one
 * test that makes the platform refuse is the only one that asserts it, and no test here depends on another's.
 */

const FIGURE = SIGNUP_SUBMIT_BY_PLATFORM_CEILING.figure;
const SPENT = 1_000_000;

let output: ConsoleCapture;

beforeEach(() => {
  stubSubmitEnvironment();
  stubSiteverify();
  output = captureConsole();
  forgetSenders();
  forgetMintedTokens();
  forgetAfterTasks();
  scheduling.isRefused = false;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A visitor of their own: a network block, an address and a name that no other visitor of the test shares. */
function visitorNumber(index: number) {
  const high = Math.floor(index / 250);
  const low = index % 250;
  return submitPost(
    {
      ...VALID_FORM,
      subdomain: `shop-${String(index)}`,
      email: `owner${String(index)}@acme.example.test`,
    },
    { network: `10.${String(high)}.${String(low)}.7` },
  );
}

describe("the platform's share of sign-up mails", () => {
  it("is 100 a UTC day, provisional, for the whole platform in one bucket", () => {
    expect(FIGURE).toBe(100);
    expect(SIGNUP_SUBMIT_BY_PLATFORM_CEILING.countedPer).toBe("whole-platform");
  });

  it("lets the first 100 sign-ups on, answers the next ones 503 for every address with nothing held or sent, and writes one line for the process", async () => {
    for (let index = 0; index < FIGURE; index += 1) {
      const response = await route.POST(visitorNumber(index));
      expect(response.status, `sign-up ${String(index)}`).toBe(202);
    }
    await drainAfterTasks();
    const heldBefore = currentSignUpWorld().database.committed().signUps.size;
    const sentBefore = sentMails().length;

    const answers: unknown[] = [];
    for (const index of [FIGURE, FIGURE + 1]) {
      const response = await route.POST(visitorNumber(index));
      answers.push([response.status, await response.json()]);
    }
    await drainAfterTasks();

    expect(answers).toEqual([
      [503, { status: "unavailable" }],
      [503, { status: "unavailable" }],
    ]);
    expect(heldBefore).toBe(FIGURE);
    expect(currentSignUpWorld().database.committed().signUps.size).toBe(FIGURE);
    expect(sentMails()).toHaveLength(sentBefore);
    expect(pendingAfterTasks()).toBe(0);
    expect(output.signUpLines()).toEqual([
      { event: "signup-platform-ceiling-reached" },
    ]);
    expect(output.linesWritten().join("\n")).not.toMatch(/owner\d+@|shop-/);
  });

  it("is judged after the address's ceiling and not for a request that sends no mail: a name that is taken and an address past its ceiling do not count", async () => {
    const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    currentSignUpWorld().liveNames.slugs.add("shop-1");

    await route.POST(visitorNumber(1));
    const takenCounts = counter.mock.calls.length;
    await route.POST(visitorNumber(2));
    const heldCounts = counter.mock.calls.length;

    expect(takenCounts).toBe(1);
    expect(heldCounts - takenCounts).toBe(3);
  });

  it("cannot be judged: 503 for the address and nothing held or sent, with one line naming the purpose", async () => {
    const store = currentPlatformCeilingStore();
    const real = store.recordHits.bind(store);
    let calls = 0;
    vi.spyOn(store, "recordHits").mockImplementation((buckets) => {
      calls += 1;
      return calls === 3
        ? Promise.reject(new Error("counter down"))
        : real(buckets);
    });

    const response = await route.POST(visitorNumber(1));
    await drainAfterTasks();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
    expect(currentSignUpWorld().database.committed().signUps.size).toBe(0);
    expect(sentMails()).toEqual([]);
    expect(output.signUpLines()).toEqual([
      {
        event: "signup-ceiling-unavailable",
        purpose: "signup-submit-by-platform",
        cause: expect.any(String) as string,
      },
    ]);
  });

  it("is not counted for an address past its ceiling: that request is answered 429 on its second hit and never makes a third", async () => {
    const store = currentPlatformCeilingStore();
    const real = store.recordHits.bind(store);
    let calls = 0;
    vi.spyOn(store, "recordHits").mockImplementation((buckets) => {
      calls += 1;
      return calls === 2
        ? Promise.resolve(buckets.map(() => SPENT))
        : real(buckets);
    });

    const response = await route.POST(visitorNumber(1));

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ status: "rate-limited" });
    expect(calls).toBe(2);
    expect(currentSignUpWorld().database.committed().signUps.size).toBe(0);
  });
});
