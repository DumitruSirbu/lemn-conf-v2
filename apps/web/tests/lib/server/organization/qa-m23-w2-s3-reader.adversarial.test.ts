import { fc } from "@fast-check/vitest";
import { OrganizationSettingsStoreError } from "@lemnaria/persistence";
import type {
  OrganizationId,
  OrganizationSettings,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  replaceSettingsStore,
} from "../../../support/organization-settings-world";
import { ACME, BETA, LEMNARIA } from "./directory-for-tests";

/**
 * M23 W2 S3, adversarial QA (part D): the settings reader under the slot a foreign or older copy may have written, the
 * clock, keys that name something on every object, answers that arrive late and out of order across module copies, and a
 * store that fails, hangs and recovers. Fakes only.
 */

const SLOT = Symbol.for("lemnaria.organizationSettingsSnapshot");
const LIFETIME_MS = 30_000;
const DEADLINE_MS = 1_000;
const NOW = Date.UTC(2026, 11, 23, 12, 0, 0);

function rowNamed(
  displayName: string,
  overrides: Partial<OrganizationSettings> = {},
): OrganizationSettings {
  return {
    ...LEMNARIA_SETTINGS,
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    displayName,
    ...overrides,
  };
}

async function freshReader() {
  vi.resetModules();
  return import("@/lib/server/organization/organization-settings-reader");
}

function slotOfGlobal(): unknown {
  return (globalThis as Record<symbol, unknown>)[SLOT];
}

function putInSlot(value: unknown): void {
  (globalThis as Record<symbol, unknown>)[SLOT] = value;
}

let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(globalThis, SLOT);
});

function validEntry(askedAtMs: number, displayName = "HELD") {
  return { settings: rowNamed(displayName), askedAtMs };
}

describe("a slot that something else wrote", () => {
  const SLOTS: readonly (readonly [string, () => unknown])[] = [
    ["null", () => null],
    ["undefined", () => undefined],
    ["zero", () => 0],
    ["a number", () => 7],
    ["a string", () => "settings"],
    ["true", () => true],
    ["an empty list", () => []],
    ["a list holding an entry", () => [validEntry(NOW)]],
    ["a function", () => () => 1],
    ["a map", () => new Map([[String(ACME.id), validEntry(NOW)]])],
    ["a frozen empty object", () => Object.freeze({})],
    [
      "an object with no prototype",
      () => Object.assign(Object.create(null) as object, {}),
    ],
    [
      "one entry directly in place of a map of them",
      () => validEntry(NOW, "WRONG-SHAPE"),
    ],
  ];

  it.each(SLOTS)(
    "reads the store and answers its row, never the slot's content, when the slot is %s",
    async (_name, make) => {
      const store = probeSettingsStore(ACME.id, () =>
        Promise.resolve(rowNamed("FROM-STORE")),
      );
      const { readOrganizationSettings } = await freshReader();
      putInSlot(make());

      const reading = await readOrganizationSettings(ACME.id);

      expect(reading).toMatchObject({
        status: "read",
        settings: { displayName: "FROM-STORE" },
      });
      expect(store.reads()).toBe(1);
      const held = slotOfGlobal() as Record<string, unknown>;
      expect(held).toHaveProperty([String(ACME.id)]);
      expect(held[String(ACME.id)]).toMatchObject({
        settings: { displayName: "FROM-STORE" },
      });
    },
  );

  const JUNK_ENTRIES: readonly (readonly [string, () => unknown])[] = [
    ["null", () => null],
    ["zero", () => 0],
    ["text", () => "entry"],
    ["a list", () => []],
    ["an empty object", () => ({})],
    ["an entry with no time", () => ({ settings: rowNamed("HELD") })],
    ["a time of NaN", () => validEntry(Number.NaN)],
    ["a time of Infinity", () => validEntry(Number.POSITIVE_INFINITY)],
    ["a time of minus Infinity", () => validEntry(Number.NEGATIVE_INFINITY)],
    ["a time written as text", () => validEntry("1" as unknown as number)],
    ["a time in the future", () => validEntry(NOW + 3_600_000)],
    ["a time of zero", () => validEntry(0)],
    ["a negative time", () => validEntry(-1)],
    ["no settings", () => ({ askedAtMs: NOW, settings: null })],
    [
      "settings of no languages",
      () => ({
        askedAtMs: NOW,
        settings: rowNamed("HELD", { locales: [] }),
      }),
    ],
    [
      "languages that are not all text",
      () => ({
        askedAtMs: NOW,
        settings: rowNamed("HELD", { locales: ["ro", 1] as never }),
      }),
    ],
    [
      "languages that are one text",
      () => ({
        askedAtMs: NOW,
        settings: rowNamed("HELD", { locales: "ro,ru" as never }),
      }),
    ],
    [
      "a default that is no text",
      () => ({
        askedAtMs: NOW,
        settings: rowNamed("HELD", { defaultLocale: 7 as never }),
      }),
    ],
  ];

  it.each(JUNK_ENTRIES)(
    "does not answer an entry for the organization that is %s: it asks the store, which has the answer",
    async (_name, make) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
      const store = probeSettingsStore(ACME.id, () =>
        Promise.resolve(rowNamed("FROM-STORE")),
      );
      const { readOrganizationSettings } = await freshReader();
      putInSlot({ [String(ACME.id)]: make() });

      const reading = await readOrganizationSettings(ACME.id);

      expect(reading).toMatchObject({
        status: "read",
        settings: { displayName: "FROM-STORE" },
      });
      expect(store.reads()).toBe(1);
    },
  );

  it("keeps another organization's entry in the slot when it holds the one it was asked for, and answers neither the other's", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    probeSettingsStore(ACME.id, () => Promise.resolve(rowNamed("ACME")));
    const { readOrganizationSettings } = await freshReader();
    putInSlot({ [String(BETA.id)]: validEntry(NOW, "BETA-HELD") });

    const acme = await readOrganizationSettings(ACME.id);
    const beta = await readOrganizationSettings(BETA.id);

    expect(acme).toMatchObject({ settings: { displayName: "ACME" } });
    expect(beta).toMatchObject({ settings: { displayName: "BETA-HELD" } });
    expect(Object.keys(slotOfGlobal() as object).sort()).toEqual(
      [String(ACME.id), String(BETA.id)].sort(),
    );
  });
});

