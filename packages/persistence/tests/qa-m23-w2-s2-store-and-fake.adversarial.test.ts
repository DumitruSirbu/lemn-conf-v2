import { NeonDbError } from "@neondatabase/serverless";
import { fc } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FakeOrganizationSettingsStore,
  FakeOrganizationSettingsTables,
} from "../src/fake-organization-settings-store.js";
import { NeonOrganizationSettingsStore } from "../src/neon-organization-settings-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { OrganizationSettingsStoreError } from "../src/organization-settings.js";
import type { OrganizationSettings } from "../src/organization-settings.js";
import { ScopedExecutor } from "../src/scoped-executor.js";
import type { ScopedDriver } from "../src/scoped-executor.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import {
  FAKE_PASSWORD,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";
import {
  newModelledSettingsTable,
  rowOf,
} from "./support/modelled-organization-settings.js";
import {
  LEMNARIA_STYLE_SETTINGS,
  OTHER_SETTINGS,
} from "./support/organization-settings-store-contract.js";
import {
  driverRowOf,
  rowArbitrary,
  storeAcceptsRow,
} from "./support/qa-m23-w2-s2-row-model.js";
import type { RowFields } from "./support/qa-m23-w2-s2-row-model.js";
import {
  asNeonExecutor,
  recordedStatement,
} from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import { rejectionOf } from "./support/rejection-of.js";

/**
 * M23 W2 S2, adversarial QA of the stores: the Neon store and the fake agree on every row; another organization's row
 * by any route; what a failure is typed as, and that nothing but a typed failure leaves; no row, name or driver text in
 * an error; aliasing. The developer's two files run one contract on each store and a list of replies; this adds what
 * they leave out.
 */
const ORGANIZATION_C = parseOrganizationId(5);
const TWO_PLUS_SECONDS = 2_600;

type Reply = unknown;

function storeOver(
  organization: OrganizationId,
  transaction: ScopedDriver<RecordedStatement>["transaction"],
): NeonOrganizationSettingsStore {
  const driver: ScopedDriver<RecordedStatement> = {
    sql: recordedStatement,
    transaction,
  };
  return new NeonOrganizationSettingsStore(
    asNeonExecutor(new ScopedExecutor(organization, driver)),
  );
}

/** What a working Neon answers the context statement: one row holding the id as text. */
function contextRowOf(organization: OrganizationId): Record<string, unknown> {
  return { set_config: String(organization) };
}

function storeAnswering(
  reply: Reply,
  organization: OrganizationId = FAKE_ORGANIZATION_A,
) {
  return storeOver(organization, () => Promise.resolve(reply));
}

async function failureOf(
  pending: Promise<unknown>,
): Promise<OrganizationSettingsStoreError> {
  const refusal = await rejectionOf(pending);
  expect(refusal).toBeInstanceOf(OrganizationSettingsStoreError);
  return refusal as OrganizationSettingsStoreError;
}

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------------------------------------------------
// The store and the fake agree
// ---------------------------------------------------------------------------------------------------------------------

