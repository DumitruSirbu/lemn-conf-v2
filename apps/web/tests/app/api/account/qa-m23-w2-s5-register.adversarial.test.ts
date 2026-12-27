import { OrganizationSettingsStoreError } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { drainAfterTasks } from "../../../support/after-queue";
import {
  PUBLIC_ORIGIN,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  hashingLedger,
  jsonOf,
  limiterLedger,
  seedVerifiedAccount,
  wireOf,
  type AccountWorld,
} from "../../../support/account-world";
import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  replaceSettingsStore,
  resetSettingsWorld,
} from "../../../support/organization-settings-world";
import { serveRequestsFrom } from "../../../support/request-world";
import {
  replaceSettingsRow,
  useMailReadyOrganizations,
} from "../../../support/mail-ready-organizations";

const checks = vi.hoisted(() => ({ breach: 0 }));

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/turnstile-verification", () =>
  import("../../../support/account-world").then((world) =>
    world.turnstileModule(),
  ),
);
vi.mock("next/server", async (original) => {
  const queue = await import("../../../support/after-queue");
  return queue.nextServerModule(await original<typeof import("next/server")>());
});
vi.mock("@/lib/server/mail/create-customer-mail-sender", () =>
  import("../../../support/account-world").then((world) =>
    world.customerMailSenderModule(),
  ),
);
vi.mock("@/lib/server/account/breached-password", () => ({
  isBreachedPassword: () => {
    checks.breach += 1;
    return Promise.resolve("not-breached" as const);
  },
}));
vi.mock("@/lib/server/account/password-hash", async (original) => {
  const world = await import("../../../support/account-world");
  return world.passwordHashModule(
    await original<typeof import("@/lib/server/account/password-hash")>(),
  );
});

const { POST } = await import("@/app/api/account/register/route");

/**
 * The registration body's language against everything a refusal can differ in: its
 * cost (the bucket, the settings read, the breach check, the hash), what it tells about an address, the shapes a
 * language can take, a settings store that fails in every way, and organizations that interleave.
 */
const ONLY_RUSSIAN = {
  ...LEMNARIA_SETTINGS,
  locales: ["ru"],
  defaultLocale: "ru",
};
const ONLY_ROMANIAN = {
  ...LEMNARIA_SETTINGS,
  locales: ["ro"],
  defaultLocale: "ro",
};
/** What a mail waits for the settings store's own answer (the reader's figure, spelled here as its tests do). */
const MAIL_SETTINGS_DEADLINE_MS = 5_000;
const UNMAPPED_HOST = "unmapped.example";
const PASSWORD = "a registration passphrase 55";
const ADDRESS = "ana@example.test";

let world: AccountWorld;

beforeEach(() => {
  world = freshAccountWorld();
  checks.breach = 0;
  hashingLedger.reset();
  captureConsole();
  useMailReadyOrganizations();
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", PUBLIC_ORIGIN);
  serveRequestsFrom(UNMAPPED_HOST);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function bodyText(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    email: ADDRESS,
    password: PASSWORD,
    locale: "ro",
    privacyNoticeVersion: "2026-10-draft",
    ...overrides,
  });
}

function post(text: string, host = UNMAPPED_HOST, address = "192.0.2.10") {
  return POST(
    accountRequest("/api/account/register", {
      method: "POST",
      json: text,
      headers: { "x-forwarded-for": address, host },
    }),
  );
}

interface Observed {
  readonly wire: string;
  readonly status: number;
  readonly issues: unknown;
  readonly spent: readonly string[];
  readonly reads: number;
  readonly breachChecks: number;
  readonly hashes: number;
  readonly accounts: number;
  readonly mails: number;
  readonly storeCalls: readonly string[];
}

