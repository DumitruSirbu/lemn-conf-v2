import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  OrganizationId,
  ScopedExecutor,
  NeonStatement,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as pruneRateLimits } from "../../../src/app/api/cron/prune-rate-limits/route";
import {
  BACKUP_PAGE_SIZE,
  runDesignsBackup,
} from "../../../src/lib/server/backup-designs";
import { runPriceDashboardBackup } from "../../../src/lib/server/backup-price-dashboard";
import {
  installJobWire,
  NO_ROWS,
  rowsOf,
} from "../../support/job-wire-database";
import {
  batchesOf,
  recordRequests,
} from "../../support/qa-m18-w7-recorded-wire";
import type { RecordedBatch } from "../../support/qa-m18-w7-recorded-wire";
import { useOrganizationDirectory } from "../../support/request-world";
import type { WireQuery } from "../../support/scoped-executor-wire";
import { ACME, BETA } from "./organization/directory-for-tests";

/**
 * M18 W7 C1.2 (slice A2): the statement list of each job over the real stores and row sources, at the global `fetch`.
 * Every batch is one job-executor transaction whose context statement names a listed organization; every statement the
 * job itself sent names `organization_id` in its text AND binds that same organization's id; each listed organization
 * has exactly the batches its job owes; and the two organizations are planted with different answers, so a store wired
 * to the other listed organization changes a result and a count. No request is a plain query (a plain query is a
 * statement sent with no executor), and the request path's opener is replaced by one that throws. A swap of the two
 * organizations' stores leaves every batch consistent with its own context, so the crossed-stores tests are shown red by
 * each organization's own result; the statement checks are shown red by the synthetic batches of the last block.
 */
const edges = vi.hoisted(() => ({
  openScopedExecutor: vi.fn(),
  openJobScopedExecutor: vi.fn(),
  realOpenJobScopedExecutor: undefined as
    | typeof import("@lemnaria/persistence").openJobScopedExecutor
    | undefined,
  put: vi.fn(),
  list: vi.fn(),
  del: vi.fn(),
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@lemnaria/persistence")>();
  edges.realOpenJobScopedExecutor = original.openJobScopedExecutor;
  return {
    ...original,
    openScopedExecutor: edges.openScopedExecutor,
    openJobScopedExecutor: edges.openJobScopedExecutor,
  };
});
vi.mock("@vercel/blob", () => ({
  put: edges.put,
  list: edges.list,
  del: edges.del,
}));

const CRON_SECRET = "cron-secret-for-statement-lists-5512";
const NOW = new Date("2026-12-14T03:00:00.000Z");
const LISTED = [ACME.id, BETA.id];
const LEGACY_ORGANIZATION = "2";
const TEXT_TYPE_ID = 25;
const INT_TYPE_ID = 23;

const CONTEXT_TEXT = "set_config('app.org_id'";
const ORGANIZATION_COLUMN = "organization_id";
/** The second organization's designs fill less than a page, so its walk is one batch and the first's is two. */
const DESIGNS_OF_SECOND = 50;
const DESIGNS_OF_FIRST = BACKUP_PAGE_SIZE;

function listedDirectory(): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [ACME, BETA],
    domains: [],
  });
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  useOrganizationDirectory(listedDirectory());
  const real = edges.realOpenJobScopedExecutor;
  if (real === undefined)
    throw new Error("the persistence package was not loaded");
  edges.openJobScopedExecutor.mockReset().mockImplementation(real);
  edges.openScopedExecutor.mockReset().mockImplementation(() => {
    throw new Error("a job reached the request path's executor");
  });
  edges.put
    .mockReset()
    .mockImplementation(
      async (_pathname: string, body: ReadableStream<Uint8Array>) => {
        const reader = body.getReader();
        for (;;) {
          const { done } = await reader.read();
          if (done) return {};
        }
      },
    );
  edges.list.mockReset().mockResolvedValue({ blobs: [] });
  edges.del.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Makes each job's store for the first listed organization over the second's executor, and the second's over the first's. */
function crossTheStores(): void {
  const original = edges.openJobScopedExecutor.getMockImplementation();
  const other = (organization: OrganizationId): OrganizationId =>
    organization === ACME.id ? BETA.id : ACME.id;
  edges.openJobScopedExecutor.mockImplementation(
    (organization: OrganizationId, url?: string) =>
      (
        original as (
          organization: OrganizationId,
          url?: string,
        ) => ScopedExecutor<NeonStatement>
      )(other(organization), url),
  );
}

