import { judgeSubdomain } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AVAILABILITY_QUESTION_DEADLINE_MS,
  judgeSignUpAvailability,
} from "@/lib/server/organization/signup-availability";
import type { SignUpHosts } from "@/lib/server/organization/signup-availability";

import { fakeSignUpPorts } from "../../../support/fake-signup-availability-ports";
import { readSource } from "../server-source-support";

// The availability answer of the sign-up form (parent plan 5.3 item 2, W5-1): the shape and reserved words are
// `judgeSubdomain`'s; a name is taken by an existing slug, a held name or an existing host; the sign-up host is reserved by
// whole host; a port that fails is never "available".
const NOW_MS = Date.UTC(2026, 11, 23);
const HOURS = 3_600_000;
const HOSTS: SignUpHosts = {
  tenantApex: "tenants.example.test",
  platformSignupHost: "zzsignup.tenants.example.test",
};

const answer = (candidate: unknown, ports = fakeSignUpPorts(), hosts = HOSTS) =>
  judgeSignUpAvailability(candidate, hosts, ports);

describe("the answers", () => {
  it("is available for a name nobody has", async () => {
    expect(await answer("freshname")).toEqual({ kind: "available" });
  });

  it.each([
    ["an existing organization's slug", { organizationSlugs: ["acme"] }],
    [
      "a host already mapped as <name>.<apex>",
      { mappedHosts: ["acme.tenants.example.test"] },
    ],
    [
      "an unexpired sign-up's name",
      {
        signUps: [
          { slug: "acme", expiresAtMs: NOW_MS + HOURS, isConsumed: false },
        ],
      },
    ],
  ])("is taken for %s", async (_name, world) => {
    expect(await answer("acme", fakeSignUpPorts(world))).toEqual({
      kind: "taken",
    });
  });

  it("is available for the name of an expired sign-up, and for a consumed one the directory will answer for", async () => {
    const ports = fakeSignUpPorts({
      signUps: [
        { slug: "oldname", expiresAtMs: NOW_MS - 1, isConsumed: false },
        { slug: "doneone", expiresAtMs: NOW_MS + HOURS, isConsumed: true },
      ],
    });

    expect(await answer("oldname", ports)).toEqual({ kind: "available" });
    expect(await answer("doneone", ports)).toEqual({ kind: "available" });
  });

  it("is reserved by the list's words in any case, and invalid by the shape, exactly as the domain judges them", async () => {
    expect(await answer("admin")).toEqual({ kind: "reserved" });
    expect(await answer("ADMIN")).toEqual({ kind: "reserved" });
    expect(await answer("Acme")).toEqual({ kind: "invalid" });
    expect(await answer("ab")).toEqual({ kind: "invalid" });
    expect(await answer("xn--abc")).toEqual({ kind: "invalid" });
    expect(await answer(undefined)).toEqual({ kind: "invalid" });
    expect(await answer(" acme ")).toEqual({ kind: "invalid" });
  });

  it("is reserved when <name>.<apex> is the sign-up host, by whole host, and asks no port", async () => {
    expect(judgeSubdomain("zzsignup").ok).toBe(true);
    const ports = fakeSignUpPorts();

    expect(await answer("zzsignup", ports)).toEqual({ kind: "reserved" });
    expect(ports.asked).toEqual([]);
  });

  it("compares whole hosts: the same label under another apex, or a longer name, is not the sign-up host", async () => {
    const other: SignUpHosts = {
      ...HOSTS,
      platformSignupHost: "zzsignup.elsewhere.test",
    };

    expect(await answer("zzsignup", fakeSignUpPorts(), other)).toEqual({
      kind: "available",
    });
    expect(await answer("zzsignup2")).toEqual({ kind: "available" });
  });

  it("asks no port for an invalid or a reserved name", async () => {
    const ports = fakeSignUpPorts();

    for (const candidate of ["Acme", "admin", "", "a", 7, null])
      await answer(candidate, ports);

    expect(ports.asked).toEqual([]);
  });

  it("asks the directory one question, by slug and by whole host together, and the store by slug", async () => {
    const ports = fakeSignUpPorts();

    await answer("acme", ports);

    expect(ports.asked).toEqual([
      "held: acme",
      "directory: acme acme.tenants.example.test",
    ]);
  });
});

