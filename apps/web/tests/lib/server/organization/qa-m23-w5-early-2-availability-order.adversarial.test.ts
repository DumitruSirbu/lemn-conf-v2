import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import { judgeSignUpAvailability } from "@/lib/server/organization/signup-availability";
import type {
  SignUpAvailabilityPorts,
  SignUpHosts,
} from "@/lib/server/organization/signup-availability";
import type { SignUpAvailability } from "@/signup/signup-availability-answer";

/**
 * M23 W5 early, second pass, adversarial: the order of the availability answer (the sign-up store first, the directory's
 * two questions after it has settled) held against a model of a provisioning commit, and what the added wait tells a
 * visitor.
 *
 * The model. A name is in use at every moment: before the commit a live sign-up row holds it, and the commit (one
 * transaction, which the batch's statements make) consumes that row and creates the organization and its host in the
 * same instant. So at no instant is the name free, and no answer may be `available`, whenever the commit lands between
 * or around the reads, and whether a read sees the world as it was when the question was asked or as it is when the
 * answer is made.
 */
const HOSTS: SignUpHosts = {
  tenantApex: "tenants.example.test",
  platformSignupHost: "join.tenants.example.test",
};
const NAME = "acme";

type Port = "held" | "slug" | "host";
type ReadsWorldAt = "the question" | "the answer";
type Judge = (
  candidate: unknown,
  hosts: SignUpHosts,
  ports: SignUpAvailabilityPorts,
) => Promise<SignUpAvailability>;

interface Scenario {
  readonly latencies: Readonly<Record<Port, number>>;
  readonly commitAtMs: number;
  readonly readsWorldAt: ReadsWorldAt;
  readonly failing: ReadonlySet<Port>;
}

/** The pre-change order, kept here as the fault the model must catch: the three questions at once, directory first. */
const judgeInTheOldOrder: Judge = async (_candidate, hosts, ports) => {
  const host = `${NAME}.${hosts.tenantApex}`;
  const answers = await Promise.allSettled([
    (async () => ports.directory.hasOrganizationWithSlug(NAME))(),
    (async () => ports.directory.hasMappedHost(host))(),
    (async () => ports.signUps.isNameHeld(NAME))(),
  ]);
  if (answers.some((a) => a.status === "fulfilled" && a.value)) {
    return { kind: "taken" };
  }
  return answers.every((a) => a.status === "fulfilled" && !a.value)
    ? { kind: "available" }
    : { kind: "unanswerable" };
};

function portsInAWorld(
  scenario: Scenario,
  world: { isCommitted: boolean },
): SignUpAvailabilityPorts {
  const ask = (port: Port, truthNow: () => boolean) => () => {
    const atTheQuestion = truthNow();
    return new Promise<boolean>((resolve, reject) => {
      setTimeout(() => {
        if (scenario.failing.has(port)) {
          reject(new Error(`${port} failed`));
          return;
        }
        resolve(
          scenario.readsWorldAt === "the question" ? atTheQuestion : truthNow(),
        );
      }, scenario.latencies[port]);
    });
  };
  return {
    directory: {
      hasOrganizationWithSlug: ask("slug", () => world.isCommitted),
      hasMappedHost: ask("host", () => world.isCommitted),
    },
    signUps: { isNameHeld: ask("held", () => !world.isCommitted) },
  };
}

