import { fc } from "@fast-check/vitest";
import { UNBOUNDED_NIGHT } from "../../../support/unbounded-night";
import {
  FakeOrganizationDirectory,
  type KitchenChangeStore,
  type OrganizationId,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MAIL_ACCEPTED,
  type MailMessage,
  type MailSender,
} from "@/lib/server/mail/mail-sender";
import {
  DIGEST_ORGANIZATION_BUDGET_MS,
  DIGEST_SEND_RESERVE_MS,
  runStaffChangeDigest,
  type StaffChangeDigestOutcome,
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
 * M23 W2b S4, attack 3: the 45,000 ms budget and the 15,000 ms send reserve at their edges, every step answering late
 * (alone and together), and a run that was abandoned and wakes while the next organization runs. The model is written
 * here from plan D12 and section 4.2: a run that has more than 30,000 ms spent before the send starts none, a run
 * still working at 45,000 ms is `DIGEST_TIMED_OUT`, and nothing an abandoned run does is ever another organization's.
 */
const NIGHT = new Date("2026-10-20T05:00:00.000Z");
const BUDGET = DIGEST_ORGANIZATION_BUDGET_MS;
const LAST_START_OF_SEND = BUDGET - DIGEST_SEND_RESERVE_MS;
const KITCHEN_MARKER = "Customer of";

interface Delays {
  readonly identity: number;
  readonly copy: number;
  readonly claim: number;
  readonly list: number;
  readonly send: number;
  readonly record: number;
}

const NO_DELAYS: Delays = {
  identity: 0,
  copy: 0,
  claim: 0,
  list: 0,
  send: 0,
  record: 0,
};

const delayArbitrary = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.constantFrom(
      0,
      5_000,
      10_000,
      15_000,
      29_999,
      30_000,
      30_001,
    ),
  },
  { weight: 2, arbitrary: fc.constantFrom(44_999, 45_001, 60_000, 100_000) },
  { weight: 2, arbitrary: fc.integer({ min: 0, max: 50_000 }) },
);

const delaysArbitrary: fc.Arbitrary<Delays> = fc.record({
  identity: delayArbitrary,
  copy: delayArbitrary,
  claim: delayArbitrary,
  list: delayArbitrary,
  send: delayArbitrary,
  record: delayArbitrary,
});

interface Modelled {
  readonly outcome: "sent" | "timed-out" | "either";
  readonly startsTheSend: boolean;
}

function modelOf(delays: Delays): Modelled {
  const beforeTheSend =
    delays.identity + delays.copy + delays.claim + delays.list;
  if (beforeTheSend > BUDGET)
    return { outcome: "timed-out", startsTheSend: false };
  if (beforeTheSend > LAST_START_OF_SEND) {
    return { outcome: "timed-out", startsTheSend: false };
  }
  const done = beforeTheSend + delays.send + delays.record;
  const startsTheSend = true;
  if (done === BUDGET) return { outcome: "either", startsTheSend };
  return { outcome: done > BUDGET ? "timed-out" : "sent", startsTheSend };
}

/** No delay sets no timer: a fake timer of 0 ms set while the clock ticks fires 1 ms later, which the model does not count. */
function after<Value>(ms: number, value: () => Value): Promise<Value> {
  if (ms === 0) return Promise.resolve().then(value);
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(value());
    }, ms);
  });
}

interface SendLog {
  readonly organization: OrganizationId;
  readonly startedAtMs: number;
}

let sendLog: SendLog[];
let storeCalls: { organization: OrganizationId; call: string; atMs: number }[];
let startsOfRuns: Map<OrganizationId, number>;