/** Lemnaria's request under the given settings, read for everything a refusal could cost or tell. */
async function observe(
  text: string,
  settings = ONLY_RUSSIAN,
): Promise<Observed> {
  resetSettingsWorld();
  limiterLedger.counted.length = 0;
  world.calls.length = 0;
  checks.breach = 0;
  hashingLedger.reset();
  const store = probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
    Promise.resolve(settings),
  );
  const before = world.accounts.heldAccounts().length;
  const answer = await post(text);
  await drainAfterTasks();
  const body = (await jsonOf(answer)) as { issues?: unknown };
  return {
    wire: await wireOf(answer),
    status: answer.status,
    issues: body.issues,
    spent: [...limiterLedger.counted],
    reads: store.reads(),
    breachChecks: checks.breach,
    hashes: hashingLedger.hashes,
    accounts: world.accounts.heldAccounts().length - before,
    mails: world.mail.sent.length,
    storeCalls: [...world.calls],
  };
}

describe("what a refusal for a dropped language costs, against the other refusals and an admitted request", () => {
  it("spends the account bucket and reads the settings once, like an admitted request, and spends only the network's for an unsupported language or a broken body", async () => {
    const unsupported = await observe(bodyText({ locale: "xx" }));
    const brokenAddress = await observe(bodyText({ email: "not-an-address" }));
    const notAnObject = await observe("[]");
    const dropped = await observe(bodyText({ locale: "ro" }));
    const admitted = await observe(bodyText({ locale: "ru" }));

    expect(unsupported.spent.length).toBeGreaterThan(0);
    expect(brokenAddress.spent).toEqual(unsupported.spent);
    expect(notAnObject.spent).toEqual(unsupported.spent);
    expect([unsupported.reads, brokenAddress.reads, notAnObject.reads]).toEqual(
      [0, 0, 0],
    );
    expect(dropped.spent.length).toBeGreaterThan(unsupported.spent.length);
    expect(dropped.spent.slice(0, unsupported.spent.length)).toEqual(
      unsupported.spent,
    );
    expect(dropped.spent).toEqual(admitted.spent);
    expect([dropped.reads, admitted.reads]).toEqual([1, 1]);
  });

  it("is refused before the hash, the account statements and the mail, as an unsupported language is", async () => {
    const dropped = await observe(bodyText({ locale: "ro" }));

    expect(dropped.status).toBe(400);
    expect(dropped.hashes).toBe(0);
    expect(dropped.accounts).toBe(0);
    expect(dropped.mails).toBe(0);
    expect(dropped.storeCalls).toEqual([]);
  });

  it("asks the breach service for the password of a body it then refuses for its language, which an unsupported language never does (a cost to report)", async () => {
    const unsupported = await observe(bodyText({ locale: "xx" }));
    const dropped = await observe(bodyText({ locale: "ro" }));

    expect(unsupported.breachChecks).toBe(0);
    expect(dropped.breachChecks).toBe(1);
  });

  it("answers a dropped language with the unsupported language's status, headers and body to the byte, when the body is wrong in one way", async () => {
    const unsupported = await observe(bodyText({ locale: "xx" }));
    const dropped = await observe(bodyText({ locale: "ro" }));

    expect(dropped.wire).toBe(unsupported.wire);
    expect(dropped.issues).toEqual([
      { field: "locale", code: "UNKNOWN_LOCALE" },
    ]);
  });
});

describe("a body wrong in two ways", () => {
  it.each([
    ["an address that is not one", { email: "not-an-address" }],
    ["a password that is too short", { password: "short" }],
    ["a missing privacy notice version", { privacyNoticeVersion: undefined }],
  ])(
    "with a dropped language and %s names the other fault and not the language (documented: the settings are not read for it)",
    async (_name, other) => {
      const unsupported = await observe(bodyText({ ...other, locale: "xx" }));
      const dropped = await observe(bodyText({ ...other, locale: "ro" }));

      const issuesOf = (observed: Observed) =>
        (observed.issues as { field: string }[]).map(({ field }) => field);
      expect(issuesOf(unsupported)).toContain("locale");
      expect(issuesOf(dropped)).not.toContain("locale");
      expect(issuesOf(dropped)).toEqual(
        issuesOf(unsupported).filter((field) => field !== "locale"),
      );
      expect(dropped.reads).toBe(0);
      expect(dropped.spent).toEqual(unsupported.spent);
    },
  );
});

