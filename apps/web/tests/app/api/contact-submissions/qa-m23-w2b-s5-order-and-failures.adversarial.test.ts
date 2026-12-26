/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- the point of these cases is a store that rejects with something that is not an Error */
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import {
  FakeContactSubmissionStore,
  FakeContactSubmissionTables,
  FakeOrganizationDirectory,
  FakeSentKitchenViewRepository,
  OrganizationSettingsStoreError,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEPLOYMENT_SHOP_ADDRESSING } from "@/lib/server/mail/mail-identity";

import {
  bodyOf,
  callbackBodyOf,
  NAME_MARKER,
} from "../../../lib/server/contact/submit-contact-harness";
import {
  ACME,
  LEMNARIA,
} from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  OWN_NOTIFICATION_ADDRESS,
  settingsWithOwnAddress,
} from "../../../support/organization-own-settings";
import {
  probeSettingsStore,
  SETTINGS_SLOT,
  seedSettings,
} from "../../../support/organization-settings-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

/**
 * M23 W2b S5, attacks 2, 3 and 7: what is read before the limiter and for a malformed body, what an unreadable, address-less
 * or refused identity stores and answers, how an idempotent retry goes on after each, and what every store that the request
 * touches does to the answer when it fails, hangs or throws a value that cannot be read. The sender is the factory's own
 * fake, so what is observed is what the factory was asked to build.
 */
const ACME_NAME = "Acme Kuhni";
const ACME_HOST = "shop.acme.example";
const UNMAPPED_HOST = "unmapped.example";

const world = vi.hoisted(() => ({
  stores: new Map<number, unknown>(),
  views: new Map<number, unknown>(),
  fakes: [] as {
    readonly sent: readonly {
      readonly subject: string;
      readonly text: string;
      readonly html?: string;
    }[];
    readonly addressing: unknown;
  }[],
  words: undefined as undefined | ((...args: unknown[]) => Promise<unknown>),
  wordsCalls: 0,
}));

vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: (organization: number) =>
    world.stores.get(organization),
}));
vi.mock("@/lib/server/contact/sent-mark-store-instance", () =>
  import("../../../support/sent-mark-store-fake").then((fake) =>
    fake.fakeSentMarkStoreModule(),
  ),
);
vi.mock("@/lib/server/load-owned-design", () => ({
  loadOwnedDesign: () =>
    Promise.resolve({
      kind: "found",
      design: KITCHEN_L_DESIGN,
      revision: "1",
    }),
}));
vi.mock("@/lib/server/repository", () => ({
  getSentKitchenViewRepository: (organization: number) =>
    world.views.get(organization),
}));
vi.mock("@/lib/server/mail/fake-mail-sender", async (original) => {
  const actual =
    await original<typeof import("@/lib/server/mail/fake-mail-sender")>();
  return {
    ...actual,
    createFakeMailSender: (
      ...args: Parameters<typeof actual.createFakeMailSender>
    ) => {
      const fake = actual.createFakeMailSender(...args);
      world.fakes.push(fake);
      return fake;
    },
  };
});
vi.mock("@/lib/server/translations/effective-messages", async (original) => {
  const actual =
    await original<
      typeof import("@/lib/server/translations/effective-messages")
    >();
  return {
    ...actual,
    loadMailMessages: (...args: Parameters<typeof actual.loadMailMessages>) => {
      world.wordsCalls += 1;
      return world.words === undefined
        ? actual.loadMailMessages(...args)
        : (world.words(...args) as ReturnType<typeof actual.loadMailMessages>);
    },
  };
});

let POST: typeof import("../../../../src/app/api/contact-submissions/route").POST;
let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
let acme: FakeContactSubmissionStore;
let lemnaria: FakeContactSubmissionStore;
let views: FakeSentKitchenViewRepository;
let tablesOfStores: FakeContactSubmissionTables;
let unhandled: unknown[];
let acmeReferences = 0;
let lemnariaReferences = 0;
const onUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};

