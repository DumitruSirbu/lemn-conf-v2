import {
  FakeOrganizationDirectory,
  type FakeOrganization,
  type OrganizationId,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  pruneEveryOrganization,
  type OrganizationPruneLine,
  type PlatformPruneLine,
  type PruneEveryOrganizationRequest,
} from "@/lib/server/rate-limit/prune-rate-limits";

import { ACME, BETA, LEMNARIA } from "../organization/directory-for-tests";
import { QUIET_SIGNUP_PRUNE_TARGET } from "../../../support/quiet-signup-prune-target";

/**
 * M23 W3 S3, adversarial: the night's platform step. Every store here is a script that answers a count, so what a night
 * holds is read from what it did and in what order, not from rows. The platform step runs after the organizations, with
 * their own hourly cutoffs, and each side is pruned whatever the other does.
 */
const HOUR_MS = 3_600_000;
const STEP_COUNT = 25;
const NIGHT = new Date("2026-10-09T03:30:00.000Z");
const ORGANIZATIONS: readonly FakeOrganization[] = [LEMNARIA, ACME, BETA];

type PruneStore = ReturnType<PruneEveryOrganizationRequest["storeOf"]>;

interface Script {
  /** What the nth prune step of the store answers (1-based), or throws. */
  readonly answer: (step: number) => Promise<number>;
}

const removing = (perStep: number): Script => ({
  answer: () => Promise.resolve(perStep),
});

const failingAt = (
  failingStep: number,
  perStep: number,
  how: "reject" | "throw",
): Script => ({
  answer: (step) => {
    if (step !== failingStep) return Promise.resolve(perStep);
    if (how === "throw")
      throw new Error("PLATFORM-MARKER-4410 lead@private.example");
    return Promise.reject(
      new Error("PLATFORM-MARKER-4410 lead@private.example"),
    );
  },
});

interface NightLog {
  readonly organizationCutoffs: Map<OrganizationId, Date[]>;
  readonly platformCutoffs: Date[];
  readonly order: string[];
  readonly organizationLines: OrganizationPruneLine[];
  readonly platformLines: PlatformPruneLine[];
}

/** One store for each organization for the night, as the route keeps them: a store made at each step would be a new one. */
function memoized(
  make: (organization: OrganizationId) => PruneStore,
): PruneEveryOrganizationRequest["storeOf"] {
  const made = new Map<OrganizationId, PruneStore>();
  return (organization) => {
    const existing = made.get(organization);
    if (existing !== undefined) return existing;
    const store = make(organization);
    made.set(organization, store);
    return store;
  };
}

function nightOver(options: {
  readonly instant?: Date;
  readonly organizations?: readonly FakeOrganization[];
  readonly scriptOf?: (organization: OrganizationId) => Script;
  readonly platform?: Script;
  readonly directory?: PruneEveryOrganizationRequest["directory"];
  readonly storeOf?: PruneEveryOrganizationRequest["storeOf"];
}) {
  const log: NightLog = {
    organizationCutoffs: new Map(),
    platformCutoffs: [],
    order: [],
    organizationLines: [],
    platformLines: [],
  };
  const organizations = options.organizations ?? ORGANIZATIONS;
  const makeStore = (organization: OrganizationId): PruneStore => {
    const script = options.scriptOf?.(organization) ?? removing(0);
    const cutoffs: Date[] = [];
    log.organizationCutoffs.set(organization, cutoffs);
    return {
      pruneExpired: (cutoff) => {
        cutoffs.push(cutoff);
        log.order.push(`organization ${String(organization)}`);
        return script.answer(cutoffs.length);
      },
      totalsOfWindow: () =>
        Promise.resolve({ buckets: 0, aboveFigure: 0, largestCount: 0 }),
    };
  };
  const platform = options.platform ?? removing(0);
  const request: PruneEveryOrganizationRequest = {
    directory:
      options.directory ??
      new FakeOrganizationDirectory({ organizations, domains: [] }),
    storeOf: options.storeOf ?? memoized(makeStore),
    instant: options.instant ?? NIGHT,
    report: (line) => log.organizationLines.push(line),
    platform: {
      store: {
        pruneExpired: (cutoff: Date) => {
          log.platformCutoffs.push(cutoff);
          log.order.push("platform");
          return platform.answer(log.platformCutoffs.length);
        },
      },
      report: (line: PlatformPruneLine) => log.platformLines.push(line),
    },
    signUps: QUIET_SIGNUP_PRUNE_TARGET,
  };
  return { run: () => pruneEveryOrganization(request), log };
}

