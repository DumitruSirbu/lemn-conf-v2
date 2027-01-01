// What the two W3b-C adversarial files share: the checkout's world over the fake stores, its requests and a reader of
// every line. Each file mocks the instance modules itself, with the factories below, before it imports the route.
import { inspect } from "node:util";

import type { FakePaymentIntentStore } from "@lemnaria/persistence";
import { vi, type MockInstance } from "vitest";

import { CONSUMER } from "../../../lib/server/organization/directory-for-tests";
import {
  forgetThePaymentProcess,
  newBillingWorld,
  selectTheMock,
} from "../../../lib/server/payments/payment-callback-world";
import {
  accountRequest,
  currentAccountWorld,
  freshAccountWorld,
  sessionStoreModule,
} from "../../../support/account-world";
import {
  NOON_UTC_MS,
  signedInClient,
} from "../../../support/consumer-mint-world";
import { serveRequestsAsConsumerOrganization } from "../../../support/request-world";

export const PLAIN_BODY = { packId: "placeholder-10", locale: "ro" };
export const CHECKOUTS_AN_HOUR = 10;

const CONSOLE_METHODS = [
  "debug",
  "error",
  "info",
  "log",
  "trace",
  "warn",
] as const;

export const doubles = {
  getPaymentIntentStore: vi.fn(),
  /** The organization of every session store the route asked for. */
  sessionOrganizations: [] as unknown[],
};

export function sessionStoreInstanceModule() {
  return {
    getSessionStore: (organization: unknown) => {
      doubles.sessionOrganizations.push(organization);
      return sessionStoreModule().getSessionStore();
    },
  };
}

export interface CheckoutWorld {
  readonly store: FakePaymentIntentStore;
  readonly create: MockInstance<FakePaymentIntentStore["createPendingIntent"]>;
  readonly attach: MockInstance<
    FakePaymentIntentStore["attachProviderPaymentId"]
  >;
  /** The store's own writes, past the spies. */
  readonly createInStore: FakePaymentIntentStore["createPendingIntent"];
  readonly attachInStore: FakePaymentIntentStore["attachProviderPaymentId"];
  readonly client: Awaited<ReturnType<typeof signedInClient>>;
  readonly signingSecret: string;
  /** Every argument of every console line, in full: an `Error` and its cause included. */
  readonly printed: () => string;
  readonly lines: () => unknown[][];
}

export async function startCheckoutWorld(): Promise<CheckoutWorld> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON_UTC_MS);
  freshAccountWorld();
  serveRequestsAsConsumerOrganization();
  forgetThePaymentProcess();
  doubles.sessionOrganizations.length = 0;
  const store = newBillingWorld().storeOf(CONSUMER.id);
  doubles.getPaymentIntentStore.mockReset().mockReturnValue(store);
  const createInStore = store.createPendingIntent.bind(store);
  const attachInStore = store.attachProviderPaymentId.bind(store);
  const create = vi.spyOn(store, "createPendingIntent");
  const attach = vi.spyOn(store, "attachProviderPaymentId");
  const signingSecret = selectTheMock();
  const client = await signedInClient();
  currentAccountWorld().calls.length = 0;
  const seen: unknown[][] = [];
  for (const method of CONSOLE_METHODS) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      seen.push(args);
    });
  }
  return {
    store,
    create,
    attach,
    createInStore,
    attachInStore,
    client,
    signingSecret,
    printed: () =>
      inspect(seen, {
        depth: Infinity,
        breakLength: Infinity,
        maxArrayLength: Infinity,
        maxStringLength: Infinity,
      }),
    lines: () => seen,
  };
}

export function stopCheckoutWorld(): void {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
}

export interface Asking {
  readonly cookie?: string;
  readonly headers?: Record<string, string>;
  /** `null` leaves the header out. */
  readonly secFetchSite?: string | null;
  readonly contentType?: string | null;
  readonly search?: string;
}

/** A body that is a string is sent as it is. */
export function checkoutRequest(body: unknown, asking: Asking = {}) {
  return accountRequest("/api/payments/checkout", {
    method: "POST",
    json: body,
    ...asking,
  });
}

/** The one line a checkout that ended in `outcome` writes. */
export function checkoutLine(
  outcome: string,
  extra: Record<string, string> = {},
): unknown[] {
  return [
    "[account]",
    {
      organizationId: CONSUMER.id,
      event: "payment-checkout",
      outcome,
      ...extra,
    },
  ];
}
