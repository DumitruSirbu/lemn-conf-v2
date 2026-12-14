import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  NeonStatement,
  OrganizationId,
  ScopedExecutor,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PRESET_BACKUP_PAGE_SIZE,
  runPresetsBackup,
} from "../../../src/lib/server/backup-presets";
import {
  installJobWire,
  NO_ROWS,
  rowsOf,
} from "../../support/job-wire-database";
import type { JobWire } from "../../support/job-wire-database";
import { problemsWithStatementList } from "../../support/qa-m18-w7-job-statement-checks";
import {
  batchesOf,
  recordRequests,
} from "../../support/qa-m18-w7-recorded-wire";
import { useOrganizationDirectory } from "../../support/request-world";
import type { WireQuery } from "../../support/scoped-executor-wire";
import { ACME, BETA } from "./organization/directory-for-tests";

/**
 * M18 W7 B1, the presets backup over `openJobScopedExecutor`, at the global `fetch` with the real row source: C1.2 (the
 * statement list: every batch is a job-executor transaction of a listed organization, every statement names and binds
 * that organization, and the two organizations are planted with different pages so a crossed store changes a result),
 * C1.3 (the echo is the third statement; an echo that answers `NULL`, another organization's id, no row or two rows, and
 * a context the database does not hold, fail that organization alone by a stable cause, with nothing more sent for it)
 * and C1.5 (the request path's opener is replaced by one that throws, so a job that reached it would fail its run).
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

const NOW = new Date("2026-12-14T03:00:00.000Z");
const [FIRST, SECOND] = [ACME.id, BETA.id];
const LISTED = [String(FIRST), String(SECOND)];
const MISMATCH = "context-mismatch";
const TEXT_TYPE_ID = 25;
const ECHO_TEXT = "current_setting('app.org_id', true) as organization_id";
const GUARD_TEXT = "is not distinct from";
const SET_CONFIG_TEXT = "set_config('app.org_id'";
const PRESET_OPERATION = "backup-presets";

/** The first organization's presets fill a page, so its walk is two batches; the second's are a short page. */
const PRESETS_OF_FIRST = PRESET_BACKUP_PAGE_SIZE;
const PRESETS_OF_SECOND = 3;
const EXPECTED_BATCHES = { [String(FIRST)]: 2, [String(SECOND)]: 1 };
const PRESET_FIELDS = ["id", "shape"].map((name) => ({
  name,
  dataTypeID: TEXT_TYPE_ID,
}));

let errorLines: string[];

function listedDirectory(): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [ACME, BETA],
    domains: [],
  });
}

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

/** What the tests read of a line: the fields they compare, and nothing the line holds beyond them. */
interface LoggedLine {
  readonly operation?: unknown;
  readonly stage?: unknown;
  readonly organizationId?: unknown;
}

function backupLines(): LoggedLine[] {
  return errorLines.flatMap((line) => {
    try {
      const parsed = JSON.parse(line) as LoggedLine;
      return parsed.operation === PRESET_OPERATION ? [parsed] : [];
    } catch {
      return [];
    }
  });
}

