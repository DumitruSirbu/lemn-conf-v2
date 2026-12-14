import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  DesignBackupRow,
  DesignRowPageQuery,
  DesignRowSource,
  OrganizationDirectory,
  OrganizationId,
} from "@lemnaria/persistence";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  backupDesigns,
  backupEveryOrganization,
  type BackupBlobClient,
  type BackupBlobInfo,
  type BackupRunLine,
  type EveryOrganizationBackupOutcome,
} from "../../../src/lib/server/backup-designs";
import { ACME, BETA, SUSPENDED } from "./organization/directory-for-tests";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";

/**
 * M18 W4a R9 to R11 (criteria A-22 and A-24): one export per organization under its own folder, a rotation that can
 * delete nothing outside that folder, a run-level step for the flat files of before M18, and a run that never answers
 * `ok` over zero organizations. The test organizations are 3, 30 and 300 beside 4 and 5, never 2: 3 stands where 2 does
 * in the plan's "2 versus 20" (one id a prefix of another), and no test lists the legacy organization.
 */
const NOW = new Date("2026-08-25T03:00:00.000Z");
const A_DAY_MS = 24 * 60 * 60 * 1000;
const EXPIRED = new Date(NOW.getTime() - 15 * A_DAY_MS);
const AT_THE_BOUNDARY = new Date(NOW.getTime() - 14 * A_DAY_MS);
const RECENT = new Date(NOW.getTime() - 1 * A_DAY_MS);
const THIRTY = 30 as OrganizationId;
const THREE_HUNDRED = 300 as OrganizationId;
const ORGANIZATION = ACME.id;
const LEGACY_ROOT = "backups/designs/";

function prefixOf(organization: OrganizationId): string {
  return `backups/organizations/${String(organization)}/designs/`;
}

function pathnameOfAge(prefix: string, name: string): string {
  return `${prefix}${name}.ndjson`;
}

function aRow(organization: OrganizationId, id: string): DesignBackupRow {
  return {
    id,
    organization_id: String(organization),
    schema_version: 1,
    document: {},
    created_at: "2026-08-01T00:00:00.000Z",
    updated_at: "2026-08-01T00:00:00.000Z",
    write_token_hash: null,
    visitor_hash: null,
    sent_at: null,
    hidden_by_client_at: null,
    deleted_by_client_at: null,
    account_id: null,
    name: null,
  };
}

/** Serves one organization's rows, or fails as scripted. */
class RowsOf implements DesignRowSource {
  readonly pagesRead: DesignRowPageQuery[] = [];

  constructor(
    private readonly rows: readonly DesignBackupRow[],
    private readonly failure?: Error,
  ) {}

  fetchDesignPage(query: DesignRowPageQuery): Promise<DesignBackupRow[]> {
    this.pagesRead.push(query);
    if (this.failure) return Promise.reject(this.failure);
    const remaining =
      query.afterId === undefined
        ? this.rows
        : this.rows.filter((row) => row.id > (query.afterId ?? ""));
    return Promise.resolve(remaining.slice(0, query.pageSize));
  }
}

/**
 * A store that answers every `list` with every blob it holds, whatever prefix was asked: a listing wider than the
 * caller's prefix, which is what a deletion filter exists to survive. A stub that filtered by prefix would let a
 * rotation that deletes outside its folder pass.
 */
class EveryBlobListed implements BackupBlobClient {
  readonly uploaded: string[] = [];
  readonly deleteCalls: string[][] = [];
  readonly listedPrefixes: string[] = [];
  private readonly blobs = new Map<string, Date>();
  failListingOf: string | undefined;

  constructor(seeded: readonly BackupBlobInfo[] = []) {
    for (const { pathname, uploadedAt } of seeded) {
      this.blobs.set(pathname, uploadedAt);
    }
  }

  async upload(
    pathname: string,
    body: ReadableStream<Uint8Array>,
  ): Promise<void> {
    await body.pipeTo(new WritableStream());
    this.uploaded.push(pathname);
    this.blobs.set(pathname, NOW);
  }

