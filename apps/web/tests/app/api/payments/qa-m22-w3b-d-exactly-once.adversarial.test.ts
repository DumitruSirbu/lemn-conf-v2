// M22 §13.4 W3b-9, §13.9 and §13.2 D24 and D28, adversarially: one grant whatever else moves the order while a
// completion is in flight, and nothing signed but what the intent holds. The fake store is atomic, so this proves the
// application's part alone and nothing about two transactions of the database.
import { fc, test as propertyTest } from "@fast-check/vitest";
import {
  createMockPaymentProvider,
  type PaymentStatus,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONSUMER } from "../../../lib/server/organization/directory-for-tests";
import {
  newBillingWorld,
  signedEvent,
  type HeldPayment,
} from "../../../lib/server/payments/payment-callback-world";
import { wireOf } from "../../../support/account-world";
import {
  completionRequest,
  handOutStoresOf,
  holdIntent,
  ledgerOf,
  paymentLines,
  startCompletionWorld,
  statusOf,
  stopCompletionWorld,
  type CompletionWorld,
} from "./qa-m22-w3b-d-completion-world";

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("./qa-m22-w3b-d-completion-world").then((world) =>
    world.sessionStoreInstanceModule(),
  ),
);
vi.mock("@/lib/server/payments/payment-intent-store-instance", () =>
  import("./qa-m22-w3b-d-completion-world").then((world) => ({
    getPaymentIntentStore: world.doubles.getPaymentIntentStore,
  })),
);

const route = await import("@/app/api/payments/mock/completion/route");
const callbackRoute = await import(
  "@/app/api/payments/callback/[provider]/route"
);
const { getPaymentConfiguration } = await import(
  "@/lib/server/payments/payment-gateway-instance"
);
const { createMockSigner } = await import("@/lib/server/payments/mock-signer");

type Result = "succeeded" | "declined";

let world: CompletionWorld;

beforeEach(async () => {
  world = await startCompletionWorld();
});

afterEach(stopCompletionWorld);

function complete(order: string, result: Result = "succeeded") {
  return route.POST(completionRequest(world, { order, result }));
}

function callback(held: HeldPayment, status: PaymentStatus = "succeeded") {
  const { body, headers } = signedEvent(world.signingSecret, held, status);
  const request = completionRequest(world, body, {
    cookie: null,
    headers: { ...headers },
  });
  return callbackRoute.POST(request, {
    params: Promise.resolve({ provider: "mock" }),
  });
}

function mock() {
  const configuration = getPaymentConfiguration();
  if (configuration.kind !== "on") throw new Error("payments are off");
  return configuration.mock;
}

/** Lets `act` run after the completion has read the order as pending and before it settles. */
function actBetweenReadAndSettlement(act: () => Promise<unknown>): void {
  const read = world.store.findIntent.bind(world.store);
  vi.spyOn(world.store, "findIntent").mockImplementationOnce(
    async (orderRef) => {
      const intent = await read(orderRef);
      expect(intent?.status).toBe("pending");
      await act();
      return intent;
    },
  );
}

const ALERT = "payment-event-alert transition-refused";
const WARNING = "payment-event-warning transition-refused";

interface Meanwhile {
  readonly name: string;
  readonly act: (held: HeldPayment) => Promise<unknown>;
  readonly asked: Result;
  readonly status: string;
  readonly kinds: readonly string[];
  readonly lines: readonly string[];
}

const paid = (held: HeldPayment) => callback(held);
const declined = (held: HeldPayment) => callback(held, "declined");
const refunded = (held: HeldPayment) => callback(held, "refunded");
const paidThenRefunded = async (held: HeldPayment) => {
  await callback(held);
  await callback(held, "refunded");
};
const lost = ({ orderRef }: HeldPayment) =>
  world.store.transition({ orderRef, to: "unknown" });