beforeEach(() => {
  errorLines = silencedLines();
  useOrganizationDirectory(listedDirectory());
  const real = edges.realOpenJobScopedExecutor;
  if (real === undefined) {
    throw new Error("the persistence package was not loaded");
  }
  edges.openJobScopedExecutor.mockReset().mockImplementation(real);
  edges.openScopedExecutor.mockReset().mockImplementation(() => {
    throw new Error("a job reached the request path's executor");
  });
  edges.put.mockReset().mockImplementation(drainedUpload);
  edges.list.mockReset().mockResolvedValue({ blobs: [] });
  edges.del.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function drainedUpload(
  _pathname: string,
  body: ReadableStream<Uint8Array>,
): Promise<object> {
  const reader = body.getReader();
  for (;;) {
    const { done } = await reader.read();
    if (done) return {};
  }
}

/** The first organization's first page is full and its second empty; the second organization's is one short page. */
function answerWithItsOwnPages(query: WireQuery) {
  if (query.query.includes("id >")) return NO_ROWS;
  const isFirst = String(query.params[0]) === String(FIRST);
  const length = isFirst ? PRESETS_OF_FIRST : PRESETS_OF_SECOND;
  return rowsOf(
    PRESET_FIELDS,
    Array.from({ length }, (_, index) => [
      `preset-${String(query.params[0])}-${String(index)}`,
      "linear",
    ]),
  );
}

/** Makes the first listed organization's store over the second's executor, and the second's over the first's. */
function crossTheStores(): void {
  const original = edges.openJobScopedExecutor.getMockImplementation();
  const other = (organization: OrganizationId): OrganizationId =>
    organization === FIRST ? SECOND : FIRST;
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

function expectEveryBatchToCarryTheEcho(
  wire: JobWire,
  organization: OrganizationId,
): void {
  const batches = wire.batchesOf(organization);
  expect(batches.length).toBeGreaterThan(0);
  for (const { statements } of batches) {
    expect(statements[0]).toContain(SET_CONFIG_TEXT);
    expect(statements[1]).toContain(GUARD_TEXT);
    expect(statements[2]).toContain(ECHO_TEXT);
  }
}

describe("the presets backup's statement list (C1.2)", () => {
  async function runOverTheWire() {
    installJobWire({ answerTo: answerWithItsOwnPages });
    const requests = recordRequests();
    const outcome = await runPresetsBackup(NOW);
    return { outcome, batches: batchesOf(requests) };
  }

  it("sends every statement through the listed organization's own executor, naming and binding that organization, and walks each organization's own pages", async () => {
    const { outcome, batches } = await runOverTheWire();

    expect(outcome.status).toBe("ok");
    expect(
      problemsWithStatementList(batches, {
        listed: LISTED,
        batchCounts: EXPECTED_BATCHES,
      }),
    ).toEqual([]);
    for (const { jobStatements } of batches) {
      expect(jobStatements).toHaveLength(1);
      expect(jobStatements[0]?.query).toContain("from presets");
    }
    expect(outcome.organizations.map(({ rowCount }) => rowCount)).toEqual([
      PRESETS_OF_FIRST,
      PRESETS_OF_SECOND,
    ]);
    expect(edges.openScopedExecutor).not.toHaveBeenCalled();
  });

  it("opens one job executor for each listed organization, in the directory's order", async () => {
    await runOverTheWire();

    const opened: unknown[] = edges.openJobScopedExecutor.mock.calls.map(
      ([organization]: unknown[]) => organization,
    );
    expect(opened).toEqual([FIRST, SECOND]);
  });

  it("is red for a job whose stores are crossed between the two organizations", async () => {
    crossTheStores();

    const { outcome } = await runOverTheWire();

    // A swap leaves every batch consistent with its own context, so what names the fault is each organization's result.
    expect(outcome.organizations.map(({ rowCount }) => rowCount)).not.toEqual([
      PRESETS_OF_FIRST,
      PRESETS_OF_SECOND,
    ]);
  });
});

describe("the statement checks can fail for the presets job", () => {
  const FIRST_ID = String(FIRST);

  function batchOf(
    context: string,
    statement: { query: string; params: readonly unknown[] },
  ) {
    const filler = { query: "select 1", params: [] };
    return {
      isBatch: true,
      queries: [
        { query: `select ${SET_CONFIG_TEXT}, $1, true)`, params: [context] },
        filler,
        filler,
        statement,
      ],
      organization: context,
      jobStatements: [statement],
    };
  }

  const expectation = { listed: LISTED, batchCounts: { [FIRST_ID]: 1 } };

  it("passes a batch whose statement names organization_id and binds its own organization", () => {
    const statement = {
      query: "select 1 from presets where organization_id = $1",
      params: [FIRST_ID],
    };

    expect(
      problemsWithStatementList([batchOf(FIRST_ID, statement)], expectation),
    ).toEqual([]);
  });

  it("names a statement that binds the other listed organization, one that does not name organization_id, and a job that sent nothing", () => {
    const crossed = {
      query: "select 1 from presets where organization_id = $1",
      params: [String(SECOND)],
    };
    const unscoped = { query: "select 1 from presets", params: [FIRST_ID] };

    expect(
      problemsWithStatementList([batchOf(FIRST_ID, crossed)], expectation),
    ).toEqual(["a statement does not bind its batch's organization"]);
    expect(
      problemsWithStatementList([batchOf(FIRST_ID, unscoped)], expectation),
    ).toEqual(["a statement does not name organization_id"]);
    expect(
      problemsWithStatementList([], { listed: [], batchCounts: {} }),
    ).toEqual(["no batch was sent"]);
  });
});

describe("the presets backup's echo (C1.3)", () => {
  it("sends the guard second and the echo third in every transaction of every organization", async () => {
    const wire = installJobWire({ answerTo: answerWithItsOwnPages });

    const outcome = await runPresetsBackup(NOW);

    expect(outcome.status).toBe("ok");
    expectEveryBatchToCarryTheEcho(wire, FIRST);
    expectEveryBatchToCarryTheEcho(wire, SECOND);
  });

  it.each([
    [
      "NULL",
      (asked: string) => (asked === String(FIRST) ? [[null]] : [[asked]]),
    ],
    [
      "another organization's id",
      (asked: string) => [[asked === String(FIRST) ? String(SECOND) : asked]],
    ],
    ["no row", (asked: string) => (asked === String(FIRST) ? [] : [[asked]])],
    [
      "two rows",
      (asked: string) =>
        asked === String(FIRST) ? [[asked], [asked]] : [[asked]],
    ],
  ])(
    "fails the organization whose echo answers %s by its cause, leaves the other done, and sends nothing more for it",
    async (_name, echoRowsOf) => {
      const wire = installJobWire({
        echoRowsOf,
        answerTo: answerWithItsOwnPages,
      });

      const outcome = await runPresetsBackup(NOW);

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
      expect(second).not.toHaveProperty("failureCause");
      expect(wire.batchesOf(FIRST)).toHaveLength(1);
      expect(backupLines()).toContainEqual({
        operation: PRESET_OPERATION,
        stage: "export",
        organizationId: FIRST,
        errorName: "ScopedExecutorError",
        failureCause: MISMATCH,
      });
    },
  );

  it("aborts the transaction of an organization whose context the database does not hold, so none of its statements is applied and the other's is", async () => {
    const noContextForFirst = (organization: string): string | null =>
      organization === String(FIRST) ? null : organization;
    const wire = installJobWire({
      contextHeldBy: noContextForFirst,
      answerTo: answerWithItsOwnPages,
    });

    const outcome = await runPresetsBackup(NOW);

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

  it("writes no file for the organization that failed, and still writes the other's", async () => {
    installJobWire({
      echoRowsOf: (asked) => (asked === String(FIRST) ? [[null]] : [[asked]]),
      answerTo: answerWithItsOwnPages,
    });

    const completed: string[] = [];
    edges.put.mockImplementation(
      async (pathname: string, body: ReadableStream<Uint8Array>) => {
        const result = await drainedUpload(pathname, body);
        completed.push(pathname);
        return result;
      },
    );

    await runPresetsBackup(NOW);

    expect(completed).toHaveLength(1);
    expect(completed[0]).toContain(
      `backups/organizations/${String(SECOND)}/presets/`,
    );
  });

  it("does not repeat a refused transaction for a later page either", async () => {
    // The first page is answered with its own context; the second page's context is not held.
    let transactions = 0;
    const wire = installJobWire({
      contextHeldBy: (organization) => {
        transactions += 1;
        return organization === String(FIRST) && transactions > 1
          ? null
          : organization;
      },
      answerTo: answerWithItsOwnPages,
    });

    const outcome = await runPresetsBackup(NOW);

    expect(outcome.organizations[0]).toMatchObject({
      organizationId: FIRST,
      status: "export-failed",
      failureCause: MISMATCH,
    });
    expect(wire.batchesOf(FIRST)).toHaveLength(2);
  });
});

describe("every line the presets backup writes", () => {
  const FAILURE_STAGES = ["export", "rotation", "cleanup"];

  it("names the organization on every failure line the presets backup writes, whichever stage failed", async () => {
    installJobWire({ answerTo: answerWithItsOwnPages });
    // The upload resolves without reading the export, so the walk is incomplete and the cleanup fails too.
    edges.put.mockImplementation(async (_pathname, body: ReadableStream) => {
      await body.cancel();
      return {};
    });
    edges.del.mockRejectedValue(new Error("the store refused the delete"));

    await runPresetsBackup(NOW);
    edges.put.mockImplementation(drainedUpload);
    edges.list.mockRejectedValue(new Error("the store is down"));
    await runPresetsBackup(NOW);

    const lines = backupLines();
    expect(lines.map(({ stage }) => stage)).toEqual(
      expect.arrayContaining(FAILURE_STAGES),
    );
    for (const line of lines) {
      expect(line.organizationId).toBeOneOf([FIRST, SECOND]);
    }
    for (const organization of [FIRST, SECOND]) {
      expect(
        lines.filter((line) => line.organizationId === organization).length,
      ).toBeGreaterThan(0);
    }
  });

  it("names no cause on a line whose failure was not a refused context", async () => {
    installJobWire({ answerTo: answerWithItsOwnPages });
    edges.list.mockRejectedValue(new Error("the store is down"));

    await runPresetsBackup(NOW);

    expect(backupLines().length).toBeGreaterThan(0);
    for (const line of backupLines()) {
      expect(line).not.toHaveProperty("failureCause");
    }
  });
});