function acmeDirectory(
  options: { hasCanonicalHost?: boolean; displayName?: string } = {},
): FakeOrganizationDirectory {
  const { hasCanonicalHost = true, displayName = ACME_NAME } = options;
  return new FakeOrganizationDirectory({
    organizations: [
      { ...LEMNARIA, displayName: "Lemnaria" },
      { ...ACME, displayName },
    ],
    domains: [
      {
        host: ACME_HOST,
        organizationId: ACME.id,
        isCanonical: hasCanonicalHost,
      },
    ],
  });
}

beforeEach(async () => {
  vi.resetModules();
  ({ POST } = await import(
    "../../../../src/app/api/contact-submissions/route"
  ));
  acmeReferences = 0;
  lemnariaReferences = 0;
  tablesOfStores = new FakeContactSubmissionTables();
  acme = new FakeContactSubmissionStore(
    ACME.id,
    {
      proposeReference: () =>
        `LM-A${String((acmeReferences += 1)).padStart(7, "0")}`,
    },
    tablesOfStores,
  );
  lemnaria = new FakeContactSubmissionStore(
    LEMNARIA_ORGANIZATION_ID,
    {
      proposeReference: () =>
        `LM-B${String((lemnariaReferences += 1)).padStart(7, "0")}`,
    },
    tablesOfStores,
  );
  views = new FakeSentKitchenViewRepository(ACME.id);
  world.stores.set(ACME.id, acme);
  world.stores.set(LEMNARIA_ORGANIZATION_ID, lemnaria);
  world.views.set(ACME.id, views);
  world.views.set(
    LEMNARIA_ORGANIZATION_ID,
    new FakeSentKitchenViewRepository(LEMNARIA_ORGANIZATION_ID),
  );
  world.fakes.length = 0;
  world.words = undefined;
  world.wordsCalls = 0;
  unhandled = [];
  process.on("unhandledRejection", onUnhandled);
  vi.stubEnv("LEMNARIA_E2E_FAKE_MAIL", "1");
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", "https://lemnaria.example");
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  useOrganizationDirectory(acmeDirectory());
  seedSettings(ACME.id, settingsWithOwnAddress());
});

afterEach(() => {
  process.off("unhandledRejection", onUnhandled);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

let sequence = 0;

function post(
  body: string,
  host: string | null = ACME_HOST,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  sequence += 1;
  serveRequestsFrom(host ?? UNMAPPED_HOST);
  return POST(
    new NextRequest("https://lemnaria.test/api/contact-submissions", {
      method: "POST",
      body,
      headers: {
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
        "x-forwarded-for": `${String(20 + (sequence % 200))}.${String(sequence % 250)}.1.7`,
        ...(host === null ? {} : { host }),
        ...extraHeaders,
      },
    }),
  );
}

function jsonOf(answer: Response): Promise<Record<string, unknown>> {
  return answer.json() as Promise<Record<string, unknown>>;
}

function linesOfEvent(event: string): Record<string, unknown>[] {
  return [...warn.mock.calls, ...error.mock.calls]
    .map((call): unknown => call[1])
    .filter(
      (line): line is Record<string, unknown> =>
        typeof line === "object" &&
        line !== null &&
        (line as { event?: unknown }).event === event,
    );
}

function everythingWritten(): string {
  return JSON.stringify([...warn.mock.calls, ...error.mock.calls]);
}

function forgetSettingsReadings(): void {
  Reflect.deleteProperty(globalThis, SETTINGS_SLOT);
}

function rowsOf(store: FakeContactSubmissionStore): number {
  return store.heldSubmissions().length;
}

describe("what is read before the limiter and for a body that is not well formed", () => {
  it("reads no settings for a request the every-request bucket refuses", async () => {
    const probed = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress()),
    );
    // The every-request bucket admits 30 per network block and hour: the 31st from one block is refused.
    for (let each = 0; each < 30; each += 1) {
      await post(
        callbackBodyOf({
          clientRequestId: `req_fill${String(each).padStart(11, "0")}`,
        }),
        ACME_HOST,
        { "x-forwarded-for": "203.0.113.9" },
      );
    }
    forgetSettingsReadings();
    const readsBefore = probed.reads();

    const refused = await post(callbackBodyOf(), ACME_HOST, {
      "x-forwarded-for": "203.0.113.9",
    });

    expect(refused.status).toBe(429);
    expect(probed.reads()).toBe(readsBefore);
  }, 60_000);

  it.each([
    ["not JSON", "{not json"],
    ["an empty object", "{}"],
    ["an array", "[]"],
    [
      "a request with no contact",
      JSON.stringify({ clientRequestId: "req_0123456789abcdef" }),
    ],
    ["a locale the platform does not serve", callbackBodyOf({ locale: "xx" })],
  ])(
    "reads no settings, asks for no sender and loads no words for %s",
    async (_name, body) => {
      const probed = probeSettingsStore(ACME.id, () =>
        Promise.resolve(settingsWithOwnAddress()),
      );

      const answer = await post(body);

      expect(answer.status).toBeGreaterThanOrEqual(400);
      expect(answer.status).toBeLessThan(500);
      expect(probed.reads()).toBe(0);
      expect(world.fakes).toEqual([]);
      expect(world.wordsCalls).toBe(0);
      expect(rowsOf(acme)).toBe(0);
    },
  );

  it("reads no settings for a request refused for its shape even while the settings store hangs", async () => {
    probeSettingsStore(ACME.id, () => new Promise(() => undefined));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

    const pending = post("{}");
    await vi.advanceTimersByTimeAsync(10);
    const answer = await pending;

    expect(answer.status).toBe(400);
  });
});