/** What is wrong with the batches a job sent, one sentence each; an empty list is a job that passed every check. */
function problemsWith(
  batches: readonly RecordedBatch[],
  expectedBatchCounts: Readonly<Record<string, number>>,
): string[] {
  const problems: string[] = [];
  if (batches.length === 0) problems.push("no batch was sent");
  for (const batch of batches) {
    if (!batch.isBatch) problems.push("a statement was sent with no executor");
    if (!batch.queries[0]?.query.includes(CONTEXT_TEXT)) {
      problems.push("a batch does not begin with the context statement");
    }
    if (!LISTED.map(String).includes(batch.organization)) {
      problems.push(`a batch names an unlisted organization`);
    }
    if (batch.organization === LEGACY_ORGANIZATION) {
      problems.push("a batch names organization 2");
    }
    if (batch.jobStatements.length === 0) {
      problems.push("a batch carries no statement of the job");
    }
    for (const statement of batch.jobStatements) {
      if (!statement.query.includes(ORGANIZATION_COLUMN)) {
        problems.push("a statement does not name organization_id");
      }
      if (!statement.params.map(String).includes(batch.organization)) {
        problems.push("a statement does not bind its batch's organization");
      }
    }
  }
  const counts = batchCountsByOrganization(batches);
  for (const organization of Object.keys(expectedBatchCounts)) {
    if (counts[organization] !== expectedBatchCounts[organization]) {
      problems.push(`organization ${organization} has the wrong batch count`);
    }
  }
  return problems;
}

function batchCountsByOrganization(
  batches: readonly RecordedBatch[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { organization } of batches) {
    counts[organization] = (counts[organization] ?? 0) + 1;
  }
  return counts;
}

describe("the designs backup's statement list", () => {
  const DESIGN_FIELDS = [
    "id",
    "organization_id",
    "schema_version",
    "document",
    "created_at",
    "updated_at",
    "write_token_hash",
    "visitor_hash",
    "sent_at",
    "hidden_by_client_at",
    "deleted_by_client_at",
    "account_id",
    "name",
  ].map((name) => ({ name, dataTypeID: TEXT_TYPE_ID }));
  const EXPECTED_BATCHES = {
    [String(ACME.id)]: 2,
    [String(BETA.id)]: 1,
  };

  /** The first organization has a full page and then an empty one; the second a short page. */
  function answerWithItsOwnPages(query: WireQuery) {
    if (query.query.includes("d.id >")) return NO_ROWS;
    const length =
      String(query.params[0]) === String(ACME.id)
        ? DESIGNS_OF_FIRST
        : DESIGNS_OF_SECOND;
    const rows = Array.from({ length }, (_, index) => [
      `design-${String(index).padStart(4, "0")}`,
      ...Array.from({ length: DESIGN_FIELDS.length - 1 }, () => "x"),
    ]);
    return rowsOf(DESIGN_FIELDS, rows);
  }

  async function runOverTheWire() {
    installJobWire({ answerTo: answerWithItsOwnPages });
    const requests = recordRequests();
    const outcome = await runDesignsBackup(NOW);
    return { outcome, batches: batchesOf(requests) };
  }

  it("sends every statement through the listed organization's own executor, naming and binding that organization, and walks each organization's own pages", async () => {
    const { outcome, batches } = await runOverTheWire();

    expect(outcome.status).toBe("ok");
    expect(problemsWith(batches, EXPECTED_BATCHES)).toEqual([]);
    for (const { jobStatements } of batches) {
      expect(jobStatements).toHaveLength(1);
      expect(jobStatements[0]?.query).toContain("from designs");
    }
    expect(outcome.organizations.map(({ rowCount }) => rowCount)).toEqual([
      DESIGNS_OF_FIRST,
      DESIGNS_OF_SECOND,
    ]);
    expect(edges.openScopedExecutor).not.toHaveBeenCalled();
  });

  it("is red for a job whose stores are crossed between the two organizations", async () => {
    crossTheStores();

    const { outcome } = await runOverTheWire();

    // A swap leaves every batch consistent with its own context, so the statement checks stay quiet and what names
    // the fault is each organization's own result.
    expect(outcome.organizations.map(({ rowCount }) => rowCount)).not.toEqual([
      DESIGNS_OF_FIRST,
      DESIGNS_OF_SECOND,
    ]);
  });
});

