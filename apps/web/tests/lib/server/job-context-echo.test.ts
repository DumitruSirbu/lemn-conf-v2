import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  OrganizationId,
  PriceDashboardRowSource,
  ScopedExecutor,
  NeonStatement,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as pruneRateLimits } from "../../../src/app/api/cron/prune-rate-limits/route";
import { runDesignsBackup } from "../../../src/lib/server/backup-designs";
import { runPriceDashboardBackup } from "../../../src/lib/server/backup-price-dashboard";
import { installJobWire, rowsOf } from "../../support/job-wire-database";
import type { JobWire } from "../../support/job-wire-database";
import { useOrganizationDirectory } from "../../support/request-world";
import { ACME, BETA } from "./organization/directory-for-tests";

/**
 * M18 W7 A1 (criteria C1.1, C1.3, C1.5) at the global `fetch`: each job builds its stores over `openJobScopedExecutor`,
 * so every transaction it sends names the echo second, a context the echo does not confirm fails that organization by
 * a stable cause and sends nothing more for it, and the other organization is done. The request path's opener is
 * replaced by one that throws, so a job that reached it would fail its run.
 */
const edges = vi.hoisted(() => ({
  openScopedExecutor: vi.fn(),
  priceDashboardRowSourceOver: vi.fn(),
  put: vi.fn(),
  list: vi.fn(),
  del: vi.fn(),
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@lemnaria/persistence")>()),
  openScopedExecutor: edges.openScopedExecutor,
  createNeonPriceDashboardRowSource: edges.priceDashboardRowSourceOver,
}));
vi.mock("@vercel/blob", () => ({
  put: edges.put,
  list: edges.list,
  del: edges.del,
}));

const CRON_SECRET = "cron-secret-for-job-echo-4471";
const NOW = new Date("2026-12-14T03:00:00.000Z");
const [FIRST, SECOND] = [ACME.id, BETA.id];
const ECHO_TEXT = "current_setting('app.org_id', true) as organization_id";
const GUARD_TEXT = "is not distinct from";
const SET_CONFIG_TEXT = "set_config('app.org_id'";
const MISMATCH = "context-mismatch";

const PLANTED_RECORDS_BY_TABLE = {
  price_book_versions: 1,
  catalogue_availability_changes: 2,
  catalogue_availability_head: 1,
  kitchen_defaults: 1,
  translation_draft: 1,
  translation_versions: 1,
  organization_settings: 1,
};
const PLANTED_RECORD_COUNT = 8;

let wire: JobWire;
let errorLines: string[];

function silencedLines(): string[] {
  const lines: string[] = [];
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation((...written: unknown[]) => {
    lines.push(
      written
        .map((part) => (typeof part === "string" ? part : JSON.stringify(part)))
        .join(" "),
    );
  });
  return lines;
}

function listedOrganizations(): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [ACME, BETA],
    domains: [],
  });
}

/** The echo answers NULL for `organization` and its own id for every other. */
function nullEchoFor(organization: OrganizationId) {
  return (asked: string): readonly (readonly (string | null)[])[] =>
    asked === String(organization) ? [[null]] : [[asked]];
}

function expectEveryBatchToCarryTheEcho(organization: OrganizationId): void {
  const batches = wire.batchesOf(organization);
  expect(batches.length).toBeGreaterThan(0);
  for (const { statements } of batches) {
    expect(statements[0]).toContain(SET_CONFIG_TEXT);
    expect(statements[1]).toContain(GUARD_TEXT);
    expect(statements[2]).toContain(ECHO_TEXT);
  }
}

