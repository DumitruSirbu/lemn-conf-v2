// M22 W3b-E, adversarial pass over the two payment pages. What `payment-pages.test.ts` does not cover: generated and
// near-miss orders, another organization's order, that no refusal writes a line, the exact login redirect, what the gate
// leaves unread, the title's half of the gate, and the amount sweep over every standing and the drawn markup.
import type { IntentStatus } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CreditsPage, {
  generateMetadata as creditsMetadata,
} from "@/app/[locale]/account/credits/page";
import TestPaymentPage, {
  generateMetadata as testPaymentMetadata,
} from "@/app/[locale]/account/test-payment/page";

import {
  L5_ROUTING_TABLE,
  type PaymentOffer,
} from "@/lib/server/payments/payment-configuration";

import ro from "../../src/messages/ro.json";
import ru from "../../src/messages/ru.json";
import {
  ACME,
  ACME_HOST,
  CONSUMER,
  directoryWithFallback,
  directoryWithoutFallback,
  SUSPENDED_HOST,
} from "../lib/server/organization/directory-for-tests";
import type { HeldPayment } from "../lib/server/payments/payment-callback-world";
import {
  currentAccountWorld,
  DRIVER_FAILURE_MARKER,
} from "../support/account-world";
import {
  signedInClient,
  signedInStaff,
  signedInUnconfirmedClient,
} from "../support/consumer-mint-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";
import {
  holdIntent,
  startCompletionWorld,
  stopCompletionWorld,
  type CompletionWorld,
} from "./api/payments/qa-m22-w3b-d-completion-world";

const asked = vi.hoisted(() => ({
  cookie: undefined as string | undefined,
  cookieReads: 0,
  configurationReads: 0,
  /** An offer to compose the payments from in place of the shipped one. */
  offer: undefined as PaymentOffer | undefined,
  /** Every set a once-per-process line was claimed in, emptied before each case so that each sees its own first line. */
  claimedLines: new Set<Set<string>>(),
}));

vi.mock(
  "@/lib/server/organization/log-organization",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/lib/server/organization/log-organization")
      >();
    return {
      ...actual,
      claimFirstLine: (written: Set<string>, scope: number, key: string) => {
        asked.claimedLines.add(written);
        return actual.claimFirstLine(written, scope, key);
      },
    };
  },
);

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
vi.mock(
  "@/lib/server/payments/payment-gateway-instance",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/lib/server/payments/payment-gateway-instance")
      >();
    return {
      ...actual,
      getPaymentConfiguration: () => {
        asked.configurationReads += 1;
        return asked.offer === undefined
          ? actual.getPaymentConfiguration()
          : actual.composePaymentConfiguration(process.env, asked.offer);
      },
    };
  },
);
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () => {
    asked.cookieReads += 1;
    const [name, value] = asked.cookie?.split("=") ?? [];
    return Promise.resolve({
      get: (wanted: string) => (wanted === name ? { value } : undefined),
    });
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: () =>
    Promise.resolve(createTranslator({ locale: "ro", messages: ro })),
}));

const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";
/** A figure, a currency and a pack that appear nowhere else in the application. */
const PLANTED = {
  money: { amountMinor: 987_654_321, currency: "XTS" },
  packId: "qa-pack-zeta",
  credits: 37,
} as const;

type Order = string | string[] | undefined;
interface Query {
  order?: string | string[];
}

let world: CompletionWorld;
let held: HeldPayment;

beforeEach(async () => {
  world = await startCompletionWorld();
  held = await holdIntent(world, { intent: PLANTED });
  asked.cookie = world.client.cookie;
  asked.cookieReads = 0;
  asked.configurationReads = 0;
  asked.offer = undefined;
  for (const written of asked.claimedLines) written.clear();
});

afterEach(() => {
  stopCompletionWorld();
});

interface Opened {
  readonly element?: ReactElement<Record<string, unknown>>;
  readonly name?: string;
  readonly digest?: string;
  readonly errorName?: string;
}