describe("the platform step fails at each of its 25 steps", () => {
  it.each(Array.from({ length: STEP_COUNT }, (_unused, index) => index + 1))(
    "at step %i: ends there, owns up to the rows the steps before it removed, writes one line of four numbers and a name, and leaves the organizations as a night whose platform step removed nothing",
    async (failingStep) => {
      const withoutPlatform = nightOver({
        platform: removing(0),
        scriptOf: () => removing(2),
      });
      const baseline = await withoutPlatform.run();
      const night = nightOver({
        scriptOf: () => removing(2),
        platform: failingAt(
          failingStep,
          3,
          failingStep % 2 === 0 ? "throw" : "reject",
        ),
      });

      const outcome = await night.run();

      expect(night.log.platformCutoffs).toHaveLength(failingStep);
      expect(outcome.platform).toEqual({
        status: "failed",
        removedAtLeast: 3 * (failingStep - 1),
      });
      expect(outcome.status).toBe("failed");
      expect(outcome.organizations).toEqual(baseline.organizations);
      expect(outcome.removedAtLeast).toBe(
        baseline.removedAtLeast + 3 * (failingStep - 1),
      );
      expect(night.log.platformLines).toEqual([
        {
          event: "platform-rate-limit-prune-failed",
          step: failingStep,
          stepCount: STEP_COUNT,
          removedAtLeast: 3 * (failingStep - 1),
        },
      ]);
      expect(Object.keys(night.log.platformLines[0] ?? {}).sort()).toEqual([
        "event",
        "removedAtLeast",
        "step",
        "stepCount",
      ]);
      expect(JSON.stringify(night.log)).not.toMatch(/MARKER|private\.example/);
      expect(night.log.organizationLines).toEqual(
        withoutPlatform.log.organizationLines,
      );
    },
  );

  it("runs the platform step only after the last organization's last step, and never between them", async () => {
    const night = nightOver({});

    await night.run();

    const lastOrganization = Math.max(
      ...night.log.order.map((entry, index) =>
        entry === "platform" ? -1 : index,
      ),
    );
    const firstPlatform = night.log.order.indexOf("platform");
    expect(firstPlatform).toBe(lastOrganization + 1);
    expect(
      night.log.order.filter((entry) => entry === "platform"),
    ).toHaveLength(STEP_COUNT);
  });
});

describe("the cutoffs the platform step takes", () => {
  it("are the organizations' own, hour by hour from 25 hours before the clock to 1 hour before it, oldest first, over every instant", () => {
    return fc.assert(
      fc.asyncProperty(
        fc.date({
          min: new Date("2026-01-01T00:00:00Z"),
          max: new Date("2030-12-31T23:59:59Z"),
          noInvalidDate: true,
        }),
        async (instant) => {
          const night = nightOver({ instant });

          await night.run();

          const expected = Array.from(
            { length: STEP_COUNT },
            (_unused, index) =>
              new Date(instant.getTime() - (25 - index) * HOUR_MS),
          );
          expect(night.log.platformCutoffs).toEqual(expected);
          for (const cutoffs of night.log.organizationCutoffs.values()) {
            expect(cutoffs).toEqual(expected);
          }
        },
      ),
      { seed: 23_030_311, numRuns: 80 },
    );
  });
});

