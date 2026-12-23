import { OrganizationSettingsStoreError } from "@lemnaria/persistence";
import type { OrganizationSettings } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  seedSettings,
  SETTINGS_SLOT,
} from "../../../support/organization-settings-world";
import { readSource } from "../server-source-support";
import { ACME, BETA } from "./directory-for-tests";

// M23 W2 S3 (D2, D4): the settings reader answers one organization's settings from its own store, keeps each reading for
// 30 s under that organization alone, keeps no failure, and writes one throttled line per organization and cause. The
// store of every organization is the fake `organization-settings.setup.ts` puts in place; Lemnaria has the row `0057`
// seeds and no other organization has one.

const LIFETIME_MS = 30_000;
const DEADLINE_MS = 1_000;
const AN_HOUR_MS = 3_600_000;
const UNREADABLE_EVENT = "organization-settings-unreadable";

const SETTINGS_OF_ACME: OrganizationSettings = {
  locales: ["ro", "ru"],
  defaultLocale: "ru",
  displayName: "SECRET-NAME-9154",
  notificationAddress: "owner-9154@secret.example",
  usesDeploymentNotificationAddress: false,
  usesDeploymentShopPhone: false,
  usesDeploymentOrigin: false,
};

function settingsOf(
  overrides: Partial<OrganizationSettings>,
): OrganizationSettings {
  return { ...SETTINGS_OF_ACME, ...overrides };
}

async function freshReader() {
  vi.resetModules();
  return import("@/lib/server/organization/organization-settings-reader");
}

function neverAnswers(): Promise<OrganizationSettings> {
  return new Promise(() => undefined);
}

function answersAfter(
  delayMs: number,
  settings: OrganizationSettings,
): () => Promise<OrganizationSettings> {
  return () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(settings);
      }, delayMs);
    });
}

let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function linesWritten(): unknown[] {
  return warn.mock.calls.map((call): unknown => call[1]);
}

describe("readOrganizationSettings: what it answers", () => {
  it("answers the row of the organization it was asked for, as plain data nothing can edit", async () => {
    seedSettings(ACME.id, SETTINGS_OF_ACME);
    const { readOrganizationSettings } = await freshReader();

    const reading = await readOrganizationSettings(ACME.id);

    expect(reading.status).toBe("read");
    if (reading.status !== "read") return;
    expect(reading.settings).toEqual(SETTINGS_OF_ACME);
    expect(Object.getPrototypeOf(reading.settings)).toBe(Object.prototype);
    expect(JSON.parse(JSON.stringify(reading.settings))).toEqual(
      reading.settings,
    );
    expect(Object.isFrozen(reading.settings)).toBe(true);
    expect(Object.isFrozen(reading.settings.locales)).toBe(true);
  });

  it("answers Lemnaria the row 0057 seeds, both platform languages, Romanian first", async () => {
    const { readOrganizationSettings } = await freshReader();

    const reading = await readOrganizationSettings(LEMNARIA_ORGANIZATION_ID);

    expect(reading).toEqual({ status: "read", settings: LEMNARIA_SETTINGS });
  });

  it("lists the languages in the platform's order whatever order the row wrote them", async () => {
    seedSettings(
      ACME.id,
      settingsOf({ locales: ["ru", "ro"], defaultLocale: "ru" }),
    );
    const { readOrganizationSettings } = await freshReader();

    const reading = await readOrganizationSettings(ACME.id);

    expect(reading).toMatchObject({
      status: "read",
      settings: { locales: ["ro", "ru"], defaultLocale: "ru" },
    });
  });

  it("drops a language the platform does not serve and keeps the rest: the store accepts xx, the reader does not serve it (D4)", async () => {
    seedSettings(
      ACME.id,
      settingsOf({ locales: ["ru", "xx"], defaultLocale: "ru" }),
    );
    const { readOrganizationSettings } = await freshReader();

    const reading = await readOrganizationSettings(ACME.id);

    expect(reading).toMatchObject({
      status: "read",
      settings: { locales: ["ru"], defaultLocale: "ru" },
    });
  });
});

