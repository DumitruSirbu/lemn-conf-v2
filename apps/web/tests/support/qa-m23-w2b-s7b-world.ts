import { OrganizationSettingsStoreError } from "@lemnaria/persistence";
import type {
  OrganizationId,
  OrganizationSettings,
} from "@lemnaria/persistence";
import { vi } from "vitest";

import { readDigester } from "@/lib/server/digest/digest-secret";
import { ALL_LIMIT_POLICIES } from "@/lib/server/rate-limit/limit-policy";
import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";

import { settingsWithOwnAddress } from "./organization-own-settings";
import { probeSettingsStore } from "./organization-settings-world";
import {
  limiterLedger,
  organizationAwareAccountStoreModule,
  organizationAwareSessionStoreModule,
} from "./account-world";

/**
 * What a QA test of the account routes records, in one place the `vi.mock` factories of the test file reach by dynamic
 * import (a factory cannot name a binding of the file itself): the asks of the stores and of the settings store, the
 * sender's being built and used, and what it was given. The mocks themselves stay in the test file, where they are hoisted.
 */
export const probe = {
  events: [] as string[],
  sent: [] as CustomerMailMessage[],
  identities: [] as unknown[],
  senderMode: "available" as "available" | "unavailable" | "throws",
  sendMode: "accepts" as "accepts" | "rejects" | "hangs" | "unreadable",
  loaderMode: "real" as "real" | "rejects" | "throws" | "unreadable" | "hangs",
  reset(): void {
    this.events.length = 0;
    this.sent.length = 0;
    this.identities.length = 0;
    this.senderMode = "available";
    this.sendMode = "accepts";
    this.loaderMode = "real";
  },
};

