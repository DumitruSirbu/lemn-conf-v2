import { NextRequest } from "next/server";
import { vi } from "vitest";

import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

import { CONSUMER } from "../lib/server/organization/directory-for-tests";
import {
  currentAccountWorld,
  freshAccountWorld,
  seedSession,
  seedUnverifiedAccount,
  seedVerifiedAccount,
  type SeededAccount,
} from "./account-world";
import {
  serveRequestsAsConsumerOrganization,
  type ConsumerStores,
} from "./request-world";

/**
 * What the consumer organization's mint tests share: the route's collaborators recorded in the order they are asked,
 * a frozen UTC clock, and the callers. A test file mocks `session-store-instance`, `repository`, `new-kitchen-defaults`,
 * `visitor` and `write-token` through the factories below, then calls `startConsumerMintWorld()` in `beforeEach`.
 */

export const NOON_UTC_MS = Date.parse("2026-12-26T12:00:00.000Z");
export const SECONDS_TO_MIDNIGHT_FROM_NOON = 12 * 60 * 60;
export const FIGURE_VARIABLE = "CONSUMER_FREE_NEW_KITCHENS_PER_DAY";

export const consumerMintTrace = {
  /** What the route asked, in order: `allowance.spend`, `writeToken`, `visitor`, `defaults`, `repository.mint`. */
  events: [] as string[],
  minted: [] as { accountId?: string }[],
  /** Set, it makes the insert fail after it is asked. */
  mintFailure: undefined as Error | undefined,
  reset(): void {
    this.events.length = 0;
    this.minted.length = 0;
    this.mintFailure = undefined;
  },
};

export function repositoryModule() {
  return {
    getRepository: () => ({
      mint: (request: { accountId?: string }) => {
        consumerMintTrace.events.push("repository.mint");
        if (consumerMintTrace.mintFailure !== undefined) {
          return Promise.reject(consumerMintTrace.mintFailure);
        }
        consumerMintTrace.minted.push(request);
        return Promise.resolve({ id: "design-0", revision: "1" });
      },
    }),
  };
}

export function newKitchenDefaultsModule() {
  return {
    readNewKitchenDefaults: () => {
      consumerMintTrace.events.push("defaults");
      return Promise.resolve({});
    },
  };
}

export async function visitorModule(
  importOriginal: () => Promise<typeof import("@/lib/server/visitor")>,
) {
  const original = await importOriginal();
  return {
    ...original,
    resolveVisitorForMint: (request: NextRequest) => {
      consumerMintTrace.events.push("visitor");
      return original.resolveVisitorForMint(request);
    },
  };
}

export async function writeTokenModule(
  importOriginal: () => Promise<typeof import("@/lib/server/write-token")>,
) {
  const original = await importOriginal();
  return {
    ...original,
    mintWriteToken: () => {
      consumerMintTrace.events.push("writeToken");
      return original.mintWriteToken();
    },
  };
}

export interface ConsumerMintWorld extends ConsumerStores {
  /** How many times the per-network bucket was asked. */
  readonly bucketAsks: () => number;
  /** Makes the per-network bucket answer with a count past every figure. */
  readonly refuseTheBucket: () => void;
  /** Makes the per-network bucket answer with a count of 1, however many requests a property sends. */
  readonly letTheBucketAdmit: () => void;
}

/** Fresh worlds, the clock at noon UTC, the figure pinned at 1 so no ambient variable moves a count, and the requests
 *  served as the consumer organization. The caller undoes the stub with `vi.unstubAllEnvs()`. */
export function startConsumerMintWorld(): ConsumerMintWorld {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON_UTC_MS);
  vi.stubEnv(FIGURE_VARIABLE, "1");
  freshAccountWorld();
  consumerMintTrace.reset();
  const stores = serveRequestsAsConsumerOrganization();
  const spendOne = stores.dailyAllowanceStore.spendOne.bind(
    stores.dailyAllowanceStore,
  );
  vi.spyOn(stores.dailyAllowanceStore, "spendOne").mockImplementation(
    (request) => {
      consumerMintTrace.events.push("allowance.spend");
      return spendOne(request);
    },
  );
  const bucket = vi.spyOn(getRateLimitStore(CONSUMER.id), "recordHits");
  return {
    ...stores,
    bucketAsks: () => bucket.mock.calls.length,
    refuseTheBucket: () => {
      bucket.mockImplementation((buckets) =>
        Promise.resolve(buckets.map(() => Number.MAX_SAFE_INTEGER)),
      );
    },
    letTheBucketAdmit: () => {
      bucket.mockImplementation((buckets) =>
        Promise.resolve(buckets.map(() => 1)),
      );
    },
  };
}

export function mintRequest(
  cookie: string | undefined,
  extra: {
    headers?: Record<string, string>;
    query?: string;
    body?: string;
  } = {},
): NextRequest {
  return new NextRequest(
    `https://consumer.example/api/designs${extra.query ?? ""}`,
    {
      method: "POST",
      headers: {
        "sec-fetch-site": "same-origin",
        ...(cookie === undefined ? {} : { cookie }),
        ...extra.headers,
      },
      ...(extra.body === undefined ? {} : { body: extra.body }),
    },
  );
}

export async function signedInClient(
  email = "client@example.test",
): Promise<{ account: SeededAccount; cookie: string }> {
  const account = await seedVerifiedAccount({ email, role: "client" });
  return { account, cookie: (await seedSession(account)).cookie };
}

export async function signedInUnconfirmedClient(): Promise<{
  account: SeededAccount;
  cookie: string;
}> {
  const account = await seedUnverifiedAccount("unconfirmed@example.test");
  return { account, cookie: (await seedSession(account)).cookie };
}

export async function signedInStaff(
  role: "operator" | "administrator",
): Promise<{ account: SeededAccount; cookie: string }> {
  const account = await seedVerifiedAccount({
    email: `${role}@example.test`,
    role,
  });
  return { account, cookie: (await seedSession(account)).cookie };
}

/** Each full session read of the route, as the account world recorded it. */
export function sessionReads(): number {
  return currentAccountWorld().calls.filter(
    (call) => call === "sessions.findLive",
  ).length;
}