describe("readOrganizationSettings: settings that cannot be read", () => {
  const UNREADABLE = { status: "unreadable" };

  it.each([
    ["an organization with no row", "no-row", () => undefined],
    [
      "a row naming no language the platform serves",
      "no-platform-locale",
      () => {
        seedSettings(
          ACME.id,
          settingsOf({ locales: ["en"], defaultLocale: "en" }),
        );
      },
    ],
    [
      "a row whose default is a language the platform does not serve",
      "default-outside-platform",
      () =>
        probeSettingsStore(ACME.id, () =>
          Promise.resolve(
            settingsOf({ locales: ["ru", "xx"], defaultLocale: "xx" }),
          ),
        ),
    ],
    [
      "a store that says the row is unreadable",
      "unreadable",
      () =>
        probeSettingsStore(ACME.id, () =>
          Promise.reject(new OrganizationSettingsStoreError("unreadable")),
        ),
    ],
    [
      "a store that cannot be asked",
      "store-unavailable",
      () =>
        probeSettingsStore(ACME.id, () => {
          throw new Error("no connection");
        }),
    ],
  ])(
    "answers unreadable, and never rejects, for %s",
    async (_name, cause, arrange) => {
      arrange();
      const { readOrganizationSettings } = await freshReader();

      const reading = await readOrganizationSettings(ACME.id);

      expect(reading).toEqual(UNREADABLE);
      expect(linesWritten()).toEqual([
        { event: UNREADABLE_EVENT, organizationId: ACME.id, cause },
      ]);
    },
  );
});

describe("readOrganizationSettings: kept for 30 seconds, one entry per organization", () => {
  it("answers each organization its own settings, and never A's for B, though A's is the one held", async () => {
    const { readOrganizationSettings } = await freshReader();
    const aStore = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf({ locales: ["ru"], defaultLocale: "ru" })),
    );
    const bStore = probeSettingsStore(BETA.id, () =>
      Promise.resolve(settingsOf({})),
    );

    await readOrganizationSettings(ACME.id);
    const forB = await readOrganizationSettings(BETA.id);
    const forAAgain = await readOrganizationSettings(ACME.id);

    expect(forB).toMatchObject({ settings: { locales: ["ro", "ru"] } });
    expect(forAAgain).toMatchObject({ settings: { locales: ["ru"] } });
    expect([aStore.reads(), bStore.reads()]).toEqual([1, 1]);
  });

  it("asks the store once for readings within the lifetime, and again when it has passed", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettings } = await freshReader();
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf({})),
    );

    await readOrganizationSettings(ACME.id);
    vi.advanceTimersByTime(LIFETIME_MS - 1);
    await readOrganizationSettings(ACME.id);
    expect(store.reads()).toBe(1);

    vi.advanceTimersByTime(1);
    await readOrganizationSettings(ACME.id);
    expect(store.reads()).toBe(2);
  });

  it("reads afresh when the clock steps back an hour, not an hour of the old reading", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettings } = await freshReader();
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf({})),
    );

    await readOrganizationSettings(ACME.id);
    vi.setSystemTime(Date.now() - AN_HOUR_MS);
    await readOrganizationSettings(ACME.id);

    expect(store.reads()).toBe(2);
  });

  it("keeps no failure: the ten requests after a rejection each ask again, and the first answer is kept", async () => {
    const { readOrganizationSettings } = await freshReader();
    let isDown = true;
    const store = probeSettingsStore(ACME.id, () =>
      isDown
        ? Promise.reject(new OrganizationSettingsStoreError("unreadable"))
        : Promise.resolve(settingsOf({})),
    );

    for (let request = 0; request < 10; request += 1) {
      expect(await readOrganizationSettings(ACME.id)).toEqual({
        status: "unreadable",
      });
    }
    isDown = false;
    const recovered = await readOrganizationSettings(ACME.id);
    await readOrganizationSettings(ACME.id);

    expect(recovered.status).toBe("read");
    expect(store.reads()).toBe(11);
  });

  it("shares one read among the requests that arrive while it is under way", async () => {
    const { readOrganizationSettings } = await freshReader();
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf({})),
    );

    const readings = await Promise.all([
      readOrganizationSettings(ACME.id),
      readOrganizationSettings(ACME.id),
      readOrganizationSettings(ACME.id),
    ]);

    expect(store.reads()).toBe(1);
    expect(readings.map(({ status }) => status)).toEqual([
      "read",
      "read",
      "read",
    ]);
  });

  it("does not share a read under way between organizations: each is asked, and each answered its own", async () => {
    const { readOrganizationSettings } = await freshReader();
    const aStore = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf({ locales: ["ru"], defaultLocale: "ru" })),
    );
    const bStore = probeSettingsStore(BETA.id, () =>
      Promise.resolve(settingsOf({})),
    );

    const [forA, forB] = await Promise.all([
      readOrganizationSettings(ACME.id),
      readOrganizationSettings(BETA.id),
    ]);

    expect([aStore.reads(), bStore.reads()]).toEqual([1, 1]);
    expect(forA).toMatchObject({ settings: { locales: ["ru"] } });
    expect(forB).toMatchObject({ settings: { locales: ["ro", "ru"] } });
  });

  it("holds its readings on globalThis as plain data, so another module copy answers them without asking", async () => {
    const first = await freshReader();
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf({})),
    );
    await first.readOrganizationSettings(ACME.id);

    const second = await freshReader();
    const reading = await second.readOrganizationSettings(ACME.id);

    const slot = (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT];
    expect(JSON.parse(JSON.stringify(slot))).toEqual({
      [String(ACME.id)]: {
        settings: SETTINGS_OF_ACME,
        askedAtMs: expect.any(Number) as number,
      },
    });
    expect(reading.status).toBe("read");
    expect(store.reads()).toBe(1);
  });

  it.each([
    ["a promise", () => Promise.resolve({})],
    ["settings with no language", () => ({ settings: { locales: [] } })],
    ["a time that is not a number", () => ({ settings: SETTINGS_OF_ACME })],
  ])(
    "ignores an entry in the slot that is %s, and asks the store",
    async (_name, entry) => {
      const { readOrganizationSettings } = await freshReader();
      const store = probeSettingsStore(ACME.id, () =>
        Promise.resolve(settingsOf({})),
      );
      (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT] = {
        [String(ACME.id)]: entry(),
      };

      const reading = await readOrganizationSettings(ACME.id);

      expect(reading.status).toBe("read");
      expect(store.reads()).toBe(1);
    },
  );
});