describe("a key that names something on every object", () => {
  const NAMES = [
    "__proto__",
    "constructor",
    "prototype",
    "toString",
    "valueOf",
    "hasOwnProperty",
    "__defineGetter__",
    "0",
    "-0",
    "",
  ];

  it.each(NAMES)(
    "holds the reading of an organization whose id is written %j under that name, apart from every other, and pollutes no prototype",
    async (name) => {
      const organization = name as unknown as OrganizationId;
      const prototypeBefore = Object.getOwnPropertyNames(Object.prototype);
      const store = probeSettingsStore(organization, () =>
        Promise.resolve(rowNamed(`NAMED-${name}`)),
      );
      probeSettingsStore(ACME.id, () => Promise.resolve(rowNamed("ACME")));
      const { readOrganizationSettings } = await freshReader();

      const first = await readOrganizationSettings(organization);
      const again = await readOrganizationSettings(organization);
      const other = await readOrganizationSettings(ACME.id);

      expect(first).toMatchObject({
        settings: { displayName: `NAMED-${name}` },
      });
      expect(again).toEqual(first);
      expect(store.reads()).toBe(1);
      expect(other).toMatchObject({ settings: { displayName: "ACME" } });
      expect(Object.getOwnPropertyNames(Object.prototype)).toEqual(
        prototypeBefore,
      );
      expect(({} as Record<string, unknown>).settings).toBeUndefined();
      expect(({} as Record<string, unknown>).askedAtMs).toBeUndefined();
    },
  );

  it("answers an organization the store has a row for when only the Object prototype has a member of its name", async () => {
    probeSettingsStore("toString" as unknown as OrganizationId, () =>
      Promise.resolve(rowNamed("OWN")),
    );
    const { readOrganizationSettings } = await freshReader();

    const reading = await readOrganizationSettings(
      "toString" as unknown as OrganizationId,
    );

    expect(reading).toMatchObject({
      status: "read",
      settings: { displayName: "OWN" },
    });
  });
});