async function opened(draw: () => Promise<unknown>): Promise<Opened> {
  try {
    const element = (await draw()) as ReactElement<Record<string, unknown>>;
    return { element, name: (element.type as { name: string }).name };
  } catch (thrown) {
    const { digest, name } = thrown as Error & { digest?: string };
    return digest === undefined ? { errorName: name } : { digest };
  }
}

/** An address whose query is watched: `reads` counts how often a page waits for it. */
function addressOf(order: Order) {
  const address = { reads: 0 };
  const searchParams = {
    then(resolve: (value: Query) => unknown) {
      address.reads += 1;
      return Promise.resolve(order === undefined ? {} : { order }).then(
        resolve,
      );
    },
  } as unknown as Promise<Query>;
  const props = { params: Promise.resolve({ locale: "ro" }), searchParams };
  return { address, props };
}

const PAGES = [
  {
    page: "the return page",
    draw: CreditsPage,
    title: creditsMetadata,
  },
  {
    page: "the mock's page",
    draw: TestPaymentPage,
    title: testPaymentMetadata,
  },
] as const;

const titleProps = () => ({ params: Promise.resolve({ locale: "ro" }) });

describe.each(PAGES)("$page: an order that is not the caller's", ({ draw }) => {
  const open = (order: Order) => opened(() => draw(addressOf(order).props));

  function expectOnlyTheConsumersReads(): void {
    for (const call of world.storeCalls) {
      expect(call).toBe(`${String(CONSUMER.id)}.findIntent`);
    }
    expect(world.lines).toEqual([]);
  }

  it.each([
    ["empty", () => ""],
    ["led by a space", () => ` ${held.orderRef}`],
    ["followed by a newline", () => `${held.orderRef}\n`],
    ["one character short", () => held.orderRef.slice(0, -1)],
    ["one character long", () => `${held.orderRef}x`],
    ["the payment id", () => held.providerPaymentId],
    ["a NUL byte", () => "\u0000"],
    ["the reference and a NUL byte", () => `${held.orderRef}\u0000`],
    ["a lone surrogate", () => "\uD800"],
    ["a prototype name", () => "__proto__"],
    ["ten thousand characters", () => "x".repeat(10_000)],
    ["an empty list", () => []],
    ["the reference and an empty value", () => [held.orderRef, ""]],
  ])("is a 404 with no line: %s", async (_name, order) => {
    expect(await open(order())).toEqual({ digest: NOT_FOUND });
    expectOnlyTheConsumersReads();
  });

  it("is a 404 with no line for any text that is not the reference", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string({ unit: "binary", maxLength: 40 }),
          fc
            .nat(held.orderRef.length - 1)
            .map(
              (at) =>
                `${held.orderRef.slice(0, at)}~${held.orderRef.slice(at + 1)}`,
            ),
        ),
        async (order) => {
          fc.pre(order !== held.orderRef);
          expect(await open(order)).toEqual({ digest: NOT_FOUND });
        },
      ),
    );
    expectOnlyTheConsumersReads();
  });

  it("is a 404 for another account's order and for the caller's own held under another organization", async () => {
    const stranger = await signedInClient("stranger@example.test");
    const ofStranger = await holdIntent(world, {
      intent: { accountId: stranger.account.id },
    });
    const elsewhere = await holdIntent(world, { organization: ACME.id });

    expect(await open(ofStranger.orderRef)).toEqual({ digest: NOT_FOUND });
    expect(await open(elsewhere.orderRef)).toEqual({ digest: NOT_FOUND });
    expectOnlyTheConsumersReads();
  });
});