describe("readOrganizationSettings: a slot it did not write", () => {
  it("answers unreadable and writes one line with the cause slot-unreadable, when the slot makes its first lines throw", async () => {
    const { readOrganizationSettings } = await freshReader();
    (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT] = new Proxy(
      {},
      {
        getOwnPropertyDescriptor: () => {
          throw new Error("a slot that is not plain data");
        },
      },
    );

    const answer = readOrganizationSettings(ACME.id);

    await expect(answer).resolves.toEqual({ status: "unreadable" });
    expect(linesWritten()).toEqual([
      {
        event: UNREADABLE_EVENT,
        organizationId: ACME.id,
        cause: "slot-unreadable",
      },
    ]);
  });

  it("leaves the once-a-process line of a store that cannot be asked to the store: a slot's line is another cause", async () => {
    const { readOrganizationSettings } = await freshReader();
    (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT] = new Proxy(
      {},
      {
        getOwnPropertyDescriptor: () => {
          throw new Error("a slot that is not plain data");
        },
      },
    );
    await readOrganizationSettings(ACME.id);
    Reflect.deleteProperty(globalThis, SETTINGS_SLOT);
    probeSettingsStore(ACME.id, () => {
      throw new Error("no connection");
    });

    await readOrganizationSettings(ACME.id);

    expect(
      linesWritten().map((line) => (line as { cause: string }).cause),
    ).toEqual(["slot-unreadable", "store-unavailable"]);
  });
});

