import {
  FakeOrganizationDirectory,
  type KitchenChangeStore,
  type OrganizationId,
} from "@lemnaria/persistence";
import { UNBOUNDED_NIGHT } from "../../../support/unbounded-night";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createFakeMailSender,
  type FakeMailSender,
} from "@/lib/server/mail/fake-mail-sender";
import {
  DIGEST_ORGANIZATION_BUDGET_MS,
  type StaffChangeDigestPorts,
} from "@/lib/server/staff/run-staff-change-digest";
import {
  runStaffChangeDigestForEveryManufacturer,
  type EveryManufacturerDigestOutcome,
} from "@/lib/server/staff/run-staff-change-digest-for-manufacturers";

import { freshAccountWorld } from "../../../support/account-world";
import { digestPortsOf } from "../../../support/staff-digest-ports";
import {
  freshSeenWorld,
  freshSeenWorldOfOrganization,
  plantSeenKitchenIn,
  seenWorldOf,
} from "../../../support/staff-seen-world";
import { ACME, BETA, LEMNARIA } from "../organization/directory-for-tests";

/**
 * One organization that never answers costs the night its budget and no more: the run moves on at the budget's
 * end, what the abandoned run still starts is held back by its own clock, and an answer that comes late is never
 * reported as a send.
 */
const NIGHT = new Date("2026-10-20T05:00:00.000Z");
const ORGANIZATIONS = [LEMNARIA, ACME, BETA];
const STUCK = ACME.id;
const NEVER = new Promise<never>(() => undefined);

let sender: FakeMailSender;
let storeOverrides: Map<OrganizationId, Partial<KitchenChangeStore>>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NIGHT);
  freshAccountWorld();
  freshSeenWorld();
  for (const { id } of ORGANIZATIONS.slice(1)) freshSeenWorldOfOrganization(id);
  for (const { id } of ORGANIZATIONS) {
    plantSeenKitchenIn(seenWorldOf(id), {
      revision: "6",
      customerName: `Customer of ${String(id)}`,
    });
  }
  sender = createFakeMailSender();
  storeOverrides = new Map();
});

afterEach(() => {
  vi.useRealTimers();
});

interface Deferred<Value> {
  readonly promise: Promise<Value>;
  readonly resolve: (value: Value) => void;
  readonly reject: (failure: Error) => void;
}

function deferred<Value>(): Deferred<Value> {
  let resolve: (value: Value) => void = () => undefined;
  let reject: (failure: Error) => void = () => undefined;
  const promise = new Promise<Value>((resolved, rejected) => {
    resolve = resolved;
    reject = rejected;
  });
  return { promise, resolve, reject };
}

function portsOf(organization: OrganizationId): StaffChangeDigestPorts {
  return digestPortsOf({
    organizationId: organization,
    openStore: () => ({
      ...seenWorldOf(organization).port,
      ...storeOverrides.get(organization),
    }),
    now: () => NIGHT,
    sender,
  });
}

function startTheNight(): Promise<EveryManufacturerDigestOutcome> {
  return runStaffChangeDigestForEveryManufacturer({
    ...UNBOUNDED_NIGHT,
    directory: new FakeOrganizationDirectory({
      organizations: ORGANIZATIONS,
      domains: [],
    }),
    portsOf,
  });
}

function mailsOf(organization: OrganizationId): number {
  return sender.sent.filter(({ key }) =>
    key.includes(`/${String(organization)}/`),
  ).length;
}

function statusesOf(outcome: EveryManufacturerDigestOutcome): string[] {
  return outcome.organizations.map(({ status }) => status);
}

describe("the night's budget for each organization", () => {
  it("moves on from an organization whose claim never answers at the end of its budget, and sends the others", async () => {
    storeOverrides.set(STUCK, { claimDigestDay: () => NEVER });

    const night = startTheNight();
    await vi.advanceTimersByTimeAsync(DIGEST_ORGANIZATION_BUDGET_MS);
    const outcome = await night;

    expect(statusesOf(outcome)).toEqual(["sent", "failed", "sent"]);
    expect(outcome.organizations[1]).toEqual({
      organizationId: STUCK,
      status: "failed",
      errorCode: "DIGEST_TIMED_OUT",
    });
    expect(outcome.status).toBe("failed");
    expect(mailsOf(STUCK)).toBe(0);
    expect(Date.now() - NIGHT.getTime()).toBe(DIGEST_ORGANIZATION_BUDGET_MS);
  });

  it("does not wait for the budget when every organization answers, and leaves no timer behind", async () => {
    const outcome = await startTheNight();

    expect(statusesOf(outcome)).toEqual(["sent", "sent", "sent"]);
    expect(Date.now()).toBe(NIGHT.getTime());
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sends nothing and records nothing for an organization whose claim answers after its budget has ended", async () => {
    const answerClaim = deferred<true>();
    const claimOfStuck = vi.fn(async (dayKey: string) => {
      await answerClaim.promise;
      return seenWorldOf(STUCK).port.claimDigestDay(dayKey);
    });
    const recordOfStuck = vi.fn();
    storeOverrides.set(STUCK, {
      claimDigestDay: claimOfStuck,
      recordDigested: recordOfStuck,
    });

    const night = startTheNight();
    await vi.advanceTimersByTimeAsync(DIGEST_ORGANIZATION_BUDGET_MS);
    const outcome = await night;
    answerClaim.resolve(true);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(outcome.organizations[1]).toMatchObject({
      status: "failed",
      errorCode: "DIGEST_TIMED_OUT",
    });
    expect(mailsOf(STUCK)).toBe(0);
    expect(recordOfStuck).not.toHaveBeenCalled();
    expect(seenWorldOf(STUCK).store.heldDigestEntries()).toEqual([]);
  });

  it("reports an organization whose record never answers after an accepted send as timed out, never as sent, and goes on", async () => {
    storeOverrides.set(STUCK, { recordDigested: () => NEVER });

    const night = startTheNight();
    await vi.advanceTimersByTimeAsync(DIGEST_ORGANIZATION_BUDGET_MS);
    const outcome = await night;

    expect(statusesOf(outcome)).toEqual(["sent", "failed", "sent"]);
    expect(outcome.organizations[1]).toMatchObject({
      errorCode: "DIGEST_TIMED_OUT",
    });
    expect(mailsOf(STUCK)).toBe(1);
    expect(mailsOf(BETA.id)).toBe(1);
  });

  it("is not made an unhandled rejection by a run that fails after its budget has ended", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    const failLate = deferred<never>();
    storeOverrides.set(STUCK, { claimDigestDay: () => failLate.promise });

    const night = startTheNight();
    await vi.advanceTimersByTimeAsync(DIGEST_ORGANIZATION_BUDGET_MS);
    await night;
    failLate.reject(new Error("the claim failed late"));
    await vi.advanceTimersByTimeAsync(1_000);
    process.off("unhandledRejection", unhandled);

    expect(unhandled).not.toHaveBeenCalled();
  });
});