describe.each(PAGES)("$page: who may not see an order", ({ draw }) => {
  const open = (order: Order) => opened(() => draw(addressOf(order).props));

  it.each([
    ["an unconfirmed client", signedInUnconfirmedClient],
    ["an administrator", () => signedInStaff("administrator")],
  ])("draws forbidden for %s and asks no store", async (_name, signIn) => {
    asked.cookie = (await signIn()).cookie;

    for (const order of [held.orderRef, "nobody-drew-this-ref1", undefined]) {
      expect((await open(order)).name).toBe("ForbiddenScreen");
    }
    expect(world.storeCalls).toEqual([]);
  });

  it.each([
    ["no cookie", undefined, "/ro/account/login"],
    [
      "a cookie of no session",
      "__Host-lemnaria_session=nothing-at-all",
      "/ro/account/login?reason=session-expired",
    ],
  ])(
    "redirects %s alike for every order, and the address holds none",
    async (_name, cookie, target) => {
      const name = world.client.cookie.split("=")[0];
      asked.cookie = cookie?.replace("__Host-lemnaria_session", name ?? "");
      const orders: Order[] = [held.orderRef, "nobody-drew-this-ref1"];

      const answers = await Promise.all(
        [...orders, undefined].map((order) => open(order)),
      );

      const redirect = { digest: `NEXT_REDIRECT;replace;${target};307;` };
      expect(answers).toEqual([redirect, redirect, redirect]);
      expect(world.storeCalls).toEqual([]);
    },
  );

  it("draws unavailable, and asks no payment store, when the session cannot be read", async () => {
    currentAccountWorld().failOn("sessions.findLive");

    const page = await open(held.orderRef);

    expect(page.name).toBe("PaymentsUnavailableScreen");
    expect(world.storeCalls).toEqual([]);
    expect(world.printed()).not.toContain(held.orderRef);
    expect(world.printed()).not.toContain(DRIVER_FAILURE_MARKER);
  });
});

interface GateCase {
  readonly name: string;
  readonly arrange: () => void;
  readonly answer: Opened;
  readonly lines: number;
}

const manufacturer = () => {
  useOrganizationDirectory(directoryWithFallback());
  serveRequestsFrom(ACME_HOST);
};

const GATE_CASES: readonly GateCase[] = [
  {
    name: "payments are off",
    arrange: () => void vi.stubEnv("PAYMENT_PROVIDER", undefined),
    answer: { digest: NOT_FOUND },
    lines: 0,
  },
  {
    name: "the selector names no provider",
    arrange: () => void vi.stubEnv("PAYMENT_PROVIDER", "Mock"),
    answer: { digest: NOT_FOUND },
    lines: 1,
  },
  {
    name: "a manufacturer selects the mock",
    arrange: manufacturer,
    answer: { digest: NOT_FOUND },
    lines: 0,
  },
  {
    name: "a manufacturer's mock would be refused",
    arrange: () => {
      manufacturer();
      vi.stubEnv("VERCEL_ENV", "production");
    },
    answer: { digest: NOT_FOUND },
    lines: 0,
  },
  {
    name: "the host is mapped to nothing",
    arrange: () => {
      useOrganizationDirectory(directoryWithoutFallback());
      serveRequestsFrom("nobody-mapped-this.example");
    },
    answer: { digest: NOT_FOUND },
    lines: 0,
  },
  {
    name: "the organization is suspended",
    arrange: () => {
      useOrganizationDirectory(directoryWithFallback());
      serveRequestsFrom(SUSPENDED_HOST);
    },
    answer: { errorName: "OrganizationSuspendedError" },
    lines: 0,
  },
];