describe("readOrganizationSettings: the deadline", () => {
  it("answers unreadable at 1,000 ms when the store never answers, with the cause deadline", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettings } = await freshReader();
    probeSettingsStore(ACME.id, neverAnswers);
    let answered: unknown;
    void readOrganizationSettings(ACME.id).then((reading) => {
      answered = reading;
    });

    await vi.advanceTimersByTimeAsync(DEADLINE_MS - 1);
    expect(answered).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    expect(answered).toEqual({ status: "unreadable" });
    expect(linesWritten()).toEqual([
      { event: UNREADABLE_EVENT, organizationId: ACME.id, cause: "deadline" },
    ]);
  });

  it("keeps an answer that comes after the deadline, for the next request, and writes nothing more", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettings } = await freshReader();
    const store = probeSettingsStore(
      ACME.id,
      answersAfter(DEADLINE_MS + 500, settingsOf({})),
    );
    void readOrganizationSettings(ACME.id);

    await vi.advanceTimersByTimeAsync(DEADLINE_MS + 500);
    const next = await readOrganizationSettings(ACME.id);

    expect(next.status).toBe("read");
    expect(store.reads()).toBe(1);
    expect(linesWritten()).toHaveLength(1);
  });

  it("writes no second line when the store fails after the deadline passed", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettings } = await freshReader();
    probeSettingsStore(
      ACME.id,
      () =>
        new Promise((_resolve, reject) => {
          setTimeout(() => {
            reject(new OrganizationSettingsStoreError("unreadable"));
          }, DEADLINE_MS + 500);
        }),
    );
    void readOrganizationSettings(ACME.id);

    await vi.advanceTimersByTimeAsync(DEADLINE_MS + 500);

    expect(linesWritten()).toEqual([
      { event: UNREADABLE_EVENT, organizationId: ACME.id, cause: "deadline" },
    ]);
  });
});