describe("the price dashboard backup's statement list", () => {
  const REVISION = rowsOf(
    [{ name: "revision", dataTypeID: INT_TYPE_ID }],
    [["1"]],
  );
  const ONE_VERSION = rowsOf(
    [{ name: "sequence_number", dataTypeID: INT_TYPE_ID }],
    [["1"]],
  );
  const SINGLETON_TABLES = [
    "catalogue_availability_head",
    "kitchen_defaults",
    "translation_draft",
  ];
  const EXPECTED_BATCHES = {
    [String(ACME.id)]: 7,
    [String(BETA.id)]: 7,
  };
  const EVERY_TABLE_AND_THE_AUDIT_JOIN = [
    "audit-join",
    "catalogue_availability_changes",
    "catalogue_availability_head",
    "kitchen_defaults",
    "price_book_versions",
    "translation_draft",
    "translation_versions",
  ];

  /** One row for each singleton table, matched on the table named after `from`; the first organization alone has a version. */
  function answerEachSingletonOnce(query: WireQuery) {
    const table = tableOf(query);
    if (SINGLETON_TABLES.includes(table)) return REVISION;
    const isFirst = String(query.params[0]) === String(ACME.id);
    return table === "price_book_versions" && isFirst ? ONE_VERSION : NO_ROWS;
  }

  /** The table a statement reads, or the audit join the cross-check sends. */
  function tableOf({ query }: WireQuery): string {
    if (query.includes("staff_audit_events")) return "audit-join";
    return /\bfrom\s+(\w+)/.exec(query)?.[1] ?? "no-table";
  }

  async function runOverTheWire() {
    installJobWire({ answerTo: answerEachSingletonOnce });
    const requests = recordRequests();
    const run = await runPriceDashboardBackup(listedDirectory(), NOW);
    return { run, batches: batchesOf(requests) };
  }

  it("sends every statement through the listed organization's own executor, naming and binding that organization, and keeps each organization's own versions", async () => {
    const { run, batches } = await runOverTheWire();

    expect(run.status).toBe("ok");
    expect(problemsWith(batches, EXPECTED_BATCHES)).toEqual([]);
    expect(
      run.organizations.map(
        ({ rowCountByTable }) => rowCountByTable?.price_book_versions,
      ),
    ).toEqual([1, 0]);
    expect(edges.openScopedExecutor).not.toHaveBeenCalled();
  });

  it("reads each of the six tables and the audit join once for each organization, and nothing else", async () => {
    const { batches } = await runOverTheWire();

    for (const organization of LISTED.map(String)) {
      const tablesRead = batches
        .filter((batch) => batch.organization === organization)
        .flatMap(({ jobStatements }) => jobStatements.map(tableOf));
      expect([...tablesRead].sort()).toEqual(EVERY_TABLE_AND_THE_AUDIT_JOIN);
    }
  });

  it("is red for a job whose stores are crossed between the two organizations", async () => {
    crossTheStores();

    const { run } = await runOverTheWire();

    const versionCounts = run.organizations.map(
      ({ rowCountByTable }) => rowCountByTable?.price_book_versions,
    );
    expect(versionCounts).not.toEqual([1, 0]);
  });
});

