import { OrganizationSettingsStoreError } from "@lemnaria/persistence";
import type { OrganizationSettings } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import {
  probeSettingsStore,
  SETTINGS_SLOT,
} from "../../../support/organization-settings-world";
import { watchUnhandledRejections } from "../../../support/qa-m23-w2-s3-proxy-support";
import { ACME, BETA } from "./directory-for-tests";

/**
 * M23 W2b S2, adversarial. What the settings reader does now that a page and a mail share one ask of the store and
 * wait for it differently: a page gives up at 1,000 ms, a mail at 5,000 ms, and neither shortens or lengthens the
 * other. Asked with fake timers, so every instant is exact: who is answered when, how many asks the store is given, which
 * answer the slot keeps when asks settle out of order, what is written and how often, and what is left running.
 */
const PAGE_DEADLINE_MS = 1_000;
const MAIL_DEADLINE_MS = 5_000;
const START_OF_TEST_TIME = new Date("2026-12-23T10:00:00Z");
const UNREADABLE_EVENT = "organization-settings-unreadable";

function settingsOf(displayName: string): OrganizationSettings {
  return {
    locales: ["ro", "ru"],
    defaultLocale: "ru",
    displayName,
    notificationAddress: null,
    usesDeploymentNotificationAddress: false,
    usesDeploymentShopPhone: false,
    usesDeploymentOrigin: false,
  };
}

async function freshReader() {
  vi.resetModules();
  return import("@/lib/server/organization/organization-settings-reader");
}

type Reader = Awaited<ReturnType<typeof freshReader>>;

/** A store whose k-th read (from 0) is answered by `script[k]`, and the last for every read after. */
interface ScriptedRead {
  readonly after: number;
  readonly outcome: "answer" | "reject" | "hang";
  readonly name?: string;
}

function scriptedStore(script: readonly ScriptedRead[]) {
  let reads = 0;
  const store = probeSettingsStore(ACME.id, () => {
    const step = script[Math.min(reads - 1, script.length - 1)];
    if (step === undefined || step.outcome === "hang") {
      return new Promise<OrganizationSettings>(() => undefined);
    }
    return new Promise<OrganizationSettings>((resolve, reject) => {
      setTimeout(() => {
        if (step.outcome === "answer") resolve(settingsOf(step.name ?? "A"));
        else reject(new OrganizationSettingsStoreError("unreadable"));
      }, step.after);
    });
  });
  const counting = { reads: () => store.reads() };
  reads = 0;
  const original = store.read.bind(store);
  store.read = () => {
    reads += 1;
    return original();
  };
  return counting;
}

interface Settled {
  readonly at: number;
  readonly reading: unknown;
}

/** Records the instant, in ms after the start, and the reading of each named read the moment it settles. */
function tracking<Name extends string>(
  reads: Readonly<Record<Name, Promise<unknown>>>,
): Partial<Record<Name, Settled>> {
  const settled: Partial<Record<Name, Settled>> = {};
  for (const name of Object.keys(reads) as Name[]) {
    void reads[name].then((reading) => {
      settled[name] = {
        at: Date.now() - START_OF_TEST_TIME.getTime(),
        reading,
      };
    });
  }
  return settled;
}

function nameOf(settled: Settled | undefined): string | undefined {
  const reading = settled?.reading as
    | { status: string; settings?: { displayName: string } }
    | undefined;
  return reading?.status === "read" ? reading.settings?.displayName : undefined;
}

function statusOf(settled: Settled | undefined): string | undefined {
  return (settled?.reading as { status?: string } | undefined)?.status;
}

let warn: MockInstance<typeof console.warn>;
let unhandled: ReturnType<typeof watchUnhandledRejections>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  Reflect.deleteProperty(globalThis, SETTINGS_SLOT);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(START_OF_TEST_TIME);
  unhandled = watchUnhandledRejections();
});