function priceDashboardRowSourceOver(
  executor: ScopedExecutor<NeonStatement>,
): PriceDashboardRowSource {
  const read = async <Answer>(answer: Answer): Promise<Answer> => {
    await executor.queryOne((scope) => scope.sql`select 1 as one`);
    return answer;
  };
  const rowSource = {
    fetchVersionPage: () => read([{ sequence_number: "1" }]),
    fetchAvailabilityChangePage: () =>
      read([{ revision: "1" }, { revision: "2" }]),
    fetchAvailabilityHead: () => read({ revision: "2" }),
    fetchKitchenDefaults: () => read({ revision: "1" }),
    fetchTranslationDraft: () => read({ revision: "0" }),
    fetchTranslationVersionPage: () => read([{ sequence_number: "1" }]),
    fetchOrganizationSettings: () => read({ locales: ["ro"] }),
    findUnauditedTranslationVersions: () => read([]),
  };
  // The export serialises each row as it is given, so a fixture holds only a key and no more of the table's columns.
  return rowSource as unknown as PriceDashboardRowSource;
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  errorLines = silencedLines();
  useOrganizationDirectory(listedOrganizations());
  edges.openScopedExecutor.mockReset().mockImplementation(() => {
    throw new Error("a job reached the request path's executor");
  });
  edges.priceDashboardRowSourceOver
    .mockReset()
    .mockImplementation(priceDashboardRowSourceOver);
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

function linesAbout(operation: string): Record<string, unknown>[] {
  return errorLines.flatMap((line) => {
    try {
      const parsed = JSON.parse(line) as { operation?: unknown } & Record<
        string,
        unknown
      >;
      return parsed.operation === operation ? [parsed] : [];
    } catch {
      return [];
    }
  });
}

describe("the designs backup over the job executor", () => {
  it("sends the echo second in every transaction of every organization, and never the request path's executor", async () => {
    wire = installJobWire();

    const outcome = await runDesignsBackup(NOW);

    expect(outcome.status).toBe("ok");
    expectEveryBatchToCarryTheEcho(FIRST);
    expectEveryBatchToCarryTheEcho(SECOND);
    expect(edges.openScopedExecutor).not.toHaveBeenCalled();
  });

  it.each([
    ["NULL", nullEchoFor(FIRST)],
    [
      "another organization's id",
      (asked: string) => [[asked === String(FIRST) ? String(SECOND) : asked]],
    ],
    ["no row", (asked: string) => (asked === String(FIRST) ? [] : [[asked]])],
  ])(
    "fails the organization whose echo answers %s by its cause, leaves the other done, and sends nothing more for it",
    async (_name, echoRowsOf) => {
      wire = installJobWire({ echoRowsOf });

      const outcome = await runDesignsBackup(NOW);

      expect(outcome.status).toBe("export-failed");
      expect(outcome.errorCode).toBe("BACKUP_EXPORT_FAILED");
      const [first, second] = outcome.organizations;
      expect(first).toEqual({
        organizationId: FIRST,
        status: "export-failed",
        deletedPathnames: [],
        errorCode: "BACKUP_EXPORT_FAILED",
        failureCause: MISMATCH,
      });
      expect(second).toMatchObject({ organizationId: SECOND, status: "ok" });
      expect(wire.batchesOf(FIRST)).toHaveLength(1);
      expect(linesAbout("backup")).toContainEqual({
        operation: "backup",
        stage: "export",
        code: "BACKUP_EXPORT_FAILED",
        errorName: "ScopedExecutorError",
        organizationId: FIRST,
        failureCause: MISMATCH,
      });
    },
  );
});

describe("the price dashboard backup over the job executor", () => {
  it("counts each table's records beside the total, for each organization", async () => {
    wire = installJobWire();

    const run = await runPriceDashboardBackup(listedOrganizations(), NOW);

    expect(run.status).toBe("ok");
    expect(
      run.organizations.map(({ rowCountByTable }) => rowCountByTable),
    ).toEqual([PLANTED_RECORDS_BY_TABLE, PLANTED_RECORDS_BY_TABLE]);
    expect(run.organizations.map(({ rowCount }) => rowCount)).toEqual([
      PLANTED_RECORD_COUNT,
      PLANTED_RECORD_COUNT,
    ]);
  });

  it("hands each row source the job executor of its own organization and never the request path's", async () => {
    wire = installJobWire();

    await runPriceDashboardBackup(listedOrganizations(), NOW);

    const asked = edges.priceDashboardRowSourceOver.mock.calls.map(
      ([executor]) => (executor as { organizationId: number }).organizationId,
    );
    expect(asked).toEqual([FIRST, SECOND]);
    expectEveryBatchToCarryTheEcho(FIRST);
    expectEveryBatchToCarryTheEcho(SECOND);
    expect(edges.openScopedExecutor).not.toHaveBeenCalled();
  });

  it("fails the organization whose echo answers NULL by its cause, with no file written for it, and finishes the other", async () => {
    wire = installJobWire({ echoRowsOf: nullEchoFor(FIRST) });

    const run = await runPriceDashboardBackup(listedOrganizations(), NOW);

    expect(run.status).toBe("export-failed");
    const [first, second] = run.organizations;
    expect(first).toMatchObject({
      organizationId: FIRST,
      status: "export-failed",
      errorCode: "BACKUP_EXPORT_FAILED",
      failureCause: MISMATCH,
    });
    expect(first).not.toHaveProperty("backupPathname");
    expect(second).toMatchObject({ organizationId: SECOND, status: "ok" });
    expect(wire.batchesOf(FIRST)).toHaveLength(1);
    expect(linesAbout("backup-price-dashboard")).toContainEqual({
      operation: "backup-price-dashboard",
      stage: "export",
      errorName: "ScopedExecutorError",
      organizationId: FIRST,
      failureCause: MISMATCH,
    });
  });
});

describe("the rate-limit prune over the job executor", () => {
  const TOTALS = rowsOf(
    [
      { name: "buckets", dataTypeID: 23 },
      { name: "above_figure", dataTypeID: 23 },
      { name: "largest_count", dataTypeID: 23 },
    ],
    [["0", "0", "0"]],
  );
  const REMOVED = rowsOf([{ name: "removed", dataTypeID: 23 }], [["0"]]);

  function answerToThePrune(query: { query: string }) {
    return query.query.includes("above_figure") ? TOTALS : REMOVED;
  }

  function nightRequest(): NextRequest {
    return new NextRequest(
      "https://deployment.example/api/cron/prune-rate-limits",
      {
        headers: { authorization: `Bearer ${CRON_SECRET}` },
      },
    );
  }

  it("sends the echo second in every transaction of every organization, and never the request path's executor", async () => {
    wire = installJobWire({ answerTo: answerToThePrune });

    const response = await pruneRateLimits(nightRequest());

    expect(response.status).toBe(200);
    expectEveryBatchToCarryTheEcho(FIRST);
    expectEveryBatchToCarryTheEcho(SECOND);
    expect(edges.openScopedExecutor).not.toHaveBeenCalled();
  });

  it("answers 503 naming the organization whose echo answers NULL, prunes the other, and sends nothing more for the first", async () => {
    wire = installJobWire({
      answerTo: answerToThePrune,
      echoRowsOf: nullEchoFor(FIRST),
    });

    const response = await pruneRateLimits(nightRequest());

    expect(response.status).toBe(503);
    const body = (await response.json()) as {
      organizations: {
        organizationId: number;
        status: string;
        failureCause?: string;
      }[];
    };
    expect(body.organizations).toEqual([
      {
        organizationId: FIRST,
        status: "failed",
        removedAtLeast: 0,
        failureCause: MISMATCH,
      },
      { organizationId: SECOND, status: "pruned", removedAtLeast: 0 },
    ]);
    expect(wire.batchesOf(FIRST)).toHaveLength(1);
    expect(errorLines.join("\n")).toContain(
      "rate-limit-prune-context-mismatch",
    );
  });
});

describe("a context the database does not hold for the job (the guard, not the reply check)", () => {
  /** The database holds no context for the first organization, as when its `set_config` never took effect. */
  const noContextForFirst = (organization: string): string | null =>
    organization === String(FIRST) ? null : organization;

  it("aborts the designs transaction, so none of the first organization's statements is applied and the second is", async () => {
    wire = installJobWire({ contextHeldBy: noContextForFirst });

    const outcome = await runDesignsBackup(NOW);

    expect(outcome.organizations[0]).toMatchObject({
      organizationId: FIRST,
      status: "export-failed",
      failureCause: MISMATCH,
    });
    expect(outcome.organizations[1]).toMatchObject({
      organizationId: SECOND,
      status: "ok",
    });
    expect(wire.batchesOf(FIRST)).toMatchObject([{ isApplied: false }]);
    expect(wire.appliedOf(FIRST)).toEqual([]);
    expect(wire.appliedOf(SECOND).length).toBeGreaterThan(0);
  });

  it("aborts the price dashboard transaction the same way, and sends nothing more for the first organization", async () => {
    wire = installJobWire({ contextHeldBy: noContextForFirst });

    const run = await runPriceDashboardBackup(listedOrganizations(), NOW);

    expect(run.organizations[0]).toMatchObject({
      organizationId: FIRST,
      failureCause: MISMATCH,
    });
    expect(run.organizations[1]).toMatchObject({
      organizationId: SECOND,
      status: "ok",
    });
    expect(wire.batchesOf(FIRST)).toHaveLength(1);
    expect(wire.appliedOf(FIRST)).toEqual([]);
  });

  it("applies none of the first organization's prune deletes, and prunes the second", async () => {
    const answerToThePrune = (query: { query: string }) =>
      query.query.includes("above_figure")
        ? rowsOf(
            [
              { name: "buckets", dataTypeID: 23 },
              { name: "above_figure", dataTypeID: 23 },
              { name: "largest_count", dataTypeID: 23 },
            ],
            [["0", "0", "0"]],
          )
        : rowsOf([{ name: "removed", dataTypeID: 23 }], [["0"]]);
    wire = installJobWire({
      contextHeldBy: noContextForFirst,
      answerTo: answerToThePrune,
    });

    const response = await pruneRateLimits(
      new NextRequest("https://deployment.example/api/cron/prune-rate-limits", {
        headers: { authorization: `Bearer ${CRON_SECRET}` },
      }),
    );

    expect(response.status).toBe(503);
    expect(wire.appliedOf(FIRST)).toEqual([]);
    expect(wire.batchesOf(FIRST)).toHaveLength(1);
    expect(
      wire.appliedOf(SECOND).filter((query) => /delete/i.test(query)).length,
    ).toBeGreaterThan(0);
  });
});
