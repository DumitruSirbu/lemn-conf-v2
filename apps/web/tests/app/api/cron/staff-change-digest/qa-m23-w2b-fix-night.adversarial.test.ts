import { fc } from "@fast-check/vitest";
import {
  FakeOrganizationDirectory,
  type FakeOrganization,
  type KitchenChangeStore,
  type Organization,
  type OrganizationFilter,
  type OrganizationId,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "../../../../lib/server/mail/mail-test-support";
import { freshAccountWorld } from "../../../../support/account-world";
import {
  probeSettingsStore,
  resetSettingsWorld,
  seedSettings,
  settingsStoreOfTest,
} from "../../../../support/organization-settings-world";
import { useOrganizationDirectory } from "../../../../support/request-world";
import {
  freshSeenWorld,
  freshSeenWorldOfOrganization,
  plantSeenKitchenIn,
  seenWorldOf,
} from "../../../../support/staff-seen-world";

const { createTransportMock, executorsOpened } = vi.hoisted(() => ({
  createTransportMock: vi.fn(),
  executorsOpened: [] as number[],
}));
vi.mock("nodemailer", () => ({ createTransport: createTransportMock }));
vi.mock("@lemnaria/persistence", async (importOriginal) => {
  const faked = (
    await import("../../../../support/fake-job-kitchen-change-stores")
  ).withFakeJobKitchenChangeStores(
    await importOriginal<typeof import("@lemnaria/persistence")>(),
    (organization: OrganizationId): KitchenChangeStore =>
      seenWorldOf(organization).port,
    (organization: OrganizationId) => settingsStoreOfTest(organization),
  );
  return {
    ...faked,
    openJobScopedExecutor: (organization: OrganizationId) => {
      executorsOpened.push(organization);
      return faked.openJobScopedExecutor(organization);
    },
  };
});

const { GET } = await import("@/app/api/cron/staff-change-digest/route");

/**
 * M23 W2b, the fixes to S4 (night budget, lines as outcomes land, refused context, unusable origin). The model is
 * written here from the plan's D12 and the coordinator's statement: an organization is started only while 45,000 ms plus
 * a 10,000 ms margin remain of the 300 s counted from the route's own start; a started one costs what it takes up to
 * 45,000 ms; every listed one is answered once, in order, with its line.
 */
const CRON_SECRET = "cron-secret-for-the-qa-night-5521";
const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
const LEMNARIA_INBOX = "shop.inbox@lemnaria-inbox.example";
const DEPLOYMENT_ORIGIN = "https://lemnaria.example";
const INVOCATION_MS = 300_000;
const NEEDED_MS = 45_000 + 10_000;
const BUDGET_MS = 45_000;
const LAST_START_OF_SEND_MS = BUDGET_MS - 15_000;
const LEMNARIA = 2 as OrganizationId;
const LABEL = "[staff-change-digest]";
const JOB_CONTEXT_REFUSED = Object.assign(new Error("refused"), {
  name: "JobContextMismatchError",
  code: "CONTEXT_MISMATCH",
});

type Kind = "mails" | "no-host" | "refused";

interface Planned {
  readonly id: OrganizationId;
  readonly kind: Kind;
  /** How long the claim of the day takes: a run that has less than the send reserve left after it sends nothing. */
  readonly claimMs: number;
}

interface NightShape {
  readonly leadInMs: number;
  readonly organizations: readonly Planned[];
}

class SlowToListDirectory extends FakeOrganizationDirectory {
  private hasListed = false;

  constructor(
    private readonly leadInMs: number,
    parts: ConstructorParameters<typeof FakeOrganizationDirectory>[0],
  ) {
    super(parts);
  }

  override async listOrganizations(
    filter: OrganizationFilter,
  ): Promise<readonly Organization[]> {
    if (!this.hasListed) {
      this.hasListed = true;
      await sleep(this.leadInMs);
    }
    return super.listOrganizations(filter);
  }
}

function sleep(ms: number): Promise<void> {
  if (ms === 0) return Promise.resolve();
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function addressOf(id: OrganizationId): string {
  return id === LEMNARIA ? LEMNARIA_INBOX : `desk@shop-${String(id)}.example`;
}

function hostOf(id: OrganizationId): string {
  return `kitchens.shop-${String(id)}.example`;
}

function organizationRow(planned: Planned): FakeOrganization {
  return {
    id: planned.id,
    slug: `organization-${String(planned.id)}`,
    kind: "manufacturer",
    displayName:
      planned.id === LEMNARIA ? "Lemnaria" : `Shop ${String(planned.id)}`,
    status: "active",
    isFallbackForUnmappedHosts: planned.id === LEMNARIA,
  };
}

const OWN_VALUES = {
  usesDeploymentNotificationAddress: false,
  usesDeploymentShopPhone: false,
  usesDeploymentOrigin: false,
};

const transport = { sendMail: vi.fn(), close: vi.fn() };
let writtenLines: unknown[][];
let sentTo: string[];

function startTheNight(shape: NightShape): void {
  freshAccountWorld();
  freshSeenWorld();
  resetSettingsWorld();
  for (const { id, kind } of shape.organizations) {
    if (id === LEMNARIA) continue;
    freshSeenWorldOfOrganization(id);
    seedSettings(id, {
      locales: ["ro" as const],
      defaultLocale: "ro" as const,
      displayName: `Shop ${String(id)}`,
      notificationAddress: addressOf(id),
      ...OWN_VALUES,
    });
    if (kind === "refused") {
      probeSettingsStore(id, () => Promise.reject(JOB_CONTEXT_REFUSED));
    }
  }
  for (const { id } of shape.organizations) {
    plantSeenKitchenIn(seenWorldOf(id), {
      designId: `kitchenOf${String(id)}`.padEnd(21, "0"),
      revision: "6",
      customerName: `Customer of ${String(id)}`,
    });
  }
  useOrganizationDirectory(
    new SlowToListDirectory(shape.leadInMs, {
      organizations: shape.organizations.map(organizationRow),
      domains: shape.organizations
        .filter(({ kind }) => kind !== "no-host")
        .filter(({ id }) => id !== LEMNARIA)
        .map(({ id }) => ({
          host: hostOf(id),
          organizationId: id,
          isCanonical: true,
        })),
    }),
  );
  for (const { id, claimMs } of shape.organizations) {
    const world = seenWorldOf(id);
    const { port } = world;
    Object.defineProperty(world, "port", {
      configurable: true,
      value: {
        ...port,
        claimDigestDay: (dayKey: string) =>
          sleep(claimMs).then(() => port.claimDigestDay(dayKey)),
      },
    });
  }
  sentTo = [];
  executorsOpened.length = 0;
  transport.sendMail.mockReset();
  transport.sendMail.mockImplementation((options: { to: string }) => {
    sentTo.push(options.to);
    return Promise.resolve({ accepted: ["x"], rejected: [] });
  });
  writtenLines = [];
  vi.spyOn(console, "error").mockImplementation((...line: unknown[]) => {
    writtenLines.push(line);
  });
}

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  createTransportMock.mockReset();
  createTransportMock.mockReturnValue(transport);
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, DEPLOYMENT_ORIGIN);
  vi.stubEnv("GOOGLE_EMAIL", "orders.desk@mail.example.com");
  vi.stubEnv("GOOGLE_APP_PASSWORD", "ZxQ8vK3pWmRt5Yn2");
  vi.stubEnv("LEAD_NOTIFICATION_ADDRESS", LEMNARIA_INBOX);
  vi.stubEnv("DIGEST_SECRET", "00".repeat(32));
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(RUN_INSTANT);
});

