import { judgeSubdomain } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AVAILABILITY_QUESTION_DEADLINE_MS,
  judgeSignUpAvailability,
} from "@/lib/server/organization/signup-availability";
import type {
  SignUpAvailabilityPorts,
  SignUpHosts,
} from "@/lib/server/organization/signup-availability";
import type { SignUpAvailability } from "@/signup/signup-availability-answer";

import { fakeSignUpPorts } from "../../../support/fake-signup-availability-ports";

/**
 * M23 W5 early, adversarial: the availability answer. Never "available" when a port fails, hangs, answers something that is
 * not a boolean or throws before it returns; the precedence of invalid, reserved, taken and unanswerable; the names that
 * are written in capitals, with a dot or in punycode; no port asked where the answer is already known; and nothing in the
 * answer or in when it comes that tells more than its kind.
 */
const HOSTS: SignUpHosts = {
  tenantApex: "tenants.example.test",
  platformSignupHost: "join.tenants.example.test",
};

const answer = (
  candidate: unknown,
  ports: SignUpAvailabilityPorts = fakeSignUpPorts(),
  hosts: SignUpHosts = HOSTS,
) => judgeSignUpAvailability(candidate, hosts, ports);

type Port = "directory" | "held";
type Wire = (port: Port) => () => unknown;

function portsWith(wire: Wire): SignUpAvailabilityPorts {
  return {
    directory: {
      holdsSlugOrHost: wire("directory") as () => Promise<boolean>,
    },
    signUps: { isNameHeld: wire("held") as () => Promise<boolean> },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a port that answers something that is not a boolean", () => {
  const NOT_A_BOOLEAN: readonly (readonly [string, unknown])[] = [
    ["undefined", undefined],
    ["null", null],
    ["0", 0],
    ["1", 1],
    ["NaN", Number.NaN],
    ["the text true", "true"],
    ["the text false", "false"],
    ["an empty text", ""],
    ["a boxed true", Object(true)],
    ["a boxed false", Object(false)],
    ["an empty object", {}],
    ["an empty array", []],
    ["an array holding false", [false]],
    ["a function", () => false],
    ["a bigint", 0n],
    ["a row", { exists: false }],
  ];

  it.each(["directory", "held"] as const)(
    "is never `available` nor `taken` from the %s port alone, whatever it answers",
    async (port) => {
      for (const [name, value] of NOT_A_BOOLEAN) {
        const result = await answer(
          "acme",
          portsWith(
            (which) => () => Promise.resolve(which === port ? value : false),
          ),
        );

        expect(result, name).toEqual({ kind: "unanswerable" });
      }
    },
  );

  it("is `taken` when the other port says true, however strange this one is", async () => {
    for (const [name, value] of NOT_A_BOOLEAN) {
      const result = await answer(
        "acme",
        portsWith(
          (which) => () => Promise.resolve(which === "held" ? value : true),
        ),
      );

      expect(result, name).toEqual({ kind: "taken" });
    }
  });

  it("is told by a port that answers without a promise: a plain boolean counts, a plain nothing does not", async () => {
    expect(
      await answer(
        "acme",
        portsWith(() => () => false),
      ),
    ).toEqual({
      kind: "available",
    });
    expect(
      await answer(
        "acme",
        portsWith(() => () => true),
      ),
    ).toEqual({
      kind: "taken",
    });
    expect(
      await answer(
        "acme",
        portsWith(() => () => undefined),
      ),
    ).toEqual({
      kind: "unanswerable",
    });
  });

  it("is told by a thenable as by a promise, and a thenable that throws is a failure", async () => {
    const thenableOf = (value: boolean) => ({
      then: (resolve: (answer: boolean) => void) => {
        resolve(value);
      },
    });
    const brokenThenable = {
      then: () => {
        throw new Error("a thenable that throws");
      },
    };

    expect(
      await answer(
        "acme",
        portsWith(() => () => thenableOf(false)),
      ),
    ).toEqual({ kind: "available" });
    expect(
      await answer(
        "acme",
        portsWith(
          (which) => () => (which === "directory" ? brokenThenable : false),
        ),
      ),
    ).toEqual({ kind: "unanswerable" });
  });
});

