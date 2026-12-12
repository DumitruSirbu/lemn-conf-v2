import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CHANGED_MEANWHILE,
  DashboardStoreError,
  NO_ACTIVE_VERSION,
} from "../src/m10-ports.js";
import type {
  DashboardStoreFailure,
  PublishPriceBookRequest,
} from "../src/m10-ports.js";
import {
  countDesignsChoosingTierStatement,
  countDesignsPlacingBodiesStatement,
  readDesignPageStatement,
} from "../src/kitchen-usage-statements.js";
import { NeonPriceBookStore } from "../src/neon-price-book-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import {
  ORGANIZATION_SEQUENCE_NUMBER_IS_UNIQUE,
  SEQUENCE_NUMBER_IS_UNIQUE,
  listVersionsStatement,
  publishStatement,
  readActiveVersionStatement,
  readDraftStatement,
  readVersionStatement,
  seedPriceBookStatement,
  writeDraftStatement,
} from "../src/price-book-statements.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { prepareStaffAuditRecord } from "../src/staff-audit-store.js";
import { statementsSentThroughTheExecutor } from "./support/executor-sent-statements.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import {
  organizationValuesNeededBy,
  referencesWithoutAnOrganizationPredicate,
} from "./support/organization-predicate-census.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("nanoid", () => ({ nanoid: () => "000000000000000000001" }));

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * What moving the price book under an organization's executor changes (M18 W6a plan sections 5.1 and 5.3, criteria
 * W6a-1 to W6a-5), read as the driver receives it, with no database: the organization every table reference of every
 * builder names, and the answer the store gives each failure an executor raises. What a statement does with a row is the
 * live file's to show (`neon-price-book-store.live.test.ts`).
 */
const ORGANIZATION = parseOrganizationId(5);
const BUILT_UNDER_ANOTHER = parseOrganizationId(9);
const SECRET = "DRIVER-TEXT-SECRET-4f1c";
const LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const SESSION = {
  sessionTokenHash: "a".repeat(64),
  idleLifetimeSeconds: LIFETIMES,
};
const EMPTY_REPLY = new SyntaxError("Unexpected end of JSON input");
const DRAFT_CHANGED = {
  action: "price-draft-changed",
  detail: { changeKind: "depth-rule" },
} as const;

