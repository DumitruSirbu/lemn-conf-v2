// M22 §13.2 D27 and D28, W3b-8 to W3b-10 and W3b-13: the payment pages driven whole, over the real gate, the real
// session read of the account world and the fake intent store.
import type { IntentStatus } from "@lemnaria/configurator-domain";
import type { FakePaymentIntentStore } from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CreditsPage, {
  generateMetadata as creditsMetadata,
} from "@/app/[locale]/account/credits/page";
import TestPaymentPage, {
  generateMetadata as testPaymentMetadata,
} from "@/app/[locale]/account/test-payment/page";

import ro from "../../src/messages/ro.json";
import {
  ACME_HOST,
  CONSUMER,
  CONSUMER_HOST,
  directoryWithConsumer,
  directoryWithFallback,
} from "../lib/server/organization/directory-for-tests";
import {
  newIntent,
  type HeldPayment,
} from "../lib/server/payments/payment-callback-world";
import { signedInClient, signedInStaff } from "../support/consumer-mint-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";
import {
  startCompletionWorld,
  stopCompletionWorld,
  type CompletionWorld,
} from "./api/payments/qa-m22-w3b-d-completion-world";

const request = vi.hoisted(() => ({
  cookie: undefined as string | undefined,
  cookieReads: 0,
}));

vi.mock("@/lib/server/payments/payment-intent-store-instance", () =>
  import("./api/payments/qa-m22-w3b-d-completion-world").then((world) => ({
    getPaymentIntentStore: world.doubles.getPaymentIntentStore,
  })),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("./api/payments/qa-m22-w3b-d-completion-world").then((world) =>
    world.sessionStoreInstanceModule(),
  ),
);
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () => {
    request.cookieReads += 1;
    const [name, value] = request.cookie?.split("=") ?? [];
    return Promise.resolve({
      get: (asked: string) => (asked === name ? { value } : undefined),
    });
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: () =>
    Promise.resolve(createTranslator({ locale: "ro", messages: ro })),
}));

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
/** A figure and a currency that appear nowhere else, so that finding either in a page is the intent's own. */
const PLANTED_MONEY = { amountMinor: 987_654_321, currency: "XTS" };

const READ_FAILURE_LINE = [
  "[account]",
  {
    organizationId: CONSUMER.id,
    event: "payment-order-read",
    outcome: "unavailable",
  },
];

type Order = string | string[] | undefined;

let world: CompletionWorld;
let held: HeldPayment;

beforeEach(async () => {
  world = await startCompletionWorld();
  held = await holdOwn();
  request.cookie = world.client.cookie;
  request.cookieReads = 0;
});

afterEach(() => {
  stopCompletionWorld();
});

async function holdOwn(
  store: FakePaymentIntentStore = world.store,
): Promise<HeldPayment> {
  const intent = {
    ...newIntent(),
    accountId: world.client.account.id,
    credits: 30,
    money: PLANTED_MONEY,
  };
  await store.createPendingIntent(intent);
  const providerPaymentId = `mock_${intent.orderRef}`;
  await store.attachProviderPaymentId({
    orderRef: intent.orderRef,
    providerPaymentId,
  });
  return { ...intent, providerPaymentId };
}

interface Opened {
  readonly element?: ReactElement<Record<string, unknown>>;
  readonly name?: string;
  readonly digest?: string;
}

async function opened(draw: () => Promise<unknown>): Promise<Opened> {
  try {
    const element = (await draw()) as ReactElement<Record<string, unknown>>;
    return { element, name: (element.type as { name: string }).name };
  } catch (thrown) {
    return { digest: (thrown as { digest?: string }).digest ?? String(thrown) };
  }
}

const propsOfPage = (order: Order, locale = "ro") => ({
  params: Promise.resolve({ locale }),
  searchParams: Promise.resolve(order === undefined ? {} : { order }),
});

const openCredits = (order: Order, locale?: string) =>
  opened(() => CreditsPage(propsOfPage(order, locale)));