describe("a port that fails", () => {
  const FAILURES: readonly (readonly [string, () => never])[] = [
    [
      "throws an error",
      () => {
        throw new Error("postgres://user:SECRET@host/db refused");
      },
    ],
    [
      "throws a text",
      () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw "a text";
      },
    ],
    [
      "throws nothing",
      () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw undefined;
      },
    ],
    [
      "throws null",
      () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw null;
      },
    ],
  ];

  it.each(["directory", "held"] as const)(
    "before it returns anything (%s) is `unanswerable`, with the other asked all the same",
    async (port) => {
      for (const [name, failure] of FAILURES) {
        const asked: Port[] = [];
        const ports = portsWith((which) => () => {
          asked.push(which);
          if (which === port) failure();
          return Promise.resolve(false);
        });

        expect(await answer("acme", ports), name).toEqual({
          kind: "unanswerable",
        });
        expect([...asked].sort(), name).toEqual(["directory", "held"]);
      }
    },
  );

  it("is `unanswerable` when a method is missing, a whole port is missing, or the ports are nothing", async () => {
    const whole = fakeSignUpPorts();

    for (const ports of [
      { directory: {}, signUps: whole.signUps },
      { directory: whole.directory, signUps: {} },
      { directory: undefined, signUps: whole.signUps },
      { directory: whole.directory, signUps: null },
      {},
    ]) {
      expect(
        await answer("acme", ports as unknown as SignUpAvailabilityPorts),
      ).toEqual({
        kind: "unanswerable",
      });
    }
  });

  it("is `unanswerable` when reaching the port throws (a getter), and never rejects", async () => {
    const ports = {
      get directory(): never {
        throw new Error("a getter that throws");
      },
      signUps: fakeSignUpPorts().signUps,
    } as unknown as SignUpAvailabilityPorts;

    expect(await answer("acme", ports)).toEqual({ kind: "unanswerable" });
  });

  it("leaves nothing unhandled behind: every rejection is taken, whether the rest answer or not", async () => {
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", record);
    try {
      for (let rejecting = 0; rejecting < 4; rejecting += 1) {
        const ports = portsWith((which) => () => {
          const index = ["directory", "held"].indexOf(which);
          return (rejecting >> index) & 1
            ? Promise.reject(new Error(`${which} failed`))
            : Promise.resolve(false);
        });
        await answer("acme", ports);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      process.off("unhandledRejection", record);
    }

    expect(unhandled).toEqual([]);
  });

  it("says nothing of why: the answer holds its kind and no text of the failure", async () => {
    const result = await answer(
      "acme",
      portsWith(
        (which) => () =>
          which === "directory"
            ? Promise.reject(
                new Error("postgres://user:SECRET@host/db refused"),
              )
            : Promise.resolve(false),
      ),
    );

    expect(Object.keys(result)).toEqual(["kind"]);
    expect(JSON.stringify(result)).not.toContain("SECRET");
  });

  it("leaves the cause nowhere the caller can read it: nothing is written, and the answer carries none (the route must log what it asks, since it cannot learn which port failed)", async () => {
    const written = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const warned = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);

    const result = await answer(
      "acme",
      portsWith(
        (which) => () =>
          which === "directory"
            ? Promise.reject(new Error("directory failed"))
            : Promise.resolve(false),
      ),
    );

    expect(result).toEqual({ kind: "unanswerable" });
    expect(written).not.toHaveBeenCalled();
    expect(warned).not.toHaveBeenCalled();
  });
});