describe("a request that fails before it is stored spends what today's sender-unusable spends", () => {
  const FAILED_ATTEMPTS = 3;
  /** The new-request figure of one network block in an hour, which no source variable here tells apart. */
  const NEW_REQUESTS_PER_HOUR = 3;

  /** `FAILED_ATTEMPTS` requests that fail, then how many new requests are still admitted before the limit answers. */
  async function admittedAfterFailures(
    breakIt: () => void,
    repairIt: () => void,
  ): Promise<number> {
    breakIt();
    for (let each = 0; each < FAILED_ATTEMPTS; each += 1) {
      const answer = await post(
        callbackBodyOf({
          clientRequestId: `req_broken_${String(each).padStart(8, "0")}`,
        }),
      );
      expect(answer.status).toBe(503);
    }
    repairIt();
    let admitted = 0;
    for (let each = 0; each < 6; each += 1) {
      const answer = await post(
        callbackBodyOf({
          clientRequestId: `req_fixed_${String(each).padStart(9, "0")}`,
        }),
      );
      if (answer.status !== 200) break;
      admitted += 1;
    }
    return admitted;
  }

  it("unreadable settings leave every new-request bucket as they found it", async () => {
    const admitted = await admittedAfterFailures(
      () =>
        probeSettingsStore(ACME.id, () =>
          Promise.reject(new OrganizationSettingsStoreError("unreadable")),
        ),
      () => {
        forgetSettingsReadings();
        probeSettingsStore(ACME.id, () =>
          Promise.resolve(settingsWithOwnAddress()),
        );
      },
    );

    expect(admitted).toBe(NEW_REQUESTS_PER_HOUR);
  }, 60_000);

  it("an unusable sender, the control, leaves them as they found them too", async () => {
    const admitted = await admittedAfterFailures(
      // the fake flag beside a mail variable is a misconfiguration: no sender can be selected
      () => vi.stubEnv("GOOGLE_EMAIL", "mailer@mailer-account.example"),
      () => vi.stubEnv("GOOGLE_EMAIL", undefined),
    );

    expect(admitted).toBe(NEW_REQUESTS_PER_HOUR);
  }, 60_000);
});

