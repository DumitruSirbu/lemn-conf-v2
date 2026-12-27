import {
  OrganizationDirectoryError,
  TranslationStoreError,
  VERSION_NOT_FOUND,
  type OrganizationId,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import type { AppLocale } from "@/i18n/routing";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";
import {
  createDirectoryFailureReporter,
  createEffectiveMessagesLoader,
  createEffectiveMessagesLoaders,
  DEFAULT_OVERLAY_TIMINGS,
  type DeployedMessages,
  type DirectoryFallbackLine,
  loadDeployedMessagesAfterDirectoryFailure,
  type EffectiveMessagesDependencies,
  type OverlayFallbackLine,
  type OverlayTimings,
} from "@/lib/server/translations/effective-messages";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";
import { PLATFORM_NAME } from "@/signup/platform-name";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

// The loader of the catalogue a customer reads (M14 W3; ADR 0188 D3, R2, S3): the newest published version's texts over the
// files, and the files whenever the overlay cannot be had. Every test builds its own loader over a counted store, so a
// memo, a back-off or a throttle never reaches the next test.

const ORGANIZATION = LEMNARIA_ORGANIZATION_ID;

const FILES: Readonly<Record<AppLocale, DeployedMessages>> = {
  ro: roMessages,
  ru: ruMessages as DeployedMessages,
};

const VERSION = { versionId: "translationVersion002", sequenceNumber: 2 };
const NEXT_VERSION = { versionId: "translationVersion003", sequenceNumber: 3 };
const PUBLISHED_RO = `${roMessages.brand} (published)`;
const PUBLISHED_RU = `${ruMessages.brand} (published)`;

/** Both languages published over the files they were written against. */
const APPLYING_TEXTS = {
  ro: { brand: { text: PUBLISHED_RO, base: roMessages.brand } },
  ru: { brand: { text: PUBLISHED_RU, base: ruMessages.brand } },
};

/** An entry whose base is not the file's text: stale, so it must never reach the output. */
const STALE_TEXTS = {
  ro: { brand: { text: PUBLISHED_RO, base: `${roMessages.brand} (older)` } },
};

const FAST_TIMINGS: OverlayTimings = {
  ...DEFAULT_OVERLAY_TIMINGS,
  newestVersionDeadlineMs: 40,
  textsDeadlineMs: 40,
};

type Texts = Promise<
  { kind: "found"; texts: unknown } | typeof VERSION_NOT_FOUND
>;

interface CountedStore {
  readonly readNewestVersionId: ReturnType<typeof vi.fn>;
  readonly readTexts: ReturnType<typeof vi.fn>;
  readonly readReviews: ReturnType<typeof vi.fn>;
}

function countedStore(options: {
  readonly newest?: () => Promise<typeof VERSION>;
  readonly texts?: (versionId: string) => Texts;
}): CountedStore {
  return {
    readNewestVersionId: vi.fn(
      options.newest ?? (() => Promise.resolve(VERSION)),
    ),
    readTexts: vi.fn(
      options.texts ??
        (() =>
          Promise.resolve({ kind: "found" as const, texts: APPLYING_TEXTS })),
    ),
    readReviews: vi.fn(() => {
      throw new Error("the customer path must never read the reviews");
    }),
  };
}

function aClock() {
  let nowMs = 1_000_000;
  return {
    now: () => nowMs,
    advance: (milliseconds: number) => {
      nowMs += milliseconds;
    },
  };
}

/** One `requestScoped` whose request boundary a test draws by hand: React's `cache` does nothing outside a render. */
function manualRequests() {
  const resets: (() => void)[] = [];
  return {
    requestScoped: <T>(compute: () => Promise<T>) => {
      let held: Promise<unknown> | undefined;
      resets.push(() => {
        held = undefined;
      });
      return () => (held ??= compute()) as Promise<T>;
    },
    startNextRequest: () => {
      for (const reset of resets) reset();
    },
  };
}

function loaderOver(
  store: CountedStore,
  overrides: Partial<EffectiveMessagesDependencies> = {},
) {
  const lines: OverlayFallbackLine[] = [];
  const clock = aClock();
  const requests = manualRequests();
  const loader = createEffectiveMessagesLoader(ORGANIZATION, {
    store: () => store,
    environment: () => ({}),
    deployedMessages: (locale) => Promise.resolve(FILES[locale]),
    now: clock.now,
    createdRows: () => Promise.resolve({ bookVersionId: "book-1", rows: [] }),
    writeLine: (line) => lines.push(line),
    requestScoped: requests.requestScoped,
    timings: FAST_TIMINGS,
    ...overrides,
  });
  return { loader, lines, clock, requests };
}

function deferred<T>() {
  let settle: (value: T) => void = () => undefined;
  let fail: (failure: unknown) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  return { promise, settle, fail };
}

const neverAnswers = (): Promise<never> => new Promise<never>(() => undefined);

describe("an applying entry and a stale one (A3-2)", () => {
  it("renders the published text of each language on the next request", async () => {
    const { loader, requests } = loaderOver(countedStore({}));

    const ro = await loader.load("ro");
    requests.startNextRequest();
    const ru = await loader.load("ru");

    expect(ro.brand).toBe(PUBLISHED_RO);
    expect(ru.brand).toBe(PUBLISHED_RU);
    expect(ro.meta).toEqual(roMessages.meta);
  });

  it("renders the file text for an entry written over another file text", async () => {
    const { loader } = loaderOver(
      countedStore({
        texts: () =>
          Promise.resolve({ kind: "found" as const, texts: STALE_TEXTS }),
      }),
    );

    const ro = await loader.load("ro");

    expect(ro.brand).toBe(roMessages.brand);
  });

  it("never adds a key the files do not have, and never reaches a prototype", async () => {
    const hostile = JSON.parse(
      '{"ro":{"__proto__":{"text":"x","base":"y"},"constructor":{"text":"x","base":"y"},"not.a.key":{"text":"x","base":null}}}',
    ) as unknown;
    const { loader } = loaderOver(
      countedStore({
        texts: () =>
          Promise.resolve({ kind: "found" as const, texts: hostile }),
      }),
    );

    const ro = await loader.load("ro");

    expect(Object.keys(ro)).toEqual(Object.keys(roMessages));
    expect(Object.hasOwn(ro, "not.a.key")).toBe(false);
    expect(({} as Record<string, unknown>).text).toBeUndefined();
  });
});

describe("what a request costs the store (A3-3)", () => {
  it("reads the newest version's id once per request, however many catalogues the request asks for", async () => {
    const store = countedStore({});
    const { loader, requests } = loaderOver(store);

    await Promise.all([
      loader.load("ro"),
      loader.load("ru"),
      loader.load("ro"),
    ]);
    expect(store.readNewestVersionId).toHaveBeenCalledTimes(1);

    requests.startNextRequest();
    await loader.load("ro");
    expect(store.readNewestVersionId).toHaveBeenCalledTimes(2);
  });

  it("reads a version's texts once per process, and never reads the reviews", async () => {
    const store = countedStore({});
    const { loader, requests } = loaderOver(store);

    for (let request = 0; request < 4; request += 1) {
      requests.startNextRequest();
      await loader.load(request % 2 === 0 ? "ro" : "ru");
    }

    expect(store.readTexts).toHaveBeenCalledTimes(1);
    expect(store.readTexts).toHaveBeenCalledWith(VERSION.versionId);
    expect(store.readReviews).not.toHaveBeenCalled();
  });

  it("keeps the newest two versions: a third evicts the oldest, which is read again if it is ever the newest", async () => {
    let newest = VERSION;
    const store = countedStore({ newest: () => Promise.resolve(newest) });
    const { loader, requests } = loaderOver(store);
    const versions = [
      VERSION,
      NEXT_VERSION,
      { versionId: "translationVersion004", sequenceNumber: 4 },
    ];

    for (const version of versions) {
      newest = version;
      requests.startNextRequest();
      await loader.load("ro");
    }
    expect(store.readTexts).toHaveBeenCalledTimes(3);
    newest = NEXT_VERSION;
    requests.startNextRequest();
    await loader.load("ro");
    newest = VERSION;
    requests.startNextRequest();
    await loader.load("ro");

    expect(store.readTexts).toHaveBeenCalledTimes(4);
  });
});

describe("a store that cannot answer (A3-1)", () => {
  async function fallbackOf(
    failure: () => Promise<never>,
    locale: AppLocale = "ro",
  ) {
    const { loader, lines } = loaderOver(countedStore({ newest: failure }));
    const messages = await loader.load(locale);
    return { messages, lines };
  }

  it("serves the file catalogue itself when the store throws, with one line of the closed code unreachable", async () => {
    const { messages, lines } = await fallbackOf(() =>
      Promise.reject(new Error("connect ECONNREFUSED 10.0.0.1:5432")),
    );

    expect(messages).toBe(roMessages);
    expect(lines).toEqual([
      {
        event: "translations-fell-back-to-files",
        cause: "unreachable",
        organizationId: ORGANIZATION,
      },
    ]);
  });

  it("serves the files, with the code timeout, when the newest version's id passes its deadline", async () => {
    const { messages, lines } = await fallbackOf(neverAnswers);

    expect(messages).toBe(roMessages);
    expect(lines.map(({ cause }) => cause)).toEqual(["timeout"]);
  });

  it("serves the files, with the code missing-grant, when a table or a grant is missing", async () => {
    const { lines } = await fallbackOf(() =>
      Promise.reject(
        new TranslationStoreError(
          "read the newest translation version",
          "unavailable",
        ),
      ),
    );

    expect(lines.map(({ cause }) => cause)).toEqual(["missing-grant"]);
  });

  it.each([
    ["an answer that is not an object", "not a document"],
    ["an array", [1, 2, 3]],
    ["null", null],
  ])(
    "serves the files, with the code unparseable, for %s",
    async (_name, texts) => {
      const { loader, lines } = loaderOver(
        countedStore({
          texts: () => Promise.resolve({ kind: "found" as const, texts }),
        }),
      );

      const messages = await loader.load("ro");

      expect(messages).toBe(roMessages);
      expect(lines.map(({ cause }) => cause)).toEqual(["unparseable"]);
    },
  );

  it("serves the files, with the code unparseable, for a version that is not there, and does not memoise the answer", async () => {
    const store = countedStore({
      texts: () => Promise.resolve(VERSION_NOT_FOUND),
    });
    const { loader, clock, requests } = loaderOver(store);

    expect(await loader.load("ro")).toBe(roMessages);
    clock.advance(DEFAULT_OVERLAY_TIMINGS.backoffMs + 1);
    requests.startNextRequest();
    await loader.load("ro");

    expect(store.readTexts).toHaveBeenCalledTimes(2);
  });

  it("never lets an entry of a failed read reach the output", async () => {
    const { loader } = loaderOver(
      countedStore({
        texts: () => Promise.reject(new Error("the second query failed")),
      }),
    );

    const ro = await loader.load("ro");

    expect(ro.brand).toBe(roMessages.brand);
  });

  it("writes no driver text, whatever a thrown message holds (a property over the messages)", async () => {
    const baseline = JSON.stringify({
      event: "translations-fell-back-to-files",
      cause: "unreachable",
      organizationId: ORGANIZATION,
    });
    await fc.assert(
      fc.asyncProperty(
        fc
          .string({ minLength: 8, maxLength: 80 })
          .filter((message) => !baseline.includes(message)),
        async (message) => {
          const { lines } = await fallbackOf(() =>
            Promise.reject(new Error(message)),
          );
          const written = JSON.stringify(lines);

          expect(written).not.toContain(message);
          expect(lines).toHaveLength(1);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("writes one line per cause in a throttle window, and another once the window has passed", async () => {
    const store = countedStore({
      newest: () => Promise.reject(new Error("down")),
    });
    const { loader, lines, clock, requests } = loaderOver(store);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      clock.advance(DEFAULT_OVERLAY_TIMINGS.backoffMs + 1);
      requests.startNextRequest();
      await loader.load("ro");
    }
    expect(store.readNewestVersionId).toHaveBeenCalledTimes(5);
    expect(lines).toHaveLength(1);

    clock.advance(DEFAULT_OVERLAY_TIMINGS.logThrottleMs);
    requests.startNextRequest();
    await loader.load("ro");

    expect(lines).toHaveLength(2);
  });

  it("resolves for every failure and never rejects: the page's status is the file-only render's", async () => {
    const failures = [
      () => Promise.reject(new Error("x")),
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a store may reject with anything at all
      () => Promise.reject("a string, not an Error"),
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a store may reject with anything at all
      () => Promise.reject(undefined),
      neverAnswers,
    ];
    for (const failure of failures) {
      const { loader } = loaderOver(countedStore({ newest: failure }));

      await expect(loader.load("ru")).resolves.toBe(ruMessages);
    }
  });
});

describe("one fetch, shared, with its own deadline and a back-off (A3-9)", () => {
  it("causes one readTexts for fifty concurrent requests at one new version id", async () => {
    const answer = deferred<Awaited<Texts>>();
    const store = countedStore({ texts: () => answer.promise });
    const { loader } = loaderOver(store, {
      requestScoped: (compute) => compute,
      timings: { ...FAST_TIMINGS, textsDeadlineMs: 2_000 },
    });

    const loads = Array.from({ length: 50 }, () => loader.load("ro"));
    await vi.waitFor(() => {
      expect(store.readTexts).toHaveBeenCalled();
    });
    answer.settle({ kind: "found", texts: APPLYING_TEXTS });
    const all = await Promise.all(loads);

    expect(store.readTexts).toHaveBeenCalledTimes(1);
    expect(all.every((messages) => messages.brand === PUBLISHED_RO)).toBe(true);
  });

  it("evicts a rejected fetch, reads nothing during the back-off, and fetches again after it", async () => {
    let attempt = 0;
    const store = countedStore({
      texts: () =>
        ++attempt === 1
          ? Promise.reject(new Error("the first query failed"))
          : Promise.resolve({ kind: "found" as const, texts: APPLYING_TEXTS }),
    });
    const { loader, clock, requests } = loaderOver(store);

    const failed = await loader.load("ro");
    expect(failed.brand).toBe(roMessages.brand);

    const readsBefore = store.readNewestVersionId.mock.calls.length;
    clock.advance(DEFAULT_OVERLAY_TIMINGS.backoffMs - 1);
    requests.startNextRequest();
    const during = await loader.load("ro");
    expect(during.brand).toBe(roMessages.brand);
    expect(store.readNewestVersionId).toHaveBeenCalledTimes(readsBefore);
    expect(store.readTexts).toHaveBeenCalledTimes(1);

    clock.advance(2);
    requests.startNextRequest();
    const after = await loader.load("ro");
    expect(after.brand).toBe(PUBLISHED_RO);
    expect(store.readTexts).toHaveBeenCalledTimes(2);
  });

  it("serves the files to a request past the fetch's deadline, and the merged texts to the next one at that version", async () => {
    const answer = deferred<Awaited<Texts>>();
    const store = countedStore({ texts: () => answer.promise });
    const { loader, lines, requests } = loaderOver(store);

    const late = await loader.load("ro");
    expect(late).toBe(roMessages);
    expect(lines.map(({ cause }) => cause)).toEqual(["timeout"]);

    answer.settle({ kind: "found", texts: APPLYING_TEXTS });
    requests.startNextRequest();
    const later = await loader.load("ro");

    expect(later.brand).toBe(PUBLISHED_RO);
    expect(store.readTexts).toHaveBeenCalledTimes(1);
  });

  it("starts no back-off for a request that passed the deadline: only a failure does", async () => {
    const answer = deferred<Awaited<Texts>>();
    const store = countedStore({ texts: () => answer.promise });
    const { loader, requests } = loaderOver(store);

    await loader.load("ro");
    requests.startNextRequest();
    await loader.load("ru");

    expect(store.readNewestVersionId).toHaveBeenCalledTimes(2);
  });

  it("reports, evicts and backs off a fetch that rejects after its request gave up, without an unhandled rejection", async () => {
    const answer = deferred<Awaited<Texts>>();
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    const store = countedStore({ texts: () => answer.promise });
    const { loader, lines, requests } = loaderOver(store);

    await loader.load("ro");
    answer.fail(new Error("the shared query failed late"));
    await vi.waitFor(() => {
      expect(lines.map(({ cause }) => cause)).toContain("unreachable");
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    process.off("unhandledRejection", unhandled);
    requests.startNextRequest();
    await loader.load("ro");

    expect(unhandled).not.toHaveBeenCalled();
    expect(store.readNewestVersionId).toHaveBeenCalledTimes(1);
  });

  it("never serves the files from the memo once the version's texts are available", async () => {
    const answer = deferred<Awaited<Texts>>();
    const store = countedStore({ texts: () => answer.promise });
    const { loader, requests } = loaderOver(store);
    expect(await loader.load("ro")).toBe(roMessages);

    answer.settle({ kind: "found", texts: APPLYING_TEXTS });
    for (let request = 0; request < 3; request += 1) {
      requests.startNextRequest();
      expect((await loader.load("ro")).brand).toBe(PUBLISHED_RO);
    }
  });
});

describe("file-only mode (A3-4)", () => {
  async function storeCallsWith(environment: Record<string, string>) {
    const store = countedStore({});
    const { loader } = loaderOver(store, { environment: () => environment });
    const messages = await loader.load("ro");
    return { store, messages };
  }

  it("never calls the store when the flag is set", async () => {
    const { store, messages } = await storeCallsWith({
      LEMNARIA_TRANSLATIONS_FILES_ONLY: "1",
    });

    expect(messages).toBe(roMessages);
    expect(store.readNewestVersionId).not.toHaveBeenCalled();
    expect(store.readTexts).not.toHaveBeenCalled();
  });

  it.each(["preview", "production"])(
    "calls the store on a %s deployment even with the flag set",
    async (vercelEnvironment) => {
      const { store, messages } = await storeCallsWith({
        LEMNARIA_TRANSLATIONS_FILES_ONLY: "1",
        VERCEL_ENV: vercelEnvironment,
      });

      expect(store.readNewestVersionId).toHaveBeenCalledTimes(1);
      expect(messages.brand).toBe(PUBLISHED_RO);
    },
  );

  it("does not call the store with VERCEL_ENV=development and the flag set", async () => {
    const { store } = await storeCallsWith({
      LEMNARIA_TRANSLATIONS_FILES_ONLY: "1",
      VERCEL_ENV: "development",
    });

    expect(store.readNewestVersionId).not.toHaveBeenCalled();
  });

  it.each(["", "0", "true", " 1", "01"])(
    "is not file-only for the flag value %j: only exactly 1 opts in",
    async (value) => {
      const { store } = await storeCallsWith({
        LEMNARIA_TRANSLATIONS_FILES_ONLY: value,
      });

      expect(store.readNewestVersionId).toHaveBeenCalledTimes(1);
    },
  );

  it("calls the store when the flag is absent", async () => {
    const { store } = await storeCallsWith({});

    expect(store.readNewestVersionId).toHaveBeenCalledTimes(1);
  });
});

describe("a store that cannot even be made", () => {
  it("serves the files with the code unreachable, and tries to make it again after the back-off", async () => {
    const make = vi.fn(() => {
      throw new Error("DATABASE_URL is not set");
    });
    const { loader, lines, clock, requests } = loaderOver(countedStore({}), {
      store: make,
    });

    expect(await loader.load("ro")).toBe(roMessages);
    clock.advance(DEFAULT_OVERLAY_TIMINGS.backoffMs + 1);
    requests.startNextRequest();
    await loader.load("ro");

    expect(make).toHaveBeenCalledTimes(2);
    expect(lines.map(({ cause }) => cause)).toEqual(["unreachable"]);
  });
});

describe("the created rows of the active book (M14 W6, A6-1, A6-2, security read N3)", () => {
  const ROW = {
    id: "ClassTier000000000001",
    kind: "hardware" as const,
    name: "Clasa GTV",
    description: "",
  };
  const KEY = `createdRow.${ROW.id}.name`;
  const PUBLISHED = {
    ro: { [KEY]: { text: "Clasa GTV Premium", base: ROW.name } },
    ru: { [KEY]: { text: "Класс GTV", base: null } },
  };
  const storeHolding = (texts: unknown) =>
    countedStore({
      texts: () => Promise.resolve({ kind: "found" as const, texts }),
    });
  const namespaceOf = (messages: unknown) =>
    (messages as Record<string, unknown>).createdRow;

  it("injects each language's published words for the rows the active book holds, and no other key of the files changes", async () => {
    const { loader } = loaderOver(storeHolding(PUBLISHED), {
      createdRows: () =>
        Promise.resolve({ bookVersionId: "book-1", rows: [ROW] }),
    });

    const [ro, ru] = await Promise.all([loader.load("ro"), loader.load("ru")]);

    expect(namespaceOf(ro)).toEqual({
      [ROW.id]: { name: "Clasa GTV Premium" },
    });
    expect(namespaceOf(ru)).toEqual({ [ROW.id]: { name: "Класс GTV" } });
    expect(
      Object.keys(ro).filter((name) => !Object.hasOwn(roMessages, name)),
    ).toEqual(["createdRow"]);
    expect({ ...ro, createdRow: undefined }).toEqual({
      ...roMessages,
      createdRow: undefined,
    });
  });

  it("injects nothing for a row the active book no longer holds: its entry is inert", async () => {
    const { loader } = loaderOver(storeHolding(PUBLISHED), {
      createdRows: () => Promise.resolve({ bookVersionId: "book-2", rows: [] }),
    });

    const ru = await loader.load("ru");

    expect(namespaceOf(ru)).toBeUndefined();
    expect(Object.keys(ru)).toEqual(Object.keys(ruMessages));
  });

  it("is keyed by the price book as well as the translation version: a price publish that removes the row is not served the old injection", async () => {
    let active: {
      bookVersionId: string;
      rows: readonly (typeof ROW)[];
    } = { bookVersionId: "book-1", rows: [ROW] };
    const store = storeHolding(PUBLISHED);
    const { loader, requests } = loaderOver(store, {
      createdRows: () => Promise.resolve(active),
    });

    const before = await loader.load("ru");
    requests.startNextRequest();
    const sameBook = await loader.load("ru");
    active = { bookVersionId: "book-2", rows: [] };
    requests.startNextRequest();
    const afterPricePublish = await loader.load("ru");

    expect(namespaceOf(before)).toBeDefined();
    expect(sameBook).toBe(before);
    expect(namespaceOf(afterPricePublish)).toBeUndefined();
    expect(store.readTexts).toHaveBeenCalledTimes(1);
  });

  it("serves the files' overlay with no created row's words when the book cannot be read, backs off its own reads, and never backs off the files'", async () => {
    const store = storeHolding({
      ro: { ...APPLYING_TEXTS.ro, ...PUBLISHED.ro },
    });
    const createdRows = vi.fn(() =>
      Promise.reject(new Error("the price store is down")),
    );
    const { loader, lines, requests, clock } = loaderOver(store, {
      createdRows,
    });

    const ro = await loader.load("ro");
    requests.startNextRequest();
    const again = await loader.load("ro");
    clock.advance(DEFAULT_OVERLAY_TIMINGS.backoffMs);
    requests.startNextRequest();
    await loader.load("ro");

    expect(ro.brand).toBe(PUBLISHED_RO);
    expect(namespaceOf(ro)).toBeUndefined();
    expect(again.brand).toBe(PUBLISHED_RO);
    expect(store.readNewestVersionId).toHaveBeenCalledTimes(3);
    expect(
      createdRows,
      "once, then not until the window has passed",
    ).toHaveBeenCalledTimes(2);
    expect(lines).toEqual([]);
  });

  it("reads no book, however many pages are asked for, while the version holds no created row's words", async () => {
    const createdRows = vi.fn(() =>
      Promise.resolve({ bookVersionId: "book-1", rows: [ROW] }),
    );
    const { loader, requests } = loaderOver(countedStore({}), { createdRows });

    const first = await loader.load("ro");
    requests.startNextRequest();
    const second = await loader.load("ro");

    expect(first.brand).toBe(PUBLISHED_RO);
    expect(second).toBe(first);
    expect(createdRows).not.toHaveBeenCalled();
  });

  it("merges the files' share once per version and language while the book cannot be read", async () => {
    const store = storeHolding({
      ro: { ...APPLYING_TEXTS.ro, ...PUBLISHED.ro },
    });
    const createdRows = vi.fn(() =>
      Promise.reject(new Error("the price store is down")),
    );
    const { loader, requests } = loaderOver(store, { createdRows });

    const first = await loader.load("ro");
    requests.startNextRequest();
    const second = await loader.load("ro");

    expect(second).toBe(first);
    expect(first.brand).toBe(PUBLISHED_RO);
  });

  it("serves the rows' words, and not the files' merge, once the book can be read again", async () => {
    let isDown = true;
    const store = storeHolding(PUBLISHED);
    const { loader, requests, clock } = loaderOver(store, {
      createdRows: () =>
        isDown
          ? Promise.reject(new Error("the price store is down"))
          : Promise.resolve({ bookVersionId: "book-1", rows: [ROW] }),
    });

    const whileDown = await loader.load("ru");
    isDown = false;
    clock.advance(DEFAULT_OVERLAY_TIMINGS.backoffMs);
    requests.startNextRequest();
    const afterwards = await loader.load("ru");

    expect(namespaceOf(whileDown)).toBeUndefined();
    expect(namespaceOf(afterwards)).toEqual({
      [ROW.id]: { name: "Класс GTV" },
    });
  });

  it("is not read at all in file-only mode", async () => {
    const createdRows = vi.fn(() =>
      Promise.resolve({ bookVersionId: "book-1", rows: [ROW] }),
    );
    const { loader } = loaderOver(storeHolding(PUBLISHED), {
      createdRows,
      environment: () => ({ LEMNARIA_TRANSLATIONS_FILES_ONLY: "1" }),
    });

    const ro = await loader.load("ro");

    expect(createdRows).not.toHaveBeenCalled();
    expect(ro).toBe(roMessages);
  });
});

describe("each organization's overlay is its own (M18 W6b-12, I4)", () => {
  const ORGANIZATION_A = ORGANIZATION;
  const ORGANIZATION_B = 3 as OrganizationId;
  const BRAND_OF_A = "Brand published by A";
  const BRAND_OF_B = "Brand published by B";
  const SHARED_VERSION = {
    versionId: "translationVersion002",
    sequenceNumber: 2,
  };

  const textsPublishing = (brand: string) => ({
    ro: { brand: { text: brand, base: roMessages.brand } },
  });
  const storeOf = (brand: string, newest: () => Promise<typeof VERSION>) =>
    countedStore({
      newest,
      texts: () =>
        Promise.resolve({
          kind: "found" as const,
          texts: textsPublishing(brand),
        }),
    });
  const storeOfA = (newest = () => Promise.resolve(SHARED_VERSION)) =>
    storeOf(BRAND_OF_A, newest);
  const storeOfB = (newest = () => Promise.resolve(SHARED_VERSION)) =>
    storeOf(BRAND_OF_B, newest);

  function storeOfOrganization(
    stores: ReadonlyMap<OrganizationId, CountedStore>,
    organization: OrganizationId,
  ): CountedStore {
    const store = stores.get(organization);
    if (store === undefined) throw new Error("no store planted for it");
    return store;
  }

  /** The loaders of both organizations, each over its own store, sharing one clock, one request boundary and one log. */
  function loadersOver(
    stores: ReadonlyMap<OrganizationId, CountedStore>,
    overrides: Partial<EffectiveMessagesDependencies> = {},
    createdRowsOf: (
      organization: OrganizationId,
    ) => EffectiveMessagesDependencies["createdRows"] = () => () =>
      Promise.resolve({ bookVersionId: "book-1", rows: [] }),
  ) {
    const lines: OverlayFallbackLine[] = [];
    const clock = aClock();
    const requests = manualRequests();
    const loaderOf = createEffectiveMessagesLoaders((organization) => ({
      store: () => storeOfOrganization(stores, organization),
      environment: () => ({}),
      deployedMessages: (locale) => Promise.resolve(FILES[locale]),
      now: clock.now,
      createdRows: createdRowsOf(organization),
      writeLine: (line) => lines.push(line),
      requestScoped: requests.requestScoped,
      timings: FAST_TIMINGS,
      ...overrides,
    }));
    return { loaderOf, lines, clock, requests };
  }

  it.each([
    ["A first", [ORGANIZATION_A, ORGANIZATION_B]],
    ["B first", [ORGANIZATION_B, ORGANIZATION_A]],
  ])(
    "gives two organizations whose newest versions share one id a catalogue each, and fetches only its own texts (%s)",
    async (_order, organizations) => {
      const storeA = storeOfA();
      const storeB = storeOfB();
      const { loaderOf } = loadersOver(
        new Map([
          [ORGANIZATION_A, storeA],
          [ORGANIZATION_B, storeB],
        ]),
      );

      const catalogues = new Map<OrganizationId, DeployedMessages>();
      for (const organization of organizations) {
        catalogues.set(organization, await loaderOf(organization).load("ro"));
      }

      expect(catalogues.get(ORGANIZATION_A)?.brand).toBe(BRAND_OF_A);
      expect(catalogues.get(ORGANIZATION_B)?.brand).toBe(BRAND_OF_B);
      expect(storeA.readTexts).toHaveBeenCalledExactlyOnceWith(
        SHARED_VERSION.versionId,
      );
      expect(storeB.readTexts).toHaveBeenCalledExactlyOnceWith(
        SHARED_VERSION.versionId,
      );
    },
  );

  it("causes one readTexts for A for fifty concurrent requests at a new version, and none for B", async () => {
    const answer = deferred<Awaited<Texts>>();
    const storeA = countedStore({
      newest: () => Promise.resolve(SHARED_VERSION),
      texts: () => answer.promise,
    });
    const storeB = storeOfB();
    const { loaderOf } = loadersOver(
      new Map([
        [ORGANIZATION_A, storeA],
        [ORGANIZATION_B, storeB],
      ]),
      {
        requestScoped: (compute) => compute,
        timings: { ...FAST_TIMINGS, textsDeadlineMs: 2_000 },
      },
    );

    const loads = Array.from({ length: 50 }, () =>
      loaderOf(ORGANIZATION_A).load("ro"),
    );
    await vi.waitFor(() => {
      expect(storeA.readTexts).toHaveBeenCalled();
    });
    answer.settle({ kind: "found", texts: textsPublishing(BRAND_OF_A) });
    const all = await Promise.all(loads);

    expect(storeA.readTexts).toHaveBeenCalledTimes(1);
    expect(all.map(({ brand }) => brand)).toEqual(
      Array.from({ length: 50 }, () => BRAND_OF_A),
    );
    expect(storeB.readTexts).not.toHaveBeenCalled();
  });

  it("starts the back-off of the organization whose store threw and no other's: B still reads B's store and serves B's texts", async () => {
    const storeA = storeOfA(() =>
      Promise.reject(new Error("A's store is down")),
    );
    const storeB = storeOfB();
    const { loaderOf, requests } = loadersOver(
      new Map([
        [ORGANIZATION_A, storeA],
        [ORGANIZATION_B, storeB],
      ]),
    );

    const firstOfA = await loaderOf(ORGANIZATION_A).load("ro");
    requests.startNextRequest();
    const secondOfA = await loaderOf(ORGANIZATION_A).load("ro");
    const ofB = await loaderOf(ORGANIZATION_B).load("ro");

    expect(firstOfA).toBe(roMessages);
    expect(secondOfA).toBe(roMessages);
    expect(
      storeA.readNewestVersionId,
      "A is in its back-off",
    ).toHaveBeenCalledTimes(1);
    expect(storeB.readNewestVersionId).toHaveBeenCalledTimes(1);
    expect(ofB.brand).toBe(BRAND_OF_B);
  });

  it("writes A's fallback line with A's id, throttled per organization and cause", async () => {
    const down = () => Promise.reject(new Error("down"));
    const { loaderOf, lines, clock, requests } = loadersOver(
      new Map([
        [ORGANIZATION_A, storeOfA(down)],
        [ORGANIZATION_B, storeOfB(down)],
      ]),
    );
    const everyOrganizationLoadsOnceAfterItsBackOff = async () => {
      clock.advance(DEFAULT_OVERLAY_TIMINGS.backoffMs + 1);
      requests.startNextRequest();
      await loaderOf(ORGANIZATION_A).load("ro");
      await loaderOf(ORGANIZATION_B).load("ro");
    };

    await everyOrganizationLoadsOnceAfterItsBackOff();
    await everyOrganizationLoadsOnceAfterItsBackOff();
    expect(
      lines,
      "A's line did not throttle B's, and B's did not throttle A's",
    ).toEqual([
      lineOf(ORGANIZATION_A, "unreachable"),
      lineOf(ORGANIZATION_B, "unreachable"),
    ]);

    clock.advance(DEFAULT_OVERLAY_TIMINGS.logThrottleMs);
    requests.startNextRequest();
    await loaderOf(ORGANIZATION_A).load("ro");

    expect(lines.slice(2)).toEqual([lineOf(ORGANIZATION_A, "unreachable")]);
  });

  it("keeps B's memoised version when A's memo is filled past its cap, and never serves it to A", async () => {
    let newestOfA = SHARED_VERSION;
    const storeA = storeOfA(() => Promise.resolve(newestOfA));
    const storeB = storeOfB();
    const { loaderOf, requests } = loadersOver(
      new Map([
        [ORGANIZATION_A, storeA],
        [ORGANIZATION_B, storeB],
      ]),
    );
    const loadBoth = async () => {
      requests.startNextRequest();
      return {
        ofA: await loaderOf(ORGANIZATION_A).load("ro"),
        ofB: await loaderOf(ORGANIZATION_B).load("ro"),
      };
    };

    const atSharedId = await loadBoth();
    for (const sequenceNumber of [3, 4, 5]) {
      newestOfA = {
        versionId: `translationVersion00${String(sequenceNumber)}`,
        sequenceNumber,
      };
      await loadBoth();
    }
    newestOfA = SHARED_VERSION;
    const backAtSharedId = await loadBoth();

    expect(
      atSharedId.ofA.brand,
      "A at B's version id is served A's texts",
    ).toBe(BRAND_OF_A);
    expect(
      backAtSharedId.ofA.brand,
      "A's evicted version is fetched again, not taken from B",
    ).toBe(BRAND_OF_A);
    expect(backAtSharedId.ofB.brand).toBe(BRAND_OF_B);
    expect(
      storeB.readTexts,
      "B's memo was never evicted",
    ).toHaveBeenCalledTimes(1);
    expect(
      storeA.readTexts,
      "A's own cap evicted A's own",
    ).toHaveBeenCalledTimes(5);
  });

  it("backs off A's created-rows reads only: B's book is still read and B's created row's words are injected", async () => {
    const rowOf = (name: string) => ({
      id: "ClassTier000000000001",
      kind: "hardware" as const,
      name,
      description: "",
    });
    const rowKey = "createdRow.ClassTier000000000001.name";
    const storeHolding = () =>
      countedStore({
        texts: () =>
          Promise.resolve({
            kind: "found" as const,
            texts: { ro: { [rowKey]: { text: "Published", base: "Clasa B" } } },
          }),
      });
    const createdRowsOfA = vi.fn(() =>
      Promise.reject(new Error("A's price store is down")),
    );
    const createdRowsOfB = vi.fn(() =>
      Promise.resolve({ bookVersionId: "book-of-b", rows: [rowOf("Clasa B")] }),
    );
    const { loaderOf, requests, lines } = loadersOver(
      new Map([
        [ORGANIZATION_A, storeHolding()],
        [ORGANIZATION_B, storeHolding()],
      ]),
      {},
      (organization) =>
        organization === ORGANIZATION_A ? createdRowsOfA : createdRowsOfB,
    );

    const ofA = await loaderOf(ORGANIZATION_A).load("ro");
    requests.startNextRequest();
    await loaderOf(ORGANIZATION_A).load("ro");
    const ofB = await loaderOf(ORGANIZATION_B).load("ro");

    expect(
      createdRowsOfA,
      "A is in its created-rows back-off",
    ).toHaveBeenCalledTimes(1);
    expect(createdRowsOfB).toHaveBeenCalledTimes(1);
    expect((ofA as Record<string, unknown>).createdRow).toBeUndefined();
    expect((ofB as Record<string, unknown>).createdRow).toEqual({
      [rowOf("").id]: { name: "Published" },
    });
    expect(lines).toEqual([]);
  });

  function lineOf(
    organizationId: OrganizationId,
    cause: OverlayFallbackLine["cause"],
  ): OverlayFallbackLine {
    return { event: "translations-fell-back-to-files", cause, organizationId };
  }
});

describe("the line written when the directory cannot say which organization the request is of", () => {
  const LOG_THROTTLE_MS = 60_000;

  function reporterOverClock() {
    const lines: DirectoryFallbackLine[] = [];
    const clock = { now: 1_000 };
    const report = createDirectoryFailureReporter({
      now: () => clock.now,
      writeLine: (line) => lines.push(line),
      logThrottleMs: LOG_THROTTLE_MS,
    });
    return { lines, clock, report };
  }

  it.each([
    ["database", "unreachable"],
    ["unavailable", "missing-grant"],
    ["unexpected-answer", "unparseable"],
  ] as const)(
    "names the closed cause of a %s failure and the unresolved organization",
    (failure, cause) => {
      const { lines, report } = reporterOverClock();

      report(new OrganizationDirectoryError(failure));

      expect(lines).toEqual([
        {
          event: "translations-fell-back-to-files",
          cause,
          organizationId: UNRESOLVED_ORGANIZATION,
        },
      ]);
    },
  );

  it("carries nothing of the failure's message or cause", () => {
    const { lines, report } = reporterOverClock();

    report(
      new OrganizationDirectoryError("database", {
        cause: { name: "TypeError", code: "DRIVER-TEXT-SECRET" },
      }),
    );

    expect(JSON.stringify(lines)).not.toContain("DRIVER-TEXT-SECRET");
    expect(Object.keys(lines[0] ?? {}).sort()).toEqual([
      "cause",
      "event",
      "organizationId",
    ]);
  });

  it("writes one line a window for a cause, and again once the window has passed", () => {
    const { lines, clock, report } = reporterOverClock();
    const failure = new OrganizationDirectoryError("database");

    report(failure);
    clock.now += LOG_THROTTLE_MS - 1;
    report(failure);
    clock.now += 1;
    report(failure);

    expect(lines).toHaveLength(2);
  });

  it("throttles each cause on its own", () => {
    const { lines, report } = reporterOverClock();

    report(new OrganizationDirectoryError("database"));
    report(new OrganizationDirectoryError("unavailable"));

    expect(lines.map(({ cause }) => cause)).toEqual([
      "unreachable",
      "missing-grant",
    ]);
  });

  it("is written to the console beside the deploy's files under the platform's name, which are what the page is served", async () => {
    const written = vi.spyOn(console, "error").mockReturnValue(undefined);

    const messages = await loadDeployedMessagesAfterDirectoryFailure(
      new OrganizationDirectoryError("database"),
      "ru",
    );
    const writtenArguments = written.mock.calls;
    written.mockRestore();

    expect(messages).toEqual({ ...ruMessages, brand: PLATFORM_NAME });
    expect(writtenArguments).toEqual([
      [
        "[translations]",
        {
          event: "translations-fell-back-to-files",
          cause: "unreachable",
          organizationId: UNRESOLVED_ORGANIZATION,
        },
      ],
    ]);
  });

  it("leaves the files' own `brand` alone, so the next request that is not in an outage still reads it", async () => {
    vi.spyOn(console, "error").mockReturnValue(undefined);
    const failure = new OrganizationDirectoryError("unavailable");

    const during = await loadDeployedMessagesAfterDirectoryFailure(
      failure,
      "ro",
    );
    const after = await loadDeployedMessagesAfterDirectoryFailure(
      failure,
      "ro",
    );

    expect(during.brand).toBe(PLATFORM_NAME);
    expect(during).not.toBe(after);
    expect(roMessages.brand).toBe("Lemnaria");
    expect(ruMessages.brand).toBe("Lemnaria");
  });
});