describe("a port that never answers", () => {
  const never = () => new Promise<boolean>(() => undefined);

  it("is `unanswerable` once the deadline has passed, and never read as available, however long the wait", async () => {
    vi.useFakeTimers();
    const ports = portsWith((which) =>
      which === "directory" ? never : () => Promise.resolve(false),
    );
    let settled: SignUpAvailability | undefined;
    void answer("acme", ports).then((result) => {
      settled = result;
    });

    await vi.advanceTimersByTimeAsync(AVAILABILITY_QUESTION_DEADLINE_MS - 1);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(10 * 60_000);

    expect(settled).toEqual({ kind: "unanswerable" });
  });

  it("is still `taken` for a name another port says is in use, when the slow port is the store or the directory", async () => {
    vi.useFakeTimers();
    for (const slow of ["held", "directory"] as const) {
      const ports = portsWith((which) =>
        which === slow ? never : () => Promise.resolve(true),
      );
      let settled: SignUpAvailability | undefined;
      void answer("acme", ports).then((result) => {
        settled = result;
      });

      await vi.advanceTimersByTimeAsync(2 * AVAILABILITY_QUESTION_DEADLINE_MS);

      expect(settled, slow).toEqual({ kind: "taken" });
    }
  });

  it("takes no longer than a deadline for each of the two questions", async () => {
    vi.useFakeTimers();
    const ports = portsWith(() => never);
    let settledAt: number | undefined;
    const started = Date.now();
    void answer("acme", ports).then(() => {
      settledAt = Date.now() - started;
    });

    await vi.advanceTimersByTimeAsync(4 * AVAILABILITY_QUESTION_DEADLINE_MS);

    expect(settledAt).toBe(2 * AVAILABILITY_QUESTION_DEADLINE_MS);
  });

  it("answers a name that needs no port at once, hanging ports or not", async () => {
    const hanging = portsWith(
      () => () => new Promise<boolean>(() => undefined),
    );

    expect(await answer("ADMIN", hanging)).toEqual({ kind: "reserved" });
    expect(await answer("a", hanging)).toEqual({ kind: "invalid" });
    expect(await answer(undefined, hanging)).toEqual({ kind: "invalid" });
    expect(await answer("join", hanging)).toEqual({ kind: "reserved" });
  });
});

describe("what comes first", () => {
  type PortState = "true" | "false" | "rejects" | "nonsense";
  const STATES: readonly PortState[] = ["true", "false", "rejects", "nonsense"];

  function wiredWith(
    states: Record<Port, PortState>,
    asked: string[],
  ): SignUpAvailabilityPorts {
    return portsWith((which) => () => {
      asked.push(which);
      switch (states[which]) {
        case "true":
          return Promise.resolve(true);
        case "false":
          return Promise.resolve(false);
        case "rejects":
          return Promise.reject(new Error(`${which} failed`));
        case "nonsense":
          return Promise.resolve("maybe");
      }
    });
  }

  function expectedFor(states: Record<Port, PortState>): SignUpAvailability {
    const all = Object.values(states);
    if (all.includes("true")) return { kind: "taken" };
    return all.every((state) => state === "false")
      ? { kind: "available" }
      : { kind: "unanswerable" };
  }

  it("is, for a name the rule accepts, taken over unanswerable over available, for every one of the 16 states of the two ports", async () => {
    for (const directory of STATES) {
      for (const held of STATES) {
        const states = { directory, held };
        const asked: string[] = [];

        const result = await answer("acme", wiredWith(states, asked));

        expect(result, JSON.stringify(states)).toEqual(expectedFor(states));
        expect(asked.sort(), JSON.stringify(states)).toEqual([
          "directory",
          "held",
        ]);
      }
    }
  });

  it("is invalid or reserved, with no port asked, for every state of the ports, when the name is not one the rule accepts", async () => {
    const names: readonly (readonly [string, SignUpAvailability])[] = [
      ["", { kind: "invalid" }],
      ["ab", { kind: "invalid" }],
      ["ACME", { kind: "invalid" }],
      ["Acme", { kind: "invalid" }],
      ["acme.", { kind: "invalid" }],
      ["xn--acme", { kind: "invalid" }],
      ["ac--me", { kind: "invalid" }],
      ["admin", { kind: "reserved" }],
      ["ADMIN", { kind: "reserved" }],
      ["RO", { kind: "reserved" }],
      ["join", { kind: "reserved" }],
    ];

    for (const [name, expected] of names) {
      for (const state of STATES) {
        const asked: string[] = [];

        const result = await answer(
          name,
          wiredWith({ directory: state, held: state }, asked),
        );

        expect(result, `${name} ${state}`).toEqual(expected);
        expect(asked, `${name} ${state}`).toEqual([]);
      }
    }
  });

  it("is reserved, and not taken, for the sign-up host's name even when an organization holds it", async () => {
    const ports = fakeSignUpPorts({
      organizationSlugs: ["join"],
      mappedHosts: ["join.tenants.example.test"],
    });

    expect(await answer("join", ports)).toEqual({ kind: "reserved" });
    expect(ports.asked).toEqual([]);
  });

  it("is invalid for text that is not text, with nothing asked and nothing thrown", async () => {
    const hostile = [
      undefined,
      null,
      0,
      12n,
      true,
      {},
      [],
      ["acme"],
      Object("acme"),
      { toString: () => "acme" },
      Symbol("acme"),
      () => "acme",
      new Proxy(
        {},
        {
          get() {
            throw new Error("a proxy that refuses every read");
          },
        },
      ),
    ];

    for (const candidate of hostile) {
      const ports = fakeSignUpPorts();

      expect(await answer(candidate, ports)).toEqual({ kind: "invalid" });
      expect(ports.asked).toEqual([]);
    }
  });
});