const openTestPayment = (order: Order, locale?: string) =>
  opened(() => TestPaymentPage(propsOfPage(order, locale)));

const PAGES = [
  ["the return page", openCredits],
  ["the mock's page", openTestPayment],
] as const;

function holdStatus(status: IntentStatus): void {
  const find = world.store.findIntent.bind(world.store);
  vi.spyOn(world.store, "findIntent").mockImplementation(async (orderRef) => {
    const intent = await find(orderRef);
    return intent && { ...intent, status };
  });
}

function writesOfTheStore(): string[] {
  return world.storeCalls.filter((call) => !call.endsWith(".findIntent"));
}

describe("the return page says where the stored order stands", () => {
  it.each<[IntentStatus, object]>([
    ["pending", { kind: "confirming" }],
    ["unknown", { kind: "confirming" }],
    ["succeeded", { kind: "added", credits: 30 }],
    ["declined", { kind: "not-completed" }],
    ["refunded", { kind: "refunded" }],
  ])("for %s", async (status, standing) => {
    holdStatus(status);

    const page = await openCredits(held.orderRef);

    expect(page.name).toBe("OrderStandingScreen");
    expect(page.element?.props).toEqual({ locale: "ro", standing });
  });

  it("hands its screen no amount, currency, payment id or account", async () => {
    holdStatus("succeeded");

    const page = await openCredits(held.orderRef);
    const data = JSON.stringify(page.element?.props);

    expect(data).toContain("30");
    for (const secret of [
      String(PLANTED_MONEY.amountMinor),
      PLANTED_MONEY.currency,
      "amountMinor",
      held.providerPaymentId,
      held.accountId,
    ]) {
      expect(data).not.toContain(secret);
    }
  });
});

describe("the mock's page", () => {
  it("hands its screen the stored reference and nothing else of the intent", async () => {
    const page = await openTestPayment(held.orderRef);

    expect(page.name).toBe("TestPaymentScreen");
    expect(page.element?.props).toEqual({
      locale: "ro",
      orderRef: held.orderRef,
    });
  });

  it("is a 404 for the caller's own order with another provider or with no payment id, which the return page shows", async () => {
    const ofAnother = { ...newIntent(), provider: "other" };
    const unattached = newIntent();
    for (const intent of [ofAnother, unattached]) {
      await world.store.createPendingIntent({
        ...intent,
        accountId: world.client.account.id,
      });
    }
    await world.store.attachProviderPaymentId({
      orderRef: ofAnother.orderRef,
      providerPaymentId: "other_payment",
    });

    for (const { orderRef } of [ofAnother, unattached]) {
      expect(await openTestPayment(orderRef)).toEqual({
        digest: NOT_FOUND_DIGEST,
      });
      expect((await openCredits(orderRef)).name).toBe("OrderStandingScreen");
    }
  });
});

