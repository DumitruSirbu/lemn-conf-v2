import type { OrganizationId } from "@lemnaria/persistence";
import type { NextRequest } from "next/server";
import { vi } from "vitest";

import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

import { CONSUMER } from "../lib/server/organization/directory-for-tests";
import {
  accountRequest,
  currentAccountWorld,
  seedKitchen,
  type SeededAccount,
} from "./account-world";
import {
  consumerMintTrace,
  repositoryModule as mintRepositoryModule,
  startConsumerMintWorld,
  type ConsumerMintWorld,
} from "./consumer-mint-world";

/**
 * What the consumer organization's copy tests share, on top of the mint's world: the order in which the route asked
 * its collaborators, and a source-existence read that answers as `loadEditable` does for the account arm.
 */

export const consumerCopyTrace = {
  /** What the copy route asked, in order: `bucket`, `existence`, `allowance.spend`, `kitchens.duplicate`. */
  order: [] as string[],
  /** Runs when the existence read is asked, after it has answered: a test makes the source vanish here. */
  afterExistence: undefined as (() => void) | undefined,
  /** Set, it makes the existence read fail. */
  existenceFailure: undefined as Error | undefined,
  /** Set to the 1-based number of a bucket ask, it makes that ask answer with a count past every figure. */
  refusedBucketAsk: undefined as number | undefined,
  /** Set, every bucket ask answers with a count of 1, however many requests a property sends. */
  admitEveryBucket: false,
  bucketAsks: 0,
  reset(): void {
    this.order.length = 0;
    this.afterExistence = undefined;
    this.existenceFailure = undefined;
    this.refusedBucketAsk = undefined;
    this.admitEveryBucket = false;
    this.bucketAsks = 0;
  },
};

/** The repository both routes reach: the mint's insert, and the existence read under the editing account. */
export function repositoryWithExistenceModule() {
  return {
    ...mintRepositoryModule(),
    getEditableDesignRepository: () => ({
      loadEditable: ({
        id,
        credential,
      }: {
        id: string;
        credential: { kind: string; accountId?: string };
      }) => {
        consumerCopyTrace.order.push("existence");
        if (consumerCopyTrace.existenceFailure !== undefined) {
          return Promise.reject(consumerCopyTrace.existenceFailure);
        }
        const held = currentAccountWorld().kitchens.held(id);
        const isReadable =
          held !== undefined &&
          credential.kind === "account" &&
          held.accountId === credential.accountId &&
          held.hiddenAt === undefined &&
          held.deletedAt === undefined;
        const answer = isReadable
          ? {
              kind: "found" as const,
              design: held.design,
              revision: "1",
              isSent: held.sentAt !== undefined,
            }
          : { kind: "none" as const };
        consumerCopyTrace.afterExistence?.();
        return Promise.resolve(answer);
      },
    }),
  };
}

/** The mint's world, with the copy route's asks written into `consumerCopyTrace.order`. */
export function startConsumerCopyWorld(): ConsumerMintWorld {
  const world = startConsumerMintWorld();
  consumerCopyTrace.reset();
  traceTheBucket(CONSUMER.id);
  vi.spyOn(world.dailyAllowanceStore, "spendOne").mockRestore();
  const spendOne = world.dailyAllowanceStore.spendOne.bind(
    world.dailyAllowanceStore,
  );
  vi.spyOn(world.dailyAllowanceStore, "spendOne").mockImplementation(
    (request) => {
      consumerCopyTrace.order.push("allowance.spend");
      consumerMintTrace.events.push("allowance.spend");
      return spendOne(request);
    },
  );
  const duplicate = currentAccountWorld().kitchens.duplicate.bind(
    currentAccountWorld().kitchens,
  );
  vi.spyOn(currentAccountWorld().kitchens, "duplicate").mockImplementation(
    (request) => {
      consumerCopyTrace.order.push("kitchens.duplicate");
      return duplicate(request);
    },
  );
  return world;
}

function traceTheBucket(organization: OrganizationId): void {
  const store = getRateLimitStore(organization);
  vi.mocked(store).recordHits.mockRestore();
  const recordHits = store.recordHits.bind(store);
  vi.spyOn(store, "recordHits").mockImplementation((buckets) => {
    consumerCopyTrace.order.push("bucket");
    consumerCopyTrace.bucketAsks += 1;
    if (consumerCopyTrace.bucketAsks === consumerCopyTrace.refusedBucketAsk) {
      return Promise.resolve(buckets.map(() => Number.MAX_SAFE_INTEGER));
    }
    if (consumerCopyTrace.admitEveryBucket) {
      return Promise.resolve(buckets.map(() => 1));
    }
    return recordHits(buckets);
  });
}

export function copyRequest(
  id: string,
  cookie: string | undefined,
  extra: {
    headers?: Record<string, string>;
    search?: string;
    json?: unknown;
  } = {},
): NextRequest {
  return accountRequest(`/api/account/kitchens/${id}/duplicate`, {
    method: "POST",
    json: extra.json ?? { name: "Copy of it" },
    ...(cookie === undefined ? {} : { cookie }),
    ...(extra.headers === undefined ? {} : { headers: extra.headers }),
    ...(extra.search === undefined ? {} : { search: extra.search }),
  });
}

export function paramsOf(id: string) {
  return { params: Promise.resolve({ id }) };
}

/** A kitchen of the account, ready to copy. */
export function ownKitchen(
  account: SeededAccount,
  state: { sentAt?: Date; hiddenAt?: Date; deletedAt?: Date } = {},
): string {
  return seedKitchen({ accountId: account.id, ...state });
}