describe("the order of the questions", () => {
  it("asks the name store first, and the directory only after the store has answered", async () => {
    const events: string[] = [];
    let answerHeld: (held: boolean) => void = () => undefined;
    const ports = {
      signUps: {
        isNameHeld: () => {
          events.push("store asked");
          return new Promise<boolean>((resolve) => {
            answerHeld = (held) => {
              events.push("store answered");
              resolve(held);
            };
          });
        },
      },
      directory: {
        holdsSlugOrHost: () => {
          events.push("directory asked");
          return Promise.resolve(false);
        },
      },
    };

    const pending = judgeSignUpAvailability("acme", HOSTS, ports);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toEqual(["store asked"]);

    answerHeld(false);

    await expect(pending).resolves.toEqual({ kind: "available" });
    expect(events).toEqual([
      "store asked",
      "store answered",
      "directory asked",
    ]);
  });

  it("is taken by the directory when the store failed first, and by the store when the directory failed after it", async () => {
    const storeFailed = fakeSignUpPorts({ organizationSlugs: ["acme"] });
    storeFailed.setBehaviour("held", "rejects");
    const directoryFailed = fakeSignUpPorts({
      signUps: [
        { slug: "acme", expiresAtMs: NOW_MS + HOURS, isConsumed: false },
      ],
    });
    directoryFailed.setBehaviour("directory", "rejects");

    expect(await answer("acme", storeFailed)).toEqual({ kind: "taken" });
    expect(await answer("acme", directoryFailed)).toEqual({ kind: "taken" });
  });
});

describe("a port that fails", () => {
  const PORTS = ["directory", "held"] as const;
  const FAILURES = ["rejects", "throws", "answers-nonsense"] as const;

  it.each(
    PORTS.flatMap((port) =>
      FAILURES.map((failure) => [port, failure] as const),
    ),
  )(
    "%s %s: the name is unanswerable and never available",
    async (port, failure) => {
      const ports = fakeSignUpPorts();
      ports.setBehaviour(port, failure);

      expect(await answer("freshname", ports)).toEqual({
        kind: "unanswerable",
      });
    },
  );

  it("is still taken when the other port says the name is in use", async () => {
    const heldByDirectory = fakeSignUpPorts({ organizationSlugs: ["acme"] });
    heldByDirectory.setBehaviour("held", "rejects");

    expect(await answer("acme", heldByDirectory)).toEqual({ kind: "taken" });
  });

  it("asks both ports even when the first has failed, so one rejection hides no answer", async () => {
    const ports = fakeSignUpPorts({
      mappedHosts: ["acme.tenants.example.test"],
    });
    ports.setBehaviour("held", "rejects");

    expect(await answer("acme", ports)).toEqual({ kind: "taken" });
    expect(ports.asked).toHaveLength(2);
  });

  it("every failure of every port, for any name, is never available (property)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[a-z][a-z0-9]{3,12}$/),
        fc.constantFrom(...PORTS),
        fc.constantFrom(...FAILURES),
        async (name, port, failure) => {
          const ports = fakeSignUpPorts();
          ports.setBehaviour(port, failure);

          expect((await answer(name, ports)).kind).not.toBe("available");
        },
      ),
      { numRuns: 100, seed: 20_261_224 },
    );
  });
});