describe.each(PAGES)("%s: whose order it is", (_name, open) => {
  it("answers every order that is not the caller's alike, and only ever reads", async () => {
    const other = await signedInClient("other@example.test");
    const orders: Order[] = [
      undefined,
      "nobody-drew-this-ref1",
      "x",
      [held.orderRef, held.orderRef],
      [held.orderRef],
    ];

    const answers = await Promise.all(orders.map((order) => open(order)));
    request.cookie = other.cookie;
    answers.push(await open(held.orderRef));

    expect(answers).toEqual(answers.map(() => ({ digest: NOT_FOUND_DIGEST })));
    expect(writesOfTheStore()).toEqual([]);
  });

  it("is the forbidden screen for staff, with no store asked", async () => {
    request.cookie = (await signedInStaff("operator")).cookie;

    const page = await open(held.orderRef);

    expect(page.name).toBe("ForbiddenScreen");
    expect(world.storeCalls).toEqual([]);
  });

  it("sends a person who is not signed in to the login page", async () => {
    request.cookie = undefined;

    const page = await open(held.orderRef);

    expect(page.digest).toContain("/ro/account/login");
    expect(world.storeCalls).toEqual([]);
  });

  it("draws the unavailable screen for a store that throws, with a line for each that holds no order or message", async () => {
    vi.spyOn(world.store, "findIntent").mockRejectedValue(
      new Error(`driver failure over ${held.orderRef}`),
    );

    const page = await open(held.orderRef);

    expect(page.name).toBe("PaymentsUnavailableScreen");
    expect(page.element?.props).toEqual({ locale: "ro" });
    await open(held.orderRef);
    expect(world.lines).toEqual([READ_FAILURE_LINE, READ_FAILURE_LINE]);
  });

  it("changes nothing however often it is loaded, and asks the gateway nothing", async () => {
    const { getPaymentConfiguration } = await import(
      "@/lib/server/payments/payment-gateway-instance"
    );
    const configuration = getPaymentConfiguration();
    if (configuration.kind !== "on") throw new Error("the mock is not on");
    const { gateway } = configuration.mock;
    const asked = [
      vi.spyOn(gateway, "startCheckout"),
      vi.spyOn(gateway, "fetchPayment"),
      vi.spyOn(gateway, "refund"),
      vi.spyOn(configuration.mock, "signCompletion"),
    ];

    for (let load = 0; load < 50; load += 1) {
      expect((await open(held.orderRef)).element).toBeDefined();
    }

    expect(writesOfTheStore()).toEqual([]);
    for (const method of asked) expect(method).not.toHaveBeenCalled();
    await expect(world.store.findIntent(held.orderRef)).resolves.toMatchObject({
      status: "pending",
    });
  });
});

const OFF_OR_ABSENT: readonly [string, () => void][] = [
  ["payments are off", () => void vi.stubEnv("PAYMENT_PROVIDER", undefined)],
  [
    "the organization is a manufacturer",
    () => {
      useOrganizationDirectory(directoryWithFallback());
      serveRequestsFrom(ACME_HOST);
    },
  ],
];

describe.each(PAGES)("%s: an address that is off", (_name, open) => {
  describe.each(OFF_OR_ABSENT)("because %s", (_why, arrange) => {
    it.each([
      ["a client", () => world.client.cookie],
      ["an anonymous caller", () => undefined],
    ])(
      "is a 404 for %s, with no session and no store read",
      async (_who, cookie) => {
        arrange();
        request.cookie = cookie();

        const page = await open(held.orderRef);

        expect(page).toEqual({ digest: NOT_FOUND_DIGEST });
        expect(request.cookieReads).toBe(0);
        expect(world.storeCalls).toEqual([]);
      },
    );
  });

  it("is the unavailable screen while the mock is refused, with no session or store read", async () => {
    vi.stubEnv("VERCEL_ENV", "production");

    const page = await open(held.orderRef);

    expect(page.name).toBe("PaymentsUnavailableScreen");
    expect(request.cookieReads).toBe(0);
    expect(world.storeCalls).toEqual([]);
  });
});

describe("the payment pages' titles", () => {
  const titles = [
    ["the return page", creditsMetadata, ro.accountCredits.metaTitle],
    ["the mock's page", testPaymentMetadata, ro.accountTestPayment.metaTitle],
  ] as const;

  it.each(titles)("%s names itself", async (_name, metadata, title) => {
    const drawn = await metadata({
      params: Promise.resolve({ locale: "ro" }),
    });

    expect(drawn.title).toBe(title.replace("{brand}", ro.brand));
  });

  it.each(titles)(
    "%s gives no title while payments are off",
    async (_name, metadata) => {
      vi.stubEnv("PAYMENT_PROVIDER", undefined);
      useOrganizationDirectory(directoryWithConsumer());
      serveRequestsFrom(CONSUMER_HOST);

      await expect(
        metadata({ params: Promise.resolve({ locale: "ro" }) }),
      ).rejects.toMatchObject({ digest: NOT_FOUND_DIGEST });
    },
  );
});