describe("whether an address has an account", () => {
  it("is not told by a dropped-language refusal: the same wire, the same ledger, the same calls, the same single read", async () => {
    await seedVerifiedAccount({ email: "known@example.test", locale: "ro" });
    const known = await observe(
      bodyText({ email: "known@example.test", locale: "ro" }),
    );
    const unknown = await observe(
      bodyText({ email: "stranger@example.test", locale: "ro" }),
    );

    expect(known.status).toBe(400);
    expect(known.wire).toBe(unknown.wire);
    expect(known.spent).toEqual(unknown.spent);
    expect(known.storeCalls).toEqual(unknown.storeCalls);
    expect([known.reads, known.hashes, known.breachChecks]).toEqual([
      unknown.reads,
      unknown.hashes,
      unknown.breachChecks,
    ]);
  });

  it("is not told by an admitted request either, whichever language the stored account has", async () => {
    await seedVerifiedAccount({ email: "known@example.test", locale: "ro" });
    const known = await observe(
      bodyText({ email: "known@example.test", locale: "ru" }),
    );
    const unknown = await observe(
      bodyText({ email: "stranger@example.test", locale: "ru" }),
    );

    expect(known.status).toBe(202);
    expect(known.wire).toBe(unknown.wire);
    expect(known.spent).toEqual(unknown.spent);
    expect(known.hashes).toBe(unknown.hashes);
  });
});

describe("the shapes a language can take, under an organization that dropped Romanian", () => {
  const SHAPES: readonly [string, string][] = [
    ["a number", "1"],
    ["null", "null"],
    ["true", "true"],
    ["a list", '["ro"]'],
    ["an empty list", "[]"],
    ["an object", '{"0":"ro"}'],
    ["an object that says ro", '{"toString":"ro"}'],
    ["upper case", '"RO"'],
    ["mixed case", '"Ro"'],
    ["a leading space", '" ro"'],
    ["a trailing space", '"ro "'],
    ["a trailing line break", '"ro\\n"'],
    ["a tab first", '"\\tro"'],
    ["a NUL after it", '"ro\\u0000"'],
    ["full-width letters", '"\\uff52\\uff4f"'],
    ["a zero-width space inside", '"r\\u200bo"'],
    ["a region", '"ro-MD"'],
    ["an underscore region", '"ro_MD"'],
    ["the empty string", '""'],
    ["a member name of Object.prototype", '"constructor"'],
    ["__proto__ as the value", '"__proto__"'],
    ["toString as the value", '"toString"'],
    ["hasOwnProperty as the value", '"hasOwnProperty"'],
    ["a number-like string", '"0"'],
    ["a very long string", `"${"ro".repeat(2_000)}"`],
  ];

  function registrationText(localeJson: string): string {
    return `{"email":"${ADDRESS}","password":"${PASSWORD}","locale":${localeJson},"privacyNoticeVersion":"2026-10-draft"}`;
  }

  it.each(SHAPES)(
    "answers %s as it is answered when the organization's settings cannot be read, which is as the platform judges it",
    async (_name, localeJson) => {
      const under = await observe(registrationText(localeJson), ONLY_RUSSIAN);
      replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
        read: () =>
          Promise.reject(new OrganizationSettingsStoreError("unreadable")),
      });
      const text = registrationText(localeJson);
      const unreadable = await post(text);
      await drainAfterTasks();

      expect(under.status).toBe(unreadable.status);
      expect(under.issues).toEqual(
        ((await jsonOf(unreadable)) as { issues?: unknown }).issues,
      );
    },
  );

  it.each([
    ["a unicode escape that spells ro", '"r\\u006f"', 400],
    ["the plain ru", '"ru"', 202],
  ])(
    "judges %s by its value, as the text is read",
    async (_name, localeJson, status) => {
      const answer = await observe(registrationText(localeJson), ONLY_RUSSIAN);

      expect(answer.status).toBe(status);
    },
  );

  it("takes the last of two language members, as the platform does, and never the first", async () => {
    const droppedLast = await observe(
      `{"email":"${ADDRESS}","password":"${PASSWORD}","locale":"ru","locale":"ro","privacyNoticeVersion":"2026-10-draft"}`,
    );
    const offeredLast = await observe(
      `{"email":"${ADDRESS}","password":"${PASSWORD}","locale":"ro","locale":"ru","privacyNoticeVersion":"2026-10-draft"}`,
    );

    expect(droppedLast.status).toBe(400);
    expect(offeredLast.status).toBe(202);
  });

  it("is not moved by an inherited member: a language on __proto__ is not the body's own, and none is a missing language", async () => {
    const inheritedOnly = await observe(
      `{"email":"${ADDRESS}","password":"${PASSWORD}","__proto__":{"locale":"ru"},"privacyNoticeVersion":"2026-10-draft"}`,
    );
    const ownBeatsInherited = await observe(
      `{"email":"${ADDRESS}","password":"${PASSWORD}","locale":"ru","__proto__":{"locale":"ro"},"privacyNoticeVersion":"2026-10-draft"}`,
    );

    expect(inheritedOnly.status).toBe(400);
    expect(inheritedOnly.issues).toEqual([
      { field: "locale", code: "REQUIRED" },
    ]);
    expect(ownBeatsInherited.status).toBe(202);
    expect(({} as { locale?: string }).locale).toBeUndefined();
  });

  it("refuses Russian under an organization that offers only Romanian, as it refuses Romanian under Russian only", async () => {
    const answer = await observe(bodyText({ locale: "ru" }), ONLY_ROMANIAN);

    expect(answer.status).toBe(400);
    expect(answer.issues).toEqual([
      { field: "locale", code: "UNKNOWN_LOCALE" },
    ]);
  });
});