function delayedPortsOf(
  organization: OrganizationId,
  delays: Delays,
): StaffChangeDigestPorts {
  const world = seenWorldOf(organization);
  const sender: MailSender = {
    send: (message: MailMessage) => {
      sendLog.push({ organization, startedAtMs: Date.now() });
      return after(delays.send, () => {
        void message;
        return MAIL_ACCEPTED;
      });
    },
  };
  const note = (call: string) =>
    storeCalls.push({ organization, call, atMs: Date.now() });
  const store: KitchenChangeStore = {
    ...world.port,
    claimDigestDay: (dayKey) => {
      note("claim");
      return after(delays.claim, () => undefined).then(() =>
        world.port.claimDigestDay(dayKey),
      );
    },
    listDigestEligible: (now) =>
      after(delays.list, () => undefined).then(() =>
        world.port.listDigestEligible(now),
      ),
    recordDigested: (roundId, entries) => {
      note("record");
      return after(delays.record, () => undefined).then(() =>
        world.port.recordDigested(roundId, entries),
      );
    },
  };
  const unbroken = digestPortsOf({
    organizationId: organization,
    openStore: () => store,
    now: () => NIGHT,
    sender,
  });
  return {
    ...unbroken,
    readIdentity: () => {
      startsOfRuns.set(organization, Date.now());
      return after(delays.identity, () => undefined).then(() =>
        unbroken.readIdentity(),
      );
    },
    copy: (request) =>
      after(delays.copy, () => undefined).then(() => unbroken.copy(request)),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NIGHT);
  freshAccountWorld();
  freshSeenWorld();
  for (const { id } of [ACME, BETA]) freshSeenWorldOfOrganization(id);
  for (const { id } of [LEMNARIA, ACME, BETA]) {
    plantSeenKitchenIn(seenWorldOf(id), {
      revision: "6",
      customerName: `${KITCHEN_MARKER} ${String(id)}`,
    });
  }
  sendLog = [];
  storeCalls = [];
  startsOfRuns = new Map();
});

afterEach(() => {
  vi.useRealTimers();
});

async function untilSettled<Answer>(
  pending: Promise<Answer>,
  stepMs = 250,
): Promise<Answer> {
  const progress = { isSettled: false };
  const watched = pending.finally(() => {
    progress.isSettled = true;
  });
  for (
    let waited = 0;
    waited < 400_000 && !progress.isSettled;
    waited += stepMs
  ) {
    await vi.advanceTimersByTimeAsync(stepMs);
  }
  return watched;
}

async function drainEverythingAbandoned(): Promise<void> {
  await vi.advanceTimersByTimeAsync(400_000);
}

describe("one organization's run against its own budget, every step answering at a generated moment", () => {
  it("answers as the model says, starts a send only with the reserve left, and never sends twice or sends for a late wake", async () => {
    await fc.assert(
      fc.asyncProperty(delaysArbitrary, async (delays) => {
        freshSeenWorld();
        plantSeenKitchenIn(seenWorldOf(LEMNARIA.id), {
          revision: "6",
          customerName: `${KITCHEN_MARKER} 2`,
        });
        sendLog = [];
        storeCalls = [];
        startsOfRuns = new Map();
        const modelled = modelOf(delays);
        const startedAtMs = Date.now();

        const outcome = await untilSettled(
          runStaffChangeDigestForEveryManufacturer({
            ...UNBOUNDED_NIGHT,
            directory: new FakeOrganizationDirectory({
              organizations: [LEMNARIA],
              domains: [],
            }),
            portsOf: (organization) => delayedPortsOf(organization, delays),
          }),
          250,
        );
        const answeredAtMs = Date.now() - startedAtMs;
        await drainEverythingAbandoned();

        const [only] = outcome.organizations;
        expect(outcome.organizations).toHaveLength(1);
        expect(answeredAtMs).toBeLessThanOrEqual(BUDGET + 250);
        if (modelled.outcome === "sent") {
          expect(only).toMatchObject({ status: "sent", kitchenCount: 1 });
        } else if (modelled.outcome === "timed-out") {
          expect(only).toEqual({
            organizationId: LEMNARIA.id,
            status: "failed",
            errorCode: "DIGEST_TIMED_OUT",
          });
        }
        expect(sendLog).toHaveLength(modelled.startsTheSend ? 1 : 0);
        if (modelled.startsTheSend) {
          expect(
            (sendLog[0]?.startedAtMs ?? Number.POSITIVE_INFINITY) - startedAtMs,
          ).toBeLessThanOrEqual(LAST_START_OF_SEND);
        }
        const records = storeCalls.filter(({ call }) => call === "record");
        expect(records).toHaveLength(modelled.startsTheSend ? 1 : 0);
        expect(seenWorldOf(LEMNARIA.id).store.heldDigestEntries()).toHaveLength(
          modelled.startsTheSend ? 1 : 0,
        );
        expect(seenWorldOf(LEMNARIA.id).store.heldRounds()).toHaveLength(1);
      }),
      { numRuns: 120 },
    );
  }, 300_000);
});