afterEach(async () => {
  try {
    await vi.advanceTimersByTimeAsync(10 * MAIL_DEADLINE_MS);
    expect(unhandled.seen).toEqual([]);
  } finally {
    unhandled.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});

function linesWritten(): unknown[] {
  return warn.mock.calls.map((call): unknown => call[1]);
}

async function pass(reader: Reader, ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  void reader;
}

describe("a page and a mail on one slow ask, in either order", () => {
  it.each([
    ["page first", ["page", "mail"]],
    ["mail first", ["mail", "page"]],
  ] as const)(
    "%s: the page is answered unreadable at exactly 1,000 ms and the mail has the store's answer at 3,000 ms, from one ask",
    async (_order, order) => {
      const reader = await freshReader();
      const store = scriptedStore([{ after: 3_000, outcome: "answer" }]);
      const starts = {
        page: () => reader.readOrganizationSettings(ACME.id),
        mail: () => reader.readOrganizationSettingsForMail(ACME.id),
      };
      const [first, second] = order;
      const reads = {
        [first]: starts[first](),
        [second]: starts[second](),
      } as {
        page: Promise<unknown>;
        mail: Promise<unknown>;
      };
      const settled = tracking(reads);

      await pass(reader, PAGE_DEADLINE_MS - 1);
      expect(settled).toEqual({});
      await pass(reader, 1);
      expect(settled.page).toEqual({
        at: PAGE_DEADLINE_MS,
        reading: { status: "unreadable" },
      });
      expect(settled.mail).toBeUndefined();
      await pass(reader, 2_000);

      expect(settled.mail?.at).toBe(3_000);
      expect(nameOf(settled.mail)).toBe("A");
      expect(store.reads()).toBe(1);
    },
  );

  it("a page that joins a mail's ask at 500 ms is answered at 1,000 ms, as one that joined a page's ask would be: 500 ms of waiting, not 1,000", async () => {
    const reader = await freshReader();
    scriptedStore([{ after: 9_000, outcome: "hang" }]);
    const mail = reader.readOrganizationSettingsForMail(ACME.id);
    await pass(reader, 500);
    const page = reader.readOrganizationSettings(ACME.id);
    const settled = tracking({ mail, page });

    await pass(reader, PAGE_DEADLINE_MS);

    expect(settled.page?.at).toBe(PAGE_DEADLINE_MS);
    expect(settled.mail).toBeUndefined();
  });
});

describe("the instants a store answers at", () => {
  it.each([
    [999, "read", "read"],
    [1_000, "read", "read"],
    [1_001, "unreadable", "read"],
    [4_999, "unreadable", "read"],
    [5_000, "unreadable", "read"],
    [5_001, "unreadable", "unreadable"],
  ] as const)(
    "an answer at %i ms: the page gets %s, the mail gets %s",
    async (answerAt, forPage, forMail) => {
      const reader = await freshReader();
      scriptedStore([{ after: answerAt, outcome: "answer" }]);
      const page = reader.readOrganizationSettings(ACME.id);
      const mail = reader.readOrganizationSettingsForMail(ACME.id);
      const settled = tracking({ page, mail });

      await pass(reader, MAIL_DEADLINE_MS + 1);

      expect(statusOf(settled.page)).toBe(forPage);
      expect(statusOf(settled.mail)).toBe(forMail);
      expect(settled.page?.at).toBe(Math.min(answerAt, PAGE_DEADLINE_MS));
      expect(settled.mail?.at).toBe(Math.min(answerAt, MAIL_DEADLINE_MS));
    },
  );

  it("an answer at 1,001 ms after the page gave up is held, and the next caller is served it with no second ask", async () => {
    const reader = await freshReader();
    const store = scriptedStore([
      { after: 1_001, outcome: "answer", name: "LATE" },
    ]);
    const page = reader.readOrganizationSettings(ACME.id);
    const settled = tracking({ page });
    await pass(reader, 1_001);
    expect(statusOf(settled.page)).toBe("unreadable");

    const next = await reader.readOrganizationSettings(ACME.id);
    const nextMail = await reader.readOrganizationSettingsForMail(ACME.id);

    expect(next).toMatchObject({
      status: "read",
      settings: { displayName: "LATE" },
    });
    expect(nextMail).toMatchObject({ status: "read" });
    expect(store.reads()).toBe(1);
  });

  it("an answer that comes after both gave up is still held for the next", async () => {
    const reader = await freshReader();
    scriptedStore([{ after: 7_000, outcome: "answer", name: "VERY-LATE" }]);
    void reader.readOrganizationSettings(ACME.id);
    void reader.readOrganizationSettingsForMail(ACME.id);
    await pass(reader, 7_000);

    expect(await reader.readOrganizationSettingsForMail(ACME.id)).toMatchObject(
      { status: "read", settings: { displayName: "VERY-LATE" } },
    );
  });
});

describe("a rejection between the two deadlines", () => {
  it("is the page's deadline at 1,000 ms and the mail's own cause at 3,000 ms, one line of each and no more", async () => {
    const reader = await freshReader();
    scriptedStore([{ after: 3_000, outcome: "reject" }]);
    const page = reader.readOrganizationSettings(ACME.id);
    const mail = reader.readOrganizationSettingsForMail(ACME.id);
    const settled = tracking({ page, mail });

    await pass(reader, 3_000);

    expect(settled.page).toEqual({
      at: PAGE_DEADLINE_MS,
      reading: { status: "unreadable" },
    });
    expect(settled.mail).toEqual({
      at: 3_000,
      reading: { status: "unreadable" },
    });
    expect(linesWritten()).toEqual([
      { event: UNREADABLE_EVENT, organizationId: ACME.id, cause: "deadline" },
      { event: UNREADABLE_EVENT, organizationId: ACME.id, cause: "unreadable" },
    ]);
  });

  it("is kept nowhere: the next caller asks again", async () => {
    const reader = await freshReader();
    const store = scriptedStore([
      { after: 3_000, outcome: "reject" },
      { after: 10, outcome: "answer", name: "SECOND" },
    ]);
    void reader.readOrganizationSettingsForMail(ACME.id);
    await pass(reader, 3_000);

    const second = reader.readOrganizationSettingsForMail(ACME.id);
    await pass(reader, 10);

    expect(await second).toMatchObject({ settings: { displayName: "SECOND" } });
    expect(store.reads()).toBe(2);
  });
});

describe("two asks that settle out of order", () => {
  it("never lets the older one's answer replace the newer one's, though it settles last", async () => {
    const reader = await freshReader();
    scriptedStore([
      { after: 5_000, outcome: "answer", name: "OLDER" },
      { after: 100, outcome: "answer", name: "NEWER" },
    ]);
    void reader.readOrganizationSettings(ACME.id);
    await pass(reader, 1_500);
    const second = reader.readOrganizationSettings(ACME.id);
    await pass(reader, 100);
    expect(await second).toMatchObject({ settings: { displayName: "NEWER" } });

    await pass(reader, 5_000);

    expect(await reader.readOrganizationSettingsForMail(ACME.id)).toMatchObject(
      { settings: { displayName: "NEWER" } },
    );
  });

  it("keeps the newer answer over the older one when the older settles first only after the slot is stale and the newer is still being asked", async () => {
    const reader = await freshReader();
    scriptedStore([
      { after: 100, outcome: "answer", name: "FIRST" },
      { after: 5_000, outcome: "answer", name: "SLOW-SECOND" },
      { after: 100, outcome: "answer", name: "THIRD" },
    ]);
    await Promise.all([
      reader.readOrganizationSettings(ACME.id),
      pass(reader, 100),
    ]);
    await pass(reader, 30_000);
    void reader.readOrganizationSettings(ACME.id);
    await pass(reader, 1_500);
    const third = reader.readOrganizationSettings(ACME.id);
    await pass(reader, 100);
    expect(await third).toMatchObject({ settings: { displayName: "THIRD" } });

    await pass(reader, 5_000);

    expect(await reader.readOrganizationSettingsForMail(ACME.id)).toMatchObject(
      { settings: { displayName: "THIRD" } },
    );
  });

  it("is two asks in one millisecond, answered by the first to be asked: a tie keeps what is held", async () => {
    const reader = await freshReader();
    const store = scriptedStore([
      { after: 2_000, outcome: "answer", name: "FIRST-ASKED" },
      { after: 100, outcome: "answer", name: "SECOND-ASKED" },
    ]);
    void reader.readOrganizationSettings(ACME.id);
    await pass(reader, PAGE_DEADLINE_MS);
    void reader.readOrganizationSettings(ACME.id);
    await pass(reader, 100);
    expect(store.reads()).toBe(2);

    await pass(reader, 2_000);

    expect(await reader.readOrganizationSettingsForMail(ACME.id)).toMatchObject(
      { settings: { displayName: "SECOND-ASKED" } },
    );
  });
});

describe("a store that stops answering", () => {
  it.each([
    ["pages only", ["page"]],
    ["mails only", ["mail"]],
    ["pages and mails", ["page", "mail"]],
  ] as const)(
    "%s, one caller every 100 ms for 10 s: one ask per 1,000 ms and no more, a mail's ask let go at the page's 1,000 ms as a page's is",
    async (_who, kinds) => {
      const reader = await freshReader();
      const store = scriptedStore([{ after: 0, outcome: "hang" }]);
      const calls: Promise<unknown>[] = [];
      for (let tick = 0; tick < 100; tick += 1) {
        const kind = kinds[tick % kinds.length];
        calls.push(
          kind === "page"
            ? reader.readOrganizationSettings(ACME.id)
            : reader.readOrganizationSettingsForMail(ACME.id),
        );
        await pass(reader, 100);
      }

      expect(store.reads()).toBe(10);
      await pass(reader, MAIL_DEADLINE_MS);
      expect(
        (await Promise.all(calls)).every(
          (reading) => (reading as { status: string }).status === "unreadable",
        ),
      ).toBe(true);
    },
  );

  it("is asked for each organization on its own, so a hung store of one costs another nothing", async () => {
    const reader = await freshReader();
    scriptedStore([{ after: 0, outcome: "hang" }]);
    probeSettingsStore(BETA.id, () => Promise.resolve(settingsOf("BETA")));

    const beta = await reader.readOrganizationSettingsForMail(BETA.id);
    void reader.readOrganizationSettingsForMail(ACME.id);

    expect(beta).toMatchObject({ settings: { displayName: "BETA" } });
  });
});

describe("what is left behind", () => {
  it.each([
    ["answers at 300 ms", [{ after: 300, outcome: "answer" }]],
    ["answers at 3,000 ms", [{ after: 3_000, outcome: "answer" }]],
    ["rejects at 300 ms", [{ after: 300, outcome: "reject" }]],
    ["rejects at 6,000 ms", [{ after: 6_000, outcome: "reject" }]],
    ["never answers", [{ after: 0, outcome: "hang" }]],
  ] as const)(
    "a page and a mail on a store that %s leave no timer running once both are answered",
    async (_what, script) => {
      const reader = await freshReader();
      scriptedStore(script);
      const page = reader.readOrganizationSettings(ACME.id);
      const mail = reader.readOrganizationSettingsForMail(ACME.id);

      await pass(reader, 2 * MAIL_DEADLINE_MS);
      await Promise.all([page, mail]);

      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("a mail alone on a store that answers at 3,000 ms leaves neither its own timer nor the page's", async () => {
    const reader = await freshReader();
    scriptedStore([{ after: 3_000, outcome: "answer" }]);
    const mail = reader.readOrganizationSettingsForMail(ACME.id);

    await pass(reader, 3_000);
    await mail;

    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["a page and a mail", ["page", "mail"]],
    ["a mail alone", ["mail"]],
    ["a page alone", ["page"]],
  ] as const)(
    "%s on an answer at 300 ms leave no timer running at 300 ms: the answer cancels the page's deadline and the mail's",
    async (_who, kinds) => {
      const reader = await freshReader();
      scriptedStore([{ after: 300, outcome: "answer" }]);
      const reads = kinds.map((kind) =>
        kind === "page"
          ? reader.readOrganizationSettings(ACME.id)
          : reader.readOrganizationSettingsForMail(ACME.id),
      );

      await pass(reader, 300);
      await Promise.all(reads);

      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("a held reading answers a mail and a page at no timer and no ask", async () => {
    const reader = await freshReader();
    const store = scriptedStore([{ after: 10, outcome: "answer" }]);
    const first = reader.readOrganizationSettingsForMail(ACME.id);
    await pass(reader, 10);
    await first;

    await reader.readOrganizationSettings(ACME.id);
    await reader.readOrganizationSettingsForMail(ACME.id);

    expect(vi.getTimerCount()).toBe(0);
    expect(store.reads()).toBe(1);
  });
});

describe("what is written", () => {
  it("is one line per organization and cause for the whole process, a page's and a mail's alike: a mail that times out after a page did writes none", async () => {
    const reader = await freshReader();
    scriptedStore([{ after: 0, outcome: "hang" }]);
    const page = reader.readOrganizationSettings(ACME.id);
    const mail = reader.readOrganizationSettingsForMail(ACME.id);

    await pass(reader, MAIL_DEADLINE_MS);
    await Promise.all([page, mail]);

    expect(linesWritten()).toEqual([
      { event: UNREADABLE_EVENT, organizationId: ACME.id, cause: "deadline" },
    ]);
  });

  it("names the organization and the cause and nothing else, whatever the store was holding or threw", async () => {
    const reader = await freshReader();
    const hostile = {
      message:
        "SECRET-HOST.acme.example SECRET-ADDRESS@acme.example SECRET-NAME",
      toString: () => "SECRET-TOSTRING",
    };
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a store may reject with anything
    probeSettingsStore(ACME.id, () => Promise.reject(hostile));

    await reader.readOrganizationSettingsForMail(ACME.id);

    expect(linesWritten()).toEqual([
      {
        event: UNREADABLE_EVENT,
        organizationId: ACME.id,
        cause: "store-unavailable",
      },
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/SECRET/u);
  });
});

describe("a store that rejects with a value that cannot be read", () => {
  it.each([
    [
      "a proxy that throws when its prototype is asked",
      () =>
        new Proxy(
          {},
          {
            getPrototypeOf() {
              throw new Error("SECRET-TRAP");
            },
          },
        ),
    ],
    [
      "a proxy that throws on every read",
      () =>
        new Proxy(
          {},
          {
            get() {
              throw new Error("SECRET-TRAP");
            },
          },
        ),
    ],
    ["an object with no prototype", () => Object.create(null) as object],
    ["undefined", () => undefined],
  ])(
    "%s: the page is answered unreadable by its deadline at the latest, the mail by its own, and nothing is left unhandled",
    async (_what, thrown) => {
      const reader = await freshReader();
      probeSettingsStore(ACME.id, () => Promise.reject(thrown() as Error));
      const page = reader.readOrganizationSettings(ACME.id);
      const mail = reader.readOrganizationSettingsForMail(ACME.id);
      const settled = tracking({ page, mail });

      await pass(reader, MAIL_DEADLINE_MS);

      expect(statusOf(settled.page)).toBe("unreadable");
      expect(statusOf(settled.mail)).toBe("unreadable");
      expect(JSON.stringify(warn.mock.calls)).not.toMatch(/SECRET/u);
    },
  );
});