describe("a settings store that fails in every way a store can", () => {
  const FAILURES: readonly [string, () => void][] = [
    [
      "rejects with its own error",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () =>
            Promise.reject(new OrganizationSettingsStoreError("unreadable")),
        });
      },
    ],
    [
      "rejects with a string",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () => Promise.reject("a string" as unknown as Error),
        });
      },
    ],
    [
      "throws before it returns a promise",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () => {
            throw new Error("synchronous");
          },
        });
      },
    ],
    [
      "answers nothing",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () => Promise.resolve(undefined as never),
        });
      },
    ],
    [
      "answers null",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () => Promise.resolve(null as never),
        });
      },
    ],
    [
      "answers locales that are not text",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () =>
            Promise.resolve({ ...ONLY_RUSSIAN, locales: [1, null] as never }),
        });
      },
    ],
    [
      "answers an empty list of locales",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () => Promise.resolve({ ...ONLY_RUSSIAN, locales: [] }),
        });
      },
    ],
    [
      "answers a default language outside its own list",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () => Promise.resolve({ ...ONLY_RUSSIAN, defaultLocale: "ro" }),
        });
      },
    ],
  ];

  // The mail is judged before the language (M23 W2b D11) and settings that cannot be read make no mail (D5): the
  // registration answers unavailable before any row, and throws nothing, whichever way the store fails.
  it.each(FAILURES)(
    "answers unavailable, throws nothing and holds no account when it %s, in either platform language",
    async (_name, fail) => {
      fail();

      const romanian = await post(bodyText({ locale: "ro" }));
      await drainAfterTasks();
      const russian = await post(
        bodyText({ locale: "ru", email: "second@example.test" }),
      );
      await drainAfterTasks();

      expect([romanian.status, russian.status]).toEqual([503, 503]);
      expect(world.accounts.heldAccounts()).toHaveLength(0);
      expect(world.mail.sent).toEqual([]);
    },
  );

  it("waits for a store that never answers no longer than the mail path's deadline, then answers unavailable", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const store = probeSettingsStore(
      LEMNARIA_ORGANIZATION_ID,
      () => new Promise(() => undefined),
    );
    const startedAt = Date.now();
    let answer: Response | undefined;
    const pending = post(bodyText({ locale: "ro" })).then((made) => {
      answer = made;
    });

    await vi.advanceTimersByTimeAsync(MAIL_SETTINGS_DEADLINE_MS - 1);
    expect(answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2);
    await pending;
    await drainAfterTasks();

    expect(answer?.status).toBe(503);
    expect(Date.now() - startedAt).toBeLessThanOrEqual(
      MAIL_SETTINGS_DEADLINE_MS + 1,
    );
    expect(store.reads()).toBe(1);
    expect(world.accounts.heldAccounts()).toHaveLength(0);
  });

  it("pays that wait again on the next request, since an unreadable reading is not kept", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const store = probeSettingsStore(
      LEMNARIA_ORGANIZATION_ID,
      () => new Promise(() => undefined),
    );

    for (const email of ["a@example.test", "b@example.test"]) {
      const pending = post(bodyText({ email }));
      await vi.advanceTimersByTimeAsync(MAIL_SETTINGS_DEADLINE_MS + 1);
      expect((await pending).status).toBe(503);
      await drainAfterTasks();
    }

    expect(store.reads()).toBe(2);
  });
});