describe("the Neon store and the fake hold and refuse the same rows, and answer the same row", () => {
  it("agree with each other and with the model of section 5 on 5000 generated rows", async () => {
    await fc.assert(
      fc.asyncProperty(rowArbitrary, async (row) => {
        const fromNeon = await readByNeon(row);
        const fromFake = await readByFake(row);

        expect(fromNeon.accepted).toBe(storeAcceptsRow(row));
        expect(fromFake.accepted).toBe(fromNeon.accepted);
        expect(fromFake.answer).toEqual(fromNeon.answer);
      }),
      { seed: 20_261_223, numRuns: 5000 },
    );
  });

  interface Settled {
    readonly accepted: boolean;
    readonly answer: unknown;
  }

  function readByNeon(row: RowFields): Promise<Settled> {
    const reply = [[contextRowOf(FAKE_ORGANIZATION_A)], [driverRowOf(row)]];
    return settle(storeAnswering(reply).read());
  }

  async function readByFake(row: RowFields): Promise<Settled> {
    const tables = new FakeOrganizationSettingsTables();
    try {
      tables.seed(FAKE_ORGANIZATION_A, row as unknown as OrganizationSettings);
    } catch (refusal) {
      expect((refusal as Error).message).toMatch(
        /^Refusing to hold organization settings: their /,
      );
      return { accepted: false, answer: undefined };
    }
    return settle(
      new FakeOrganizationSettingsStore(FAKE_ORGANIZATION_A, tables).read(),
    );
  }

  async function settle(
    pending: Promise<OrganizationSettings>,
  ): Promise<Settled> {
    try {
      return { accepted: true, answer: await pending };
    } catch (refusal) {
      expect(refusal).toBeInstanceOf(OrganizationSettingsStoreError);
      return { accepted: false, answer: undefined };
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// Another organization's row, by any route
// ---------------------------------------------------------------------------------------------------------------------

/** Rows by organization, answered as the policy and the statement's own predicate together would, after a delay. */
function policyDriver(
  rows: ReadonlyMap<number, Record<string, unknown>>,
  delayOf: (call: number) => number,
  sentLog: RecordedStatement[][] = [],
  failFirstSendOf: (organization: unknown) => boolean = () => false,
): ScopedDriver<RecordedStatement> {
  let calls = 0;
  const alreadyFailed = new Set<unknown>();
  return {
    sql: recordedStatement,
    transaction(sent) {
      sentLog.push([...sent]);
      calls += 1;
      const [context, read] = sent;
      const contextOrganization = context?.values[0];
      const boundOrganization = read?.values[0];
      if (
        failFirstSendOf(contextOrganization) &&
        !alreadyFailed.has(contextOrganization)
      ) {
        alreadyFailed.add(contextOrganization);
        return Promise.reject(new SyntaxError("Unexpected end of JSON input"));
      }
      const visible = [...rows]
        .filter(
          ([organization]) =>
            organization === contextOrganization &&
            organization === boundOrganization,
        )
        .map(([, row]) => ({ ...row }));
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve([[{ set_config: String(contextOrganization) }], visible]);
        }, delayOf(calls));
      });
    },
  };
}