describe("a night in which the first organization is slow and the others are not", () => {
  it("sends each later organization exactly once, from its own sender and store, whatever the first one's late wake does", async () => {
    await fc.assert(
      fc.asyncProperty(delaysArbitrary, async (slow) => {
        freshSeenWorld();
        for (const { id } of [ACME, BETA]) freshSeenWorldOfOrganization(id);
        for (const { id } of [LEMNARIA, ACME, BETA]) {
          plantSeenKitchenIn(seenWorldOf(id), {
            revision: "6",
            customerName: `${KITCHEN_MARKER} ${String(id)}`,
          });
        }
        sendLog = [];
        storeCalls = [];
        startsOfRuns = new Map();
        const fast = NO_DELAYS;
        const startedAtMs = Date.now();

        const outcome = await untilSettled(
          runStaffChangeDigestForEveryManufacturer({
            ...UNBOUNDED_NIGHT,
            directory: new FakeOrganizationDirectory({
              organizations: [LEMNARIA, ACME, BETA],
              domains: [],
            }),
            portsOf: (organization) =>
              delayedPortsOf(
                organization,
                organization === LEMNARIA.id ? slow : fast,
              ),
          }),
          250,
        );
        await drainEverythingAbandoned();

        expect(
          outcome.organizations.slice(1).map(({ status }) => status),
        ).toEqual(["sent", "sent"]);
        const secondStartedAtMs =
          startsOfRuns.get(ACME.id) ?? Number.POSITIVE_INFINITY;
        expect(secondStartedAtMs - startedAtMs).toBeLessThanOrEqual(BUDGET + 1);
        for (const { id } of [ACME, BETA]) {
          expect(
            sendLog.filter(({ organization }) => organization === id),
          ).toHaveLength(1);
          expect(
            storeCalls.filter(({ organization }) => organization === id),
          ).toEqual([
            expect.objectContaining({ call: "claim" }),
            expect.objectContaining({ call: "record" }),
          ]);
          expect(seenWorldOf(id).store.heldDigestEntries()).toHaveLength(1);
        }
        const slowSends = sendLog.filter(
          ({ organization }) => organization === LEMNARIA.id,
        );
        expect(slowSends).toHaveLength(modelOf(slow).startsTheSend ? 1 : 0);
      }),
      { numRuns: 40 },
    );
  }, 300_000);
});