afterEach(() => {
  releaseFetch();
  releaseNetwork();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

interface AnsweredOrganization {
  readonly organizationId: number;
  readonly status: string;
  readonly errorCode?: string;
  readonly reason?: string;
  readonly failureCause?: string;
}

interface Answered {
  readonly status: string;
  readonly organizations: readonly AnsweredOrganization[];
}

function requestOfTheNight(authorization?: string): NextRequest {
  return new NextRequest(
    "https://deployment.example/api/cron/staff-change-digest",
    {
      headers:
        authorization === undefined ? {} : { authorization: authorization },
    },
  );
}

async function untilSettled<Answer>(pending: Promise<Answer>): Promise<Answer> {
  const progress = { isSettled: false };
  const watched = pending.finally(() => {
    progress.isSettled = true;
  });
  for (let laps = 0; laps < 20_000 && !progress.isSettled; laps += 1) {
    await vi.advanceTimersToNextTimerAsync();
  }
  return watched;
}

interface Night {
  readonly httpStatus: number;
  readonly body: Answered;
  readonly elapsedMs: number;
}

async function runTheNight(): Promise<Night> {
  const startedAtMs = Date.now();
  const answer = await untilSettled(
    GET(requestOfTheNight(`Bearer ${CRON_SECRET}`)),
  );
  const elapsedMs = Date.now() - startedAtMs;
  return {
    httpStatus: answer.status,
    body: (await answer.json()) as Answered,
    elapsedMs,
  };
}

function digestLines(): AnsweredOrganization[] {
  return writtenLines
    .filter(([label]) => label === LABEL)
    .map(([, line]) => line as AnsweredOrganization);
}

interface Modelled {
  readonly id: OrganizationId;
  readonly isStarted: boolean;
  readonly startedAtMs: number;
  readonly status:
    | "sent"
    | "timed-out"
    | "unaddressed"
    | "refused"
    | "not-reached";
  readonly costMs: number;
}

function modelOf(shape: NightShape): Modelled[] {
  let spentMs = shape.leadInMs;
  return shape.organizations.map((planned): Modelled => {
    const startedAtMs = spentMs;
    if (INVOCATION_MS - spentMs < NEEDED_MS) {
      return {
        id: planned.id,
        isStarted: false,
        startedAtMs,
        status: "not-reached",
        costMs: 0,
      };
    }
    if (planned.kind === "no-host") {
      return {
        id: planned.id,
        isStarted: true,
        startedAtMs,
        status: "unaddressed",
        costMs: 0,
      };
    }
    if (planned.kind === "refused") {
      return {
        id: planned.id,
        isStarted: true,
        startedAtMs,
        status: "refused",
        costMs: 0,
      };
    }
    const isTimedOut = planned.claimMs > LAST_START_OF_SEND_MS;
    const costMs = Math.min(planned.claimMs, BUDGET_MS);
    spentMs += costMs;
    return {
      id: planned.id,
      isStarted: true,
      startedAtMs,
      status: isTimedOut ? "timed-out" : "sent",
      costMs,
    };
  });
}

const claimMsArbitrary = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(0, 1_000, 20_000, 30_000, 30_001) },
  { weight: 3, arbitrary: fc.constantFrom(44_999, 45_001, 60_000, 100_000) },
  {
    weight: 3,
    arbitrary: fc
      .integer({ min: 0, max: 100_000 })
      .filter((ms) => ms !== 45_000),
  },
);