function newStore(): NeonPriceBookStore {
  return new NeonPriceBookStore(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

function aDriverError(code: string, extra: Record<string, unknown> = {}) {
  return Object.assign(new NeonDbError(`driver text ${SECRET}`), {
    code,
    ...extra,
  });
}

function aPublishRequest(): PublishPriceBookRequest {
  return {
    expectedDraftRevision: "3",
    expectedActiveSequence: 4,
    expectedAvailabilityRevision: "7",
    label: "November",
    note: "",
    book: { version: "2026-10", material: { tiers: [{ tierId: "pal" }] } },
    changeSummary: [{ address: { kind: "depth-rule" }, value: 40 }],
    createdItems: [
      { kind: "hardware", tierId: "premium-plus" },
      { kind: "accessory", accessoryId: "plinth-light" },
    ],
    deletedItems: [],
    audit: {
      session: SESSION,
      entry: { action: "price-published", detail: { provisional: true } },
    },
  } as PublishPriceBookRequest;
}

function aDraftWrite() {
  return {
    expectedDraftRevision: "3",
    changes: [],
    audit: { session: SESSION, entry: DRAFT_CHANGED },
  };
}

/** Every store method with the call that makes it, to ask each the same question. */
const EVERY_CALL: readonly (readonly [
  string,
  (store: NeonPriceBookStore) => Promise<unknown>,
])[] = [
  ["readActive", (store) => store.readActive()],
  ["readVersion", (store) => store.readVersion("v".repeat(21))],
  ["listVersions", (store) => store.listVersions({ page: 1 })],
  ["readDraft", (store) => store.readDraft()],
  ["writeDraft", (store) => store.writeDraft(aDraftWrite() as never)],
  ["publish", (store) => store.publish(aPublishRequest())],
];

async function failureOf(
  call: () => Promise<unknown>,
  failure: DashboardStoreFailure,
): Promise<DashboardStoreError> {
  const rejection = await rejectionOf(call());
  expect(rejection).toBeInstanceOf(DashboardStoreError);
  expect((rejection as DashboardStoreError).failure).toBe(failure);
  return rejection as DashboardStoreError;
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

function auditRecord() {
  return prepareStaffAuditRecord({
    sessionTokenHash: SESSION.sessionTokenHash,
    idleLifetimeSeconds: LIFETIMES,
    entry: DRAFT_CHANGED as never,
    designId: null,
    subjectAccountId: null,
  });
}

/** Each builder of the price book's statements and the usage counts, built under one organization by an executor. */
async function everyBuilderUnder(
  organization: ReturnType<typeof parseOrganizationId>,
): Promise<readonly (readonly [string, RecordedStatement])[]> {
  const statements = await statementsBuiltUnder(organization, (scope) => [
    readActiveVersionStatement(scope),
    readVersionStatement(scope, "v".repeat(21)),
    listVersionsStatement(scope, { offset: 0, limit: 20 }),
    readDraftStatement(scope),
    writeDraftStatement(scope, {
      expectedRevision: "3",
      changesJson: "[]",
      detailJson: "{}",
      audit: auditRecord(),
    }),
    publishStatement(scope, {
      expectedDraftRevision: "3",
      expectedActiveSequence: "4",
      expectedAvailabilityRevision: "7",
      versionId: "v".repeat(21),
      label: "L",
      note: "",
      bookJson: "{}",
      changeSummaryJson: "[]",
      changeCount: 0,
      createdItemKinds: ["hardware"],
      createdItemIds: ["premium-plus"],
      deletedItemsJson: "[]",
      detailJson: "{}",
      audit: auditRecord(),
    }),
    seedPriceBookStatement(scope, {
      versionId: "v".repeat(21),
      label: "L",
      note: "",
      bookJson: "{}",
      ownerAccountId: "o".repeat(21),
    }),
    countDesignsChoosingTierStatement(scope, {
      settingKey: "materialTierId",
      tierId: "pal",
      isFallback: false,
    }),
    countDesignsPlacingBodiesStatement(scope, ["base"]),
    readDesignPageStatement(scope, { afterId: "", pageSize: 10 }),
  ]);
  const names = [
    "readActiveVersion",
    "readVersion",
    "listVersions",
    "readDraft",
    "writeDraft",
    "publish",
    "seed",
    "countDesignsChoosingTier",
    "countDesignsPlacingBodies",
    "readDesignPage",
  ];
  return statements.map((statement, index) => [names[index] ?? "", statement]);
}

describe("the organization every statement names (W6a-1, W6a-2, W6a-3)", () => {
  it("filters every tenant table the statement reads or writes, and lists the organization first in every insert", async () => {
    const built = await everyBuilderUnder(BUILT_UNDER_ANOTHER);

    expect(built).toHaveLength(10);
    for (const [name, statement] of built) {
      expect(
        referencesWithoutAnOrganizationPredicate(statement.text),
        name,
      ).toEqual([]);
    }
  });

  it("binds the scope's organization once for each reference, and no other number takes its place", async () => {
    const built = await everyBuilderUnder(BUILT_UNDER_ANOTHER);

    for (const [name, statement] of built) {
      const bound = statement.values.filter(
        (value) => value === BUILT_UNDER_ANOTHER,
      );
      expect(bound, name).toHaveLength(
        organizationValuesNeededBy(statement.text),
      );
      expect(statement.values, name).not.toContain(ORGANIZATION);
    }
  });

  it("names the organization in each aggregate over versions or accounts, so no count or maximum spans organizations", async () => {
    const built = new Map(await everyBuilderUnder(BUILT_UNDER_ANOTHER));
    const text = (name: string) =>
      (built.get(name)?.text ?? "").replace(/\s+/g, " ").toLowerCase();

    expect(text("readVersion")).toContain(
      "select max(sequence_number) from price_book_versions where organization_id = ?::bigint",
    );
    expect(text("listVersions")).toContain(
      "select count(*)::int as total from price_book_versions where organization_id = ?::bigint",
    );
    expect(text("publish")).toContain(
      "select coalesce(max(sequence_number), 0) from price_book_versions where organization_id = ?::bigint",
    );
    expect(text("seed")).toContain(
      "not exists (select 1 from price_book_versions where organization_id = ?::bigint)",
    );
    expect(text("seed")).toContain(
      "select 1 from accounts where organization_id = ?::bigint and id = ?::text",
    );
  });

  it("is able to see the omission it guards against", () => {
    const omitted =
      "select v.id from price_book_versions v where v.id = ?::text";
    const bare = "update price_book_draft set revision = 1 where revision = ?";
    const unlisted =
      "insert into price_book_versions (id, sequence_number) select ?, 1";
    const second =
      "select 1 from price_book_versions a where a.organization_id = ?::bigint and exists (select 1 from price_book_versions b where b.id = ?)";

    expect(referencesWithoutAnOrganizationPredicate(omitted)).toEqual([
      "price_book_versions v",
    ]);
    expect(referencesWithoutAnOrganizationPredicate(bare)).toEqual([
      "price_book_draft",
    ]);
    expect(referencesWithoutAnOrganizationPredicate(unlisted)).toEqual([
      "insert into price_book_versions",
    ]);
    expect(referencesWithoutAnOrganizationPredicate(second)).toEqual([
      "price_book_versions b",
    ]);
  });

  it("takes the organization from the scope alone: a second organization handed to a builder does not compile", async () => {
    await statementsBuiltUnder(ORGANIZATION, (scope) => [
      // @ts-expect-error a builder reads its organization from its scope, and takes no other
      readDraftStatement(scope, BUILT_UNDER_ANOTHER),
      // @ts-expect-error a builder reads its organization from its scope, and takes no other
      countDesignsPlacingBodiesStatement(scope, ["base"], BUILT_UNDER_ANOTHER),
    ]);
  });
});

describe("the executor's failures, answered by the store (W6a-4)", () => {
  it("answers the statement's own raise, and a sequence number two publishes both took under either key's name, as changed-meanwhile", async () => {
    const raised = aDriverError("2201F");
    const globalKey = aDriverError("23505", {
      constraint: SEQUENCE_NUMBER_IS_UNIQUE,
    });
    const organizationKey = aDriverError("23505", {
      constraint: ORGANIZATION_SEQUENCE_NUMBER_IS_UNIQUE,
    });

    for (const failure of [raised, globalKey, organizationKey]) {
      resetQueryDriver();
      failQueryWith(failure);

      expect(await newStore().publish(aPublishRequest())).toBe(
        CHANGED_MEANWHILE,
      );
    }
  });

  it.each([
    [
      "another unique violation",
      "23505",
      "catalogue_availability_changes_pkey",
    ],
    ["a unique violation that names no constraint", "23505", undefined],
    [
      "a check violation on the sequence key's name",
      "23514",
      SEQUENCE_NUMBER_IS_UNIQUE,
    ],
    ["a lost connection", "08006", undefined],
  ])("does not read %s as a refusal", async (_name, code, constraint) => {
    failQueryWith(aDriverError(code, { constraint }));

    const failure = await failureOf(
      () => newStore().publish(aPublishRequest()),
      "database",
    );

    expect(failure.cause).toMatchObject({ code });
    expect(JSON.stringify([failure.message, failure.cause])).not.toContain(
      SECRET,
    );
  });

  it.each(["42501", "42P01"])(
    "reads SQLSTATE %s as unavailable on every method of the store",
    async (code) => {
      for (const [name, call] of EVERY_CALL) {
        resetQueryDriver();
        failQueryWith(aDriverError(code));

        const failure = await failureOf(() => call(newStore()), "unavailable");

        expect(failure.cause, name).toMatchObject({ code });
        expect(JSON.stringify([failure.message, failure.cause])).not.toContain(
          SECRET,
        );
      }
    },
  );

  it("reads a reply that is not rows as an unexpected answer on every method", async () => {
    for (const [name, call] of EVERY_CALL) {
      resetQueryDriver();
      answerQueryWith("rows");

      await failureOf(() => call(newStore()), "unexpected-answer");
      expect(name).toBeTruthy();
    }
  });

  it("answers a read of an organization that holds no version as no active version", async () => {
    answerQueryWith([]);

    expect(await newStore().readActive()).toBe(NO_ACTIVE_VERSION);
  });
});

describe("how often each call is sent (W6a-5)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    [
      "writeDraft",
      (store: NeonPriceBookStore) => store.writeDraft(aDraftWrite() as never),
    ],
    [
      "publish",
      (store: NeonPriceBookStore) => store.publish(aPublishRequest()),
    ],
  ])(
    "sends %s exactly once after an empty reply, which a read would be repeated after",
    async (_name, call) => {
      failQueryWith(EMPTY_REPLY);

      await failureOf(() => call(newStore()), "database");

      expect(queryDriver.transactions).toHaveLength(1);
    },
  );

  it("repeats a read after an empty reply, as the default policy does", async () => {
    vi.useFakeTimers();
    failQueryWith(EMPTY_REPLY);
    answerQueryWith([]);

    const pending = newStore().readActive();
    await vi.advanceTimersByTimeAsync(500);

    expect(await pending).toBe(NO_ACTIVE_VERSION);
    expect(queryDriver.transactions).toHaveLength(2);
  });

  it("names no isolation level and no signal on any call", async () => {
    for (const [, call] of EVERY_CALL) {
      resetQueryDriver();
      answerQueryWith([]);
      await call(newStore()).catch(() => undefined);

      expect(statementsSentThroughTheExecutor().length).toBeGreaterThan(0);
      expect(queryDriver.transactions.map(({ options }) => options)).toEqual([
        undefined,
      ]);
    }
  });
});