describe.each(PAGES)(
  "$page: what the gate leaves unread",
  ({ draw, title }) => {
    it.each(GATE_CASES)(
      "reads no cookie, query or store while $name",
      async ({ arrange, answer, lines }) => {
        arrange();
        const { address, props } = addressOf(held.orderRef);

        expect(await opened(() => title(titleProps()))).toMatchObject(answer);
        expect(await opened(() => draw(props))).toEqual(answer);

        expect(address.reads).toBe(0);
        expect(asked.cookieReads).toBe(0);
        expect(world.storeCalls).toEqual([]);
        expect(world.lines).toHaveLength(lines);
      },
    );

    it.each([
      ["a manufacturer is asked", manufacturer],
      [
        "the organization is suspended",
        () => {
          useOrganizationDirectory(directoryWithFallback());
          serveRequestsFrom(SUSPENDED_HOST);
        },
      ],
    ])("never reads the configuration when %s", async (_name, arrange) => {
      arrange();

      await opened(() => title(titleProps()));
      await opened(() => draw(addressOf(held.orderRef).props));

      expect(asked.configurationReads).toBe(0);
    });

    it.each([
      [
        "the mock is refused",
        () => void vi.stubEnv("VERCEL_ENV", "production"),
      ],
      [
        "the secret is missing",
        () => {
          vi.stubEnv("MOCK_PAYMENT_SIGNING_SECRET", undefined);
          Reflect.deleteProperty(
            globalThis,
            Symbol.for("lemnaria.paymentProcessState"),
          );
        },
      ],
      [
        "the secret is malformed",
        () => {
          vi.stubEnv("MOCK_PAYMENT_SIGNING_SECRET", "qa-not-a-usable-secret");
          Reflect.deleteProperty(
            globalThis,
            Symbol.for("lemnaria.paymentProcessState"),
          );
        },
      ],
      [
        "the offer is invalid",
        () => {
          asked.offer = {
            table: L5_ROUTING_TABLE,
            packs: [
              {
                id: "qa-no-such-pack",
                credits: 0,
                money: { amountMinor: 1, currency: "XTS" },
              },
            ],
          };
        },
      ],
      [
        "the host source is not one",
        () => void vi.stubEnv("TRUSTED_HOST_SOURCE", "qa-no-such-source"),
      ],
    ])(
      "draws unavailable with one line and no value of a variable while %s",
      async (_name, arrange) => {
        arrange();
        const { address, props } = addressOf(held.orderRef);

        await title(titleProps());
        const page = await opened(() => draw(props));

        expect(page.name).toBe("PaymentsUnavailableScreen");
        expect(address.reads).toBe(0);
        expect(asked.cookieReads).toBe(0);
        expect(world.storeCalls).toEqual([]);
        expect(world.lines).toHaveLength(1);
        expect(world.printed()).not.toContain(world.signingSecret);
        expect(world.printed()).not.toMatch(/qa-not-a-usable|qa-no-such|XTS/);
      },
    );
  },
);

const STATUSES: readonly IntentStatus[] = [
  "pending",
  "unknown",
  "succeeded",
  "declined",
  "refunded",
];

function holdStatus(status: IntentStatus): void {
  const find = world.store.findIntent.bind(world.store);
  vi.spyOn(world.store, "findIntent").mockImplementation(async (orderRef) => {
    const intent = await find(orderRef);
    return intent && { ...intent, status };
  });
}

function markupOf(element: ReactElement, locale: "ro" | "ru"): string {
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: (locale === "ro" ? ro : ru) as typeof ro,
      timeZone: "UTC",
      children: element,
    }),
  );
}

describe.each(PAGES)("$page: what it gives away of an order", ({ draw }) => {
  it.each(STATUSES)(
    "holds no amount, currency, pack, payment id or account when the order is %s",
    async (status) => {
      holdStatus(status);

      const page = await opened(() => draw(addressOf(held.orderRef).props));

      const { element } = page;
      if (element === undefined) throw new Error("the page was not drawn");
      const drawn = [
        JSON.stringify(element.props),
        markupOf(element, "ro"),
        markupOf(element, "ru"),
        world.printed(),
      ].join("\n");
      for (const secret of [
        /987[\s.,\u00a0\u202f]?654/,
        /9[\s.,\u00a0\u202f]?876[\s.,\u00a0\u202f]?543/,
        /XTS/,
        /amountMinor|currency/i,
        new RegExp(PLANTED.packId),
        new RegExp(held.providerPaymentId),
        new RegExp(held.accountId),
      ]) {
        expect(drawn).not.toMatch(secret);
      }
      expect(markupOf(element, "ro")).not.toContain(held.orderRef);
    },
  );
});