const leadInArbitrary = fc.oneof(
  { weight: 4, arbitrary: fc.constant(0) },
  { weight: 2, arbitrary: fc.constantFrom(244_999, 245_000, 245_001, 290_000) },
  { weight: 2, arbitrary: fc.integer({ min: 0, max: 320_000 }) },
);

const kindArbitrary = fc.constantFrom<Kind>(
  "mails",
  "mails",
  "mails",
  "no-host",
  "refused",
);

const shapeArbitrary: fc.Arbitrary<NightShape> = fc
  .record({
    leadInMs: leadInArbitrary,
    lemnariaSendMs: claimMsArbitrary,
    others: fc.array(
      fc.record({ kind: kindArbitrary, claimMs: claimMsArbitrary }),
      {
        minLength: 0,
        maxLength: 11,
      },
    ),
  })
  .map(({ leadInMs, lemnariaSendMs, others }) => ({
    leadInMs,
    organizations: [
      { id: LEMNARIA, kind: "mails" as const, claimMs: lemnariaSendMs },
      ...others.map(({ kind, claimMs }, index) => ({
        id: (10 + index) as OrganizationId,
        kind,
        claimMs,
      })),
    ],
  }));

const seen = {
  notReached: 0,
  timedOut: 0,
  refused: 0,
  unaddressed: 0,
  sent: 0,
};

