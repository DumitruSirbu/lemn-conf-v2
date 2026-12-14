import { readFileSync } from "node:fs";

import { NeonDbError } from "@neondatabase/serverless";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { NeonTranslationStore } from "../src/neon-translation-store.js";
import { createNeonPriceDashboardRowSource } from "../src/price-dashboard-row-source.js";
import { writeDraftStatement as priceWriteDraftStatement } from "../src/price-book-statements.js";
import {
  CHANGED_MEANWHILE,
  MAX_TRANSLATION_DOCUMENT_BYTES,
  TranslationStoreError,
} from "../src/translation-store.js";
import type { TranslationStoreFailure } from "../src/translation-store.js";
import * as statements from "../src/translation-statements.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  failQueryWith,
  mockedScopedDriver,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import type { SentQuery } from "./support/mocked-neon-query-driver.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { ScopedExecutor, openScopedExecutor } from "../src/scoped-executor.js";
import { statementsSentThroughTheExecutor } from "./support/executor-sent-statements.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import { orderByNamesOfAnOutputColumn } from "./support/order-by-output-aliases.js";
import {
  asNeonExecutor,
  statementsBuiltUnder,
} from "./support/recording-scoped-executor.js";
import { translationAuditOf } from "./support/translation-store-contract.js";

const mintedIds = vi.hoisted(() => ({ count: 0 }));

/** A publish mints its version's id; the audit row's id is the prepared record's own. */
vi.mock("nanoid", () => ({
  nanoid: () => String(++mintedIds.count).padStart(21, "0"),
}));

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * The text of the statements `NeonTranslationStore` and the export's translation reads send, read as the driver receives
 * them, with no database, and what the store does with each reply. What a statement does with a row is the live file's to
 * show (`neon-translation-store.live.test.ts`): this file pins the clauses the security rulings made conditions (S1, S9,
 * A2-5, A2-6), one statement for a write and its audit row, the actor taken from the session in the statement, the sequence
 * and change count of the audit row read from the version row that was inserted, no retry of a write, and only a SQLSTATE
 * and a constraint name leaving the store.
 */
const STAFF = {
  accountId: "A".repeat(21),
  session: {
    sessionTokenHash: "a".repeat(64),
    idleLifetimeSeconds: {
      client: 2_592_000,
      operator: 43_200,
      administrator: 43_200,
    },
  },
};
const SECRET = "DRIVER-TEXT-SECRET-77d1";
/** A test organization: the store is bound to it, and every statement it sends names it. */
const ORGANIZATION = parseOrganizationId(5);
const MINTED_VERSION_ID = "000000000000000000001";
const AUDIT_ID = "audit-row-id-0000000001";
const DRAFT_AUDIT = translationAuditOf(
  STAFF,
  "translation-draft-changed",
  { locale: "ro", kind: "set", key: "a.b" },
  AUDIT_ID,
);
const PUBLISH_AUDIT = translationAuditOf(
  STAFF,
  "translation-published",
  { sequenceNumber: 2, changeCount: 1 },
  AUDIT_ID,
);
const RESTORE_AUDIT = translationAuditOf(
  STAFF,
  "translation-restored-to-draft",
  { fromSequenceNumber: 1 },
  AUDIT_ID,
);

const PUBLISHED_ROW = {
  draft_rows: 1,
  version_id: MINTED_VERSION_ID,
  sequence_number: "2",
  is_session_live: true,
  publish_complete: 1,
};
const NOT_PUBLISHED_ROW = {
  draft_rows: 0,
  version_id: null,
  sequence_number: null,
  is_session_live: true,
  publish_complete: 1,
};

function normalised(statement: SentQuery): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** The store over the recording driver, handed to the executor directly, so no connection is opened. */
function newStore(): NeonTranslationStore {
  return new NeonTranslationStore(
    asNeonExecutor(new ScopedExecutor(ORGANIZATION, mockedScopedDriver)),
  );
}

/** The one statement a call sent, after the context statement every executor transaction starts with. */
function loneStatement(): SentQuery {
  const [statement, ...others] = statementsSentThroughTheExecutor();
  if (statement === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one statement");
  }
  expect(queryDriver.transactions).toHaveLength(1);
  expect(queryDriver.statements).toHaveLength(0);
  return statement;
}

