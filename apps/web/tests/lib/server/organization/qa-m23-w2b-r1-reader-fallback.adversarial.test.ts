import { OrganizationSettingsStoreError } from "@lemnaria/persistence";
import type { OrganizationSettings } from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  probeSettingsStore,
  resetSettingsWorld,
} from "../../../support/organization-settings-world";
import { watchUnhandledRejections } from "../../../support/qa-m23-w2-s3-proxy-support";
import { ACME } from "./directory-for-tests";

/**
 * M23 W2b mini-review, re-check. A caller about to be answered unreadable is answered with the fresh reading the slot
 * holds instead. Swept over scripted stores (each ask answered, rejected, thrown or never answered, after a delay that
 * sits on or beside every boundary) and callers (pages that wait 1,000 ms, mails that wait 5,000 ms) at instants that sit
 * on or beside the deadlines and the 30,000 ms lifetime, the answers are held to what the slot must say at the instant
 * of the answer: never a reading that is 30,000 ms old, never one from an ask that had not been made, always the
 * newest, and never "unreadable" while the slot holds a fresh one; and no caller is ever answered later than its own wait.
 */
const START = new Date("2026-12-23T10:00:00Z").getTime();
const PAGE_WAIT_MS = 1_000;
const MAIL_WAIT_MS = 5_000;
const LIFETIME_MS = 30_000;
const DELAYS = [
  0, 1, 299, 300, 999, 1_000, 1_001, 1_500, 4_999, 5_000, 5_001, 29_999, 30_000,
  30_001, 31_000,
] as const;
const ARRIVALS = [
  0, 1, 299, 300, 999, 1_000, 1_001, 1_500, 4_999, 5_000, 5_001, 29_999, 30_000,
  30_001, 31_000, 40_000,
] as const;
const KINDS = [
  "answer",
  "answer",
  "reject",
  "rejectOther",
  "hang",
  "throwSync",
] as const;

interface Step {
  readonly kind: (typeof KINDS)[number];
  readonly after: number;
}
interface Caller {
  readonly kind: "page" | "mail";
  readonly arrival: number;
}
interface Scenario {
  readonly steps: readonly Step[];
  readonly callers: readonly Caller[];
}

const scenarioArbitrary: fc.Arbitrary<Scenario> = fc.record({
  steps: fc.array(
    fc.record({
      kind: fc.constantFrom(...KINDS),
      after: fc.constantFrom(...DELAYS),
    }),
    { minLength: 1, maxLength: 4 },
  ),
  callers: fc
    .array(
      fc.record({
        kind: fc.constantFrom(
          "page" as const,
          "mail" as const,
          "page" as const,
        ),
        arrival: fc.oneof(
          fc.constantFrom(...ARRIVALS),
          fc.integer({ min: 0, max: 40_000 }),
        ),
      }),
      { minLength: 1, maxLength: 6 },
    )
    .map((callers) =>
      [...callers].sort((first, second) => first.arrival - second.arrival),
    ),
});

function settingsOf(name: string): OrganizationSettings {
  return {
    locales: ["ro", "ru"],
    defaultLocale: "ru",
    displayName: name,
    notificationAddress: null,
    usesDeploymentNotificationAddress: false,
    usesDeploymentShopPhone: false,
    usesDeploymentOrigin: false,
  };
}

function present<Value>(value: Value | undefined): Value {
  if (value === undefined) throw new Error("expected a value, found none");
  return value;
}

interface Asked {
  readonly start: number;
  readonly step: Step;
}
interface Answered {
  readonly status: string;
  readonly at: number;
  readonly askIndex?: number;
}

async function run(scenario: Scenario): Promise<{
  readonly asked: Asked[];
  readonly answers: Answered[];
  readonly lines: unknown[];
}> {
  vi.resetModules();
  resetSettingsWorld();
  const reader = await import(
    "@/lib/server/organization/organization-settings-reader"
  );
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(START);
  try {
    return await playOut(scenario, reader, warn);
  } finally {
    vi.useRealTimers();
    warn.mockRestore();
  }
}

async function playOut(
  scenario: Scenario,
  reader: typeof import("@/lib/server/organization/organization-settings-reader"),
  warn: { mock: { calls: unknown[][] } },
): Promise<{
  readonly asked: Asked[];
  readonly answers: Answered[];
  readonly lines: unknown[];
}> {
  const asked: Asked[] = [];
  probeSettingsStore(ACME.id, () => {
    const index = asked.length;
    const step = present(
      scenario.steps[Math.min(index, scenario.steps.length - 1)],
    );
    asked.push({ start: Date.now() - START, step });
    if (step.kind === "throwSync") throw new Error("sync");
    if (step.kind === "hang") {
      return new Promise<OrganizationSettings>(() => undefined);
    }
    return new Promise<OrganizationSettings>((resolve, reject) => {
      setTimeout(() => {
        if (step.kind === "answer") resolve(settingsOf(`ask${String(index)}`));
        else if (step.kind === "reject") {
          reject(new OrganizationSettingsStoreError("unreadable"));
        } else reject(new Error("other"));
      }, step.after);
    });
  });
  const answers: Answered[] = scenario.callers.map(() => ({
    status: "pending",
    at: -1,
  }));
  let now = 0;
  for (const [index, caller] of scenario.callers.entries()) {
    await vi.advanceTimersByTimeAsync(caller.arrival - now);
    now = caller.arrival;
    const reading =
      caller.kind === "page"
        ? reader.readOrganizationSettings(ACME.id)
        : reader.readOrganizationSettingsForMail(ACME.id);
    void reading.then((answer) => {
      answers[index] = {
        status: answer.status,
        at: Date.now() - START,
        ...(answer.status === "read"
          ? { askIndex: Number(answer.settings.displayName.slice(3)) }
          : {}),
      };
    });
  }
  await vi.advanceTimersByTimeAsync(200_000);
  const lines = warn.mock.calls.map((call): unknown => call[1]);
  return { asked, answers, lines };
}