describe("what fails beside the platform step, or before it", () => {
  it("prunes the platform on a night whose directory cannot be read, and the night fails with the directory's line and none of the platform's", async () => {
    const night = nightOver({
      directory: {
        listOrganizations: () =>
          Promise.reject(new Error("DIRECTORY-MARKER-1")),
      },
    });

    const outcome = await night.run();

    expect(outcome.status).toBe("failed");
    expect(outcome.organizations).toEqual([]);
    expect(outcome.platform).toEqual({ status: "pruned", removedAtLeast: 0 });
    expect(night.log.platformCutoffs).toHaveLength(STEP_COUNT);
    expect(night.log.platformLines).toEqual([]);
    expect(night.log.organizationLines).toHaveLength(1);
    expect(JSON.stringify(night.log)).not.toContain("MARKER");
  });

  it("fails an organization whose store cannot be made, prunes the next, and still prunes the platform", async () => {
    const made: OrganizationId[] = [];
    const night = nightOver({
      storeOf: memoized((organization) => {
        if (organization === ACME.id) throw new Error("no connection for acme");
        made.push(organization);
        return {
          pruneExpired: () => Promise.resolve(1),
          totalsOfWindow: () =>
            Promise.resolve({ buckets: 0, aboveFigure: 0, largestCount: 0 }),
        };
      }),
      platform: removing(1),
    });

    const outcome = await night.run();

    expect(outcome.status).toBe("failed");
    expect(
      outcome.organizations.map(({ organizationId, status }) => [
        organizationId,
        status,
      ]),
    ).toEqual([
      [LEMNARIA.id, "pruned"],
      [ACME.id, "failed"],
      [BETA.id, "pruned"],
    ]);
    expect(made).toEqual([LEMNARIA.id, BETA.id]);
    expect(outcome.platform).toEqual({
      status: "pruned",
      removedAtLeast: STEP_COUNT,
    });
  });

  it("fails each organization at a step of its own while the platform step succeeds, and the failures are the organizations' alone", async () => {
    const night = nightOver({
      scriptOf: (organization) =>
        organization === LEMNARIA.id ? failingAt(7, 1, "reject") : removing(1),
      platform: removing(1),
    });

    const outcome = await night.run();

    expect(outcome.status).toBe("failed");
    expect(outcome.platform).toEqual({
      status: "pruned",
      removedAtLeast: STEP_COUNT,
    });
    expect(night.log.platformLines).toEqual([]);
    expect(night.log.organizationLines.map((line) => line.event)).toContain(
      "rate-limit-prune-failed",
    );
  });

  it("succeeds only when the organizations and the platform both do, and answers the sum of what each removed", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 5 }),
        fc.integer({ min: 0, max: 5 }),
        async (perOrganizationStep, perPlatformStep) => {
          const night = nightOver({
            scriptOf: () => removing(perOrganizationStep),
            platform: removing(perPlatformStep),
          });

          const outcome = await night.run();

          expect(outcome.status).toBe("pruned");
          expect(outcome.platform.removedAtLeast).toBe(
            perPlatformStep * STEP_COUNT,
          );
          expect(outcome.removedAtLeast).toBe(
            outcome.organizations.reduce(
              (total, { removedAtLeast }) => total + removedAtLeast,
              0,
            ) +
              perPlatformStep * STEP_COUNT,
          );
        },
      ),
      { seed: 23_030_312, numRuns: 40 },
    );
  });

  it("hands the organizations' lines no platform member and the platform's line no organization, whatever fails", async () => {
    const night = nightOver({
      scriptOf: (organization) =>
        organization === BETA.id ? failingAt(3, 1, "throw") : removing(1),
      platform: failingAt(9, 1, "reject"),
    });

    await night.run();

    for (const line of night.log.platformLines) {
      expect(Object.keys(line)).not.toContain("organizationId");
    }
    expect(JSON.stringify(night.log.organizationLines)).not.toContain(
      "platform",
    );
  });
});