describe("one organization's row and no other, under interleaving", () => {
  const ROWS = new Map<number, Record<string, unknown>>([
    [FAKE_ORGANIZATION_A, rowOf(LEMNARIA_STYLE_SETTINGS)],
    [FAKE_ORGANIZATION_B, rowOf(OTHER_SETTINGS)],
  ]);

  it("answers each of 90 concurrent reads, across three organizations and out-of-order replies, its own row", async () => {
    let seed = 99;
    const nextDelay = (): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % 7;
    };
    const driver = policyDriver(ROWS, nextDelay);
    const stores = new Map<OrganizationId, NeonOrganizationSettingsStore>(
      [FAKE_ORGANIZATION_A, FAKE_ORGANIZATION_B, ORGANIZATION_C].map(
        (organization) => [
          organization,
          new NeonOrganizationSettingsStore(
            asNeonExecutor(new ScopedExecutor(organization, driver)),
          ),
        ],
      ),
    );
    const organizations = [
      FAKE_ORGANIZATION_A,
      FAKE_ORGANIZATION_B,
      ORGANIZATION_C,
    ];
    const order = Array.from({ length: 90 }, (_, index) =>
      organizationAt(organizations, (index * 7) % 3),
    );

    const outcomes = await Promise.all(
      order.map(async (organization) => {
        const settled = await Promise.allSettled([
          storeOf(stores, organization).read(),
        ]);
        return { organization, settled: settled[0] };
      }),
    );

    for (const { organization, settled } of outcomes) {
      if (organization === ORGANIZATION_C) {
        expect(settled.status).toBe("rejected");
        expect(
          (
            (settled as PromiseRejectedResult)
              .reason as OrganizationSettingsStoreError
          ).failure,
        ).toBe("no-row");
      } else {
        expect(settled.status).toBe("fulfilled");
        expect(
          (settled as PromiseFulfilledResult<OrganizationSettings>).value,
        ).toEqual(
          organization === FAKE_ORGANIZATION_A
            ? LEMNARIA_STYLE_SETTINGS
            : OTHER_SETTINGS,
        );
      }
    }
  });

  it("keeps the organization when a repeat follows an empty reply: the second send names the same one twice", async () => {
    const sentLog: RecordedStatement[][] = [];
    const driver = policyDriver(
      ROWS,
      () => 0,
      sentLog,
      (organization) => organization === FAKE_ORGANIZATION_B,
    );
    const asB = new NeonOrganizationSettingsStore(
      asNeonExecutor(new ScopedExecutor(FAKE_ORGANIZATION_B, driver)),
    );
    const asA = new NeonOrganizationSettingsStore(
      asNeonExecutor(new ScopedExecutor(FAKE_ORGANIZATION_A, driver)),
    );

    const [fromB, fromA] = await Promise.all([asB.read(), asA.read()]);

    expect(fromB).toEqual(OTHER_SETTINGS);
    expect(fromA).toEqual(LEMNARIA_STYLE_SETTINGS);
    const sentForB = sentLog.filter(
      (sent) => sent[0]?.values[0] === FAKE_ORGANIZATION_B,
    );
    expect(sentForB).toHaveLength(2);
    for (const sent of sentForB) {
      expect(sent.map((statement) => statement.values)).toEqual([
        [FAKE_ORGANIZATION_B],
        [FAKE_ORGANIZATION_B],
      ]);
    }
  });

  it.each([1, 2, 3, 2_147_483_647, 4_294_967_297, Number.MAX_SAFE_INTEGER])(
    "sends the context and the read under organization %s and nothing else, the id as a number, never in the text",
    async (id) => {
      const organization = parseOrganizationId(id);
      const sentLog: RecordedStatement[][] = [];
      const driver = policyDriver(
        new Map([[id, rowOf(OTHER_SETTINGS)]]),
        () => 0,
        sentLog,
      );

      await new NeonOrganizationSettingsStore(
        asNeonExecutor(new ScopedExecutor(organization, driver)),
      ).read();

      expect(sentLog).toHaveLength(1);
      const [context, read, ...others] = sentLog[0] ?? [];
      expect(others).toEqual([]);
      expect(context?.values).toEqual([id]);
      expect(read?.values).toEqual([id]);
      expect(read?.text).not.toContain(String(id));
    },
  );

  it("is the model's own statement text that is read, and a wrong statement is refused by the model rather than answered", async () => {
    const table = newModelledSettingsTable();
    table.plant(FAKE_ORGANIZATION_A, LEMNARIA_STYLE_SETTINGS);
    table.plant(FAKE_ORGANIZATION_B, OTHER_SETTINGS);
    const wrongStatements: readonly [
      string,
      (scope: {
        sql: (
          strings: TemplateStringsArray,
          ...values: unknown[]
        ) => RecordedStatement;
        organizationId: OrganizationId;
      }) => RecordedStatement,
    ][] = [
      [
        "no predicate",
        (scope) =>
          scope.sql`select to_jsonb(s.locales) as locales, s.default_locale, s.display_name, s.notification_address, s.uses_deployment_notification_address, s.uses_deployment_shop_phone, s.uses_deployment_origin from organization_settings s`,
      ],
      [
        "a negated predicate",
        (scope) =>
          scope.sql`select to_jsonb(s.locales) as locales, s.default_locale, s.display_name, s.notification_address, s.uses_deployment_notification_address, s.uses_deployment_shop_phone, s.uses_deployment_origin from organization_settings s where s.organization_id <> ${scope.organizationId}::bigint`,
      ],
      [
        "an always-true predicate",
        (scope) =>
          scope.sql`select to_jsonb(s.locales) as locales, s.default_locale, s.display_name, s.notification_address, s.uses_deployment_notification_address, s.uses_deployment_shop_phone, s.uses_deployment_origin from organization_settings s where s.organization_id = ${scope.organizationId}::bigint or true`,
      ],
      [
        "a limit that hides a second row",
        (scope) =>
          scope.sql`select to_jsonb(s.locales) as locales, s.default_locale, s.display_name, s.notification_address, s.uses_deployment_notification_address, s.uses_deployment_shop_phone, s.uses_deployment_origin from organization_settings s where s.organization_id = ${scope.organizationId}::bigint limit 1`,
      ],
      [
        "locales as text",
        (scope) =>
          scope.sql`select s.locales, s.default_locale, s.display_name, s.notification_address, s.uses_deployment_notification_address, s.uses_deployment_shop_phone, s.uses_deployment_origin from organization_settings s where s.organization_id = ${scope.organizationId}::bigint`,
      ],
    ];

    for (const [name, statement] of wrongStatements) {
      const executor = table.executorFor(FAKE_ORGANIZATION_A);
      const refusal = await rejectionOf(
        executor.queryOne((scope) => statement(scope as never) as never),
      );

      expect(refusal, name).toBeInstanceOf(Error);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// What a reply that is not an answer is typed as
// ---------------------------------------------------------------------------------------------------------------------

describe("no row is answered only for a database that answered", () => {
  it("answers no-row for the reply of a working database that holds no row: the context row, then nothing", async () => {
    const refusal = await failureOf(
      storeAnswering([[contextRowOf(FAKE_ORGANIZATION_A)], []]).read(),
    );

    expect(refusal.failure).toBe("no-row");
    expect(refusal.cause).toBeUndefined();
  });

  it.each([
    ["no reply at all", undefined],
    ["a null reply", null],
    ["an empty list", []],
    ["only the context's result", [[contextRowOf(FAKE_ORGANIZATION_A)]]],
    [
      "a result that is undefined",
      [[contextRowOf(FAKE_ORGANIZATION_A)], undefined],
    ],
    ["a result that is null", [[contextRowOf(FAKE_ORGANIZATION_A)], null]],
    [
      "a result that is one row's text",
      [[contextRowOf(FAKE_ORGANIZATION_A)], "[]"],
    ],
    [
      "a result that is an object with rows",
      [[contextRowOf(FAKE_ORGANIZATION_A)], { rows: [] }],
    ],
    ["a third result", [[contextRowOf(FAKE_ORGANIZATION_A)], [], []]],
    ["an error object where the reply should be", new Error("x")],
    [
      "a result that is a list of one empty list",
      [[contextRowOf(FAKE_ORGANIZATION_A)], [[]]],
    ],
  ])("answers unreadable, never no-row, for %s", async (_name, reply) => {
    expect((await failureOf(storeAnswering(reply).read())).failure).toBe(
      "unreadable",
    );
  });

  // The shared executor drops the context's result unread (backlog 416). Closing that turns these red: make them plain.
  it.fails.each([
    ["the context statement returned nothing", [[], []]],
    ["the context statement's result is missing", [undefined, []]],
    ["the context statement's result is null", [null, []]],
  ])(
    "does not answer no-row when %s: a transaction whose first statement did not run is not a database that was asked",
    async (_name, reply) => {
      expect((await failureOf(storeAnswering(reply).read())).failure).toBe(
        "unreadable",
      );
    },
  );
});

describe("a failure is typed as unreadable, whatever it is, however often it is repeated", () => {
  function dbError(code: string, message = "a driver message"): NeonDbError {
    return Object.assign(new NeonDbError(message), { code });
  }
  const retryable = new NeonDbError(
    'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}',
  );
  const FAILURES: readonly [string, () => unknown, number][] = [
    ["a missing grant, 42501", () => dbError("42501"), 1],
    ["a missing table, 42P01", () => dbError("42P01"), 1],
    ["an admin shutdown, 57P01", () => dbError("57P01"), 1],
    ["a serialization failure, 40001", () => dbError("40001"), 1],
    ["too many connections, 53300", () => dbError("53300"), 1],
    ["a lost connection, 08006", () => dbError("08006"), 1],
    ["an invalid text, 22021", () => dbError("22021"), 1],
    ["a fetch that failed", () => new TypeError("fetch failed"), 1],
    ["an aborted request", () => new DOMException("aborted", "AbortError"), 1],
    ["a reply cut mid-body", () => new TypeError("terminated"), 1],
    [
      "a non-JSON gateway body",
      () => new SyntaxError("Unexpected token < in JSON"),
      1,
    ],
    ["a retryable refusal that never clears", () => retryable, 3],
    [
      "an empty reply that never clears (a cold start)",
      () => new SyntaxError("Unexpected end of JSON input"),
      3,
    ],
    ["a string", () => "boom", 1],
    ["null", () => null, 1],
    ["undefined", () => undefined, 1],
    ["a number", () => 42, 1],
    ["a symbol", () => Symbol("x"), 1],
    ["a plain object with a code", () => ({ code: "42501" }), 1],
  ];

  it.each(FAILURES)(
    "%s: unreadable, a reduced cause, no row, and %i send(s)",
    async (_name, make, expectedSends) => {
      vi.useFakeTimers();
      let sends = 0;
      const store = storeOver(FAKE_ORGANIZATION_A, () => {
        sends += 1;
        return Promise.reject(make() as Error);
      });

      const pending = rejectionOf(store.read());
      await vi.advanceTimersByTimeAsync(TWO_PLUS_SECONDS);
      const refusal = (await pending) as OrganizationSettingsStoreError;

      expect(refusal).toBeInstanceOf(OrganizationSettingsStoreError);
      expect(refusal.failure).toBe("unreadable");
      expect(sends).toBe(expectedSends);
      expect(
        Object.keys((refusal.cause ?? {}) as object).filter(
          (key) => !["name", "code"].includes(key),
        ),
      ).toEqual([]);
      expect(markersFoundOn(refusal)).toEqual([]);
    },
  );

  it("is answered after a cold start clears: the empty reply, the retryable refusal, then the row", async () => {
    vi.useFakeTimers();
    const replies: (() => Promise<unknown>)[] = [
      () => Promise.reject(new SyntaxError("Unexpected end of JSON input")),
      () => Promise.reject(retryable),
      () =>
        Promise.resolve([
          [contextRowOf(FAKE_ORGANIZATION_A)],
          [rowOf(LEMNARIA_STYLE_SETTINGS)],
        ]),
    ];
    const store = storeOver(FAKE_ORGANIZATION_A, () =>
      (replies.shift() as () => Promise<unknown>)(),
    );

    const pending = store.read();
    await vi.advanceTimersByTimeAsync(TWO_PLUS_SECONDS);

    expect(await pending).toEqual(LEMNARIA_STYLE_SETTINGS);
  });

  it("types a failure whose own properties throw, a revoked proxy and a cyclic cause, as unreadable with a clean cause", async () => {
    const throwing = new Proxy(
      {},
      {
        get() {
          throw new Error(`getter ${FAKE_PASSWORD}`);
        },
        getPrototypeOf() {
          throw new Error(`prototype ${FAKE_PASSWORD}`);
        },
      },
    );
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const cyclic: { cause?: unknown; message: string; code: string } = {
      message: FAKE_PASSWORD,
      code: "42501",
    };
    cyclic.cause = cyclic;
    const hostileName = Object.assign(new Error(FAKE_PASSWORD), {
      name: FAKE_PASSWORD,
    });

    for (const failure of [throwing, revoked.proxy, cyclic, hostileName]) {
      const refusal = await failureOf(
        storeOver(FAKE_ORGANIZATION_A, () =>
          Promise.reject(failure as Error),
        ).read(),
      );

      expect(refusal.failure).toBe("unreadable");
      expect(markersFoundOn(refusal)).toEqual([]);
    }
  });

  it("types a statement builder that throws, and a driver that throws before returning a promise, as unreadable", async () => {
    const synchronous = storeOver(FAKE_ORGANIZATION_A, () => {
      throw new RangeError(`sync ${FAKE_PASSWORD}`);
    });

    const refusal = await failureOf(synchronous.read());

    expect(refusal.failure).toBe("unreadable");
    expect(refusal.cause).toEqual({ name: "RangeError" });
    expect(markersFoundOn(refusal)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// No row, name, address or driver text in any error
// ---------------------------------------------------------------------------------------------------------------------

describe("an error holds no value of the row it is about", () => {
  const SECRET = FAKE_PASSWORD;
  const BROKEN_BY_FIELD: readonly [string, Record<string, unknown>][] = [
    ["locales", { locales: [SECRET] }],
    [
      "locales (named twice)",
      {
        locales: [
          SECRET.slice(0, 2).toLowerCase(),
          SECRET.slice(0, 2).toLowerCase(),
        ],
      },
    ],
    ["default locale", { default_locale: SECRET }],
    ["display name", { display_name: SECRET.repeat(10) }],
    ["notification address", { notification_address: SECRET.repeat(20) }],
    ["a flag", { uses_deployment_origin: SECRET }],
  ];

  it.each(BROKEN_BY_FIELD)(
    "the store's unreadable for a row broken in its %s carries nothing of it",
    async (_name, overrides) => {
      const row = {
        ...rowOf(LEMNARIA_STYLE_SETTINGS),
        display_name: SECRET,
        notification_address: `${SECRET}@x`,
        ...overrides,
      };

      const refusal = await failureOf(
        storeAnswering([[contextRowOf(FAKE_ORGANIZATION_A)], [row]]).read(),
      );

      expect(refusal.failure).toBe("unreadable");
      expect(refusal.cause).toBeUndefined();
      expect(markersFoundOn(refusal)).toEqual([]);
    },
  );

  it.each(BROKEN_BY_FIELD)(
    "the fake's refusal of a seed broken in its %s names the field and holds nothing of it",
    (_name, overrides) => {
      const seed = {
        ...LEMNARIA_STYLE_SETTINGS,
        displayName: SECRET,
        notificationAddress: `${SECRET}@x`,
        ...(Object.fromEntries(
          Object.entries(overrides).map(([key, value]) => [
            camelOf(key),
            value,
          ]),
        ) as object),
      } as OrganizationSettings;

      let refusal: unknown;
      try {
        new FakeOrganizationSettingsTables().seed(FAKE_ORGANIZATION_A, seed);
      } catch (error) {
        refusal = error;
      }

      expect(refusal).toBeInstanceOf(Error);
      expect(markersFoundOn(refusal)).toEqual([]);
    },
  );

  function camelOf(column: string): string {
    return column.replace(/_([a-z])/g, (_match, letter: string) =>
      letter.toUpperCase(),
    );
  }

  it("holds nothing of a second row's contents either", async () => {
    const other = { ...rowOf(OTHER_SETTINGS), display_name: SECRET };

    const refusal = await failureOf(
      storeAnswering([
        [contextRowOf(FAKE_ORGANIZATION_A)],
        [rowOf(LEMNARIA_STYLE_SETTINGS), other],
      ]).read(),
    );

    expect(refusal.failure).toBe("unreadable");
    expect(markersFoundOn(refusal)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Aliasing
// ---------------------------------------------------------------------------------------------------------------------

describe("no answer is aliased to a reply, a seed or another answer", () => {
  it("copies the driver's locales list: a change to the answer never reaches the reply, a change to the reply never reaches the answer", async () => {
    const reply = [
      [contextRowOf(FAKE_ORGANIZATION_A)],
      [rowOf(LEMNARIA_STYLE_SETTINGS)],
    ];
    const store = storeAnswering(reply);

    const first = await store.read();
    (first.locales as string[]).push("xx");
    const second = await store.read();
    replyLocales(reply).push("de");

    expect(second.locales).toEqual(["ro", "ru"]);
    expect(first.locales).toEqual(["ro", "ru", "xx"]);
    expect(replyLocales(reply)).toEqual(["ro", "ru", "de"]);
  });

  it("gives every read a new object and a new list, from the Neon store and from the fake", async () => {
    const tables = new FakeOrganizationSettingsTables();
    tables.seed(FAKE_ORGANIZATION_A, LEMNARIA_STYLE_SETTINGS);
    const readers = [
      storeAnswering([
        [contextRowOf(FAKE_ORGANIZATION_A)],
        [rowOf(LEMNARIA_STYLE_SETTINGS)],
      ]),
      new FakeOrganizationSettingsStore(FAKE_ORGANIZATION_A, tables),
    ];

    for (const reader of readers) {
      const [one, two] = [await reader.read(), await reader.read()];

      expect(one).not.toBe(two);
      expect(one.locales).not.toBe(two.locales);
      expect(one).toEqual(two);
    }
  });

  it("holds a seed by value: a frozen seed, a seed changed afterwards and the object seed returns are three different things", () => {
    const tables = new FakeOrganizationSettingsTables();
    const seed = Object.freeze({
      ...LEMNARIA_STYLE_SETTINGS,
      locales: Object.freeze(["ro", "ru"]),
    });
    tables.seed(FAKE_ORGANIZATION_A, seed);

    const held = tables.rowOf(FAKE_ORGANIZATION_A);
    (held?.locales as string[]).push("xx");

    expect(tables.rowOf(FAKE_ORGANIZATION_A)?.locales).toEqual(["ro", "ru"]);
    expect(tables.rowOf(FAKE_ORGANIZATION_A)).not.toBe(
      tables.rowOf(FAKE_ORGANIZATION_A),
    );
    expect(seed.locales).toEqual(["ro", "ru"]);
  });

  it("keeps two organizations of one fake database apart: a change to one's answer is not seen by the other", async () => {
    const tables = new FakeOrganizationSettingsTables();
    tables.seed(FAKE_ORGANIZATION_A, LEMNARIA_STYLE_SETTINGS);
    tables.seed(FAKE_ORGANIZATION_B, {
      ...LEMNARIA_STYLE_SETTINGS,
      displayName: "Twin",
    });

    const fromA = await new FakeOrganizationSettingsStore(
      FAKE_ORGANIZATION_A,
      tables,
    ).read();
    (fromA as { displayName: string }).displayName = "changed";

    expect(
      (
        await new FakeOrganizationSettingsStore(
          FAKE_ORGANIZATION_B,
          tables,
        ).read()
      ).displayName,
    ).toBe("Twin");
    expect(tables.rowOf(FAKE_ORGANIZATION_A)?.displayName).toBe("Lemnaria");
  });
});

function organizationAt(
  organizations: readonly OrganizationId[],
  index: number,
): OrganizationId {
  const organization = organizations[index];
  if (organization === undefined) throw new Error("no such organization");
  return organization;
}

function storeOf(
  stores: ReadonlyMap<OrganizationId, NeonOrganizationSettingsStore>,
  organization: OrganizationId,
): NeonOrganizationSettingsStore {
  const store = stores.get(organization);
  if (store === undefined) throw new Error("no such store");
  return store;
}

/** The `locales` array inside a two-result reply, the very array the store was handed. */
function replyLocales(reply: readonly unknown[]): string[] {
  const [row] = reply[1] as Record<string, unknown>[];
  return row?.["locales"] as string[];
}