describe("the rate-limit prune's statement list", () => {
  const TOTALS = rowsOf(
    [
      { name: "buckets", dataTypeID: INT_TYPE_ID },
      { name: "above_figure", dataTypeID: INT_TYPE_ID },
      { name: "largest_count", dataTypeID: INT_TYPE_ID },
    ],
    [["0", "0", "0"]],
  );
  /** The first organization's delete removes two rows each time, the second's none, so each night has its own total. */
  const REMOVED_BY_FIRST = rowsOf(
    [{ name: "removed", dataTypeID: INT_TYPE_ID }],
    [["2"]],
  );
  const REMOVED_BY_SECOND = rowsOf(
    [{ name: "removed", dataTypeID: INT_TYPE_ID }],
    [["0"]],
  );
  const REMOVED_IN_ONE_NIGHT_BY_FIRST = 2 * 25;
  /** Two day-totals reads, then one delete for each hourly cutoff from 25 hours before the clock to 1 hour before it. */
  const STATEMENTS_OF_ONE_NIGHT = 2 + 25;
  const EXPECTED_BATCHES = {
    [String(ACME.id)]: STATEMENTS_OF_ONE_NIGHT,
    [String(BETA.id)]: STATEMENTS_OF_ONE_NIGHT,
  };

  function answerToThePrune(query: WireQuery) {
    if (query.query.includes("above_figure")) return TOTALS;
    return String(query.params[0]) === String(ACME.id)
      ? REMOVED_BY_FIRST
      : REMOVED_BY_SECOND;
  }

  function nightRequest(): NextRequest {
    return new NextRequest(
      "https://deployment.example/api/cron/prune-rate-limits",
      { headers: { authorization: `Bearer ${CRON_SECRET}` } },
    );
  }

  async function runOverTheWire() {
    installJobWire({ answerTo: answerToThePrune });
    const requests = recordRequests();
    const response = await pruneRateLimits(nightRequest());
    return { response, batches: batchesOf(requests) };
  }

  async function removedByNight(response: Response): Promise<number[]> {
    const body = (await response.json()) as {
      organizations: { removedAtLeast: number }[];
    };
    return body.organizations.map(({ removedAtLeast }) => removedAtLeast);
  }

  it("sends each organization its own night, every statement naming and binding that organization, and counts each night's own removals", async () => {
    const { response, batches } = await runOverTheWire();

    expect(response.status).toBe(200);
    expect(await removedByNight(response)).toEqual([
      REMOVED_IN_ONE_NIGHT_BY_FIRST,
      0,
    ]);
    expect(problemsWith(batches, EXPECTED_BATCHES)).toEqual([]);
    for (const { jobStatements } of batches) {
      expect(jobStatements.map(({ query }) => query)).toEqual([
        expect.stringContaining("rate_limit_counters"),
      ]);
    }
    expect(edges.openScopedExecutor).not.toHaveBeenCalled();
  });

  it("is red for a job whose stores are crossed: each night's removals land on the other organization", async () => {
    crossTheStores();

    const { response } = await runOverTheWire();

    expect(await removedByNight(response)).not.toEqual([
      REMOVED_IN_ONE_NIGHT_BY_FIRST,
      0,
    ]);
  });
});

describe("the statement checks can fail", () => {
  const FIRST = String(ACME.id);
  const SECOND = String(BETA.id);

  function batchOf(
    context: string,
    statement: { query: string; params: readonly unknown[] },
  ): RecordedBatch {
    const contextQuery = {
      query: `select ${CONTEXT_TEXT}, $1, true)`,
      params: [context],
    };
    const filler = { query: "select 1", params: [] };
    return {
      isBatch: true,
      queries: [contextQuery, filler, filler, statement],
      organization: context,
      jobStatements: [statement],
    };
  }

  const NAMING_AND_BINDING = {
    query: "select 1 from designs where organization_id = $1",
    params: [FIRST],
  };

  it("passes a batch whose statement names organization_id and binds the batch's own organization", () => {
    expect(
      problemsWith([batchOf(FIRST, NAMING_AND_BINDING)], { [FIRST]: 1 }),
    ).toEqual([]);
  });

  it("names a statement that binds another listed organization than its batch's", () => {
    const crossed = { ...NAMING_AND_BINDING, params: [SECOND] };

    expect(problemsWith([batchOf(FIRST, crossed)], { [FIRST]: 1 })).toEqual([
      "a statement does not bind its batch's organization",
    ]);
  });

  it("names a statement that does not name organization_id", () => {
    const unscoped = { query: "select 1 from designs", params: [FIRST] };

    expect(problemsWith([batchOf(FIRST, unscoped)], { [FIRST]: 1 })).toEqual([
      "a statement does not name organization_id",
    ]);
  });

  it("names a batch for organization 2, one for an unlisted organization and one sent as a plain query", () => {
    const legacy = batchOf("2", { ...NAMING_AND_BINDING, params: ["2"] });
    const plain = { ...batchOf(FIRST, NAMING_AND_BINDING), isBatch: false };

    expect(problemsWith([legacy], {})).toEqual(
      expect.arrayContaining([
        "a batch names an unlisted organization",
        "a batch names organization 2",
      ]),
    );
    expect(problemsWith([plain], { [FIRST]: 1 })).toEqual([
      "a statement was sent with no executor",
    ]);
  });

  it("names an organization that has the wrong batch count, and a job that sent nothing", () => {
    expect(
      problemsWith([batchOf(FIRST, NAMING_AND_BINDING)], { [FIRST]: 2 }),
    ).toEqual([`organization ${FIRST} has the wrong batch count`]);
    expect(problemsWith([], {})).toEqual(["no batch was sent"]);
  });
});