function selectedColumnsOf(statement: SentQuery): string[] {
  const text = normalised(statement);
  const listed = text.slice("select ".length, text.indexOf(" from "));
  return listed.split(",").map((item) => {
    const name = item.trim().split(/ as /).at(-1) ?? "";
    return name.replace(/^[a-z]\./, "");
  });
}

/**
 * The part of a statement from its session join to the end of the actor's test (`price-book-statements.ts`' own): the
 * liveness test, the organization of the session and of the account, and the administrator role.
 */
function livenessPredicateOf(text: string): string {
  const normal = text.replace(/\s+/g, " ").trim().toLowerCase();
  const start = normal.indexOf("from account_sessions s");
  const terminator = "and a.role = 'administrator'";
  const terminatorStart = normal.indexOf(terminator, start);
  if (start === -1 || terminatorStart === -1) {
    throw new Error("the statement holds no actor test to read");
  }
  return normal.slice(start, terminatorStart + terminator.length);
}

function aDriverError(code: string, extra: Record<string, unknown> = {}) {
  return Object.assign(new NeonDbError(`driver text ${SECRET}`), {
    code,
    ...extra,
  });
}

async function failureOf(
  attempt: () => Promise<unknown>,
): Promise<TranslationStoreError> {
  const error = await attempt().then(
    () => undefined,
    (rejection: unknown) => rejection,
  );
  expect(error).toBeInstanceOf(TranslationStoreError);
  return error as TranslationStoreError;
}

const publishRequest = (overrides = {}) => ({
  expectedDraftRevision: "3",
  expectedSequenceNumber: 1,
  texts: { ro: {} },
  reviews: {},
  changeCount: 1,
  audit: PUBLISH_AUDIT,
  ...overrides,
});

beforeEach(() => {
  resetQueryDriver();
  mintedIds.count = 0;
});
afterEach(resetQueryDriver);

describe("the reads send the columns they are for (A2-5)", () => {
  it("selects id and sequence_number alone for the newest version, ordered by the column and never the text of it", async () => {
    answerQueryWith([{ id: "x".repeat(21), sequence_number: "2" }]);

    await newStore().readNewestVersionId();

    const sent = loneStatement();
    expect(selectedColumnsOf(sent)).toEqual(["id", "sequence_number"]);
    expect(orderByNamesOfAnOutputColumn(normalised(sent))).toEqual([]);
    expect(normalised(sent)).toMatch(
      / order by v\.sequence_number desc limit 1$/,
    );
  });

  it("selects texts alone for the texts and reviews alone for the reviews, by the version's id", async () => {
    answerQueryWith([{ texts: {} }]);
    await newStore().readTexts("x".repeat(21));
    const texts = loneStatement();
    resetQueryDriver();
    answerQueryWith([{ reviews: {} }]);
    await newStore().readReviews("x".repeat(21));
    const reviews = loneStatement();

    expect(selectedColumnsOf(texts)).toEqual(["texts"]);
    expect(normalised(texts)).not.toContain("reviews");
    expect(selectedColumnsOf(reviews)).toEqual(["reviews"]);
    expect(normalised(reviews)).not.toContain("texts");
    expect(texts.values).toEqual(["x".repeat(21), ORGANIZATION]);
  });

  it("sends nothing for an id no table holds", async () => {
    await newStore().readTexts("not an id");

    expect(queryDriver.statements).toHaveLength(0);
  });

  it("pages the versions newest first by the column, and loads no document for the list", async () => {
    answerQueryWith([{ total: 0, id: null }]);

    await newStore().listVersions({ page: 1 });

    const text = normalised(loneStatement());
    expect(text).not.toMatch(/\bv\.texts\b|\bv\.reviews\b/);
    expect(orderByNamesOfAnOutputColumn(text)).toEqual([]);
    expect(text).toContain("order by v.sequence_number desc");
  });
});

describe("a document over 2 MiB is refused before any statement (A2-6)", () => {
  const oversized = { key: "x".repeat(MAX_TRANSLATION_DOCUMENT_BYTES) };

  it.each([
    [
      "a draft write",
      () =>
        newStore().writeDraft({
          expectedDraftRevision: "3",
          changes: oversized,
          audit: DRAFT_AUDIT,
        }),
    ],
    [
      "a publish",
      () => newStore().publish(publishRequest({ texts: oversized })),
    ],
    [
      "a restore",
      () =>
        newStore().restoreToDraft({
          expectedDraftRevision: "3",
          expectedNewestSequenceNumber: 1,
          changes: oversized,
          audit: RESTORE_AUDIT,
        }),
    ],
  ])("refuses %s as too-large and sends nothing", async (_name, send) => {
    const failure = await failureOf(send);

    expect(failure.failure).toBe<TranslationStoreFailure>("too-large");
    expect(queryDriver.statements).toHaveLength(0);
  });
});