describe("an organization with no address, or a name that cannot stand, and the retries of its request", () => {
  it("stores exactly one row for the same request sent again and again, answers 502 each time, and writes the identity line once", async () => {
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress(null)),
    );
    const body = callbackBodyOf({ clientRequestId: "req_noaddress000001" });

    const answers = [] as Response[];
    for (let each = 0; each < 4; each += 1) {
      answers.push(await post(body));
    }

    expect(answers.map(({ status }) => status)).toEqual([502, 502, 502, 502]);
    expect(rowsOf(acme)).toBe(1);
    expect(world.fakes).toEqual([]);
    expect(linesOfEvent("contact-notice-recipient-missing")).toHaveLength(1);
    expect(everythingWritten()).not.toContain(NAME_MARKER);
  });

  it("then sends the stored request's notice, once, when the address is added, and answers sent to a further retry without a second notice", async () => {
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress(null)),
    );
    const body = bodyOf({ clientRequestId: "req_noaddress000002" });
    expect((await post(body)).status).toBe(502);
    expect((await post(body)).status).toBe(502);

    forgetSettingsReadings();
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress(OWN_NOTIFICATION_ADDRESS)),
    );
    const afterAdded = await post(body);
    const again = await post(body);

    expect(afterAdded.status).toBe(200);
    expect(await jsonOf(afterAdded)).toEqual({
      status: "sent",
      reference: "LM-A0000001",
    });
    expect(again.status).toBe(200);
    expect(rowsOf(acme)).toBe(1);
    expect(world.fakes.flatMap((fake) => fake.sent)).toHaveLength(1);
  });

  it("does the same for a name that cannot stand as a sender's: one row, 502, and the notice goes once the name is repaired", async () => {
    useOrganizationDirectory(acmeDirectory({ displayName: "Acme\u202Eevil" }));
    const body = callbackBodyOf({ clientRequestId: "req_badname00000001" });
    const first = await post(body);
    const second = await post(body);
    useOrganizationDirectory(acmeDirectory());
    forgetSettingsReadings();
    const repaired = await post(body);

    expect([first.status, second.status, repaired.status]).toEqual([
      502, 502, 200,
    ]);
    expect(rowsOf(acme)).toBe(1);
    expect(world.fakes.flatMap((fake) => fake.sent)).toHaveLength(1);
  });

  it("mints no view-only link, and stores no copy of the customer's kitchen, for a notice no address can receive", async () => {
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress(null)),
    );
    const body = bodyOf({ clientRequestId: "req_noaddress000003" });

    for (let each = 0; each < 3; each += 1) {
      expect((await post(body)).status).toBe(502);
    }

    expect(rowsOf(acme)).toBe(1);
    expect(views.heldViews()).toHaveLength(0);
  });

  it.each([
    [
      "an unusable sender, as before",
      () => vi.stubEnv("GOOGLE_EMAIL", "mailer@mailer-account.example"),
    ],
    [
      "unreadable settings",
      () => {
        forgetSettingsReadings();
        probeSettingsStore(ACME.id, () =>
          Promise.reject(new OrganizationSettingsStoreError("unreadable")),
        );
      },
    ],
  ])(
    "answers 503 to the replay of a request already notified, during %s: the mail's identity is asked before the lookup",
    async (_name, breakIt) => {
      const body = bodyOf({ clientRequestId: "req_replayedrequest01" });
      expect((await post(body)).status).toBe(200);
      breakIt();

      const replay = await post(body);

      expect(replay.status).toBe(503);
      expect(rowsOf(acme)).toBe(1);
    },
  );

  it("builds the refusing sender with no deployment value: no fake is built and nothing is recorded as the deployment's", async () => {
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress(null)),
    );

    await post(callbackBodyOf());

    expect(world.fakes).toEqual([]);
    expect(
      JSON.stringify(world.fakes.map((fake) => fake.addressing)),
    ).not.toContain("deployment");
  });
});

const FAILURE_OF_STORE = new OrganizationSettingsStoreError("unreadable");