describe("a generated night over many organizations with random slowness", () => {
  it("answers every listed organization once, in order, starts none without room, and agrees with its lines and its status", async () => {
    await fc.assert(
      fc.asyncProperty(shapeArbitrary, async (shape) => {
        startTheNight(shape);
        vi.setSystemTime(RUN_INSTANT);
        const modelled = modelOf(shape);

        const { httpStatus, body, elapsedMs } = await runTheNight();
        await vi.advanceTimersByTimeAsync(400_000);
        for (const { status } of modelled) {
          if (status === "not-reached") seen.notReached += 1;
          if (status === "timed-out") seen.timedOut += 1;
          if (status === "refused") seen.refused += 1;
          if (status === "unaddressed") seen.unaddressed += 1;
          if (status === "sent") seen.sent += 1;
        }

        expect(
          body.organizations.map(({ organizationId }) => organizationId),
        ).toEqual(shape.organizations.map(({ id }) => id));
        body.organizations.forEach((answered, index) => {
          const expected = modelled[index];
          if (expected === undefined) throw new Error("no model");
          expect(answered.organizationId).toBe(expected.id);
          if (expected.status === "not-reached") {
            expect(answered).toEqual({
              organizationId: expected.id,
              status: "failed",
              errorCode: "DIGEST_NOT_REACHED",
            });
          } else if (expected.status === "timed-out") {
            expect(answered).toMatchObject({
              status: "failed",
              errorCode: "DIGEST_TIMED_OUT",
            });
          } else if (expected.status === "unaddressed") {
            expect(answered).toMatchObject({
              status: "unaddressed",
              reason: "no-origin",
            });
          } else if (expected.status === "refused") {
            expect(answered).toMatchObject({
              status: "failed",
              failureCause: "context-mismatch",
            });
          } else {
            expect(answered.status).toBe("sent");
          }
          if (expected.status !== "refused") {
            expect(answered.failureCause).toBeUndefined();
          }
        });

        for (const { id } of shape.organizations) {
          const model = modelled.find((one) => one.id === id);
          expect(
            executorsOpened.filter((opened) => opened === id),
            `organization ${String(id)}: one job executor, shared by its store, its settings and its words`,
          ).toHaveLength(model?.isStarted === true ? 1 : 0);
        }

        const notReached = body.organizations.filter(
          ({ errorCode }) => errorCode === "DIGEST_NOT_REACHED",
        );
        for (const { organizationId } of notReached) {
          expect(sentTo).not.toContain(
            addressOf(organizationId as OrganizationId),
          );
          expect(
            seenWorldOf(organizationId as OrganizationId).store.heldRounds(),
          ).toEqual([]);
        }
        for (const address of new Set(sentTo)) {
          expect(sentTo.filter((to) => to === address)).toHaveLength(1);
        }

        const mustHaveLine = (entry: AnsweredOrganization) =>
          entry.status === "failed" ||
          entry.status === "unaddressed" ||
          entry.failureCause !== undefined;
        expect(digestLines()).toEqual(body.organizations.filter(mustHaveLine));

        const isFailed = body.organizations.some(
          ({ status }) => status === "failed",
        );
        expect(body.status).toBe(isFailed ? "failed" : "done");
        expect(httpStatus).toBe(isFailed ? 503 : 200);

        const lastStartedCost = modelled
          .filter(({ isStarted }) => isStarted)
          .reduce((total, { costMs }) => total + costMs, 0);
        expect(elapsedMs).toBe(
          Math.max(shape.leadInMs, shape.leadInMs + lastStartedCost),
        );
        if (shape.leadInMs <= INVOCATION_MS - NEEDED_MS) {
          expect(elapsedMs).toBeLessThanOrEqual(INVOCATION_MS - 10_000);
        }
      }),
      { numRuns: 60 },
    );
    expect(Object.values(seen).every((count) => count > 0)).toBe(true);
  }, 300_000);
});