async function answerUnder(
  scenario: Scenario,
  judge: Judge,
): Promise<SignUpAvailability> {
  vi.useFakeTimers();
  try {
    const world = { isCommitted: false };
    setTimeout(() => {
      world.isCommitted = true;
    }, scenario.commitAtMs);
    let result: SignUpAvailability | undefined;
    void judge(NAME, HOSTS, portsInAWorld(scenario, world)).then((answer) => {
      result = answer;
    });
    await vi.advanceTimersByTimeAsync(1_000);
    if (result === undefined) throw new Error("the answer never came");
    return result;
  } finally {
    vi.useRealTimers();
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const LATENCY_STEPS = [0, 3, 7] as const;
const READS: readonly ReadsWorldAt[] = ["the question", "the answer"];

function* everyCommitMoment(): Generator<Scenario> {
  for (const held of LATENCY_STEPS) {
    for (const slug of LATENCY_STEPS) {
      for (const host of LATENCY_STEPS) {
        for (let commitAtMs = 0; commitAtMs <= 24; commitAtMs += 1) {
          for (const readsWorldAt of READS) {
            yield {
              latencies: { held, slug, host },
              commitAtMs,
              readsWorldAt,
              failing: new Set<Port>(),
            };
          }
        }
      }
    }
  }
}

describe("a provisioning commit at every moment between and around the reads", () => {
  it("never yields available, and always yields taken, for 27 latency triples x 25 commit moments x 2 ways of reading", async () => {
    const wrong: string[] = [];
    let tried = 0;

    for (const scenario of everyCommitMoment()) {
      tried += 1;
      const result = await answerUnder(scenario, judgeSignUpAvailability);
      if (result.kind !== "taken") {
        wrong.push(
          `${JSON.stringify({ ...scenario, failing: [] })} ${result.kind}`,
        );
      }
    }

    expect(tried).toBe(27 * 25 * 2);
    expect(wrong).toEqual([]);
  });

  it("catches the old order: the same sweep finds a commit moment at which a name in use was answered available", async () => {
    const available: string[] = [];

    for (const scenario of everyCommitMoment()) {
      const result = await answerUnder(scenario, judgeInTheOldOrder);
      if (result.kind === "available")
        available.push(JSON.stringify(scenario.commitAtMs));
    }

    expect(available.length).toBeGreaterThan(0);
  });

  it("never yields available when a port fails or the commit lands anywhere, for generated latencies and any set of failing ports", async () => {
    const failingSets = fc.subarray<Port>(["held", "slug", "host"]);
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          held: fc.integer({ min: 0, max: 60 }),
          slug: fc.integer({ min: 0, max: 60 }),
          host: fc.integer({ min: 0, max: 60 }),
        }),
        fc.integer({ min: 0, max: 200 }),
        fc.constantFrom(...READS),
        failingSets,
        async (latencies, commitAtMs, readsWorldAt, failing) => {
          const result = await answerUnder(
            { latencies, commitAtMs, readsWorldAt, failing: new Set(failing) },
            judgeSignUpAvailability,
          );

          expect(result.kind).not.toBe("available");
          if (failing.length === 0) expect(result.kind).toBe("taken");
        },
      ),
      { numRuns: 400 },
    );
  });
});