describe("the writes: one statement each, whose actor is the session's own (S9)", () => {
  let PRICE_ACTOR = "";

  beforeAll(async () => {
    const [statement] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      priceWriteDraftStatement(scope, {
        expectedRevision: "0",
        changesJson: "[]",
        detailJson: "{}",
        audit: DRAFT_AUDIT,
      }),
    ]);
    PRICE_ACTOR = livenessPredicateOf(statement?.text ?? "");
  });

  it("sends the draft write as one lone statement that repeats the price book's actor test verbatim", async () => {
    answerQueryWith([
      { revision: "4", is_session_live: true, audited_rows: 1 },
    ]);

    await newStore().writeDraft({
      expectedDraftRevision: "3",
      changes: { texts: {} },
      audit: DRAFT_AUDIT,
    });

    const sent = loneStatement();
    expect(PRICE_ACTOR).toContain("a.role = 'administrator'".toLowerCase());
    expect(PRICE_ACTOR).toContain(
      "and s.organization_id = ?::bigint and a.organization_id = ?::bigint and a.role",
    );
    expect(livenessPredicateOf(sent.text)).toBe(PRICE_ACTOR);
    expect(normalised(sent)).toContain(
      "where revision = ?::bigint and organization_id = ?::bigint",
    );
    expect(normalised(sent)).toContain("and exists (select 1 from actor)");
    expect(normalised(sent)).toContain(
      "from actor a where exists (select 1 from moved)",
    );
  });

  it("would find the actors different if the translation's lost the organization of the session or of the account", async () => {
    answerQueryWith([
      { revision: "4", is_session_live: true, audited_rows: 1 },
    ]);
    await newStore().writeDraft({
      expectedDraftRevision: "3",
      changes: {},
      audit: DRAFT_AUDIT,
    });
    const sent = loneStatement().text;

    for (const pair of [
      "and s.organization_id = ?::bigint",
      "and a.organization_id = ?::bigint",
    ]) {
      const withoutIt = sent.replace(pair, "");
      expect(withoutIt).not.toBe(sent);
      expect(livenessPredicateOf(withoutIt)).not.toBe(PRICE_ACTOR);
    }
  });

  it("sends the publish as one lone statement: the draft reset guarded by the shown revision and the newest number, the version and the audit row chained on it", async () => {
    answerQueryWith([PUBLISHED_ROW]);

    await newStore().publish(publishRequest());

    const sent = loneStatement();
    const text = normalised(sent);
    expect(livenessPredicateOf(sent.text)).toBe(PRICE_ACTOR);
    expect(text).toMatch(
      /reset_draft as \( update translation_draft set revision = revision \+ 1, changes = '\{\}'::jsonb, base_sequence_number = \?::bigint \+ 1, updated_at = now\(\), updated_by_account_id = \(select account_id from actor\) where revision = \?::bigint and organization_id = \?::bigint and exists \(select 1 from actor\) and \( select coalesce\(max\(v\.sequence_number\), 0\) from translation_versions v where v\.organization_id = \?::bigint \) = \?::bigint returning revision \)/,
    );
    expect(text).toContain("from reset_draft cross join actor a returning id");
    expect(text).toContain(
      "jsonb_build_object('sequencenumber', v.sequence_number, 'changecount', v.change_count) from inserted_version v cross join actor a",
    );
    expect(sent.values).toContain(MINTED_VERSION_ID);
  });

  it("sends the restore as one lone statement guarded by the shown revision and the shown newest number", async () => {
    answerQueryWith([
      { revision: "4", is_session_live: true, audited_rows: 1 },
    ]);

    await newStore().restoreToDraft({
      expectedDraftRevision: "3",
      expectedNewestSequenceNumber: 2,
      changes: {},
      audit: RESTORE_AUDIT,
    });

    const sent = loneStatement();
    const text = normalised(sent);
    expect(livenessPredicateOf(sent.text)).toBe(PRICE_ACTOR);
    expect(text).toContain(
      "where revision = ?::bigint and organization_id = ?::bigint and exists (select 1 from actor)",
    );
    expect(text).toContain(
      "and ( select coalesce(max(v.sequence_number), 0) from translation_versions v where v.organization_id = ?::bigint ) = ?::bigint",
    );
    expect(text).toContain("from actor a where exists (select 1 from moved)");
  });

  it("never sends a write twice, whatever fails", async () => {
    failQueryWith(aDriverError("08006"));

    await failureOf(() => newStore().publish(publishRequest()));

    expect(queryDriver.transactions).toHaveLength(1);
  });
});

