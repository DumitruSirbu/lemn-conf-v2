import { OrganizationSettingsStoreError } from "@lemnaria/persistence";
import type {
  HostResolution,
  OrganizationDirectory,
  OrganizationSettings,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import { TRUSTED_HOST_SOURCE_VARIABLE } from "../src/lib/server/organization/host-source";
import {
  ACME,
  ACME_HOST,
  directoryWithFallback,
  SUSPENDED_HOST,
  directoryWithoutFallback,
} from "./lib/server/organization/directory-for-tests";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
} from "./support/organization-settings-world";
import {
  locationOf,
  offering,
  requestOn,
  theOf,
  watchUnhandledRejections,
} from "./support/qa-m23-w2-s3-proxy-support";

/**
 * M23 W2 S3, adversarial QA (part B): the one 300 ms budget the host and the settings share, at its edges; a settings
 * failure of every kind (never a 503, never a redirect, never an unhandled rejection, never a host, name or address in
 * a line); and what a store that keeps failing costs each request. Fakes only; the clock is faked for `setTimeout`
 * alone, because the proxy's modules must be loaded by a first request on the real one.
 */

const world = vi.hoisted(() => ({ directory: undefined as unknown }));

vi.mock("@/lib/server/organization/organization-directory-instance", () => ({
  getOrganizationDirectory: () => world.directory,
}));

const BUDGET_MS = 300;
const READER_DEADLINE_MS = 1_000;
const RUSSIAN_ONLY = { locales: ["ru"], defaultLocale: "ru" } as const;

const SECRET_PASSWORD = "SECRET-PASSWORD-7731";
const ORGANIZATION_HOST = "acme.example";
const DEPLOYMENT_HOST = "lemnaria.test";
const INTERNAL_DATABASE_HOST = "db.internal.example";
const OWNER_ADDRESS = "owner-7731@secret.example";
const SECRETS = [
  SECRET_PASSWORD,
  ORGANIZATION_HOST,
  DEPLOYMENT_HOST,
  INTERNAL_DATABASE_HOST,
  OWNER_ADDRESS,
];

let consoleSpies: MockInstance[];

beforeEach(() => {
  vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
  world.directory = directoryWithFallback();
  consoleSpies = (["warn", "error", "log", "info", "debug"] as const).map(
    (method) => vi.spyOn(console, method).mockImplementation(() => undefined),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function warmedProxy() {
  vi.resetModules();
  const { proxy } = await import("../src/proxy");
  await proxy(requestOn("/api/anything", { host: ACME_HOST }));
  consoleSpies.forEach((spy) => spy.mockClear());
  return proxy;
}

function everythingWritten(): string {
  return JSON.stringify(consoleSpies.flatMap((spy) => spy.mock.calls));
}

function linesWritten(): Record<string, unknown>[] {
  return consoleSpies
    .flatMap((spy) => spy.mock.calls)
    .map((call) => call[1] as Record<string, unknown>);
}

/** A directory that answers `host` after `delayMs` of the faked clock. */
function directoryAnsweringAfter(delayMs: number): OrganizationDirectory {
  const inner = directoryWithFallback();
  return {
    listOrganizations: (filter) => inner.listOrganizations(filter),
    resolveHost: (host) =>
      new Promise<HostResolution>((resolve) => {
        setTimeout(() => {
          resolve(inner.resolveHost(host));
        }, delayMs);
      }),
  };
}

function settingsAfter(delayMs: number): () => Promise<OrganizationSettings> {
  return () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve({ ...LEMNARIA_SETTINGS, ...RUSSIAN_ONLY });
      }, delayMs);
    });
}

function whenAnswered(
  answer: Response | Promise<Response>,
): () => Response | undefined {
  let answered: Response | undefined;
  void Promise.resolve(answer).then((response) => {
    answered = response;
  });
  return () => answered;
}