/** Values a catch clause may receive that refuse to be read: a throw from a getter, a trap, a conversion, or nothing. */
const HOSTILE_VALUES: readonly (readonly [string, () => unknown])[] = [
  [
    "an object whose every reading throws",
    () => ({
      get message(): string {
        throw new Error("message");
      },
      get name(): string {
        throw new Error("name");
      },
      get stack(): string {
        throw new Error("stack");
      },
      toString(): string {
        throw new Error("toString");
      },
      [Symbol.toPrimitive](): never {
        throw new Error("toPrimitive");
      },
    }),
  ],
  [
    "a proxy whose every trap throws",
    () =>
      new Proxy(
        {},
        {
          get: () => {
            throw new Error("get");
          },
          has: () => {
            throw new Error("has");
          },
          getPrototypeOf: () => {
            throw new Error("getPrototypeOf");
          },
          ownKeys: () => {
            throw new Error("ownKeys");
          },
          getOwnPropertyDescriptor: () => {
            throw new Error("descriptor");
          },
        },
      ),
  ],
  [
    "a revoked proxy",
    () => {
      const { proxy, revoke } = Proxy.revocable({}, {});
      revoke();
      return proxy;
    },
  ],
  ["an object with no prototype", () => Object.create(null) as unknown],
  ["undefined", () => undefined],
  ["null", () => null],
  ["a symbol", () => Symbol("failure")],
  ["a function", () => () => undefined],
];

/** The hostile values a trap or a revoked handler makes unreadable by any `instanceof` or property read at all. */
const TRAPPING_VALUES = HOSTILE_VALUES.filter(([name]) =>
  name.includes("proxy"),
);
const PLAIN_HOSTILE_VALUES = HOSTILE_VALUES.filter(
  ([name]) => !name.includes("proxy"),
);

/** The same store with one method that rejects with what `thrown` makes. */
function failingStore<Store extends object>(
  store: Store,
  method: string,
  thrown: () => unknown,
): Store {
  return Object.create(store, {
    [method]: {
      value: () => Promise.reject(thrown()),
    },
  }) as Store;
}