/** Every method of a store recorded under `<label>.<method>`, bound to the store, so its own inner calls are not counted. */
function recording<Store extends object>(label: string, store: Store): Store {
  return new Proxy(store, {
    get(target, property) {
      const member: unknown = Reflect.get(target, property, target);
      if (typeof member !== "function" || typeof property !== "string") {
        return member;
      }
      return (...args: unknown[]): unknown => {
        probe.events.push(`${label}.${property}`);
        return (member as (...rest: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

export function recordingAccountStoreModule() {
  const inner = organizationAwareAccountStoreModule();
  return {
    getAccountStore: (organization: OrganizationId) =>
      recording("accounts", inner.getAccountStore(organization)),
  };
}

export function recordingSessionStoreModule() {
  const inner = organizationAwareSessionStoreModule();
  return {
    getSessionStore: (organization: OrganizationId) =>
      recording("sessions", inner.getSessionStore(organization)),
  };
}

/** The sender factory as the account paths reach it: built (an event), recording what it is asked to send. */
export function probedSenderFactory() {
  return {
    createCustomerMailSender: (_environment: unknown, identity: unknown) => {
      probe.events.push("sender-built");
      probe.identities.push(identity);
      if (probe.senderMode === "throws") throw new Error("factory failure");
      if (probe.senderMode === "unavailable") {
        return { kind: "unavailable" as const, variables: [] };
      }
      return {
        kind: "sender" as const,
        sender: {
          audience: "customer" as const,
          send: (message: CustomerMailMessage) => {
            probe.events.push("mail-sent");
            probe.sent.push(message);
            switch (probe.sendMode) {
              case "accepts":
                return Promise.resolve({ ok: true as const });
              case "rejects":
                return Promise.reject(new Error("send failure"));
              case "hangs":
                return new Promise<never>(() => undefined);
              case "unreadable":
                return Promise.resolve(unreadableValue());
            }
          },
        },
      };
    },
  };
}

/** A value whose every read throws, as a hostile answer or a revoked proxy would. */
export function unreadableValue(): never {
  return new Proxy(
    {},
    {
      get() {
        throw new Error("unreadable");
      },
      getPrototypeOf() {
        throw new Error("unreadable");
      },
      has() {
        throw new Error("unreadable");
      },
      ownKeys() {
        throw new Error("unreadable");
      },
    },
  ) as never;
}

/** A settings store of `organization` that answers `row` after `afterMs` of the clock, and records each read. */
export function settingsAnsweringAfter(
  organization: OrganizationId,
  afterMs: number,
  row: OrganizationSettings = settingsWithOwnAddress(),
): void {
  probeSettingsStore(organization, () => {
    probe.events.push("settings-read");
    if (afterMs === 0) return Promise.resolve(row);
    return new Promise<OrganizationSettings>((resolve) => {
      setTimeout(() => {
        resolve(row);
      }, afterMs);
    });
  });
}

/** A settings store of `organization` that fails as `how` says, and records each read. */
export function settingsFailing(
  organization: OrganizationId,
  how: "rejects" | "throws" | "hangs" | "no-row" | "hostile-value",
): void {
  probeSettingsStore(organization, () => {
    probe.events.push("settings-read");
    switch (how) {
      case "rejects":
        return Promise.reject(new OrganizationSettingsStoreError("unreadable"));
      case "no-row":
        return Promise.reject(new OrganizationSettingsStoreError("no-row"));
      case "hangs":
        return new Promise<OrganizationSettings>(() => undefined);
      case "hostile-value":
        return Promise.resolve(unreadableValue() as OrganizationSettings);
      case "throws":
        throw new Error("sync failure");
    }
  });
}

/**
 * The fake milliseconds from now until `pending` settles, found by letting the microtasks run, then moving the clock to
 * the one instant the identity's own wait can end at (just short of the 5,000 ms deadline, then the deadline). `undefined`
 * if it has not settled by then.
 */
export async function fakeMillisecondsToSettle(
  pending: Promise<unknown>,
): Promise<number | undefined> {
  let settledAt: number | undefined;
  const startedAt = Date.now();
  void pending.then(
    () => {
      settledAt = Date.now() - startedAt;
    },
    () => {
      settledAt = Date.now() - startedAt;
    },
  );
  for (const step of [0, 4_999, 1, 1_000, 30_000]) {
    await letRealWorkRun(() => settledAt !== undefined);
    if (settledAt !== undefined) return settledAt;
    await vi.advanceTimersByTimeAsync(step);
  }
  await letRealWorkRun(() => settledAt !== undefined);
  return settledAt;
}

/**
 * The request body is read from a stream, which the fake clock does not move: the real loop is given turns, for at most
 * `REAL_PATIENCE_MS` of real time, before the clock is moved. A request that waits on the fake clock is not done by then.
 */
const REAL_PATIENCE_MS = 120;

async function letRealWorkRun(isDone: () => boolean): Promise<void> {
  const startedAt = performance.now();
  while (!isDone() && performance.now() - startedAt < REAL_PATIENCE_MS) {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
}

/** The policy a bucket key was made for, found by trying each policy and each subject the ledger knows, under `organization`. */
function policyOfKey(organization: OrganizationId, key: string): string {
  const digester = readDigester(process.env);
  if (digester.status !== "usable") return `unknown:${key.slice(0, 8)}`;
  for (const policy of ALL_LIMIT_POLICIES) {
    for (const { kind, subject } of limiterLedger.subjects) {
      const made = digester.digest({
        purpose: "rate-limit-bucket",
        fields: {
          organizationId: String(organization),
          policyName: policy.name,
          subjectKind: kind,
          subject,
        },
      });
      if (made === key) return policy.name;
    }
  }
  return `unknown:${key.slice(0, 8)}`;
}

/**
 * The ledger's watch of the limiter, for an organization other than Lemnaria: `freshAccountWorld` watches Lemnaria's
 * store alone. Each bucket asked for is recorded under its policy's name, and a policy the ledger marks as refusing is
 * answered with a count past every figure; the rest is counted for real.
 */
export function watchLimiterOf(organization: OrganizationId): void {
  const store = getRateLimitStore(organization);
  const real = store.recordHits.bind(store);
  vi.spyOn(store, "recordHits").mockImplementation((buckets) => {
    const names = buckets.map(({ key }) => policyOfKey(organization, key));
    probe.events.push(`limiter(${names.join("+")})`);
    limiterLedger.counted.push(...names);
    if (names.some((name) => limiterLedger.refusing.has(name))) {
      return Promise.resolve(buckets.map(() => 1_000_000));
    }
    return real(buckets);
  });
}

/** The words' loader as the mail path reaches it, answering as `probe.loaderMode` says and recording each ask. */
export function probedMessagesModule<
  Module extends { loadMailMessages: (...args: never[]) => Promise<unknown> },
>(original: Module): Module {
  return {
    ...original,
    loadMailMessages: (...args: never[]) => {
      probe.events.push("words-loaded");
      switch (probe.loaderMode) {
        case "real":
          return original.loadMailMessages(...args);
        case "rejects":
          return Promise.reject(new Error("loader failure"));
        case "throws":
          throw new Error("loader failure");
        case "unreadable":
          return Promise.resolve(unreadableValue());
        case "hangs":
          return new Promise<never>(() => undefined);
      }
    },
  };
}