describe("the name as it is written", () => {
  const WRITTEN: readonly (readonly [string, SignUpAvailability["kind"]])[] = [
    ["acme", "available"],
    ["ACME", "invalid"],
    ["Acme", "invalid"],
    ["acme.", "invalid"],
    ["ACME.", "invalid"],
    [".acme", "invalid"],
    [" acme", "invalid"],
    ["acme ", "invalid"],
    ["acme\n", "invalid"],
    ["acme.tenants.example.test", "invalid"],
    ["xn--acme", "invalid"],
    ["xn--80ak6aa92e", "invalid"],
    ["XN--ACME", "invalid"],
    ["\u0430cme", "invalid"],
    ["\uff41cme", "invalid"],
    ["acm\u0435", "invalid"],
    ["ac\u200bme", "invalid"],
    ["Admin", "reserved"],
    ["admin.", "invalid"],
    ["ADMIN.", "invalid"],
  ];

  it.each(WRITTEN)(
    "%j is %s, and the directory is asked only when it is available or taken",
    async (written, kind) => {
      const ports = fakeSignUpPorts({ organizationSlugs: ["acme"] });

      const result = await answer(written, ports);

      expect(result.kind).toBe(written === "acme" ? "taken" : kind);
      expect(ports.asked.length).toBe(written === "acme" ? 2 : 0);
    },
  );

  it("never lets a name written another way find the taken organization: it is judged as typed, so the capital, the dot and the punycode are all `invalid`", async () => {
    const ports = fakeSignUpPorts({
      organizationSlugs: ["acme", "xn--acme"],
      mappedHosts: ["acme.tenants.example.test"],
    });

    for (const written of [
      "ACME",
      "Acme",
      "acme.",
      "xn--acme",
      "acme.tenants.example.test",
    ]) {
      expect(await answer(written, ports), written).toEqual({
        kind: "invalid",
      });
    }
    expect(ports.asked).toEqual([]);
  });

  it("agrees with the shape rule for any text: no port is asked unless the rule accepts the name and it is not the sign-up host", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: "binary", maxLength: 50 }),
        async (typed) => {
          const ports = fakeSignUpPorts();

          const result = await answer(typed, ports);
          const rule = judgeSubdomain(typed);

          if (!rule.ok) {
            expect(result).toEqual({ kind: rule.code });
            expect(ports.asked).toEqual([]);
          } else if (
            `${rule.slug}.${HOSTS.tenantApex}` === HOSTS.platformSignupHost
          ) {
            expect(result).toEqual({ kind: "reserved" });
            expect(ports.asked).toEqual([]);
          } else {
            expect(result).toEqual({ kind: "available" });
            expect(ports.asked).toEqual([
              `held: ${rule.slug}`,
              `directory: ${rule.slug} ${rule.slug}.${HOSTS.tenantApex}`,
            ]);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("asks the sign-up rows first, about the name as the slug, then the directory, about the slug and the whole host in one question, never the other way round", async () => {
    const ports = fakeSignUpPorts();

    await answer("acme-kitchens", ports);

    expect(ports.asked).toEqual([
      "held: acme-kitchens",
      "directory: acme-kitchens acme-kitchens.tenants.example.test",
    ]);
  });
});

describe("the sign-up host", () => {
  it("is compared as a whole host: the same first label under the apex, and nothing else, is reserved", async () => {
    const taken = fakeSignUpPorts();

    expect(await answer("join", taken, HOSTS)).toEqual({ kind: "reserved" });
    expect(
      await answer("join", taken, {
        ...HOSTS,
        platformSignupHost: "join.other.example.test",
      }),
    ).toEqual({ kind: "available" });
    expect(await answer("joined", taken, HOSTS)).toEqual({ kind: "available" });
    expect(
      await answer("join", taken, {
        ...HOSTS,
        platformSignupHost: "tenants.example.test",
      }),
    ).toEqual({ kind: "available" });
  });

  it("compares hosts as they are handed in, so a host that was not lower-cased by its reader would let its own name through (the readers refuse a capital, so this cannot arrive from the environment)", async () => {
    const result = await answer("join", fakeSignUpPorts(), {
      ...HOSTS,
      platformSignupHost: "JOIN.tenants.example.test",
    });

    expect(result).toEqual({ kind: "available" });
  });

  it("does not defend itself from an apex that is missing: it would ask for a host called `acme.undefined` and answer `available` (the caller refuses before it asks)", async () => {
    const ports = fakeSignUpPorts();

    const result = await answer("acme", ports, {
      tenantApex: undefined as unknown as string,
      platformSignupHost: "join.tenants.example.test",
    });

    expect(result).toEqual({ kind: "available" });
    expect(ports.asked).toContain("directory: acme acme.undefined");
  });
});

describe("what the answer and its timing tell", () => {
  const LATENCIES: Record<Port, number> = { directory: 20, held: 30 };
  // The store is asked first and the directory after it has settled, so the wait is the store's and then the
  // directory's, and both are asked whatever the first said.
  const WAIT_IN_MS = LATENCIES.held + LATENCIES.directory;

  it("takes as long for a taken name as for a free one, and as long for each source of `taken`: the store's wait and then the directory's, always", async () => {
    for (let truths = 0; truths < 4; truths += 1) {
      vi.useFakeTimers();
      const ports = portsWith(
        (which) => () =>
          new Promise<boolean>((resolve) => {
            setTimeout(() => {
              resolve(
                Boolean((truths >> ["directory", "held"].indexOf(which)) & 1),
              );
            }, LATENCIES[which]);
          }),
      );
      let settledAt: number | undefined;
      const started = Date.now();
      void answer("acme", ports).then(() => {
        settledAt = Date.now() - started;
      });

      await vi.advanceTimersByTimeAsync(WAIT_IN_MS - 1);
      expect(settledAt, `truths ${String(truths)} early`).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);

      expect(settledAt, `truths ${String(truths)}`).toBe(WAIT_IN_MS);
      vi.useRealTimers();
    }
  });

  it("starts the store's question alone in the first turn, and the directory's once the store has settled", async () => {
    const starts: string[] = [];
    let answerHeld: (value: boolean) => void = () => undefined;
    const ports = portsWith((which) => () => {
      starts.push(which);
      return which === "held"
        ? new Promise<boolean>((resolve) => {
            answerHeld = resolve;
          })
        : Promise.resolve(false);
    });

    const pending = answer("acme", ports);
    await Promise.resolve();

    expect(starts).toEqual(["held"]);
    answerHeld(false);
    await pending;
    expect(starts).toEqual(["held", "directory"]);
  });

  it("answers with its kind and nothing else, for every kind", async () => {
    const results = [
      await answer("acme"),
      await answer("acme", fakeSignUpPorts({ organizationSlugs: ["acme"] })),
      await answer("ADMIN"),
      await answer("A"),
      await answer(
        "acme",
        portsWith(() => () => Promise.reject(new Error("failed"))),
      ),
    ];

    expect(results.map((result) => Object.keys(result))).toEqual(
      results.map(() => ["kind"]),
    );
  });

  it("tells the same of a name taken as an organization, as a mapped host and as a held name: `taken`, with no source", async () => {
    const worlds = [
      { organizationSlugs: ["acme"] },
      { mappedHosts: ["acme.tenants.example.test"] },
      {
        signUps: [
          {
            slug: "acme",
            expiresAtMs: Date.UTC(2026, 11, 24),
            isConsumed: false,
          },
        ],
      },
    ];

    const results = await Promise.all(
      worlds.map((world) => answer("acme", fakeSignUpPorts(world))),
    );

    expect(results).toEqual([
      { kind: "taken" },
      { kind: "taken" },
      { kind: "taken" },
    ]);
  });

  it("keeps no state between calls: two answers at once, for two names and two worlds, do not mix", async () => {
    const [first, second] = await Promise.all([
      answer("acme", fakeSignUpPorts({ organizationSlugs: ["acme"] })),
      answer("other", fakeSignUpPorts()),
    ]);

    expect(first).toEqual({ kind: "taken" });
    expect(second).toEqual({ kind: "available" });
  });
});
