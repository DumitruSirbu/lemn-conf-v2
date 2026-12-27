import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createMailSender } from "@/lib/server/mail/create-mail-sender";
import type { MailOutcome } from "@/lib/server/mail/mail-sender";
import { DEPLOYMENT_SHOP_ADDRESSING } from "@/lib/server/mail/mail-identity";

import { aHarness, bodyOf } from "../contact/submit-contact-harness";

import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "./mail-test-support";

// W3-4 for the contact notice, on fakes, in a file of its own: the contact harness's limiter is the account world's
// ledger's business, which the other two paths do not share. The sender is the factory's own, so the ceiling is the one
// the application builds; its inner sender is the factory's fake, observed through the instances it makes.
const fakes = vi.hoisted(() => ({
  shop: [] as { readonly sent: readonly unknown[] }[],
}));

vi.mock("@/lib/server/mail/fake-mail-sender", async (original) => {
  const actual =
    await original<typeof import("@/lib/server/mail/fake-mail-sender")>();
  return {
    ...actual,
    createFakeMailSender: (
      ...args: Parameters<typeof actual.createFakeMailSender>
    ) => {
      const fake = actual.createFakeMailSender(...args);
      fakes.shop.push(fake);
      return fake;
    },
  };
});

const DIGEST_SECRET = "00".repeat(32);
const SENDER_ENVIRONMENT = {
  LEMNARIA_E2E_FAKE_MAIL: "1",
  DIGEST_SECRET,
};
const SPENT_QUOTA: MailOutcome = { ok: false, kind: "quota-spent" };

/** Fills the platform's mail bucket for the day: 400 mails through the shop's sender. */
async function spendTheDaysMail(): Promise<void> {
  const creation = createMailSender(
    SENDER_ENVIRONMENT,
    DEPLOYMENT_SHOP_ADDRESSING,
  );
  if (creation.kind !== "sender") throw new Error("expected a sender");
  for (let sent = 0; sent < 400; sent += 1) {
    await creation.sender.send({
      key: `k/${String(sent)}`,
      subject: "s",
      text: "t",
    });
  }
}

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  fakes.shop.length = 0;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-07-15T12:00:00Z"));
});

afterEach(() => {
  releaseFetch();
  releaseNetwork();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the contact notice past the ceiling (W3-4)", () => {
  async function submitThrough(
    outcomes: readonly MailOutcome[],
    senderOf: "factory" | "scripted",
  ) {
    const harness = aHarness({
      outcomes,
      ...(senderOf === "factory"
        ? {
            createSender: () =>
              createMailSender(SENDER_ENVIRONMENT, DEPLOYMENT_SHOP_ADDRESSING),
          }
        : {}),
    });
    const answer = await harness.submit(bodyOf());
    return {
      status: answer.status,
      body: (await answer.json()) as unknown,
      stored: harness.store
        .heldSubmissions()
        .map(({ notifiedAt }) => notifiedAt),
      calls: harness.calls,
    };
  }

  it("stores the submission without a notice and answers as the provider's own spent quota is answered, marking nothing notified", async () => {
    const throughTheProvider = await submitThrough([SPENT_QUOTA], "scripted");
    await spendTheDaysMail();

    const throughTheCeiling = await submitThrough([], "factory");

    expect(throughTheCeiling.status).toBe(throughTheProvider.status);
    expect(throughTheCeiling.body).toEqual(throughTheProvider.body);
    expect(throughTheCeiling.stored).toEqual([undefined]);
    expect(throughTheProvider.stored).toEqual([undefined]);
    expect(lastFake().sent).toEqual([]);
  });

  it("sends and marks notified below the ceiling, as it always did", async () => {
    const answered = await submitThrough([], "factory");

    expect(answered.status).toBe(200);
    expect(answered.stored).toHaveLength(1);
    expect(answered.stored[0]).toBeInstanceOf(Date);
    expect(lastFake().sent).toHaveLength(1);
  });
});

function lastFake(): { readonly sent: readonly unknown[] } {
  const fake = fakes.shop.at(-1);
  if (fake === undefined) throw new Error("no fake was built");
  return fake;
}
