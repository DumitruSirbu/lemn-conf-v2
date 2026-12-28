import { createHash } from "node:crypto";

import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";
import { vi } from "vitest";

import {
  SESSION_COOKIE_NAME,
  mintSessionValue,
} from "@/lib/server/account/session-cookie";
import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

import {
  CONSUMER,
  LEMNARIA,
} from "../lib/server/organization/directory-for-tests";
import {
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
  type OrganizationSignedInAccount,
} from "./account-world";
import { FIGURE_VARIABLE, NOON_UTC_MS } from "./consumer-mint-world";
import {
  serveRequestsAsConsumerOrganization,
  type ConsumerStores,
} from "./request-world";

/**
 * The consumer organization's world for the M21 W4 adversarial files. The shared worlds (`consumer-mint-world`,
 * `consumer-copy-world`, `consumer-save-world`) hand every caller the one session store, the one repository and the one
 * kitchen table whichever organization it names, so a call site that names the wrong organization stays green there.
 * Here every store answers for the organization it is asked for and a test can read which one that was. The requests,
 * the routes' parameters and the save table are the shared ones; only what must be organization-aware is made here.
 */

export const CONSUMER_SESSION_COOKIE_NAME = SESSION_COOKIE_NAME;

type ConsoleLevel = "error" | "warn" | "info" | "log";

/** What the organization-aware repository mock was asked, and the world it reads kitchens from. */
export const awareTrace = {
  minted: [] as { organization: number; accountId?: string }[],
  existenceReads: [] as { organization: number; accountId: string }[],
  accounts: undefined as OrganizationAwareAccountWorld | undefined,
  reset(): void {
    this.minted.length = 0;
    this.existenceReads.length = 0;
  },
};

/** `vi.mock("@/lib/server/repository", …)` for the mint and the copy: it records the organization of every ask, and the
 *  source read answers only for a kitchen of that organization held by that account. */
export function organizationAwareRepositoryModule() {
  return {
    getRepository: (organization: OrganizationId) => ({
      mint: (request: { accountId?: string }) => {
        awareTrace.minted.push({
          organization,
          ...(request.accountId === undefined
            ? {}
            : { accountId: request.accountId }),
        });
        return Promise.resolve({
          id: `design-${String(awareTrace.minted.length)}`,
          revision: "1",
        });
      },
    }),
    getEditableDesignRepository: (organization: OrganizationId) => ({
      loadEditable: ({
        id,
        credential,
      }: {
        id: string;
        credential: { kind: string; accountId?: string };
      }) => {
        awareTrace.existenceReads.push({
          organization,
          accountId: credential.accountId ?? "",
        });
        const held = awareTrace.accounts
          ?.storesOf(organization)
          .kitchens.held(id);
        const isReadable =
          held !== undefined &&
          held.organizationId === organization &&
          credential.kind === "account" &&
          held.accountId === credential.accountId &&
          held.hiddenAt === undefined &&
          held.deletedAt === undefined;
        return Promise.resolve(
          isReadable
            ? {
                kind: "found" as const,
                design: held.design,
                revision: "1",
                isSent: false,
              }
            : { kind: "none" as const },
        );
      },
    }),
  };
}

export interface OrganizationAwareConsumerWorld {
  readonly stores: ConsumerStores;
  readonly accounts: OrganizationAwareAccountWorld;
  readonly consoleLines: Record<ConsoleLevel, ReturnType<typeof vi.spyOn>>;
}

/** Noon UTC on a frozen clock, the figure at 1, every per-network bucket admitting, the consumer organization served,
 *  and the consumer and Lemnaria partitions of the account tables. The caller restores mocks and the clock. */
export function startOrganizationAwareConsumerWorld(): OrganizationAwareConsumerWorld {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON_UTC_MS);
  vi.stubEnv(FIGURE_VARIABLE, "1");
  awareTrace.reset();
  const stores = serveRequestsAsConsumerOrganization();
  const accounts = freshOrganizationAwareAccountWorld([
    CONSUMER.id,
    LEMNARIA.id,
  ]);
  awareTrace.accounts = accounts;
  admitEveryBucketOf(CONSUMER.id);
  const consoleLines = {} as OrganizationAwareConsumerWorld["consoleLines"];
  for (const level of ["error", "warn", "info", "log"] as const) {
    consoleLines[level] = vi
      .spyOn(console, level)
      .mockImplementation(() => undefined);
  }
  return { stores, accounts, consoleLines };
}

/** Every per-network bucket of the organization answers a count of 1, however many requests a test sends. */
export function admitEveryBucketOf(organization: OrganizationId): void {
  vi.spyOn(getRateLimitStore(organization), "recordHits").mockImplementation(
    (buckets) => Promise.resolve(buckets.map(() => 1)),
  );
}

/** A confirmed client of the consumer organization with a live session. */
export function clientOf(email: string): Promise<OrganizationSignedInAccount> {
  return seedSignedInAccountOf(CONSUMER.id, email);
}

/** An operator or an administrator of the consumer organization with a live session. */
export async function staffOf(
  world: OrganizationAwareAccountWorld,
  role: "operator" | "administrator",
): Promise<OrganizationSignedInAccount> {
  const staff = await clientOf(`${role}@example.test`);
  world.storesOf(CONSUMER.id).accounts.setRoleOf(staff.accountId, role);
  return staff;
}

const UNCHECKED_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const ONE_DAY_MS = 86_400_000;

/** A client of the consumer organization whose address is not confirmed, with a live session. */
export async function unconfirmedClientOf(
  world: OrganizationAwareAccountWorld,
  email: string,
): Promise<{ accountId: string; cookie: string }> {
  const { accounts, sessions } = world.storesOf(CONSUMER.id);
  const created = await accounts.createUnverified({
    email,
    emailNormalForm: email.toLowerCase(),
    phone: undefined,
    locale: "ro",
    privacyNoticeVersion: "placeholder",
    passwordHash: UNCHECKED_PASSWORD_HASH,
  });
  if (created.kind !== "created") throw new Error("seed: address taken");
  const value = mintSessionValue();
  const session = await sessions.create({
    tokenHash: createHash("sha256").update(value, "utf8").digest("hex"),
    accountId: created.accountId,
    expectedPasswordHash: UNCHECKED_PASSWORD_HASH,
    absoluteExpiresAt: new Date(NOON_UTC_MS + ONE_DAY_MS),
  });
  if (session.kind !== "created") throw new Error("seed: session refused");
  return {
    accountId: created.accountId,
    cookie: `${SESSION_COOKIE_NAME}=${value}`,
  };
}

/** A kitchen of the account in the consumer organization's partition of the kitchen table. */
export function seedKitchenOf(
  world: OrganizationAwareAccountWorld,
  accountId: string,
  id: string,
  design: Design = KITCHEN_L_DESIGN,
): string {
  world.storesOf(CONSUMER.id).kitchens.seed({ id, accountId, design });
  return id;
}

/** Design ids of the right shape and nothing else about them. */
export const KITCHEN_ID_A = "aaaaaaaaaaaaaaaaaaaaa";
export const KITCHEN_ID_B = "bbbbbbbbbbbbbbbbbbbbb";

/** The UTC day of the frozen noon, and the one after it. */
export const TODAY = "2026-12-26";
export const TOMORROW = "2026-12-27";

/** What the account has spent on the UTC day, by the allowance store itself. */
export function usedOnDay(
  stores: ConsumerStores,
  accountId: string,
  day = TODAY,
): Promise<number> {
  return stores.dailyAllowanceStore.usedOn({ accountId, day });
}