describe("what a write's reply means", () => {
  it("is ok for a version the statement inserted, with the number it took", async () => {
    answerQueryWith([PUBLISHED_ROW]);

    expect(await newStore().publish(publishRequest())).toEqual({
      kind: "ok",
      versionId: MINTED_VERSION_ID,
      sequenceNumber: 2,
    });
  });

  it("is changed-meanwhile for a live session whose draft or newest version moved (S1)", async () => {
    answerQueryWith([NOT_PUBLISHED_ROW]);

    expect(await newStore().publish(publishRequest())).toBe(CHANGED_MEANWHILE);
  });

  it("is not-recorded, a failure, when no live administrator stood behind the write (S9)", async () => {
    answerQueryWith([{ ...NOT_PUBLISHED_ROW, is_session_live: false }]);

    expect(
      (await failureOf(() => newStore().publish(publishRequest()))).failure,
    ).toBe("not-recorded");
  });

  it("is unexpected-answer when the version's id is not the one the store minted", async () => {
    answerQueryWith([{ ...PUBLISHED_ROW, version_id: "z".repeat(21) }]);

    expect(
      (await failureOf(() => newStore().publish(publishRequest()))).failure,
    ).toBe("unexpected-answer");
  });

  it.each([
    [
      "a draft write",
      () =>
        newStore().writeDraft({
          expectedDraftRevision: "3",
          changes: {},
          audit: DRAFT_AUDIT,
        }),
    ],
    [
      "a restore",
      () =>
        newStore().restoreToDraft({
          expectedDraftRevision: "3",
          expectedNewestSequenceNumber: 1,
          changes: {},
          audit: RESTORE_AUDIT,
        }),
    ],
  ])(
    "makes %s changed-meanwhile when the statement moved no draft row",
    async (_name, send) => {
      answerQueryWith([
        { revision: null, is_session_live: true, audited_rows: 0 },
      ]);

      expect(await send()).toBe(CHANGED_MEANWHILE);
    },
  );

  it("reads a lost race and a taken sequence number as changed-meanwhile, and any other failure as a failure carrying only a SQLSTATE and a constraint name", async () => {
    failQueryWith(aDriverError("2201F"));
    const raced = await newStore().publish(publishRequest());
    failQueryWith(
      aDriverError("23505", {
        constraint: "translation_versions_organization_sequence_number_unique",
      }),
    );
    const taken = await newStore().publish(publishRequest());
    failQueryWith(
      aDriverError("23505", { constraint: "staff_audit_events_pkey" }),
    );
    const auditTaken = await failureOf(() =>
      newStore().publish(publishRequest()),
    );
    failQueryWith(
      aDriverError("23505", {
        constraint: "translation_versions_sequence_number_is_unique",
      }),
    );
    const droppedGlobalKey = await failureOf(() =>
      newStore().publish(publishRequest()),
    );
    failQueryWith(aDriverError("42501"));
    const noGrant = await failureOf(() => newStore().publish(publishRequest()));

    expect(raced).toBe(CHANGED_MEANWHILE);
    expect(taken).toBe(CHANGED_MEANWHILE);
    expect(auditTaken.failure).toBe("database");
    // W8a-13: `0050` dropped `0034`'s global key, so a name no database reports is not a taken sequence number.
    expect(droppedGlobalKey.failure).toBe("database");
    expect(noGrant.failure).toBe("unavailable");
    for (const failure of [auditTaken, droppedGlobalKey, noGrant]) {
      expect(failure.message).not.toContain(SECRET);
      expect(JSON.stringify(failure.cause)).not.toContain(SECRET);
    }
  });
});

/** The one statement a call sent through the source's executor, after the context statement every call starts with. */
function sentThroughTheExecutor(): SentQuery {
  const [statement, ...others] = statementsSentThroughTheExecutor();
  if (statement === undefined || others.length > 0) {
    throw new Error("the call did not send exactly one statement");
  }
  return statement;
}