describe("the line writer or a port throwing while an outcome lands", () => {
  const ORDER = [LEMNARIA, 10, 11, 12] as OrganizationId[];
  const SHAPE: NightShape = {
    leadInMs: 0,
    organizations: ORDER.map((id) => ({
      id,
      kind: "mails" as const,
      claimMs: 0,
    })),
  };

  it("still runs every later organization when the console throws on each line, and answers as before", async () => {
    startTheNight({
      leadInMs: 0,
      organizations: [
        ...SHAPE.organizations.slice(0, 2),
        { id: 11 as OrganizationId, kind: "no-host", claimMs: 0 },
        { id: 12 as OrganizationId, kind: "mails", claimMs: 0 },
      ],
    });
    vi.mocked(console.error).mockImplementation(() => {
      throw new Error("the log transport is down");
    });

    const { httpStatus, body } = await runTheNight();

    expect(body.organizations.map(({ status }) => status)).toEqual([
      "sent",
      "sent",
      "unaddressed",
      "sent",
    ]);
    expect(httpStatus).toBe(200);
    expect(sentTo).toEqual([
      addressOf(LEMNARIA),
      addressOf(10 as OrganizationId),
      addressOf(12 as OrganizationId),
    ]);
  });

  it("still runs every later organization when an organization's store cannot be made, and says so in that one's line", async () => {
    startTheNight(SHAPE);
    const openedFor: OrganizationId[] = [];
    const world11 = seenWorldOf(11 as OrganizationId);
    const original = world11.port;
    Object.defineProperty(world11, "port", {
      get: () => {
        openedFor.push(11 as OrganizationId);
        throw new Error("no connection");
      },
    });

    const { httpStatus, body } = await runTheNight();
    Object.defineProperty(world11, "port", { value: original });

    expect(openedFor.length).toBeGreaterThan(0);
    expect(body.organizations.map(({ status }) => status)).toEqual([
      "sent",
      "sent",
      "failed",
      "sent",
    ]);
    expect(body.organizations[2]).toMatchObject({
      errorCode: "DIGEST_STORE_UNAVAILABLE",
    });
    expect(httpStatus).toBe(503);
    expect(digestLines()).toEqual([body.organizations[2]]);
  });
});