describe("readOrganizationSettingsForMail: the mail's own wait", () => {
  const MAIL_DEADLINE_MS = 5_000;

  /** The two answers of a reader that was asked by a page and by a mail, each the moment it settles. */
  function trackReadings<Name extends string>(
    reads: Readonly<Record<Name, Promise<unknown>>>,
  ): Partial<Record<Name, unknown>> {
    const settled: Partial<Record<Name, unknown>> = {};
    for (const name of Object.keys(reads) as Name[]) {
      void reads[name].then((reading) => {
        settled[name] = reading;
      });
    }
    return settled;
  }

  it("waits 5,000 ms for the store's own answer, where a page gives up at 1,000", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettings, readOrganizationSettingsForMail } =
      await freshReader();
    probeSettingsStore(ACME.id, answersAfter(3_000, settingsOf({})));
    const settled = trackReadings({
      page: readOrganizationSettings(ACME.id),
      mail: readOrganizationSettingsForMail(ACME.id),
    });

    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    expect(settled).toEqual({ page: { status: "unreadable" } });
    await vi.advanceTimersByTimeAsync(2_000);

    expect(settled.mail).toMatchObject({ status: "read" });
  });

  it("joins a read a shorter caller started and waits for that same ask: one ask, not two", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettings, readOrganizationSettingsForMail } =
      await freshReader();
    const store = probeSettingsStore(
      ACME.id,
      answersAfter(4_000, settingsOf({})),
    );
    void readOrganizationSettings(ACME.id);
    await vi.advanceTimersByTimeAsync(300);
    const mail = readOrganizationSettingsForMail(ACME.id);
    const settled = trackReadings({ mail });

    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    expect(settled).toEqual({});
    await vi.advanceTimersByTimeAsync(4_000 - 300 - DEADLINE_MS);

    expect(settled.mail).toMatchObject({ status: "read" });
    expect(store.reads()).toBe(1);
  });

  it("does not make a page wait longer than it did: the page that started the ask gives up at 1,000 ms with the mail still waiting", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettings, readOrganizationSettingsForMail } =
      await freshReader();
    probeSettingsStore(ACME.id, neverAnswers);
    const settled = trackReadings({
      page: readOrganizationSettings(ACME.id),
      mail: readOrganizationSettingsForMail(ACME.id),
    });

    await vi.advanceTimersByTimeAsync(DEADLINE_MS - 1);
    expect(settled).toEqual({});
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toEqual({ page: { status: "unreadable" } });
    await vi.advanceTimersByTimeAsync(MAIL_DEADLINE_MS - DEADLINE_MS - 1);
    expect(Object.keys(settled)).toEqual(["page"]);
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toEqual({
      page: { status: "unreadable" },
      mail: { status: "unreadable" },
    });
  });

  it("answers unreadable at 5,000 ms when the store never answers, writing the one line of the cause deadline", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettingsForMail } = await freshReader();
    probeSettingsStore(ACME.id, neverAnswers);
    const settled = trackReadings({
      mail: readOrganizationSettingsForMail(ACME.id),
    });

    await vi.advanceTimersByTimeAsync(MAIL_DEADLINE_MS - 1);
    expect(settled).toEqual({});
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toEqual({ mail: { status: "unreadable" } });
    expect(linesWritten()).toEqual([
      { event: UNREADABLE_EVENT, organizationId: ACME.id, cause: "deadline" },
    ]);
  });

  it("answers a store's failure when it comes, with the store's own cause, and no sooner or later than it", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettingsForMail } = await freshReader();
    probeSettingsStore(
      ACME.id,
      () =>
        new Promise((_resolve, reject) => {
          setTimeout(() => {
            reject(new OrganizationSettingsStoreError("no-row"));
          }, 2_500);
        }),
    );
    const settled = trackReadings({
      mail: readOrganizationSettingsForMail(ACME.id),
    });

    await vi.advanceTimersByTimeAsync(2_499);
    expect(settled).toEqual({});
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toEqual({ mail: { status: "unreadable" } });
    expect(linesWritten()).toEqual([
      { event: UNREADABLE_EVENT, organizationId: ACME.id, cause: "no-row" },
    ]);
  });

  it("is answered at once from a reading a page already holds, with no second ask", async () => {
    const { readOrganizationSettings, readOrganizationSettingsForMail } =
      await freshReader();
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf({})),
    );
    await readOrganizationSettings(ACME.id);

    const mail = await readOrganizationSettingsForMail(ACME.id);

    expect(mail.status).toBe("read");
    expect(store.reads()).toBe(1);
  });

  it("answers a mail that waits on a hung ask with the reading a later ask filled, and no later than its own deadline", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettings, readOrganizationSettingsForMail } =
      await freshReader();
    let asks = 0;
    const store = probeSettingsStore(ACME.id, () => {
      asks += 1;
      return asks === 1
        ? neverAnswers()
        : answersAfter(200, settingsOf({ displayName: "OF-THE-SECOND-ASK" }))();
    });
    const settled = trackReadings({
      mail: readOrganizationSettingsForMail(ACME.id),
    });
    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    void readOrganizationSettings(ACME.id);
    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toEqual({});

    await vi.advanceTimersByTimeAsync(MAIL_DEADLINE_MS - DEADLINE_MS - 200 - 1);
    expect(settled).toEqual({});
    await vi.advanceTimersByTimeAsync(1);

    expect(settled.mail).toMatchObject({
      status: "read",
      settings: { displayName: "OF-THE-SECOND-ASK" },
    });
    expect(store.reads()).toBe(2);
  });

  it("answers a mail whose own ask fails with the fresh reading another ask filled, and still writes the line of its own failure", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettings, readOrganizationSettingsForMail } =
      await freshReader();
    let asks = 0;
    probeSettingsStore(ACME.id, () => {
      asks += 1;
      return asks === 1
        ? new Promise((_resolve, reject) => {
            setTimeout(() => {
              reject(new OrganizationSettingsStoreError("unreadable"));
            }, 3_000);
          })
        : answersAfter(100, settingsOf({ displayName: "OF-THE-SECOND-ASK" }))();
    });
    const settled = trackReadings({
      mail: readOrganizationSettingsForMail(ACME.id),
    });
    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    void readOrganizationSettings(ACME.id);

    await vi.advanceTimersByTimeAsync(2_000);

    expect(settled.mail).toMatchObject({
      status: "read",
      settings: { displayName: "OF-THE-SECOND-ASK" },
    });
    expect(
      linesWritten().map((line) => (line as { cause: string }).cause),
    ).toEqual(["unreadable"]);
  });

  it("answers unreadable at its own deadline when no ask filled the slot, though a later ask is still under way", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettings, readOrganizationSettingsForMail } =
      await freshReader();
    const store = probeSettingsStore(ACME.id, neverAnswers);
    const settled = trackReadings({
      mail: readOrganizationSettingsForMail(ACME.id),
    });
    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    void readOrganizationSettings(ACME.id);

    await vi.advanceTimersByTimeAsync(MAIL_DEADLINE_MS - DEADLINE_MS);

    expect(settled.mail).toEqual({ status: "unreadable" });
    expect(store.reads()).toBe(2);
  });

  it("asks the store again for a mail that comes after the page that started a hung ask gave up, as a page would", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettings, readOrganizationSettingsForMail } =
      await freshReader();
    const store = probeSettingsStore(ACME.id, neverAnswers);
    void readOrganizationSettings(ACME.id);
    await vi.advanceTimersByTimeAsync(DEADLINE_MS);

    void readOrganizationSettingsForMail(ACME.id);

    expect(store.reads()).toBe(2);
  });

  it("answers a read of one organization its own, and never another's, while both are under way", async () => {
    vi.useFakeTimers();
    const { readOrganizationSettingsForMail } = await freshReader();
    probeSettingsStore(
      ACME.id,
      answersAfter(2_000, settingsOf({ displayName: "OF-ACME" })),
    );
    probeSettingsStore(
      BETA.id,
      answersAfter(3_000, settingsOf({ displayName: "OF-BETA" })),
    );
    const settled = trackReadings({
      acme: readOrganizationSettingsForMail(ACME.id),
      beta: readOrganizationSettingsForMail(BETA.id),
    });

    await vi.advanceTimersByTimeAsync(3_000);

    expect(settled.acme).toMatchObject({
      settings: { displayName: "OF-ACME" },
    });
    expect(settled.beta).toMatchObject({
      settings: { displayName: "OF-BETA" },
    });
  });

  it("never rejects or throws, and says unreadable with its own cause, when the slot is not what the reader wrote", async () => {
    const { readOrganizationSettingsForMail } = await freshReader();
    (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT] = new Proxy(
      {},
      {
        getOwnPropertyDescriptor: () => {
          throw new Error("a slot that is not plain data");
        },
      },
    );

    await expect(readOrganizationSettingsForMail(ACME.id)).resolves.toEqual({
      status: "unreadable",
    });
    expect(linesWritten()).toEqual([
      {
        event: UNREADABLE_EVENT,
        organizationId: ACME.id,
        cause: "slot-unreadable",
      },
    ]);
  });
});