describe("a value that cannot be read, thrown by a store the request touches", () => {
  it.each(HOSTILE_VALUES)(
    "the settings store throwing %s: unavailable, nothing stored, no unhandled rejection",
    async (_name, thrown) => {
      probeSettingsStore(ACME.id, () => Promise.reject(thrown()));

      const answer = await post(callbackBodyOf());
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(answer.status).toBe(503);
      expect(rowsOf(acme)).toBe(0);
      expect(unhandled).toEqual([]);
    },
  );

  it.each(HOSTILE_VALUES)(
    "the host directory's whole read throwing %s: unavailable, nothing stored",
    async (_name, thrown) => {
      const directory = acmeDirectory();
      useOrganizationDirectory(
        Object.create(directory, {
          readHostDirectory: { value: () => Promise.reject(thrown()) },
        }) as FakeOrganizationDirectory,
      );

      const answer = await post(callbackBodyOf());

      expect(answer.status).toBe(503);
      expect(rowsOf(acme)).toBe(0);
      expect(unhandled).toEqual([]);
    },
  );

  it.each(PLAIN_HOSTILE_VALUES)(
    "the notice's words failing with %s: unavailable, nothing stored",
    async (_name, thrown) => {
      world.words = () => Promise.reject(thrown());

      const answer = await post(callbackBodyOf());

      expect(answer.status).toBe(503);
      expect(rowsOf(acme)).toBe(0);
      expect(unhandled).toEqual([]);
    },
  );

  it.each(PLAIN_HOSTILE_VALUES)(
    "the frozen-copies repository failing with %s: the notice goes without its link, and the answer is the one it would have been",
    async (_name, thrown) => {
      world.views.set(ACME.id, failingStore(views, "record", thrown));

      const answer = await post(bodyOf());

      expect(answer.status, everythingWritten()).toBe(200);
      expect(rowsOf(acme)).toBe(1);
      const text = world.fakes[0]?.sent[0]?.text ?? "";
      expect(text).not.toMatch(/https?:\/\//u);
      expect(unhandled).toEqual([]);
    },
  );

  it.each(PLAIN_HOSTILE_VALUES)(
    "the contact store failing to record with %s: unavailable and no notice",
    async (_name, thrown) => {
      world.stores.set(ACME.id, failingStore(acme, "record", thrown));

      const answer = await post(callbackBodyOf());

      expect([502, 503]).toContain(answer.status);
      expect(world.fakes.flatMap((fake) => fake.sent)).toHaveLength(0);
      expect(unhandled).toEqual([]);
    },
  );

  it.each(HOSTILE_VALUES)(
    "the contact store failing to mark the notice with %s after an accepted send: still sent",
    async (_name, thrown) => {
      world.stores.set(ACME.id, failingStore(acme, "markNotified", thrown));

      const answer = await post(callbackBodyOf());

      expect(answer.status).toBe(200);
      expect(world.fakes.flatMap((fake) => fake.sent)).toHaveLength(1);
      expect(unhandled).toEqual([]);
    },
  );
});

describe("a thrown proxy that cannot even be asked what it is, in code older than this slice (recorded, not S5's)", () => {
  // `instanceof` on a proxy whose `getPrototypeOf` trap throws throws again, inside the very catch clause that was meant
  // to turn the failure into a closed cause. No store of ours throws such a value; these are recorded so that the claim
  // "its message, name and cause are never read" (contact-failure.ts) and "never throws" (sent-kitchen-link.ts) is not
  // read as covering it. A fix turns each into a plain pass.
  it.each(TRAPPING_VALUES)(
    "the frozen-copies repository failing with %s leaves the notice without a link and changes no answer",
    async (_name, thrown) => {
      world.views.set(ACME.id, failingStore(views, "record", thrown));

      const answer = await post(bodyOf());

      expect(answer.status).toBe(200);
    },
  );

  it.each(TRAPPING_VALUES)(
    "the contact store failing to record with %s is the one unavailable answer, not a rejected handler",
    async (_name, thrown) => {
      world.stores.set(ACME.id, failingStore(acme, "record", thrown));

      const answer = await post(callbackBodyOf());

      expect(answer.status).toBe(503);
    },
  );
});

describe("the notice's words rejecting with a value that cannot be asked what it is (recorded, not S5's alone)", () => {
  it.each(TRAPPING_VALUES)(
    "failing with %s is the one unavailable answer and stores nothing",
    async (_name, thrown) => {
      world.words = () => Promise.reject(thrown());

      const answer = await post(callbackBodyOf());

      expect(answer.status).toBe(503);
      expect(rowsOf(acme)).toBe(0);
    },
  );
});

describe("the longest wait, alone and together", () => {
  const STEP_MS = 10;
  const REAL_TURNS_PER_STEP = 5;
  /** Real time, read from a clock that is not faked: a route that hangs with no timer pending ends as not settled. */
  const REAL_LIMIT_MS = 20_000;

  /** `setImmediate` is not faked, so real work under way gets its turns before the faked clock moves on. */
  async function letRealWorkRun(): Promise<void> {
    for (let turn = 0; turn < REAL_TURNS_PER_STEP; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  /**
   * The faked clock moves only while a timer is pending. With none, the route is doing real work (a digest, an import),
   * and a clock that ran on would charge the machine's speed to the route's waits.
   */
  async function timed(
    send: () => Promise<Response>,
    untilMs: number,
  ): Promise<{ status: number; elapsedMs: number; settled: boolean }> {
    const startedAt = Date.now();
    const realStartedAt = performance.now();
    let settledAt: number | undefined;
    let status = 0;
    const pending = send().then((answer) => {
      settledAt = Date.now();
      status = answer.status;
    });
    while (
      settledAt === undefined &&
      Date.now() - startedAt < untilMs &&
      performance.now() - realStartedAt < REAL_LIMIT_MS
    ) {
      await letRealWorkRun();
      if (vi.getTimerCount() > 0) await vi.advanceTimersByTimeAsync(STEP_MS);
    }
    await vi.advanceTimersByTimeAsync(0);
    if (settledAt !== undefined) await pending;
    return {
      status,
      elapsedMs: (settledAt ?? Date.now()) - startedAt,
      settled: settledAt !== undefined,
    };
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  });

  it("answers unavailable at the mail's five seconds when the settings never answer, storing nothing", async () => {
    probeSettingsStore(ACME.id, () => new Promise(() => undefined));

    const outcome = await timed(() => post(callbackBodyOf()), 6_000);

    expect(outcome).toMatchObject({ status: 503, settled: true });
    expect(outcome.elapsedMs).toBeGreaterThanOrEqual(4_900);
    expect(outcome.elapsedMs).toBeLessThanOrEqual(5_100);
    expect(rowsOf(acme)).toBe(0);
  });

  it("serves the request when the settings answer at the last moment the mail waits, and refuses one a moment later", async () => {
    probeSettingsStore(
      ACME.id,
      () =>
        new Promise((resolve) =>
          setTimeout(() => {
            resolve(settingsWithOwnAddress());
          }, 4_900),
        ),
    );
    const early = await timed(() => post(callbackBodyOf()), 6_000);
    forgetSettingsReadings();
    probeSettingsStore(
      ACME.id,
      () =>
        new Promise((resolve) =>
          setTimeout(() => {
            resolve(settingsWithOwnAddress());
          }, 5_200),
        ),
    );
    const late = await timed(
      () => post(callbackBodyOf({ clientRequestId: "req_latesettings001" })),
      6_000,
    );

    expect(early).toMatchObject({ status: 200, settled: true });
    expect(late).toMatchObject({ status: 503, settled: true });
  });

  it("waits no more than the settings' five seconds and the link's two when both are slow, and still answers 200 with no link", async () => {
    probeSettingsStore(
      ACME.id,
      () =>
        new Promise((resolve) =>
          setTimeout(() => {
            resolve(settingsWithOwnAddress());
          }, 4_900),
        ),
    );
    world.views.set(
      ACME.id,
      Object.create(views, {
        record: { value: () => new Promise(() => undefined) },
      }) as FakeSentKitchenViewRepository,
    );

    const outcome = await timed(() => post(bodyOf()), 9_000);

    expect(outcome).toMatchObject({ status: 200, settled: true });
    expect(outcome.elapsedMs).toBeLessThanOrEqual(7_100);
    const text = world.fakes[0]?.sent[0]?.text ?? "";
    expect(text).not.toMatch(/https?:\/\//u);
  });

  it("is not made longer by a settings store that is slow when the body is refused for its shape", async () => {
    probeSettingsStore(ACME.id, () => new Promise(() => undefined));

    const outcome = await timed(() => post("{}"), 1_000);

    expect(outcome).toMatchObject({ status: 400, settled: true });
    // Any wait for the settings would last at least their reader's 1,000 ms.
    expect(outcome.elapsedMs).toBeLessThanOrEqual(100);
  });
});

describe("no origin", () => {
  beforeEach(() => {
    useOrganizationDirectory(acmeDirectory({ hasCanonicalHost: false }));
  });

  it("sends the notice with no link and says so in words, and writes no line that blames a deployment variable", async () => {
    const answer = await post(bodyOf());

    expect(answer.status).toBe(200);
    const text = world.fakes[0]?.sent[0]?.text ?? "";
    expect(text).not.toMatch(/https?:\/\//u);
    expect(text.length).toBeGreaterThan(0);
    const written = everythingWritten();
    for (const name of [
      "LEMNARIA_PUBLIC_ORIGIN",
      "LEAD_NOTIFICATION_ADDRESS",
      "GOOGLE_EMAIL",
      "variable",
    ]) {
      expect(written, name).not.toContain(name);
    }
    expect(world.fakes[0]?.addressing).toMatchObject({
      recipient: { kind: "address" },
    });
  });

  it("is the same words a callback has, which carries no kitchen to link", async () => {
    const callback = await post(callbackBodyOf());

    expect(callback.status).toBe(200);
    expect(world.fakes[0]?.sent[0]?.text ?? "").not.toMatch(/https?:\/\//u);
  });
});

describe("Lemnaria is told apart by its flags and answered as before", () => {
  it("is built with the deployment's addressing and no organization-only member, whatever its display name is", async () => {
    await post(callbackBodyOf(), null);

    expect(world.fakes.map((fake) => fake.addressing)).toEqual([
      DEPLOYMENT_SHOP_ADDRESSING,
    ]);
  });

  it("answers an unusable sender (no mail variable) as unavailable and stores nothing, as before", async () => {
    vi.stubEnv("LEMNARIA_E2E_FAKE_MAIL", undefined);

    const answer = await post(callbackBodyOf(), null);

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toMatchObject({ code: "CONTACT_UNAVAILABLE" });
    expect(rowsOf(lemnaria)).toBe(0);
  });

  it("sends a design's notice with no link, and answers 200, when the deployment's origin is unset, as before", async () => {
    vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", undefined);

    const answer = await post(bodyOf(), null);

    expect(answer.status).toBe(200);
    expect(world.fakes[0]?.sent[0]?.text ?? "").not.toMatch(/https?:\/\//u);
  });

  it("writes the same words with the organization's name as with the files' own brand: the notice is the files' text for Lemnaria", async () => {
    await post(bodyOf({ clientRequestId: "req_lemnariaWords001" }), null);
    const withName = world.fakes[0]?.sent[0];
    world.fakes.length = 0;
    const actual = await vi.importActual<
      typeof import("@/lib/server/translations/effective-messages")
    >("@/lib/server/translations/effective-messages");
    world.words = (organization, locale) =>
      actual.loadEffectiveMessages(organization as never, locale as never);
    await post(bodyOf({ clientRequestId: "req_lemnariaWords002" }), null);
    const withFilesOnly = world.fakes[0]?.sent[0];

    expect(withName?.html).toBeDefined();
    const unreferenced = (text: string | undefined) =>
      text?.replaceAll(/LM-B\d+/gu, "LM-REF");
    expect(unreferenced(withName?.subject)).toBe(
      unreferenced(withFilesOnly?.subject),
    );
    expect(
      withName?.text
        .replaceAll(/\/s\/[\w-]+/gu, "/s/TOKEN")
        .replaceAll(/LM-B\d+/gu, "LM-REF"),
    ).toBe(
      withFilesOnly?.text
        .replaceAll(/\/s\/[\w-]+/gu, "/s/TOKEN")
        .replaceAll(/LM-B\d+/gu, "LM-REF"),
    );
    expect(
      withName?.html
        ?.replaceAll(/\/s\/[\w-]+/gu, "/s/TOKEN")
        .replaceAll(/LM-B\d+/gu, "LM-REF"),
    ).toBe(
      withFilesOnly?.html
        ?.replaceAll(/\/s\/[\w-]+/gu, "/s/TOKEN")
        .replaceAll(/LM-B\d+/gu, "LM-REF"),
    );
  });
});

describe("the lines of a contact request that fails", () => {
  it("name the organization and a closed cause, and carry nothing the customer typed, for each failure above", async () => {
    probeSettingsStore(ACME.id, () => Promise.reject(FAILURE_OF_STORE));

    await post(callbackBodyOf());

    const lines = [...warn.mock.calls, ...error.mock.calls].map((call) =>
      JSON.stringify(call),
    );
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).not.toContain(NAME_MARKER);
      expect(line).not.toContain("069 000 111");
      expect(line).not.toContain(OWN_NOTIFICATION_ADDRESS);
      expect(line).not.toContain(ACME_HOST);
    }
  });
});