describe("a call that is not authorized", () => {
  const SHAPE: NightShape = {
    leadInMs: 0,
    organizations: [
      { id: LEMNARIA, kind: "mails", claimMs: 0 },
      { id: 10 as OrganizationId, kind: "mails", claimMs: 0 },
    ],
  };

  it.each([
    ["no header", undefined],
    ["a wrong secret", "Bearer not-the-secret"],
    ["an empty bearer", "Bearer "],
    ["the secret without its scheme", CRON_SECRET],
    ["the secret in lower case", `bearer ${CRON_SECRET}`],
  ])("reads nothing and writes nothing with %s", async (_name, header) => {
    startTheNight(SHAPE);
    const dateReads = vi.spyOn(Date, "now");
    const reads = probeSettingsStore(10 as OrganizationId, () =>
      Promise.reject(new Error("must not be read")),
    );

    const answer = await GET(requestOfTheNight(header));

    expect(answer.status).toBe(401);
    expect(await answer.json()).toEqual({ error: "Unauthorized" });
    expect(reads.reads()).toBe(0);
    expect(transport.sendMail).not.toHaveBeenCalled();
    expect(createTransportMock).not.toHaveBeenCalled();
    expect(writtenLines).toEqual([]);
    for (const id of [LEMNARIA, 10 as OrganizationId]) {
      expect(seenWorldOf(id).store.heldRounds()).toEqual([]);
    }
    expect(dateReads.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it("reads nothing when the secret is not set at all, whatever the header says", async () => {
    startTheNight(SHAPE);
    vi.stubEnv("CRON_SECRET", "");

    const answer = await GET(requestOfTheNight("Bearer "));

    expect(answer.status).toBe(401);
    expect(transport.sendMail).not.toHaveBeenCalled();
    expect(writtenLines).toEqual([]);
  });
});

describe("a refusal that an abandoned run notes after its organization's outcome has landed", () => {
  const SHAPE: NightShape = {
    leadInMs: 0,
    organizations: [
      { id: LEMNARIA, kind: "mails", claimMs: 0 },
      { id: 10 as OrganizationId, kind: "mails", claimMs: 0 },
      { id: 11 as OrganizationId, kind: "mails", claimMs: 0 },
    ],
  };

  /** The last organization takes 29,000 ms, so the answer is built after the abandoned run's refusal at 60,000 ms. */
  const SLOW_LAST: NightShape = {
    leadInMs: 0,
    organizations: [
      { id: LEMNARIA, kind: "mails", claimMs: 0 },
      { id: 10 as OrganizationId, kind: "mails", claimMs: 0 },
      { id: 11 as OrganizationId, kind: "mails", claimMs: 29_000 },
    ],
  };

  function claimRefusedAfter(
    id: OrganizationId,
    ms: number,
  ): { fired: () => boolean } {
    const world = seenWorldOf(id);
    const { port } = world;
    let isFired = false;
    Object.defineProperty(world, "port", {
      configurable: true,
      value: {
        ...port,
        claimDigestDay: () =>
          sleep(ms).then(() => {
            isFired = true;
            return Promise.reject(JOB_CONTEXT_REFUSED);
          }),
      },
    });
    return { fired: () => isFired };
  }

  it("changes neither that organization's answer nor its line, and is not carried into the next night", async () => {
    startTheNight(SLOW_LAST);
    const late = claimRefusedAfter(10 as OrganizationId, 60_000);

    const first = await runTheNight();
    await vi.advanceTimersByTimeAsync(120_000);

    expect(late.fired()).toBe(true);
    expect(first.elapsedMs).toBeGreaterThan(60_000);
    expect(first.body.organizations[1]).toEqual({
      organizationId: 10,
      status: "failed",
      errorCode: "DIGEST_TIMED_OUT",
    });
    expect(digestLines()).toEqual([first.body.organizations[1]]);
    expect(first.httpStatus).toBe(503);

    startTheNight(SLOW_LAST);
    vi.setSystemTime(RUN_INSTANT);
    const second = await runTheNight();

    expect(second.body.organizations.map(({ status }) => status)).toEqual([
      "sent",
      "sent",
      "sent",
    ]);
    expect(
      second.body.organizations.some((one) => one.failureCause !== undefined),
    ).toBe(false);
    expect(second.httpStatus).toBe(200);
    expect(digestLines()).toEqual([]);
  });

  it("names the refusal of an organization's own run, at the moment it lands, and no other organization's", async () => {
    startTheNight(SHAPE);
    claimRefusedAfter(10 as OrganizationId, 0);

    const { httpStatus, body } = await runTheNight();

    expect(body.organizations[1]).toMatchObject({
      organizationId: 10,
      status: "failed",
      failureCause: "context-mismatch",
    });
    expect(body.organizations.map(({ failureCause }) => failureCause)).toEqual([
      undefined,
      "context-mismatch",
      undefined,
    ]);
    expect(httpStatus).toBe(503);
    expect(digestLines()).toEqual([body.organizations[1]]);
  });
});