  list(prefix: string): Promise<BackupBlobInfo[]> {
    this.listedPrefixes.push(prefix);
    if (this.failListingOf === prefix) {
      return Promise.reject(new Error("list failed"));
    }
    return Promise.resolve(
      [...this.blobs].map(([pathname, uploadedAt]) => ({
        pathname,
        uploadedAt,
      })),
    );
  }

  delete(pathnames: string[]): Promise<void> {
    this.deleteCalls.push(pathnames);
    for (const pathname of pathnames) this.blobs.delete(pathname);
    return Promise.resolve();
  }

  holds(pathname: string): boolean {
    return this.blobs.has(pathname);
  }

  get deleted(): string[] {
    return this.deleteCalls.flat();
  }
}

function seeded(
  ...entries: readonly (readonly [string, Date])[]
): BackupBlobInfo[] {
  return entries.map(([pathname, uploadedAt]) => ({ pathname, uploadedAt }));
}

function directoryOf(
  ...organizations: readonly (typeof ACME)[]
): OrganizationDirectory {
  return new FakeOrganizationDirectory({ organizations, domains: [] });
}

function organizationNamed(id: OrganizationId): typeof ACME {
  return { ...ACME, id, slug: `org-${String(id)}` };
}

interface RunOptions {
  readonly directory?: Pick<OrganizationDirectory, "listOrganizations">;
  readonly rowSources?: ReadonlyMap<OrganizationId, DesignRowSource>;
  readonly blobClient?: BackupBlobClient;
}