describe("the line the reader writes", () => {
  it("names the organization it was written for, with the cause, and nothing of its host, its name or its notification address", async () => {
    seedSettings(ACME.id, settingsOf({ locales: ["en"], defaultLocale: "en" }));
    const { readOrganizationSettings } = await freshReader();

    await readOrganizationSettings(ACME.id);

    const [line] = linesWritten() as Record<string, unknown>[];
    expect(Object.keys(line ?? {})).toEqual([
      "event",
      "organizationId",
      "cause",
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(
      /SECRET-NAME|secret\.example|acme/i,
    );
  });

  it("writes one line for an organization and cause however many reads fail, one for another organization, and one for another cause", async () => {
    const { readOrganizationSettings } = await freshReader();
    let failure: Error = new OrganizationSettingsStoreError("unreadable");
    probeSettingsStore(ACME.id, () => Promise.reject(failure));
    probeSettingsStore(BETA.id, () => Promise.reject(failure));

    for (const organization of [ACME.id, ACME.id, BETA.id, ACME.id]) {
      await readOrganizationSettings(organization);
    }
    failure = new OrganizationSettingsStoreError("no-row");
    await readOrganizationSettings(ACME.id);

    expect(linesWritten()).toEqual([
      { event: UNREADABLE_EVENT, organizationId: ACME.id, cause: "unreadable" },
      { event: UNREADABLE_EVENT, organizationId: BETA.id, cause: "unreadable" },
      { event: UNREADABLE_EVENT, organizationId: ACME.id, cause: "no-row" },
    ]);
  });

  it("writes no line for a read that succeeds", async () => {
    const { readOrganizationSettings } = await freshReader();

    await readOrganizationSettings(LEMNARIA_ORGANIZATION_ID);

    expect(warn).not.toHaveBeenCalled();
  });
});

describe("organization-settings-reader.ts", () => {
  const source = readSource(
    "lib/server/organization/organization-settings-reader.ts",
  );

  it("reads source: begins with the server-only import and takes its store from the instance module alone", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source).toContain(
      'from "@/lib/server/organization/organization-settings-instance"',
    );
    expect(source).not.toMatch(/new Neon\w+\(/);
  });

  it("reads source: imports nothing of the persistence package but types, so the reader holds no connection of its own", () => {
    const persistenceImports = [
      ...source.matchAll(/^import [^;]*?from "@lemnaria\/persistence";/gms),
    ].map(([statement]) => statement);

    expect(persistenceImports.length).toBeGreaterThan(0);
    expect(
      persistenceImports.filter(
        (statement) => !statement.startsWith("import type "),
      ),
    ).toEqual([]);
  });
});