const MEANWHILE: readonly Meanwhile[] = [
  {
    name: "paid by the callback",
    act: paid,
    asked: "succeeded",
    status: "succeeded",
    kinds: ["grant"],
    lines: [],
  },
  {
    name: "paid by the callback",
    act: paid,
    asked: "declined",
    status: "succeeded",
    kinds: ["grant"],
    lines: [WARNING],
  },
  {
    name: "paid and refunded",
    act: paidThenRefunded,
    asked: "succeeded",
    status: "refunded",
    kinds: ["grant", "reversal"],
    lines: [`${WARNING} refunded`],
  },
  {
    name: "refunded before any success",
    act: refunded,
    asked: "succeeded",
    status: "refunded",
    kinds: [],
    lines: [`${WARNING} refunded`],
  },
  {
    name: "declined by the callback",
    act: declined,
    asked: "succeeded",
    status: "declined",
    kinds: [],
    lines: [`${ALERT} declined`],
  },
  {
    name: "nobody saw the end of",
    act: lost,
    asked: "succeeded",
    status: "unknown",
    kinds: [],
    lines: [`${ALERT} unknown`],
  },
  {
    name: "nobody saw the end of",
    act: lost,
    asked: "declined",
    status: "unknown",
    kinds: [],
    lines: [WARNING],
  },
];

describe("an order that moves between the completion's read and its settlement", () => {
  it.each(MEANWHILE)(
    "is judged by what it then holds: $name, then $asked",
    async ({ act, asked, status, kinds, lines }) => {
      const held = await holdIntent(world);
      actBetweenReadAndSettlement(() => act(held));

      const response = await complete(held.orderRef, asked);

      expect(response.status).toBe(200);
      expect(await statusOf(world, held.orderRef)).toBe(status);
      expect(ledgerOf(world).kinds).toEqual(kinds);
      expect(paymentLines(world)).toEqual(lines);
    },
  );
});

describe("one payment asked of both doors, many times", () => {
  function holdReadsUntil(count: number): void {
    const read = world.store.findIntent.bind(world.store);
    let waiting = 0;
    let release: () => void = () => undefined;
    const allRead = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(world.store, "findIntent").mockImplementation(async (orderRef) => {
      const intent = await read(orderRef);
      waiting += 1;
      if (waiting === count) release();
      await allRead;
      return intent;
    });
  }

  async function expectOneGrant(responses: readonly Response[], order: string) {
    expect(responses.map(({ status }) => status)).toEqual(
      responses.map(() => 200),
    );
    expect(ledgerOf(world)).toEqual({ kinds: ["grant"], balance: 10 });
    expect(await statusOf(world, order)).toBe("succeeded");
    expect(paymentLines(world)).toEqual([]);
  }

  it("grants once for ten completions that all read it pending", async () => {
    const { orderRef } = await holdIntent(world);
    holdReadsUntil(10);

    const responses = await Promise.all(
      Array.from({ length: 10 }, () => complete(orderRef)),
    );

    await expectOneGrant(responses, orderRef);
  });

  it.each<[string, (held: HeldPayment) => Promise<Response[]>]>([
    [
      "the completion, then the callback",
      async (held) => [await complete(held.orderRef), await callback(held)],
    ],
    [
      "the callback, then the completion",
      async (held) => [await callback(held), await complete(held.orderRef)],
    ],
    [
      "both together, twice each",
      (held) =>
        Promise.all([
          complete(held.orderRef),
          callback(held),
          complete(held.orderRef),
          callback(held),
        ]),
    ],
  ])("grants once for %s", async (_name, deliver) => {
    const held = await holdIntent(world);

    const responses = await deliver(held);

    await expectOneGrant(responses, held.orderRef);
  });

  type Door = "complete" | "decline" | "paid" | "declined" | "refunded";

  function through(door: Door, held: HeldPayment): Promise<Response> {
    if (door === "complete") return complete(held.orderRef);
    if (door === "decline") return complete(held.orderRef, "declined");
    return callback(held, door === "paid" ? "succeeded" : door);
  }

  const doors = fc.array(
    fc.constantFrom<Door>(
      "complete",
      "decline",
      "paid",
      "declined",
      "refunded",
    ),
    { minLength: 2, maxLength: 6 },
  );

  propertyTest.prop([doors, fc.scheduler()], { numRuns: 200 })(
    "keeps the ledger to what the order ended as, however the reads interleave",
    async (asked, scheduler) => {
      const billing = newBillingWorld();
      handOutStoresOf(billing, []);
      const run = { ...world, billing, store: billing.storeOf(CONSUMER.id) };
      const held = await holdIntent(run);
      const read = run.store.findIntent.bind(run.store);
      vi.spyOn(run.store, "findIntent").mockImplementation((orderRef) =>
        scheduler.schedule(read(orderRef)),
      );

      const answers = Promise.all(asked.map((door) => through(door, held)));
      await scheduler.waitFor(answers);

      const status = await read(held.orderRef).then((found) => found?.status);
      const { kinds, balance } = ledgerOf(run);
      expect((await answers).map((answer) => answer.status)).toEqual(
        asked.map(() => 200),
      );
      expect(kinds.filter((kind) => kind === "grant").length).toBeLessThan(2);
      expect(balance).toBe(status === "succeeded" ? 10 : 0);
    },
  );
});