async function runWith({
  directory = directoryOf(ACME),
  rowSources = new Map(),
  blobClient = new EveryBlobListed(),
}: RunOptions): Promise<{
  outcome: EveryOrganizationBackupOutcome;
  lines: BackupRunLine[];
}> {
  const lines: BackupRunLine[] = [];
  const outcome = await backupEveryOrganization({
    directory,
    rowSourceOf: (organization) =>
      rowSources.get(organization) ??
      new RowsOf([aRow(organization, "design-a")]),
    blobClient,
    now: NOW,
    report: (line) => lines.push(line),
  });
  return { outcome, lines };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("backupDesigns under an organization's prefix (A-22)", () => {
  it("uploads only to its own folder, whatever id the organization has", async () => {
    for (const organizationId of [ORGANIZATION, THIRTY, THREE_HUNDRED]) {
      const blobClient = new EveryBlobListed();

      await backupDesigns({
        organizationId,
        rowSource: new RowsOf([aRow(organizationId, "design-a")]),
        blobClient,
        now: NOW,
      });

      expect(blobClient.uploaded).toHaveLength(1);
      expect(blobClient.uploaded[0]).toMatch(
        new RegExp(
          `^backups/organizations/${String(organizationId)}/designs/${NOW.toISOString()}-[0-9a-f]{8}\\.ndjson$`,
        ),
      );
    }
  });

  it("deletes only its own folder's expired files, though the listing returns every organization's and the legacy files", async () => {
    const own = prefixOf(ORGANIZATION);
    const ownExpired = pathnameOfAge(own, "expired");
    const blobClient = new EveryBlobListed(
      seeded(
        [ownExpired, EXPIRED],
        [pathnameOfAge(own, "recent"), RECENT],
        [pathnameOfAge(prefixOf(THIRTY), "expired"), EXPIRED],
        [pathnameOfAge(prefixOf(THREE_HUNDRED), "expired"), EXPIRED],
        [
          pathnameOfAge(LEGACY_ROOT, "2026-07-01T00:00:00.000Z-9f3c1a07"),
          EXPIRED,
        ],
        [pathnameOfAge(`${LEGACY_ROOT}3/`, "nested"), EXPIRED],
      ),
    );

    const result = await backupDesigns({
      organizationId: ORGANIZATION,
      rowSource: new RowsOf([aRow(ORGANIZATION, "design-a")]),
      blobClient,
      now: NOW,
    });

    expect(result.status).toBe("ok");
    expect(result.deletedPathnames).toEqual([ownExpired]);
    expect(blobClient.deleted).toEqual([ownExpired]);
    expect(blobClient.listedPrefixes).toEqual([own]);
  });

  it("counts only its own folder toward the ceiling of retained files", async () => {
    const own = prefixOf(ORGANIZATION);
    const others = Array.from({ length: 40 }, (_, index) =>
      pathnameOfAge(prefixOf(THIRTY), `recent-${String(index)}`),
    );
    const blobClient = new EveryBlobListed(
      seeded(...others.map((pathname) => [pathname, RECENT] as const)),
    );

    const result = await backupDesigns({
      organizationId: ORGANIZATION,
      rowSource: new RowsOf([aRow(ORGANIZATION, "design-a")]),
      blobClient,
      now: NOW,
    });

    expect(result.deletedPathnames).toEqual([]);
    expect(blobClient.uploaded[0]?.startsWith(own)).toBe(true);
  });

  it("carries the organization's id in its result", async () => {
    const result = await backupDesigns({
      organizationId: THIRTY,
      rowSource: new RowsOf([]),
      blobClient: new EveryBlobListed(),
      now: NOW,
    });

    expect(result.organizationId).toBe(THIRTY);
  });
});

describe("backupEveryOrganization's run-level legacy step (A-22, R9)", () => {
  const legacyExpired = pathnameOfAge(
    LEGACY_ROOT,
    "2026-07-01T00:00:00.000Z-aaaaaaaa",
  );
  const legacyBoundary = pathnameOfAge(
    LEGACY_ROOT,
    "2026-08-11T03:00:00.000Z-bbbbbbbb",
  );
  const legacyRecent = pathnameOfAge(
    LEGACY_ROOT,
    "2026-08-24T03:00:00.000Z-cccccccc",
  );
  const nestedByOrganization = pathnameOfAge(`${LEGACY_ROOT}3/`, "x");
  const nestedBySubfolder = pathnameOfAge(`${LEGACY_ROOT}sub/`, "x");
  const notAnExport = `${LEGACY_ROOT}2026-07-01T00:00:00.000Z-dddddddd.txt`;
  const foreignExpired = pathnameOfAge(prefixOf(THIRTY), "expired");

  function legacyWorld(): EveryBlobListed {
    return new EveryBlobListed(
      seeded(
        [legacyExpired, EXPIRED],
        [legacyBoundary, AT_THE_BOUNDARY],
        [legacyRecent, RECENT],
        [nestedByOrganization, EXPIRED],
        [nestedBySubfolder, EXPIRED],
        [notAnExport, EXPIRED],
        [foreignExpired, EXPIRED],
      ),
    );
  }

  it("deletes exactly the flat legacy exports older than the retention window", async () => {
    const blobClient = legacyWorld();

    const { outcome } = await runWith({ blobClient });

    expect(outcome.legacyDeletedPathnames).toEqual([legacyExpired]);
    expect(blobClient.deleted).toEqual([legacyExpired]);
    for (const survivor of [
      legacyBoundary,
      legacyRecent,
      nestedByOrganization,
      nestedBySubfolder,
      notAnExport,
      foreignExpired,
    ]) {
      expect(blobClient.holds(survivor)).toBe(true);
    }
  });

  it("lists the legacy root once for the run, and each organization's rotation lists only its own folder", async () => {
    const blobClient = legacyWorld();

    await runWith({
      directory: directoryOf(ACME, BETA),
      blobClient,
    });

    expect(blobClient.listedPrefixes.filter((p) => p === LEGACY_ROOT)).toEqual([
      LEGACY_ROOT,
    ]);
    expect(blobClient.listedPrefixes.sort()).toEqual(
      [prefixOf(ACME.id), prefixOf(BETA.id), LEGACY_ROOT].sort(),
    );
  });

  it("makes a failed legacy step a rotation warning, never an export failure", async () => {
    const blobClient = legacyWorld();
    blobClient.failListingOf = LEGACY_ROOT;

    const { outcome, lines } = await runWith({ blobClient });

    expect(outcome.status).toBe("rotation-failed");
    expect(outcome.errorCode).toBe("BACKUP_ROTATION_FAILED");
    expect(outcome.organizations.map(({ status }) => status)).toEqual(["ok"]);
    expect(lines).toEqual([
      {
        event: "designs-backup-legacy-rotation-failed",
        organizationId: UNRESOLVED_ORGANIZATION,
      },
    ]);
  });

  describe("while exports are failing (a failed backup never leaves fewer recovery points)", () => {
    const failing = new RowsOf([], new Error("connection refused"));

    it("keeps the expired legacy file when one organization's export fails", async () => {
      const blobClient = legacyWorld();

      const { outcome } = await runWith({
        directory: directoryOf(ACME, BETA),
        rowSources: new Map([[BETA.id, failing]]),
        blobClient,
      });

      expect(outcome.status).toBe("export-failed");
      expect(blobClient.holds(legacyExpired)).toBe(true);
      expect(outcome.legacyDeletedPathnames).toEqual([]);
      expect(blobClient.listedPrefixes).not.toContain(LEGACY_ROOT);
    });

    it("keeps the expired legacy file when every export fails", async () => {
      const blobClient = legacyWorld();

      const { outcome } = await runWith({
        directory: directoryOf(ACME, BETA),
        rowSources: new Map([
          [ACME.id, failing],
          [BETA.id, failing],
        ]),
        blobClient,
      });

      expect(outcome.status).toBe("export-failed");
      expect(blobClient.holds(legacyExpired)).toBe(true);
      expect(outcome.legacyDeletedPathnames).toEqual([]);
    });

    it("control: deletes the expired legacy file once every export succeeds", async () => {
      const blobClient = legacyWorld();

      const { outcome } = await runWith({
        directory: directoryOf(ACME, BETA),
        blobClient,
      });

      expect(outcome.status).toBe("ok");
      expect(blobClient.holds(legacyExpired)).toBe(false);
      expect(outcome.legacyDeletedPathnames).toEqual([legacyExpired]);
    });
  });
});

describe("backupEveryOrganization over several organizations (A-24, R11)", () => {
  it("exports each organization to its own folder, once, with its own result", async () => {
    const blobClient = new EveryBlobListed();

    const { outcome } = await runWith({
      directory: directoryOf(ACME, BETA, organizationNamed(THIRTY)),
      blobClient,
    });

    expect(outcome.status).toBe("ok");
    expect(
      outcome.organizations.map(({ organizationId }) => organizationId),
    ).toEqual([ACME.id, BETA.id, THIRTY]);
    expect(
      blobClient.uploaded.map((pathname) => pathname.split("/designs/")[0]),
    ).toEqual([
      "backups/organizations/3",
      "backups/organizations/4",
      "backups/organizations/30",
    ]);
  });

  it("exports a suspended organization too: its designs still need a recovery point", async () => {
    const blobClient = new EveryBlobListed();

    const { outcome } = await runWith({
      directory: directoryOf(ACME, SUSPENDED),
      blobClient,
    });

    expect(
      outcome.organizations.map(({ organizationId }) => organizationId),
    ).toEqual([ACME.id, SUSPENDED.id]);
    expect(outcome.status).toBe("ok");
  });

  it("writes the snapshot and rotates for A when B's export fails, and the run is export-failed", async () => {
    const own = prefixOf(ACME.id);
    const ownExpired = pathnameOfAge(own, "expired");
    const blobClient = new EveryBlobListed(seeded([ownExpired, EXPIRED]));
    const rowSources = new Map<OrganizationId, DesignRowSource>([
      [BETA.id, new RowsOf([], new Error("connection refused"))],
    ]);

    const { outcome } = await runWith({
      directory: directoryOf(ACME, BETA),
      rowSources,
      blobClient,
    });

    const [first, second] = outcome.organizations;
    expect(first).toMatchObject({
      organizationId: ACME.id,
      status: "ok",
      deletedPathnames: [ownExpired],
    });
    expect(second).toMatchObject({
      organizationId: BETA.id,
      status: "export-failed",
      errorCode: "BACKUP_EXPORT_FAILED",
    });
    expect(blobClient.uploaded).toHaveLength(1);
    expect(outcome.status).toBe("export-failed");
    expect(outcome.errorCode).toBe("BACKUP_EXPORT_FAILED");
  });

  it("makes an organization whose row source cannot be made fail alone, not the run", async () => {
    const blobClient = new EveryBlobListed();
    const lines: BackupRunLine[] = [];

    const outcome = await backupEveryOrganization({
      directory: directoryOf(ACME, BETA),
      rowSourceOf: (organization) => {
        if (organization === ACME.id)
          throw new Error("DATABASE_URL is not set");
        return new RowsOf([aRow(organization, "design-a")]);
      },
      blobClient,
      now: NOW,
      report: (line) => lines.push(line),
    });

    expect(outcome.organizations.map(({ status }) => status)).toEqual([
      "export-failed",
      "ok",
    ]);
    expect(outcome.status).toBe("export-failed");
    expect(JSON.stringify(outcome)).not.toContain("DATABASE_URL");
  });

  it("answers export-failed, not ok, for a directory that lists no organization, and writes nothing", async () => {
    const blobClient = new EveryBlobListed(
      seeded([pathnameOfAge(LEGACY_ROOT, "legacy-expired"), EXPIRED]),
    );

    const { outcome, lines } = await runWith({
      directory: directoryOf(),
      blobClient,
    });

    expect(outcome).toMatchObject({
      status: "export-failed",
      errorCode: "BACKUP_EXPORT_FAILED",
      organizations: [],
    });
    expect(blobClient.uploaded).toEqual([]);
    expect(blobClient.deleteCalls).toEqual([]);
    expect(lines).toEqual([
      {
        event: "designs-backup-organizations-unavailable",
        organizationId: UNRESOLVED_ORGANIZATION,
        cause: "none-listed",
      },
    ]);
  });

  it("answers export-failed for a listing that throws, and writes nothing", async () => {
    const blobClient = new EveryBlobListed();

    const { outcome, lines } = await runWith({
      directory: {
        listOrganizations: () => Promise.reject(new Error("directory down")),
      },
      blobClient,
    });

    expect(outcome.status).toBe("export-failed");
    expect(outcome.organizations).toEqual([]);
    expect(blobClient.uploaded).toEqual([]);
    expect(lines).toEqual([
      {
        event: "designs-backup-organizations-unavailable",
        organizationId: UNRESOLVED_ORGANIZATION,
        cause: "list-failed",
      },
    ]);
  });

  it("answers rotation-failed when only one organization's rotation failed", async () => {
    const blobClient = new EveryBlobListed();
    blobClient.failListingOf = prefixOf(BETA.id);

    const { outcome } = await runWith({
      directory: directoryOf(ACME, BETA),
      blobClient,
    });

    expect(outcome.organizations.map(({ status }) => status)).toEqual([
      "ok",
      "rotation-failed",
    ]);
    expect(outcome.status).toBe("rotation-failed");
    expect(outcome.errorCode).toBe("BACKUP_ROTATION_FAILED");
  });

  it("says export-failed rather than rotation-failed when both kinds of failure occur", async () => {
    const blobClient = new EveryBlobListed();
    blobClient.failListingOf = prefixOf(ACME.id);

    const { outcome } = await runWith({
      directory: directoryOf(ACME, BETA),
      rowSources: new Map([[BETA.id, new RowsOf([], new Error("down"))]]),
      blobClient,
    });

    expect(outcome.status).toBe("export-failed");
  });

  it("carries no exception message anywhere in its answer", async () => {
    const secret = "postgres://user:pa55@ep-secret.example/db";
    const { outcome } = await runWith({
      directory: directoryOf(ACME),
      rowSources: new Map([[ACME.id, new RowsOf([], new Error(secret))]]),
    });

    expect(JSON.stringify(outcome)).not.toContain("pa55");
  });
});