describe("organizations that interleave", () => {
  it("judge each its own offer when requests alternate between them, and read each organization's settings once", async () => {
    const acmeStore = probeSettingsStore(ACME.id, () =>
      Promise.resolve(ONLY_RUSSIAN),
    );
    const betaStore = probeSettingsStore(BETA.id, () =>
      Promise.resolve(ONLY_ROMANIAN),
    );
    const lemnariaStore = probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
      Promise.resolve(LEMNARIA_SETTINGS),
    );
    const plan = [
      [ACME_HOST, "ro", 400],
      [BETA_HOST, "ro", 202],
      [UNMAPPED_HOST, "ro", 202],
      [ACME_HOST, "ru", 202],
      [BETA_HOST, "ru", 400],
      [UNMAPPED_HOST, "ru", 202],
      [ACME_HOST, "ro", 400],
      [BETA_HOST, "ro", 202],
    ] as const;
    const statuses: number[] = [];

    for (const [index, [host, locale]] of plan.entries()) {
      serveRequestsFrom(host);
      const answer = await post(
        bodyText({ locale, email: `person${String(index)}@example.test` }),
        host,
        `192.0.2.${String(20 + index)}`,
      );
      await drainAfterTasks();
      statuses.push(answer.status);
    }

    expect(statuses).toEqual(plan.map(([, , status]) => status));
    expect([
      acmeStore.reads(),
      betaStore.reads(),
      lemnariaStore.reads(),
    ]).toEqual([1, 1, 1]);
  });

  it("does not let one organization's reading answer another's, whichever is read first", async () => {
    for (const [first, second] of [
      [ACME_HOST, BETA_HOST],
      [BETA_HOST, ACME_HOST],
    ] as const) {
      resetSettingsWorld();
      replaceSettingsRow(ACME.id, ONLY_RUSSIAN);
      replaceSettingsRow(BETA.id, ONLY_ROMANIAN);
      const statuses: Record<string, number> = {};

      for (const host of [first, second]) {
        serveRequestsFrom(host);
        const locale = host === ACME_HOST ? "ro" : "ru";
        const answer = await post(
          bodyText({ locale, email: `${host}@example.test` }),
          host,
          host === ACME_HOST ? "192.0.2.50" : "192.0.2.51",
        );
        statuses[host] = answer.status;
      }

      expect(statuses).toEqual({ [ACME_HOST]: 400, [BETA_HOST]: 400 });
    }
  });
});
