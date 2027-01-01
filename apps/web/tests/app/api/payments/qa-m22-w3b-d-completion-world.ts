// What the two W3b-D adversarial files share: the consumer organization's world over one fake database, the
// completion's requests and everything that can be observed of one. Each file mocks the instance modules itself, with
// the factories below, before it imports the routes.
import { inspect } from "node:util";

import { balanceOf } from "@lemnaria/configurator-domain";
import {
  FakeOrganizationDirectory,
  type FakePaymentIntentStore,
  type OrganizationDirectory,
  type OrganizationId,
  type PaymentIntentRequest,
} from "@lemnaria/persistence";
import { vi } from "vitest";

import {
  CONSUMER,
  CONSUMER_HOST,
  LEMNARIA,
} from "../../../lib/server/organization/directory-for-tests";
import {
  forgetThePaymentProcess,
  newBillingWorld,
  newIntent,
  selectTheMock,
  type BillingWorld,
  type HeldPayment,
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

/** The one consumer organization, suspended: the schema admits no second consumer to stand beside it. */
export function suspendedConsumerDirectory(): OrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [LEMNARIA, { ...CONSUMER, status: "suspended" }],
    domains: [{ host: CONSUMER_HOST, organizationId: CONSUMER.id }],
  });
}

export const doubles = {
  getPaymentIntentStore: vi.fn(),
  /** The organization of every session store a route asked for. */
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

const STORE_METHODS = [
  "createPendingIntent",
  "attachProviderPaymentId",
  "findIntent",
  "transition",
  "settleProviderEvent",
] as const;

const CONSOLE_METHODS = [
  "debug",
  "error",
  "info",
  "log",
  "trace",
  "warn",
] as const;

export interface CompletionWorld {
  readonly billing: BillingWorld;
  readonly store: FakePaymentIntentStore;
  /** Every store method called, in order, as `organization.method`. */
  readonly storeCalls: string[];
  readonly client: Awaited<ReturnType<typeof signedInClient>>;
  readonly signingSecret: string;
  readonly lines: unknown[][];
  readonly printed: () => string;
}

export async function startCompletionWorld(): Promise<CompletionWorld> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON_UTC_MS);
  freshAccountWorld();
  serveRequestsAsConsumerOrganization();
  forgetThePaymentProcess();
  doubles.sessionOrganizations.length = 0;
  const billing = newBillingWorld();
  const storeCalls: string[] = [];
  handOutStoresOf(billing, storeCalls);
  const signingSecret = selectTheMock();
  const client = await signedInClient();
  currentAccountWorld().calls.length = 0;
  const lines = captureEveryLine();
  return {
    billing,
    store: billing.storeOf(CONSUMER.id),
    storeCalls,
    client,
    signingSecret,
    lines,
    printed: () =>
      inspect(lines, {
        depth: Infinity,
        breakLength: Infinity,
        maxArrayLength: Infinity,
        maxStringLength: Infinity,
      }),
  };
}

/** The getter answers the organization it is asked for, and every call through it is written down. */
export function handOutStoresOf(
  billing: BillingWorld,
  storeCalls: string[],
): void {
  doubles.getPaymentIntentStore
    .mockReset()
    .mockImplementation((organization: OrganizationId) => {
      const store = billing.storeOf(organization);
      return new Proxy(store, {
        get(target, property) {
          const member: unknown = Reflect.get(target, property, target);
          if (!STORE_METHODS.some((name) => name === property)) return member;
          return (...args: unknown[]): unknown => {
            storeCalls.push(`${String(organization)}.${String(property)}`);
            return (member as (...rest: unknown[]) => unknown).apply(
              target,
              args,
            );
          };
        },
      });
    });
}

function captureEveryLine(): unknown[][] {
  const lines: unknown[][] = [];
  for (const method of CONSOLE_METHODS) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(args);
    });
  }
  return lines;
}

export function stopCompletionWorld(): void {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
}

export interface Held {
  readonly organization?: OrganizationId;
  readonly intent?: Partial<PaymentIntentRequest>;
  readonly providerPaymentId?: string;
}

/** A pending intent with a payment id, the client's own unless the changes say otherwise. */
export async function holdIntent(
  world: CompletionWorld,
  { organization = CONSUMER.id, intent, providerPaymentId }: Held = {},
): Promise<HeldPayment> {
  const held = {
    ...newIntent(),
    accountId: world.client.account.id,
    ...intent,
  };
  const paymentId = providerPaymentId ?? `mock_${held.orderRef}`;
  const store = world.billing.storeOf(organization);
  await store.createPendingIntent(held);
  await store.attachProviderPaymentId({
    orderRef: held.orderRef,
    providerPaymentId: paymentId,
  });
  return { ...held, providerPaymentId: paymentId };
}

export function ledgerOf(
  world: CompletionWorld,
  accountId = world.client.account.id,
  organizationId = CONSUMER.id,
) {
  const entries = world.billing.tables.entriesOf({ organizationId, accountId });
  return {
    kinds: entries.map(({ kind }) => kind),
    balance: balanceOf(entries),
  };
}

export async function statusOf(
  world: CompletionWorld,
  orderRef: string,
  organization = CONSUMER.id,
) {
  return (await world.billing.storeOf(organization).findIntent(orderRef))
    ?.status;
}

export interface Asking {
  /** `null` for none; the client's own unless another is given. */
  readonly cookie?: string | null;
  readonly headers?: Record<string, string>;
  readonly secFetchSite?: string | null;
  readonly contentType?: string | null;
  readonly search?: string;
}

/** A body that is a string is sent as it is. */
export function completionRequest(
  world: CompletionWorld,
  body: unknown,
  { cookie = world.client.cookie, ...asking }: Asking = {},
) {
  return accountRequest("/api/payments/mock/completion", {
    method: "POST",
    json: body,
    ...(cookie === null ? {} : { cookie }),
    ...asking,
  });
}

/** The `[payments]` lines written so far, as `console level, event, outcome, the intent's status`. */
export function paymentLines(world: CompletionWorld): string[] {
  return world.lines
    .filter(([label]) => label === "[payments]")
    .map(([, line]) => {
      const { event, outcome, intentStatus } = line as Record<string, string>;
      return [event, outcome, intentStatus].filter(Boolean).join(" ");
    });
}