describe("the clock", () => {
  it("answers a reading from the slot at 29,999 ms and from the store at 30,000 ms, to the millisecond", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(rowNamed("ACME")),
    );
    const { readOrganizationSettings } = await freshReader();
    await readOrganizationSettings(ACME.id);

    vi.setSystemTime(NOW + LIFETIME_MS - 1);
    await readOrganizationSettings(ACME.id);
    expect(store.reads()).toBe(1);
    vi.setSystemTime(NOW + LIFETIME_MS);
    await readOrganizationSettings(ACME.id);

    expect(store.reads()).toBe(2);
  });

  it("asks again when the clock steps back by one millisecond, an hour or a year", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(rowNamed("ACME")),
    );
    const { readOrganizationSettings } = await freshReader();
    let reads = 0;

    for (const stepBackMs of [1, 3_600_000, 31_536_000_000]) {
      vi.setSystemTime(NOW);
      Reflect.deleteProperty(globalThis, SLOT);
      await readOrganizationSettings(ACME.id);
      reads = store.reads();
      vi.setSystemTime(NOW - stepBackMs);
      const reading = await readOrganizationSettings(ACME.id);

      expect(reading.status, String(stepBackMs)).toBe("read");
      expect(store.reads(), String(stepBackMs)).toBe(reads + 1);
    }
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    "keeps answering, from the store each time, when the clock reads %s",
    async (broken) => {
      const store = probeSettingsStore(ACME.id, () =>
        Promise.resolve(rowNamed("ACME")),
      );
      const { readOrganizationSettings } = await freshReader();
      vi.spyOn(Date, "now").mockReturnValue(broken);

      const readings = [
        await readOrganizationSettings(ACME.id),
        await readOrganizationSettings(ACME.id),
        await readOrganizationSettings(ACME.id),
      ];

      expect(readings.map(({ status }) => status)).toEqual([
        "read",
        "read",
        "read",
      ]);
      expect(store.reads()).toBe(3);
    },
  );

  it("answers each organization its own row over random orders of asks and passing time, asking the store as the model says", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const organizations = [LEMNARIA.id, ACME.id, BETA.id];
    const { readOrganizationSettings } = await freshReader();

    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.oneof(
            fc.record({
              ask: fc.constantFrom(...organizations),
              together: fc.boolean(),
            }),
            fc.record({
              wait: fc.constantFrom(0, 1, 29_999, 30_000, 60_000),
            }),
          ),
          { minLength: 1, maxLength: 30 },
        ),
        async (steps) => {
          vi.setSystemTime(NOW);
          Reflect.deleteProperty(globalThis, SLOT);
          const stores = new Map(
            organizations.map((id) => [
              id,
              probeSettingsStore(id, () =>
                Promise.resolve(rowNamed(`ROW-OF-${String(id)}`)),
              ),
            ]),
          );
          const askedAt = new Map<OrganizationId, number>();
          let clock = NOW;
          const expectedReads = new Map(organizations.map((id) => [id, 0]));

          for (const step of steps) {
            if ("wait" in step) {
              clock += step.wait;
              vi.setSystemTime(clock);
              continue;
            }
            const last = askedAt.get(step.ask);
            const isStale = last === undefined || clock - last >= LIFETIME_MS;
            if (isStale) {
              askedAt.set(step.ask, clock);
              expectedReads.set(
                step.ask,
                (expectedReads.get(step.ask) ?? 0) + 1,
              );
            }
            const readings = step.together
              ? await Promise.all([
                  readOrganizationSettings(step.ask),
                  readOrganizationSettings(step.ask),
                ])
              : [await readOrganizationSettings(step.ask)];
            for (const reading of readings) {
              expect(reading).toMatchObject({
                status: "read",
                settings: { displayName: `ROW-OF-${String(step.ask)}` },
              });
            }
          }

          for (const id of organizations) {
            expect(stores.get(id)?.reads()).toBe(expectedReads.get(id));
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("answers that arrive late and out of order, across two copies of the module", () => {
  function answeringAt(
    delayMs: number,
    row: OrganizationSettings,
  ): () => Promise<OrganizationSettings> {
    return () =>
      new Promise((resolve) => {
        setTimeout(() => {
          resolve(row);
        }, delayMs);
      });
  }

  async function twoCopies() {
    const first = await freshReader();
    const second = await freshReader();
    return { first, second };
  }

  it("keeps the newer ask's reading when an older ask's answer arrives after it, however late", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOW);
    const { first, second } = await twoCopies();
    probeSettingsStore(ACME.id, answeringAt(5_000, rowNamed("OLD-ASK")));
    const slow = first.readOrganizationSettings(ACME.id);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await slow).toEqual({ status: "unreadable" });
    probeSettingsStore(ACME.id, () => Promise.resolve(rowNamed("NEW-ASK")));

    const fresh = await second.readOrganizationSettings(ACME.id);
    await vi.advanceTimersByTimeAsync(3_000);
    const afterwards = await second.readOrganizationSettings(ACME.id);
    const fromFirstCopy = await first.readOrganizationSettings(ACME.id);

    expect(fresh).toMatchObject({ settings: { displayName: "NEW-ASK" } });
    expect(afterwards).toMatchObject({ settings: { displayName: "NEW-ASK" } });
    expect(fromFirstCopy).toMatchObject({
      settings: { displayName: "NEW-ASK" },
    });
  });

  it("keeps whichever answer came first when two asks began in the same millisecond, and answers it from then on", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOW);
    const { first, second } = await twoCopies();
    probeSettingsStore(ACME.id, answeringAt(100, rowNamed("FIRST-TO-ANSWER")));
    const left = first.readOrganizationSettings(ACME.id);
    probeSettingsStore(ACME.id, answeringAt(200, rowNamed("SECOND-TO-ANSWER")));
    const right = second.readOrganizationSettings(ACME.id);

    await vi.advanceTimersByTimeAsync(300);
    await Promise.all([left, right]);
    const readings = [
      await first.readOrganizationSettings(ACME.id),
      await second.readOrganizationSettings(ACME.id),
      await first.readOrganizationSettings(ACME.id),
    ];

    for (const reading of readings) {
      expect(reading).toMatchObject({
        settings: { displayName: "FIRST-TO-ANSWER" },
      });
    }
  });

  it("answers the store's row again once a hung read has given up and the store has recovered, and ignores the hung read's own answer when it finally comes", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOW);
    const { first } = await twoCopies();
    probeSettingsStore(ACME.id, answeringAt(9_000, rowNamed("HUNG-THEN-LATE")));
    const hung = first.readOrganizationSettings(ACME.id);
    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    expect(await hung).toEqual({ status: "unreadable" });
    const recovered = probeSettingsStore(ACME.id, () =>
      Promise.resolve(rowNamed("RECOVERED")),
    );

    const reading = await first.readOrganizationSettings(ACME.id);
    await vi.advanceTimersByTimeAsync(9_000);
    const afterTheLateAnswer = await first.readOrganizationSettings(ACME.id);

    expect(reading).toMatchObject({ settings: { displayName: "RECOVERED" } });
    expect(afterTheLateAnswer).toMatchObject({
      settings: { displayName: "RECOVERED" },
    });
    expect(recovered.reads()).toBe(1);
  });
});