describe("the translation reads of the nightly export", () => {
  const source = () =>
    createNeonPriceDashboardRowSource(
      openScopedExecutor(LEMNARIA_ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
    );

  it("reads the draft and the versions as one table each, with no predicate but the organization and the keyset bound, and no star", async () => {
    answerQueryWith([
      {
        revision: "0",
        changes: {},
        base_sequence_number: null,
        updated_at: "x",
        updated_by_account_id: null,
      },
    ]);
    await source().fetchTranslationDraft();
    const draft = sentThroughTheExecutor();
    resetQueryDriver();
    answerQueryWith([]);
    await source().fetchTranslationVersionPage({ pageSize: 2 });
    const first = sentThroughTheExecutor();
    resetQueryDriver();
    answerQueryWith([]);
    await source().fetchTranslationVersionPage({
      afterSequenceNumber: "9",
      pageSize: 2,
    });
    const later = sentThroughTheExecutor();

    expect(selectedColumnsOf(draft)).toEqual([
      "organization_id",
      "revision",
      "changes",
      "base_sequence_number",
      "updated_at",
      "updated_by_account_id",
    ]);
    expect(normalised(draft).match(/\b(?:from|join) ([a-z_]+)/g)).toEqual([
      "from translation_draft",
    ]);
    for (const sent of [first, later]) {
      expect(selectedColumnsOf(sent)).toEqual([
        "id",
        "organization_id",
        "sequence_number",
        "texts",
        "reviews",
        "change_count",
        "published_at",
        "published_by_account_id",
      ]);
      expect(sent.text).not.toContain("*");
      expect(normalised(sent).match(/\b(?:from|join) ([a-z_]+)/g)).toEqual([
        "from translation_versions",
      ]);
      expect(orderByNamesOfAnOutputColumn(normalised(sent))).toEqual([]);
    }
    expect(later.values).toEqual([LEMNARIA_ORGANIZATION, "9", 2]);
    expect(normalised(later)).toMatch(
      /where v\.organization_id = \?::bigint and v\.sequence_number > \?::bigint order by v\.sequence_number limit \?$/,
    );
  });

  it("cross-checks only the versions after the first against the audit rows a publish writes, and answers the newest mismatches first", async () => {
    answerQueryWith([{ sequence_number: "7" }, { sequence_number: "3" }]);

    const unaudited = await source().findUnauditedTranslationVersions();

    const text = normalised(sentThroughTheExecutor());
    expect(unaudited).toEqual(["7", "3"]);
    expect(text).toContain("and v.sequence_number > 1");
    expect(text).toContain("e.action = 'translation-published'");
    expect(text).toContain(
      "e.detail ->> 'sequencenumber' = v.sequence_number::text",
    );
    expect(text).toContain("e.detail ->> 'changecount' = v.change_count::text");
    expect(text).toMatch(/order by v\.sequence_number desc limit \?$/);
    expect(orderByNamesOfAnOutputColumn(text)).toEqual([]);
  });
});

describe("what the sources of the store and its statements never do", () => {
  it("never parses, orders or counts with a revision or a sequence number in TypeScript or in the text of a statement", () => {
    const sourceOf = (file: string) =>
      readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

    for (const file of [
      "neon-translation-store.ts",
      "translation-statements.ts",
    ]) {
      expect(sourceOf(file)).not.toMatch(
        /\bBigInt\s*\(|\bparseInt\s*\(|\bparseFloat\s*\(/,
      );
    }
    expect(sourceOf("neon-translation-store.ts")).not.toMatch(
      /[Rr]evision\w*\s*[-+*/<>]=?\s*\w/,
    );
  });
});

describe("the publish statement's own text", () => {
  it("inserts exactly the granted columns: the organization first, and never published_at, the table's own", async () => {
    const [statement] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      statements.publishStatement(scope, {
        expectedDraftRevision: "0",
        expectedSequenceNumber: "1",
        versionId: "x",
        textsJson: "{}",
        reviewsJson: "{}",
        changeCount: 0,
        detailJson: "{}",
        audit: PUBLISH_AUDIT,
      }),
    ]);
    const text = (statement?.text ?? "").replace(/\s+/g, " ");

    expect(text).not.toContain("published_at");
    expect(text).toContain(
      "insert into translation_versions (organization_id, id, sequence_number, texts, reviews, change_count, published_by_account_id)",
    );
  });
});