describe("the one 300 ms budget shared by the host and the settings", () => {
  // A timer set from inside a tick with no delay is set for the next millisecond, so the settings take at least 1 ms.
  const CASES = [0, 1, 100, 150, 298, 299].flatMap((hostMs) =>
    [298, 299, 300, 301]
      .map((totalMs) => [hostMs, totalMs - hostMs] as const)
      .filter(([, settingsMs]) => settingsMs >= 1),
  );

  it.each(CASES)(
    "applies the language rule when the host takes %i ms and the settings %i ms only if together they take under 300",
    async (hostMs, settingsMs) => {
      const proxy = await warmedProxy();
      world.directory = directoryAnsweringAfter(hostMs);
      probeSettingsStore(ACME.id, settingsAfter(settingsMs));
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

      const answer = whenAnswered(
        proxy(requestOn("/ro/plain", { host: ACME_HOST })),
      );
      await vi.advanceTimersByTimeAsync(BUDGET_MS);

      const isInBudget = hostMs + settingsMs < BUDGET_MS;
      expect(answer()?.status).toBe(isInBudget ? 307 : 200);
      expect(locationOf(theOf(answer()))?.pathname).toBe(
        isInBudget ? "/ru/plain" : undefined,
      );
    },
  );

  it("never asks the settings when the host did not answer in time, and serves the page as asked", async () => {
    const proxy = await warmedProxy();
    world.directory = directoryAnsweringAfter(BUDGET_MS);
    const store = probeSettingsStore(ACME.id, settingsAfter(0));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const answer = whenAnswered(proxy(requestOn("/ro", { host: ACME_HOST })));
    await vi.advanceTimersByTimeAsync(BUDGET_MS);

    expect(answer()?.status).toBe(200);
    expect(store.reads()).toBe(0);
    expect(linesWritten()).toEqual([
      {
        event: "host-resolution-unavailable",
        errorName: "ReadDeadlinePassedError",
      },
    ]);
  });

  it("keeps an answer that comes after the budget for the next request, which then redirects at once with no timer", async () => {
    const proxy = await warmedProxy();
    const store = probeSettingsStore(ACME.id, settingsAfter(BUDGET_MS + 50));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const first = whenAnswered(proxy(requestOn("/ro", { host: ACME_HOST })));
    await vi.advanceTimersByTimeAsync(BUDGET_MS);
    expect(first()?.status).toBe(200);
    await vi.advanceTimersByTimeAsync(50);

    const second = await proxy(requestOn("/ro", { host: ACME_HOST }));

    expect(second.status).toBe(307);
    expect(store.reads()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no timer behind after a request whose host and settings both answered", async () => {
    const proxy = await warmedProxy();
    probeSettingsStore(ACME.id, () =>
      Promise.resolve({ ...LEMNARIA_SETTINGS, ...RUSSIAN_ONLY }),
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    await proxy(requestOn("/ro", { host: ACME_HOST }));

    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not spend the budget of one request on the next: the second of two slow requests gets its own 300 ms", async () => {
    const proxy = await warmedProxy();
    probeSettingsStore(ACME.id, () => new Promise(() => undefined));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const first = whenAnswered(proxy(requestOn("/ro", { host: ACME_HOST })));
    await vi.advanceTimersByTimeAsync(200);
    const second = whenAnswered(proxy(requestOn("/ro", { host: ACME_HOST })));
    await vi.advanceTimersByTimeAsync(99);
    expect(first()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(first()?.status).toBe(200);
    expect(second()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(199);
    expect(second()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    expect(second()?.status).toBe(200);
  });
});

describe("a settings failure of every kind", () => {
  const SECRET_MESSAGE = `connect failed postgres://user:${SECRET_PASSWORD}@${INTERNAL_DATABASE_HOST}/db for ${ORGANIZATION_HOST} (${OWNER_ADDRESS}) from ${DEPLOYMENT_HOST}`;

  const FAILURES: readonly (readonly [
    string,
    () => Promise<OrganizationSettings>,
  ])[] = [
    ["an Error", () => Promise.reject(new Error(SECRET_MESSAGE))],
    ["a TypeError", () => Promise.reject(new TypeError(SECRET_MESSAGE))],
    ["a string", () => Promise.reject(SECRET_MESSAGE as unknown as Error)],
    ["undefined", () => Promise.reject(undefined as unknown as Error)],
    ["null", () => Promise.reject(null as unknown as Error)],
    ["a number", () => Promise.reject(0 as unknown as Error)],
    [
      "a plain object with a message",
      () =>
        Promise.reject({
          name: "X",
          message: SECRET_MESSAGE,
        } as unknown as Error),
    ],
    [
      "a store error that carries a cause with the driver's text",
      () =>
        Promise.reject(
          new OrganizationSettingsStoreError("unreadable", {
            cause: new Error(SECRET_MESSAGE),
          }),
        ),
    ],
    [
      "a store error naming no row",
      () => Promise.reject(new OrganizationSettingsStoreError("no-row")),
    ],
    [
      "an answer of null",
      () => Promise.resolve(null as unknown as OrganizationSettings),
    ],
    [
      "an answer of undefined",
      () => Promise.resolve(undefined as unknown as OrganizationSettings),
    ],
    ["an empty object", () => Promise.resolve({} as OrganizationSettings)],
    [
      "locales that are no list",
      () =>
        Promise.resolve({
          ...LEMNARIA_SETTINGS,
          locales: 7,
        } as unknown as OrganizationSettings),
    ],
    [
      "locales of null",
      () =>
        Promise.resolve({
          ...LEMNARIA_SETTINGS,
          locales: null,
        } as unknown as OrganizationSettings),
    ],
    [
      "no language the platform serves",
      () =>
        Promise.resolve({
          ...LEMNARIA_SETTINGS,
          locales: ["en", "de"],
          defaultLocale: "en",
        }),
    ],
    [
      "an empty list",
      () =>
        Promise.resolve({
          ...LEMNARIA_SETTINGS,
          locales: [],
          defaultLocale: "ro",
        }),
    ],
    [
      "a default the platform does not serve",
      () =>
        Promise.resolve({
          ...LEMNARIA_SETTINGS,
          locales: ["ru", "xx"],
          defaultLocale: "xx",
        }),
    ],
    [
      "a default outside the languages it offers",
      () =>
        Promise.resolve({
          ...LEMNARIA_SETTINGS,
          locales: ["ru"],
          defaultLocale: "ro",
        }),
    ],
    [
      "a default of undefined",
      () =>
        Promise.resolve({
          ...LEMNARIA_SETTINGS,
          locales: ["ru"],
          defaultLocale: undefined,
        } as unknown as OrganizationSettings),
    ],
    [
      "a row whose fields throw when read",
      () =>
        Promise.resolve(
          new Proxy({} as OrganizationSettings, {
            get() {
              throw new Error(SECRET_MESSAGE);
            },
          }),
        ),
    ],
  ];

  it.each(FAILURES)(
    "serves /ro, /ru and an account page as asked, with no 503 and no redirect, and writes nothing that names a host, a name or an address: %s",
    async (_kind, answer) => {
      const proxy = await warmedProxy();
      probeSettingsStore(ACME.id, answer);

      for (const path of ["/ro", "/ru", "/ro/account/login", "/ro/plain"]) {
        const served = await proxy(requestOn(path, { host: ACME_HOST }));

        expect(served.status, path).toBe(200);
        expect(served.headers.get("location"), path).toBeNull();
      }

      for (const secret of SECRETS) {
        expect(everythingWritten(), secret).not.toContain(secret);
      }
      for (const line of linesWritten()) {
        expect(
          Object.keys(line).every((key) =>
            ["event", "organizationId", "errorName", "cause"].includes(key),
          ),
        ).toBe(true);
      }
    },
  );

  it("raises no unhandled rejection for any of them, a late one or a deadline that passes with nothing raced against it", async () => {
    const watch = watchUnhandledRejections();
    const proxy = await warmedProxy();

    for (const [, answer] of FAILURES) {
      probeSettingsStore(ACME.id, answer);
      await proxy(requestOn("/ro", { host: ACME_HOST }));
    }
    probeSettingsStore(ACME.id, () => {
      throw new Error(SECRET_MESSAGE);
    });
    expect((await proxy(requestOn("/ro", { host: ACME_HOST }))).status).toBe(
      200,
    );
    for (let turn = 0; turn < 5; turn += 1) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    watch.stop();

    expect(watch.seen).toEqual([]);
  });

  it("serves a store that throws at once, before it can return a promise, as one that failed", async () => {
    const proxy = await warmedProxy();
    probeSettingsStore(ACME.id, () => {
      throw new Error(SECRET_MESSAGE);
    });

    const served = await proxy(requestOn("/ro", { host: ACME_HOST }));

    expect(served.status).toBe(200);
    expect(served.headers.get("location")).toBeNull();
    expect(everythingWritten()).not.toContain(SECRET_PASSWORD);
  });

  it("serves a settings store that never answers, with no unhandled rejection when it fails long after", async () => {
    const watch = watchUnhandledRejections();
    const proxy = await warmedProxy();
    let failLate: (reason: Error) => void = () => undefined;
    probeSettingsStore(
      ACME.id,
      () =>
        new Promise((_resolve, reject) => {
          failLate = reject;
        }),
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const answer = whenAnswered(proxy(requestOn("/ro", { host: ACME_HOST })));
    await vi.advanceTimersByTimeAsync(BUDGET_MS);
    await vi.advanceTimersByTimeAsync(READER_DEADLINE_MS);
    failLate(new Error(SECRET_MESSAGE));
    vi.useRealTimers();
    for (let turn = 0; turn < 5; turn += 1) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    watch.stop();

    expect(answer()?.status).toBe(200);
    expect(watch.seen).toEqual([]);
    expect(everythingWritten()).not.toContain(SECRET_PASSWORD);
  });

  it("still refuses an unmapped host and a suspended one when the settings reader cannot be loaded, and serves the rest unredirected", async () => {
    vi.doMock("@/lib/server/organization/organization-settings-reader", () => {
      throw new Error(SECRET_MESSAGE);
    });
    vi.resetModules();
    const { proxy } = await import("../src/proxy");
    try {
      const suspended = await proxy(requestOn("/ro", { host: SUSPENDED_HOST }));
      expect(suspended.status).toBe(503);
      expect(suspended.headers.get("x-robots-tag")).toBe("noindex");

      world.directory = directoryWithoutFallback();
      const unmapped = await proxy(
        requestOn("/ro", { host: "unmapped.example" }),
      );
      expect(unmapped.status).toBe(404);

      world.directory = directoryWithFallback();
      offering("acme", RUSSIAN_ONLY);
      const served = await proxy(requestOn("/ro", { host: ACME_HOST }));
      expect(served.status).toBe(200);
      expect(served.headers.get("location")).toBeNull();
      expect(everythingWritten()).not.toContain(SECRET_PASSWORD);
    } finally {
      vi.doUnmock("@/lib/server/organization/organization-settings-reader");
    }
  });
});

describe("what a store that keeps failing costs each request, in numbers", () => {
  const REQUESTS = 40;

  it("asks the store again for every request while it fails at once, and each of them waits no timer: one store read per request", async () => {
    const proxy = await warmedProxy();
    const store = probeSettingsStore(ACME.id, () =>
      Promise.reject(new OrganizationSettingsStoreError("no-row")),
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    for (let request = 0; request < REQUESTS; request += 1) {
      const answer = await proxy(requestOn("/ro", { host: ACME_HOST }));
      expect(answer.status).toBe(200);
      expect(vi.getTimerCount()).toBe(0);
    }

    expect(store.reads()).toBe(REQUESTS);
  });

  it("makes three requests in four wait the whole 300 ms and the fourth the rest of the read's 1,000 ms, while the store hangs: 250 ms on average, one store read per second", async () => {
    const proxy = await warmedProxy();
    const store = probeSettingsStore(
      ACME.id,
      () => new Promise(() => undefined),
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const waitedMs: number[] = [];

    for (let request = 0; request < REQUESTS; request += 1) {
      const answer = whenAnswered(proxy(requestOn("/ro", { host: ACME_HOST })));
      let waited = 0;
      while (answer() === undefined && waited < 2 * BUDGET_MS) {
        await vi.advanceTimersByTimeAsync(1);
        waited += 1;
      }
      waitedMs.push(waited);
    }

    expect(waitedMs.slice(0, 8)).toEqual([
      300, 300, 300, 100, 300, 300, 300, 100,
    ]);
    expect(Math.max(...waitedMs)).toBe(BUDGET_MS);
    expect(waitedMs.reduce((total, waited) => total + waited, 0)).toBe(
      REQUESTS * 250,
    );
    expect(store.reads()).toBe(REQUESTS / 4);
  });

  it("writes one line for the whole outage, not one for each request", async () => {
    const proxy = await warmedProxy();
    probeSettingsStore(ACME.id, () =>
      Promise.reject(new OrganizationSettingsStoreError("unreadable")),
    );

    for (let request = 0; request < REQUESTS; request += 1) {
      await proxy(requestOn("/ro", { host: ACME_HOST }));
    }

    expect(linesWritten()).toEqual([
      expect.objectContaining({
        event: "organization-settings-unreadable",
        cause: "unreadable",
      }),
    ]);
  });
});