describe("the send reserve at its edge, on the run's own clock", () => {
  async function runWithClockAtSend(elapsedMs: number): Promise<{
    readonly outcome: StaffChangeDigestOutcome;
    readonly sends: number;
    readonly isDayClaimed: boolean;
    readonly recordedCount: number;
    readonly stillListed: number;
  }> {
    freshSeenWorld();
    plantSeenKitchenIn(seenWorldOf(LEMNARIA.id), {
      revision: "6",
      customerName: `${KITCHEN_MARKER} 2`,
    });
    let clock = 1_000_000;
    let reads = 0;
    let sends = 0;
    const sender: MailSender = {
      send: () => {
        sends += 1;
        return Promise.resolve(MAIL_ACCEPTED);
      },
    };
    const ports = digestPortsOf(
      {
        organizationId: LEMNARIA.id,
        openStore: () => seenWorldOf(LEMNARIA.id).port,
        now: () => NIGHT,
        sender,
      },
      {
        clockMs: () => {
          reads += 1;
          if (reads > 1) clock += elapsedMs;
          return clock;
        },
      },
    );

    const outcome = await runStaffChangeDigest(ports);

    const world = seenWorldOf(LEMNARIA.id);
    return {
      outcome,
      sends,
      isDayClaimed: world.store.heldRounds().length === 1,
      recordedCount: world.store.heldDigestEntries().length,
      stillListed: (await world.port.listDigestEligible(NIGHT)).length,
    };
  }

  it.each([
    [0, true],
    [LAST_START_OF_SEND - 1, true],
    [LAST_START_OF_SEND, true],
    [LAST_START_OF_SEND + 1, false],
    [BUDGET, false],
    [BUDGET + 1, false],
    [10 * BUDGET, false],
  ])(
    "with %i ms spent before the send, sends: %s",
    async (elapsedMs, startsTheSend) => {
      const result = await runWithClockAtSend(elapsedMs);

      expect(result.sends).toBe(startsTheSend ? 1 : 0);
      expect(result.isDayClaimed).toBe(true);
      if (startsTheSend) {
        expect(result.outcome).toMatchObject({ status: "sent" });
        expect(result.recordedCount).toBe(1);
      } else {
        expect(result.outcome).toEqual({
          status: "failed",
          errorCode: "DIGEST_TIMED_OUT",
        });
        expect(result.recordedCount).toBe(0);
        expect(result.stillListed).toBe(1);
      }
    },
  );
});

describe("an accepted send whose record outlasts the budget", () => {
  async function nightWithRecordAnsweringAt(recordMs: number): Promise<{
    readonly outcome: EveryManufacturerDigestOutcome;
    readonly sends: number;
  }> {
    freshSeenWorld();
    plantSeenKitchenIn(seenWorldOf(LEMNARIA.id), {
      revision: "6",
      customerName: `${KITCHEN_MARKER} 2`,
    });
    sendLog = [];
    storeCalls = [];
    startsOfRuns = new Map();
    const delays: Delays = { ...NO_DELAYS, record: recordMs };
    const outcome = await untilSettled(
      runStaffChangeDigestForEveryManufacturer({
        ...UNBOUNDED_NIGHT,
        directory: new FakeOrganizationDirectory({
          organizations: [LEMNARIA],
          domains: [],
        }),
        portsOf: (organization) => delayedPortsOf(organization, delays),
      }),
      1,
    );
    return { outcome, sends: sendLog.length };
  }

  it("is DIGEST_TIMED_OUT for the day, is not sent twice the same day, and is listed again the next day if the record never lands", async () => {
    const { outcome, sends } = await nightWithRecordAnsweringAt(BUDGET + 1);
    expect(outcome.organizations[0]).toMatchObject({
      status: "failed",
      errorCode: "DIGEST_TIMED_OUT",
    });
    expect(sends).toBe(1);

    let sendsTheSameDay = 0;
    const sameDay = await runStaffChangeDigest(
      digestPortsOf({
        organizationId: LEMNARIA.id,
        openStore: () => seenWorldOf(LEMNARIA.id).port,
        now: () => NIGHT,
        sender: {
          send: () => {
            sendsTheSameDay += 1;
            return Promise.resolve(MAIL_ACCEPTED);
          },
        },
      }),
    );

    expect(sameDay).toEqual({ status: "already-claimed" });
    expect(sendsTheSameDay).toBe(0);
  });

  it("does not list again the next day a kitchen whose late record did land", async () => {
    const { sends } = await nightWithRecordAnsweringAt(BUDGET + 1_000);
    await drainEverythingAbandoned();

    expect(sends).toBe(1);
    expect(seenWorldOf(LEMNARIA.id).store.heldDigestEntries()).toHaveLength(1);
    const nextDay = new Date(NIGHT.getTime() + 24 * 3_600_000);
    expect(
      await seenWorldOf(LEMNARIA.id).port.listDigestEligible(nextDay),
    ).toEqual([]);
  });

  it("lists a kitchen again the next day, once, when the record never landed (the class DIGEST_RECORD_FAILED accepts), and sends it exactly once more", async () => {
    freshSeenWorld();
    plantSeenKitchenIn(seenWorldOf(LEMNARIA.id), {
      revision: "6",
      customerName: `${KITCHEN_MARKER} 2`,
    });
    const neverRecords: KitchenChangeStore = {
      ...seenWorldOf(LEMNARIA.id).port,
      recordDigested: () => new Promise<never>(() => undefined),
    };
    const sent: MailMessage[] = [];
    const sender: MailSender = {
      send: (message) => {
        sent.push(message);
        return Promise.resolve(MAIL_ACCEPTED);
      },
    };
    const first = untilSettled(
      runStaffChangeDigestForEveryManufacturer({
        ...UNBOUNDED_NIGHT,
        directory: new FakeOrganizationDirectory({
          organizations: [LEMNARIA],
          domains: [],
        }),
        portsOf: () =>
          digestPortsOf({
            organizationId: LEMNARIA.id,
            openStore: () => neverRecords,
            now: () => NIGHT,
            sender,
          }),
      }),
      50,
    );
    await first;

    const tomorrow = new Date(NIGHT.getTime() + 24 * 3_600_000);
    const second = await runStaffChangeDigest(
      digestPortsOf({
        organizationId: LEMNARIA.id,
        openStore: () => seenWorldOf(LEMNARIA.id).port,
        now: () => tomorrow,
        sender,
      }),
    );
    const third = await runStaffChangeDigest(
      digestPortsOf({
        organizationId: LEMNARIA.id,
        openStore: () => seenWorldOf(LEMNARIA.id).port,
        now: () => tomorrow,
        sender,
      }),
    );

    expect(second).toMatchObject({ status: "sent", kitchenCount: 1 });
    expect(third).toEqual({ status: "already-claimed" });
    expect(sent).toHaveLength(2);
  });
});

