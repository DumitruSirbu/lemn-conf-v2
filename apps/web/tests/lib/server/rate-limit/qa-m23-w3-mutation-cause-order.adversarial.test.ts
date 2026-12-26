import { describe, expect, it } from "vitest";

import { readDigester } from "@/lib/server/digest/digest-secret";
import { subjectOfNetworkBlock } from "@/lib/server/rate-limit/bucket-subject";
import { enforcePlatformCeiling } from "@/lib/server/rate-limit/enforce-platform-ceiling";
import {
  enforceRateLimit,
  RATE_LIMIT_DEADLINE_MS,
} from "@/lib/server/rate-limit/enforce-rate-limit";
import {
  MINT_POLICY,
  SIGNUP_SUBMIT_BY_BLOCK_CEILING,
} from "@/lib/server/rate-limit/limit-policy";

import { LEMNARIA_ORGANIZATION } from "../../../support/test-organizations";

/**
 * A mutation hole of the W3 S2 sweep: removing the `digester.status === "unavailable"` guard from either judge's
 * `usableOf` left every test green, because a digester with no `digest` throws later, in `keyOf`, and is answered with
 * the same cause. The two differ only in order: the guard comes before the window is worked out, `keyOf` after it. A
 * request with an unusable digester and an instant no window can be made of must be answered by the first fault in
 * the order the judge states, which is the digester.
 */

const A_BLOCK = subjectOfNetworkBlock({
  kind: "ipv4-block",
  subject: "192.0.2",
});
const UNUSABLE_DIGESTER = readDigester({});
const USABLE_DIGESTER = readDigester({
  DIGEST_SECRET:
    "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
});
const NO_INSTANT = new Date(Number.NaN);
const NOON = new Date("2026-07-15T12:00:00Z");
const NEVER_ASKED = {
  recordHits: () => {
    throw new Error("the store must not be asked");
  },
  pruneExpired: () => Promise.resolve(0),
  totalsOfWindow: () =>
    Promise.resolve({ buckets: 0, aboveFigure: 0, largestCount: 0 }),
};

function platformAsk(overrides: object) {
  return enforcePlatformCeiling({
    subject: A_BLOCK,
    digester: USABLE_DIGESTER,
    ceiling: SIGNUP_SUBMIT_BY_BLOCK_CEILING,
    store: NEVER_ASKED as never,
    instant: NOON,
    deadlineMs: RATE_LIMIT_DEADLINE_MS,
    ...overrides,
  });
}

function organizationAsk(overrides: object) {
  return enforceRateLimit({
    organization: LEMNARIA_ORGANIZATION,
    subject: A_BLOCK,
    digester: USABLE_DIGESTER,
    policy: MINT_POLICY,
    store: NEVER_ASKED as never,
    instant: NOON,
    deadlineMs: RATE_LIMIT_DEADLINE_MS,
    ...overrides,
  });
}

describe("both judges name the digester before the window when both are faulty", () => {
  it("the instant alone is a window fault (the control that makes the next case mean something)", async () => {
    const answers = [
      await platformAsk({ instant: NO_INSTANT }),
      await organizationAsk({ instant: NO_INSTANT }),
    ];

    expect(answers).toEqual([
      { kind: "unavailable", cause: "window-unavailable" },
      { kind: "unavailable", cause: "window-unavailable" },
    ]);
  });

  it("an unusable digester with a good instant is a digester fault", async () => {
    const answers = [
      await platformAsk({ digester: UNUSABLE_DIGESTER }),
      await organizationAsk({ digester: UNUSABLE_DIGESTER }),
    ];

    expect(answers).toEqual([
      { kind: "unavailable", cause: "digester-unusable" },
      { kind: "unavailable", cause: "digester-unusable" },
    ]);
  });

  it("an unusable digester with an instant no window can be made of is still a digester fault", async () => {
    const answers = [
      await platformAsk({
        digester: UNUSABLE_DIGESTER,
        instant: NO_INSTANT,
      }),
      await organizationAsk({
        digester: UNUSABLE_DIGESTER,
        instant: NO_INSTANT,
      }),
    ];

    expect(answers).toEqual([
      { kind: "unavailable", cause: "digester-unusable" },
      { kind: "unavailable", cause: "digester-unusable" },
    ]);
  });
});