const endOf = ({ start, step }: Asked): number => start + step.after;
const isAnswered = ({ step }: Asked): boolean => step.kind === "answer";

function checkAnswer(
  caller: Caller,
  answer: Answered,
  asked: readonly Asked[],
): void {
  const waitMs = caller.kind === "page" ? PAGE_WAIT_MS : MAIL_WAIT_MS;
  expect(answer.status, "every caller is answered").not.toBe("pending");
  expect(
    answer.at - caller.arrival,
    "never later than its own wait",
  ).toBeLessThanOrEqual(waitMs);
  const heldBefore = asked.filter(
    (ask) => isAnswered(ask) && endOf(ask) < answer.at,
  );
  if (answer.status === "unreadable") {
    const fresh = heldBefore.filter(
      (ask) => answer.at - ask.start < LIFETIME_MS,
    );
    expect(
      fresh.map((ask) => asked.indexOf(ask)),
      "unreadable while a fresh reading was held",
    ).toEqual([]);
    return;
  }
  const ask = asked[answer.askIndex ?? -1];
  expect(ask, "a reading of an ask that was made").toBeDefined();
  if (ask === undefined) return;
  expect(isAnswered(ask), "a reading of an ask the store answered").toBe(true);
  expect(endOf(ask), "answered before it was served").toBeLessThanOrEqual(
    answer.at,
  );
  const newestBefore = Math.max(-1, ...heldBefore.map((held) => held.start));
  expect(ask.start, "the newest ask's reading").toBeGreaterThanOrEqual(
    newestBefore,
  );
}

describe("a reading served to a caller that was about to be answered unreadable", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("is answered, asked, the newest and in time, for pages and mails, over scripted stores and instants on every boundary", async () => {
    const unhandled = watchUnhandledRejections();
    const tally = {
      served: 0,
      unreadable: 0,
      servedAtTheWait: 0,
      servedAskedBeforeArrival: 0,
    };
    try {
      await fc.assert(
        fc.asyncProperty(scenarioArbitrary, async (scenario) => {
          const { asked, answers } = await run(scenario);
          for (const [index, caller] of scenario.callers.entries()) {
            const answer = present(answers[index]);
            checkAnswer(caller, answer, asked);
            if (answer.status === "unreadable") tally.unreadable += 1;
            else {
              tally.served += 1;
              const ask = present(asked[answer.askIndex ?? -1]);
              const waitMs =
                caller.kind === "page" ? PAGE_WAIT_MS : MAIL_WAIT_MS;
              if (answer.at - caller.arrival === waitMs) {
                tally.servedAtTheWait += 1;
              }
              if (ask.start < caller.arrival)
                tally.servedAskedBeforeArrival += 1;
            }
          }
        }),
        { seed: 20_261_224, numRuns: 1_500 },
      );
    } finally {
      unhandled.stop();
    }

    expect(unhandled.seen).toEqual([]);
    expect(tally.served).toBeGreaterThan(1_000);
    expect(tally.unreadable).toBeGreaterThan(300);
    expect(
      tally.servedAtTheWait,
      "a sweep that never reached the fallback proves nothing",
    ).toBeGreaterThan(10);
    expect(tally.servedAskedBeforeArrival).toBeGreaterThan(100);
  }, 120_000);

  it("writes each cause of an organization once, whatever the outage and however many callers it answered", async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArbitrary, async (scenario) => {
        const { lines } = await run(scenario);
        const keys = lines.map((line) => JSON.stringify(line));

        expect(new Set(keys).size).toBe(keys.length);
        for (const line of lines) {
          expect(Object.keys(line as object).sort()).toEqual([
            "cause",
            "event",
            "organizationId",
          ]);
        }
      }),
      { seed: 20_261_225, numRuns: 400 },
    );
  }, 60_000);

  it("serves the older ask's reading to a page whose own ask is slower than its wait (a pinned case)", async () => {
    const { answers } = await run({
      steps: [
        { kind: "answer", after: 1_500 },
        { kind: "hang", after: 0 },
      ],
      callers: [
        { kind: "page", arrival: 0 },
        { kind: "page", arrival: 1_200 },
      ],
    });

    expect(answers).toEqual([
      { status: "unreadable", at: 1_000 },
      { status: "read", at: 2_200, askIndex: 0 },
    ]);
  });

  it("does not serve a reading whose 30,000 ms ran out while the caller waited, and serves one that did not (pinned cases)", async () => {
    const stale = await run({
      steps: [
        { kind: "answer", after: 29_500 },
        { kind: "hang", after: 0 },
      ],
      callers: [
        { kind: "page", arrival: 0 },
        { kind: "mail", arrival: 28_000 },
      ],
    });
    const fresh = await run({
      steps: [
        { kind: "answer", after: 20_000 },
        { kind: "hang", after: 0 },
      ],
      callers: [
        { kind: "page", arrival: 0 },
        { kind: "mail", arrival: 18_000 },
      ],
    });

    expect(stale.answers).toEqual([
      { status: "unreadable", at: 1_000 },
      { status: "unreadable", at: 33_000 },
    ]);
    expect(fresh.answers).toEqual([
      { status: "unreadable", at: 1_000 },
      { status: "read", at: 23_000, askIndex: 0 },
    ]);
  });
});