describe("steps that never answer, alone", () => {
  it.each([
    ["the identity", { identity: Number.POSITIVE_INFINITY }],
    ["the words", { copy: Number.POSITIVE_INFINITY }],
    ["the claim", { claim: Number.POSITIVE_INFINITY }],
    ["the list", { list: Number.POSITIVE_INFINITY }],
    ["the send", { send: Number.POSITIVE_INFINITY }],
    ["the record", { record: Number.POSITIVE_INFINITY }],
  ])(
    "costs the night %s's own budget at most and sends the next two organizations",
    async (_step, hang) => {
      const never = new Promise<never>(() => undefined);
      const portsOf = (
        organization: OrganizationId,
      ): StaffChangeDigestPorts => {
        const ports = delayedPortsOf(organization, NO_DELAYS);
        if (organization !== LEMNARIA.id) return ports;
        const store: KitchenChangeStore = ports.openStore();
        return {
          ...ports,
          readIdentity: "identity" in hang ? () => never : ports.readIdentity,
          copy: "copy" in hang ? () => never : ports.copy,
          openStore: () => ({
            ...store,
            claimDigestDay:
              "claim" in hang
                ? () => never
                : (dayKey) => store.claimDigestDay(dayKey),
            listDigestEligible:
              "list" in hang
                ? () => never
                : (now) => store.listDigestEligible(now),
            recordDigested:
              "record" in hang
                ? () => never
                : (roundId, entries) => store.recordDigested(roundId, entries),
          }),
          createSender: () => ({
            kind: "sender",
            sender: {
              send:
                "send" in hang
                  ? () => never
                  : () => Promise.resolve(MAIL_ACCEPTED),
            },
          }),
        };
      };
      const startedAtMs = Date.now();

      const outcome = await untilSettled(
        runStaffChangeDigestForEveryManufacturer({
          ...UNBOUNDED_NIGHT,
          directory: new FakeOrganizationDirectory({
            organizations: [LEMNARIA, ACME, BETA],
            domains: [],
          }),
          portsOf,
        }),
        250,
      );

      expect(outcome.organizations[0]).toMatchObject({
        status: "failed",
        errorCode: "DIGEST_TIMED_OUT",
      });
      expect(
        outcome.organizations.slice(1).map(({ status }) => status),
      ).toEqual(["sent", "sent"]);
      expect(Date.now() - startedAtMs).toBeLessThanOrEqual(BUDGET + 250);
    },
  );
});