describe("a port that does not answer", () => {
  const never = () => new Promise<boolean>(() => undefined);

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is unanswerable, never available, once each question's deadline has passed", async () => {
    vi.useFakeTimers();
    const pending = judgeSignUpAvailability("acme", HOSTS, {
      signUps: { isNameHeld: never },
      directory: { holdsSlugOrHost: never },
    });

    await vi.advanceTimersByTimeAsync(AVAILABILITY_QUESTION_DEADLINE_MS * 2);

    await expect(pending).resolves.toEqual({ kind: "unanswerable" });
  });

  it.each([
    [
      "the directory",
      {
        signUps: { isNameHeld: () => Promise.resolve(true) },
        directory: { holdsSlugOrHost: never },
      },
    ],
    [
      "the store",
      {
        signUps: { isNameHeld: never },
        directory: { holdsSlugOrHost: () => Promise.resolve(true) },
      },
    ],
  ])("is taken when %s says so and the other is late", async (_name, ports) => {
    vi.useFakeTimers();
    const pending = judgeSignUpAvailability("acme", HOSTS, ports);

    await vi.advanceTimersByTimeAsync(AVAILABILITY_QUESTION_DEADLINE_MS * 2);

    await expect(pending).resolves.toEqual({ kind: "taken" });
  });

  it("leaves no timer waiting when every port answered in time", async () => {
    vi.useFakeTimers();

    await judgeSignUpAvailability("acme", HOSTS, fakeSignUpPorts());

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the module", () => {
  it("is pure: it reads no environment, no clock and no network, and imports no server-only code", () => {
    const source = readSource("lib/server/organization/signup-availability.ts");

    expect(source).not.toMatch(
      /process\.env|Date\.now|new Date|fetch\(|server-only/,
    );
    expect(source).toContain('from "@lemnaria/configurator-domain"');
  });
});

describe("what is told when the answer is unanswerable", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function toldBy(world = {}) {
    const told: unknown[][] = [];
    const ports = {
      ...fakeSignUpPorts(world),
      onUnanswerable: (failures: readonly unknown[]) => {
        told.push([...failures]);
      },
    };
    return { told, ports };
  }

  it("is told which question threw and what it threw, and only that question", async () => {
    const { told, ports } = toldBy();
    const failure = new Error("directory down");
    ports.directory.holdsSlugOrHost = () => Promise.reject(failure);

    expect(await answer("freshname", ports)).toEqual({
      kind: "unanswerable",
    });

    expect(told).toEqual([
      [{ question: "live-directory", kind: "thrown", thrown: failure }],
    ]);
  });

  it("is told `late` for a question that did not answer in time, and `sign-up-store` for the store", async () => {
    vi.useFakeTimers();
    const { told, ports } = toldBy();
    ports.signUps.isNameHeld = () => new Promise<boolean>(() => undefined);
    const pending = answer("freshname", ports);

    await vi.advanceTimersByTimeAsync(AVAILABILITY_QUESTION_DEADLINE_MS * 2);

    expect(await pending).toEqual({ kind: "unanswerable" });
    expect(told).toEqual([[{ question: "sign-up-store", kind: "late" }]]);
  });

  it("is told of a question that answered something that is no boolean, as a thrown type error", async () => {
    const { told, ports } = toldBy();
    ports.directory.holdsSlugOrHost = () =>
      Promise.resolve("maybe" as unknown as boolean);

    await answer("freshname", ports);

    expect(told).toHaveLength(1);
    expect(told[0]).toEqual([
      {
        question: "live-directory",
        kind: "thrown",
        thrown: expect.any(TypeError) as unknown,
      },
    ]);
  });

  it("is told of both questions when both failed", async () => {
    const { told, ports } = toldBy();
    ports.signUps.isNameHeld = () => Promise.reject(new Error("a"));
    ports.directory.holdsSlugOrHost = () => Promise.reject(new Error("b"));

    await answer("freshname", ports);

    expect(
      told[0]?.map((failure) => (failure as { question: string }).question),
    ).toEqual(["sign-up-store", "live-directory"]);
  });

  it.each([
    [
      "taken, though the other question failed",
      { organizationSlugs: ["acme"] },
      "acme",
    ],
    ["available", {}, "freshname"],
    ["invalid", {}, "A"],
    ["reserved", {}, "admin"],
  ])("is told nothing when the answer is %s", async (_name, world, name) => {
    const { told, ports } = toldBy(world);
    if (name === "acme")
      ports.signUps.isNameHeld = () => Promise.reject(new Error("x"));

    await answer(name, ports);

    expect(told).toEqual([]);
  });

  it("keeps its answer when the report throws or rejects", async () => {
    const ports = fakeSignUpPorts();
    ports.directory.holdsSlugOrHost = () => Promise.reject(new Error("down"));

    for (const report of [
      () => {
        throw new Error("the report failed");
      },
      () => Promise.reject(new Error("the report rejected")),
    ]) {
      expect(
        await answer("freshname", {
          ...ports,
          onUnanswerable: report as () => void,
        }),
      ).toEqual({ kind: "unanswerable" });
    }
  });
});