describe("a failure leaves nothing behind", () => {
  const FAILURES: readonly (readonly [string, () => Promise<never>])[] = [
    [
      "a store error naming no row",
      () => Promise.reject(new OrganizationSettingsStoreError("no-row")),
    ],
    [
      "a store error naming an unreadable row",
      () => Promise.reject(new OrganizationSettingsStoreError("unreadable")),
    ],
    ["an Error", () => Promise.reject(new Error("down"))],
    [
      "a value that is no Error",
      () => Promise.reject("down" as unknown as Error),
    ],
  ];

  it.each(FAILURES)(
    "keeps no entry for %s, and the next ask reads the store again and answers what it has then",
    async (_name, fail) => {
      let isDown = true;
      const store = probeSettingsStore(ACME.id, () =>
        isDown ? fail() : Promise.resolve(rowNamed("BACK")),
      );
      const { readOrganizationSettings } = await freshReader();

      const failed = await readOrganizationSettings(ACME.id);
      const slotAfterFailure = slotOfGlobal();
      isDown = false;
      const recovered = await readOrganizationSettings(ACME.id);

      expect(failed).toEqual({ status: "unreadable" });
      expect(
        slotAfterFailure === undefined ||
          !Object.hasOwn(slotAfterFailure as object, String(ACME.id)),
      ).toBe(true);
      expect(recovered).toMatchObject({ settings: { displayName: "BACK" } });
      expect(store.reads()).toBe(2);
    },
  );

  it("writes lines that hold the event, the organization and the cause and nothing the store said", async () => {
    const secret = "SECRET-DRIVER-TEXT postgres://user:pw@host.internal/db";
    const { readOrganizationSettings } = await freshReader();
    for (const [id, failure] of [
      [
        ACME.id,
        new OrganizationSettingsStoreError("unreadable", {
          cause: new Error(secret),
        }),
      ],
      [BETA.id, new Error(secret)],
      [
        LEMNARIA.id,
        Object.assign(new Error(secret), {
          name: "OrganizationSettingsStoreError",
          failure: secret,
        }),
      ],
    ] as const) {
      replaceSettingsStore(id, { read: () => Promise.reject(failure) });
      await readOrganizationSettings(id);
    }

    const lines = warn.mock.calls.map(
      (call) => call[1] as Record<string, unknown>,
    );
    expect(lines.map((line) => Object.keys(line))).toEqual([
      ["event", "organizationId", "cause"],
      ["event", "organizationId", "cause"],
      ["event", "organizationId", "cause"],
    ]);
    expect(lines.map((line) => line.cause)).toEqual([
      "unreadable",
      "store-unavailable",
      "store-unavailable",
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(
      /SECRET|postgres|host\.internal/,
    );
  });
});