describe("a store that hangs, fails, or answers late", () => {
  const settle = async (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it("leaves the answer pending while the store hangs, and the directory is not asked yet (the deadline is the caller's)", async () => {
    vi.useFakeTimers();
    const asked: Port[] = [];
    const ports: SignUpAvailabilityPorts = {
      directory: {
        hasOrganizationWithSlug: () => {
          asked.push("slug");
          return Promise.resolve(false);
        },
        hasMappedHost: () => {
          asked.push("host");
          return Promise.resolve(false);
        },
      },
      signUps: {
        isNameHeld: () => {
          asked.push("held");
          return new Promise<boolean>(() => undefined);
        },
      },
    };
    let result: SignUpAvailability | undefined;
    void judgeSignUpAvailability(NAME, HOSTS, ports).then((answer) => {
      result = answer;
    });

    await settle(60 * 60_000);

    expect(result).toBeUndefined();
    expect(asked).toEqual(["held"]);
  });

  it("answers taken when the store answers late, after the directory would have answered, and the wait is the sum and not the slower", async () => {
    vi.useFakeTimers();
    const after = (ms: number, value: boolean) =>
      new Promise<boolean>((resolve) => {
        setTimeout(() => {
          resolve(value);
        }, ms);
      });
    const ports: SignUpAvailabilityPorts = {
      directory: {
        hasOrganizationWithSlug: () => after(100, false),
        hasMappedHost: () => after(100, false),
      },
      signUps: { isNameHeld: () => after(5_000, true) },
    };
    const started = Date.now();
    let settledAt: number | undefined;
    let result: SignUpAvailability | undefined;
    void judgeSignUpAvailability(NAME, HOSTS, ports).then((answer) => {
      result = answer;
      settledAt = Date.now() - started;
    });

    await settle(6_000);

    expect(result).toEqual({ kind: "taken" });
    expect(settledAt).toBe(5_100);
  });

  it("asks the directory after a store that rejects, and answers taken if the directory has the name, unanswerable if it has not", async () => {
    const worldWith = (isInDirectory: boolean): SignUpAvailabilityPorts => ({
      directory: {
        hasOrganizationWithSlug: () => Promise.resolve(isInDirectory),
        hasMappedHost: () => Promise.resolve(false),
      },
      signUps: { isNameHeld: () => Promise.reject(new Error("store down")) },
    });

    expect(await judgeSignUpAvailability(NAME, HOSTS, worldWith(true))).toEqual(
      { kind: "taken" },
    );
    expect(
      await judgeSignUpAvailability(NAME, HOSTS, worldWith(false)),
    ).toEqual({ kind: "unanswerable" });
  });

  it("asks the directory's two questions in one turn after the store, so one of them never waits for the other", async () => {
    vi.useFakeTimers();
    const startedAt: Record<string, number> = {};
    const after = (ms: number, value: boolean) =>
      new Promise<boolean>((resolve) => {
        setTimeout(() => {
          resolve(value);
        }, ms);
      });
    const ports: SignUpAvailabilityPorts = {
      directory: {
        hasOrganizationWithSlug: () => {
          startedAt.slug = Date.now();
          return after(40, false);
        },
        hasMappedHost: () => {
          startedAt.host = Date.now();
          return after(10, false);
        },
      },
      signUps: { isNameHeld: () => after(25, false) },
    };
    const begun = Date.now();
    void judgeSignUpAvailability(NAME, HOSTS, ports);

    await settle(200);

    expect(startedAt).toEqual({ slug: begun + 25, host: begun + 25 });
  });

  it("leaves no unhandled rejection behind when the store rejects after the directory has been asked and rejects too", async () => {
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", record);
    try {
      const ports: SignUpAvailabilityPorts = {
        directory: {
          hasOrganizationWithSlug: () => Promise.reject(new Error("slug")),
          hasMappedHost: () => Promise.reject(new Error("host")),
        },
        signUps: { isNameHeld: () => Promise.reject(new Error("held")) },
      };

      expect(await judgeSignUpAvailability(NAME, HOSTS, ports)).toEqual({
        kind: "unanswerable",
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      process.off("unhandledRejection", record);
    }

    expect(unhandled).toEqual([]);
  });
});

describe("what the added wait tells a visitor", () => {
  // From 1 ms: the fake clock reads a 0 ms timer as 1 ms, which would show as a wait the code did not add.
  async function waitedFor(
    latencies: Record<Port, number>,
    truths: Record<Port, boolean>,
    failing: ReadonlySet<Port>,
  ): Promise<number> {
    vi.useFakeTimers();
    try {
      const answerAfter = (port: Port) => () =>
        new Promise<boolean>((resolve, reject) => {
          setTimeout(() => {
            if (failing.has(port)) reject(new Error(port));
            else resolve(truths[port]);
          }, latencies[port]);
        });
      const ports: SignUpAvailabilityPorts = {
        directory: {
          hasOrganizationWithSlug: answerAfter("slug"),
          hasMappedHost: answerAfter("host"),
        },
        signUps: { isNameHeld: answerAfter("held") },
      };
      const started = Date.now();
      let settledAt: number | undefined;
      void judgeSignUpAvailability(NAME, HOSTS, ports).then(() => {
        settledAt = Date.now() - started;
      });
      await vi.advanceTimersByTimeAsync(1_000);
      if (settledAt === undefined) throw new Error("the answer never came");
      return settledAt;
    } finally {
      vi.useRealTimers();
    }
  }

  it("is the store's wait plus the slower directory question, whatever the answers are and whichever ports fail: held, taken, free and failed are told apart by nothing", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          held: fc.integer({ min: 1, max: 80 }),
          slug: fc.integer({ min: 1, max: 80 }),
          host: fc.integer({ min: 1, max: 80 }),
        }),
        fc.record({
          held: fc.boolean(),
          slug: fc.boolean(),
          host: fc.boolean(),
        }),
        fc.subarray<Port>(["held", "slug", "host"]),
        async (latencies, truths, failing) => {
          const waited = await waitedFor(latencies, truths, new Set(failing));

          expect(waited).toBe(
            latencies.held + Math.max(latencies.slug, latencies.host),
          );
        },
      ),
      { numRuns: 300 },
    );
  });

  it("asks all three questions of a held name, a taken one and a free one alike: a `true` from the store ends nothing early", async () => {
    for (const heldIsTrue of [true, false]) {
      const asked: Port[] = [];
      const ports: SignUpAvailabilityPorts = {
        directory: {
          hasOrganizationWithSlug: () => {
            asked.push("slug");
            return Promise.resolve(false);
          },
          hasMappedHost: () => {
            asked.push("host");
            return Promise.resolve(false);
          },
        },
        signUps: {
          isNameHeld: () => {
            asked.push("held");
            return Promise.resolve(heldIsTrue);
          },
        },
      };

      await judgeSignUpAvailability(NAME, HOSTS, ports);

      expect(asked, String(heldIsTrue)).toEqual(["held", "slug", "host"]);
    }
  });

  it("answers a name the rule refuses at once, with no wait to tell it from a free name by (it is known without a port)", async () => {
    vi.useFakeTimers();
    const ports: SignUpAvailabilityPorts = {
      directory: {
        hasOrganizationWithSlug: () => new Promise<boolean>(() => undefined),
        hasMappedHost: () => new Promise<boolean>(() => undefined),
      },
      signUps: { isNameHeld: () => new Promise<boolean>(() => undefined) },
    };
    let result: SignUpAvailability | undefined;
    void judgeSignUpAvailability("ADMIN", HOSTS, ports).then((answer) => {
      result = answer;
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(result).toEqual({ kind: "reserved" });
  });
});