describe("what is signed", () => {
  const paymentId = fc.stringMatching(/^[A-Za-z0-9:_-]{1,150}$/);
  const storedIntent = fc.record({
    providerPaymentId: paymentId,
    amountMinor: fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
    currency: fc.stringMatching(/^[A-Z]{3}$/),
    credits: fc.integer({ min: 1, max: 1_000_000 }),
    packId: fc.stringMatching(/^[a-z0-9-]{1,40}$/),
    result: fc.constantFrom<Result>("succeeded", "declined"),
  });

  propertyTest.prop([storedIntent], { numRuns: 100 })(
    "is the stored payment, reference and money, and the grant is the stored credits",
    async ({ providerPaymentId, result, credits, packId, ...money }) => {
      const billing = newBillingWorld();
      handOutStoresOf(billing, []);
      const run = { ...world, billing, store: billing.storeOf(CONSUMER.id) };
      const held = await holdIntent(run, {
        intent: { money, credits, packId },
        providerPaymentId,
      });
      const signed = vi.spyOn(mock(), "signCompletion");
      signed.mockClear();

      const response = await complete(held.orderRef, result);

      const raw = signed.mock.results[0]?.value as Parameters<
        ReturnType<typeof createMockPaymentProvider>["verifier"]["verify"]
      >[0];
      const verified = createMockPaymentProvider({
        sign: createMockSigner(world.signingSecret),
        nextPaymentId: () => "unused",
      }).verifier.verify(raw);
      expect(response.status).toBe(200);
      expect(verified).toMatchObject({
        providerPaymentId,
        orderRef: held.orderRef,
        status: result,
        money,
      });
      expect(ledgerOf(run).balance).toBe(result === "succeeded" ? credits : 0);
    },
  );

  const DISTINCT = {
    money: { amountMinor: 918_273_645, currency: "XQZ" },
    credits: 73,
  };

  it.each<[string, () => void]>([
    ["is granted", () => undefined],
    [
      "cannot be settled",
      () => {
        vi.spyOn(world.store, "settleProviderEvent").mockRejectedValue(
          new Error("918273645 XQZ"),
        );
      },
    ],
    [
      "is refused",
      () => {
        vi.spyOn(world.store, "settleProviderEvent").mockResolvedValue({
          kind: "money-mismatch",
        });
      },
    ],
    [
      "cannot be signed",
      () => {
        vi.spyOn(mock(), "signCompletion").mockImplementation(() => {
          throw new Error("918273645 XQZ");
        });
      },
    ],
  ])(
    "shows no amount, currency or payment id in the answer or a line when the order %s",
    async (_name, arrange) => {
      const held = await holdIntent(world, { intent: DISTINCT });
      arrange();

      const wire = await wireOf(await complete(held.orderRef));

      const shown = wire + world.printed();
      for (const value of [
        "918273645",
        "XQZ",
        held.providerPaymentId,
        held.accountId,
      ]) {
        expect(shown).not.toContain(value);
      }
    },
  );

  it("answers 503 and settles nothing when the signer fails", async () => {
    const held = await holdIntent(world);
    const settle = vi.spyOn(world.store, "settleProviderEvent");
    vi.spyOn(mock(), "signCompletion").mockImplementation(() => {
      throw new Error("SIGNER-CANARY");
    });

    const response = await complete(held.orderRef);

    expect(response.status).toBe(503);
    expect(settle).not.toHaveBeenCalled();
    expect(await statusOf(world, held.orderRef)).toBe("pending");
    expect(world.printed()).not.toContain("SIGNER-CANARY");
  });
});
