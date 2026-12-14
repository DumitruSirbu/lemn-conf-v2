import { EVERY, FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeOrganization,
  OrganizationFilter,
  OrganizationId,
  PresetBackupRow,
  PresetRowSource,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  backupEveryOrganization,
  type BackupBlobClient,
  type BackupEveryOrganizationDeps,
} from "../../../src/lib/server/backup-presets";
import { InMemoryBlobStore } from "../../support/in-memory-blob-store";
import { ACME, BETA, SUSPENDED } from "./organization/directory-for-tests";

/**
 * M18 W6b-15 (decision D8): every listed organization is backed up under its own prefix, rotation never leaves that
 * prefix, and one organization's failure leaves the others exported and makes the run answer failure. Fakes throughout:
 * the directory, the row sources and the blob store.
 */
const NOW = new Date("2026-12-13T03:15:00.000Z");
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const LEGACY_PREFIX = "backups/presets/";

// Organization 30 is the prefix trap: its prefix begins with organization 3's id.
const THIRTY: FakeOrganization = {
  ...BETA,
  id: 30 as OrganizationId,
  slug: "thirty",
};

function prefixOf(organization: { id: OrganizationId }): string {
  return `backups/organizations/${String(organization.id)}/presets/`;
}

function aRow(id: string): PresetBackupRow {
  return {
    id,
    organization_id: "3",
    shape: "L",
    wall_a_mm: 3000,
    wall_b_mm: 2600,
    wall_c_mm: null,
    height_mm: 2600,
    schema_version: 1,
    design_document: {},
    typed_name: null,
    thumbnail_hex: "00",
    thumbnail_type: "image/png",
    status: "published",
    created_at: "2026-11-01T00:00:00.000Z",
    sort_position: null,
    content_revision: 1,
    finish: null,
  };
}

function rowSourceServing(ids: readonly string[]): PresetRowSource {
  const rows = ids.map(aRow);
  return {
    fetchPresetPage: ({ afterId, pageSize }) =>
      Promise.resolve(
        rows
          .filter((row) => afterId === undefined || row.id > afterId)
          .slice(0, pageSize),
      ),
  };
}

const REJECTING_ROW_SOURCE: PresetRowSource = {
  fetchPresetPage: () => Promise.reject(new Error("postgres://user:secret@db")),
};

function idsOfBody(body: string): string[] {
  return body
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => (JSON.parse(line) as { id: string }).id);
}

/** The directory lists these organizations, remembering every filter it was asked with. */
function recordingDirectory(organizations: readonly FakeOrganization[]) {
  const askedFilters: OrganizationFilter[] = [];
  const inner = new FakeOrganizationDirectory({ organizations, domains: [] });
  return {
    askedFilters,
    listOrganizations: (filter: OrganizationFilter) => {
      askedFilters.push(filter);
      return inner.listOrganizations(filter);
    },
  };
}

type RowSources = ReadonlyMap<OrganizationId, PresetRowSource>;

function run(
  overrides: Partial<BackupEveryOrganizationDeps> & {
    blobClient: BackupBlobClient;
  },
  rowSources: RowSources = new Map(),
) {
  return backupEveryOrganization({
    directory: recordingDirectory([ACME, THIRTY]),
    rowSourceOf: (organization) =>
      rowSources.get(organization) ?? rowSourceServing([]),
    now: NOW,
    ...overrides,
  });
}

function plantFiles(
  store: InMemoryBlobStore,
  prefix: string,
  count: number,
  ageOf: (index: number) => number,
): string[] {
  return Array.from({ length: count }, (_, index) => {
    const pathname = `${prefix}file-${String(index).padStart(2, "0")}.ndjson`;
    store.plant(pathname, new Date(NOW.getTime() - ageOf(index)));
    return pathname;
  });
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("backupEveryOrganization writes one export under each organization's own prefix", () => {
  it("exports organizations 3 and 30 each to its own prefix, holding that organization's rows only", async () => {
    const store = new InMemoryBlobStore(() => NOW);

    const result = await run(
      { blobClient: store },
      new Map([
        [ACME.id, rowSourceServing(["a1", "a2", "a3"])],
        [THIRTY.id, rowSourceServing(["t1", "t2", "t3", "t4"])],
      ]),
    );

    const [acmeFile, ...otherAcmeFiles] = store.pathnamesUnder(prefixOf(ACME));
    const [thirtyFile, ...otherThirtyFiles] = store.pathnamesUnder(
      prefixOf(THIRTY),
    );
    expect(store.pathnames()).toHaveLength(2);
    expect([otherAcmeFiles, otherThirtyFiles]).toEqual([[], []]);
    expect(idsOfBody(store.bodyOf(acmeFile ?? ""))).toEqual(["a1", "a2", "a3"]);
    expect(idsOfBody(store.bodyOf(thirtyFile ?? ""))).toEqual([
      "t1",
      "t2",
      "t3",
      "t4",
    ]);
    expect(result).toEqual({
      status: "ok",
      organizations: [
        {
          organizationId: ACME.id,
          status: "ok",
          backupPathname: acmeFile,
          rowCount: 3,
          deletedPathnames: [],
        },
        {
          organizationId: THIRTY.id,
          status: "ok",
          backupPathname: thirtyFile,
          rowCount: 4,
          deletedPathnames: [],
        },
      ],
    });
  });

  it("uploads an organization with no presets as an empty snapshot and still answers ok", async () => {
    const store = new InMemoryBlobStore(() => NOW);

    const result = await run({ blobClient: store });

    expect(result.status).toBe("ok");
    expect(result.organizations.map(({ rowCount }) => rowCount)).toEqual([
      0, 0,
    ]);
    const [file] = store.pathnamesUnder(prefixOf(ACME));
    expect(store.bodyOf(file ?? "")).toBe("\n");
  });

  it("asks the directory for every kind and every status, and backs up a suspended organization too", async () => {
    const store = new InMemoryBlobStore(() => NOW);
    const directory = recordingDirectory([ACME, SUSPENDED]);

    await run({ blobClient: store, directory });

    expect(directory.askedFilters).toEqual([{ kinds: EVERY, statuses: EVERY }]);
    expect(store.pathnamesUnder(prefixOf(SUSPENDED))).toHaveLength(1);
  });
});

describe("backupEveryOrganization rotates inside each organization's own prefix", () => {
  it("keeps 30 of organization 3's 32 files and leaves organization 30's and every legacy file standing", async () => {
    const store = new InMemoryBlobStore(() => NOW);
    const acmePlanted = plantFiles(
      store,
      prefixOf(ACME),
      31,
      (index) => (index + 1) * MINUTE_MS,
    );
    const agedBeyondRetention = () => 20 * DAY_MS;
    const thirtyPlanted = plantFiles(
      store,
      prefixOf(THIRTY),
      3,
      agedBeyondRetention,
    );
    const legacyPlanted = plantFiles(
      store,
      LEGACY_PREFIX,
      3,
      agedBeyondRetention,
    );

    const result = await run({
      blobClient: store,
      directory: recordingDirectory([ACME]),
    });

    const [acmeAnswer] = result.organizations;
    const oldestTwo = acmePlanted.slice(-2).sort();
    expect([...(acmeAnswer?.deletedPathnames ?? [])].sort()).toEqual(oldestTwo);
    expect(store.pathnamesUnder(prefixOf(ACME))).toHaveLength(30);
    expect(store.pathnames()).toEqual(
      expect.arrayContaining([...thirtyPlanted, ...legacyPlanted]),
    );
    expect(store.listedPrefixes).toEqual([prefixOf(ACME)]);
  });

  it("counts retention per organization: each run deletes only its own aged files and never lists the legacy root", async () => {
    const store = new InMemoryBlobStore(() => NOW);
    const [acmeAged] = plantFiles(store, prefixOf(ACME), 1, () => 20 * DAY_MS);
    const [thirtyAged] = plantFiles(
      store,
      prefixOf(THIRTY),
      1,
      () => 20 * DAY_MS,
    );
    const legacyPlanted = plantFiles(
      store,
      LEGACY_PREFIX,
      2,
      () => 20 * DAY_MS,
    );

    const result = await run({ blobClient: store });

    expect(result.organizations.map((entry) => entry.deletedPathnames)).toEqual(
      [[acmeAged], [thirtyAged]],
    );
    expect(store.listedPrefixes).toEqual([prefixOf(ACME), prefixOf(THIRTY)]);
    expect(store.pathnames()).toEqual(expect.arrayContaining(legacyPlanted));
  });

  it("deletes nothing outside its prefix even when the store's listing returns every blob", async () => {
    const store = new InMemoryBlobStore(() => NOW);
    const foreign = [
      ...plantFiles(store, prefixOf(THIRTY), 2, () => 20 * DAY_MS),
      ...plantFiles(store, LEGACY_PREFIX, 2, () => 20 * DAY_MS),
    ];
    const listsEverything: BackupBlobClient = {
      upload: (pathname, body) => store.upload(pathname, body),
      list: () => store.list("backups/"),
      delete: (pathnames) => store.delete(pathnames),
    };

    await run({
      blobClient: listsEverything,
      directory: recordingDirectory([ACME]),
    });

    expect(store.pathnames()).toEqual(expect.arrayContaining(foreign));
    expect(store.deletedPathnames).toEqual([]);
  });
});

describe("backupEveryOrganization: one organization's failure leaves the others exported and fails the run", () => {
  it("exports the others when one row source rejects, and answers export-failed with that organization's own entry", async () => {
    const store = new InMemoryBlobStore(() => NOW);

    const result = await run(
      { blobClient: store },
      new Map([
        [ACME.id, REJECTING_ROW_SOURCE],
        [THIRTY.id, rowSourceServing(["t1"])],
      ]),
    );

    expect(result.status).toBe("export-failed");
    expect(result.errorCode).toBe("BACKUP_EXPORT_FAILED");
    expect(result.organizations.map(({ status }) => status)).toEqual([
      "export-failed",
      "ok",
    ]);
    expect(store.pathnamesUnder(prefixOf(ACME))).toEqual([]);
    expect(store.pathnamesUnder(prefixOf(THIRTY))).toHaveLength(1);
    expect(store.listedPrefixes).toEqual([prefixOf(THIRTY)]);
  });

  it("exports the others when opening one organization's row source throws, as an executor with no connection does", async () => {
    const store = new InMemoryBlobStore(() => NOW);

    const result = await run({
      blobClient: store,
      rowSourceOf: (organization) => {
        if (organization === ACME.id) throw new Error("no DATABASE_URL");
        return rowSourceServing(["t1"]);
      },
    });

    expect(result.status).toBe("export-failed");
    expect(result.organizations).toEqual([
      {
        organizationId: ACME.id,
        status: "export-failed",
        deletedPathnames: [],
        errorCode: "BACKUP_EXPORT_FAILED",
      },
      expect.objectContaining({ organizationId: THIRTY.id, status: "ok" }),
    ]);
    expect(store.pathnamesUnder(prefixOf(THIRTY))).toHaveLength(1);
  });

  it("deletes nothing, aged and legacy files included, when every organization's export fails", async () => {
    const store = new InMemoryBlobStore(() => NOW);
    const planted = [
      ...plantFiles(store, prefixOf(ACME), 31, () => 20 * DAY_MS),
      ...plantFiles(store, prefixOf(THIRTY), 31, () => 20 * DAY_MS),
      ...plantFiles(store, LEGACY_PREFIX, 3, () => 20 * DAY_MS),
    ];

    const result = await run(
      { blobClient: store },
      new Map([
        [ACME.id, REJECTING_ROW_SOURCE],
        [THIRTY.id, REJECTING_ROW_SOURCE],
      ]),
    );

    expect(result.status).toBe("export-failed");
    expect(result.organizations.map(({ status }) => status)).toEqual([
      "export-failed",
      "export-failed",
    ]);
    expect(store.deletedPathnames).toEqual([]);
    expect(store.listedPrefixes).toEqual([]);
    expect([...store.pathnames()].sort()).toEqual([...planted].sort());
  });

  it("answers rotation-failed, exports written, when only a rotation fails", async () => {
    const store = new InMemoryBlobStore(() => NOW);
    const failsToListAcme: BackupBlobClient = {
      upload: (pathname, body) => store.upload(pathname, body),
      list: (prefix) =>
        prefix === prefixOf(ACME)
          ? Promise.reject(new Error("list failed"))
          : store.list(prefix),
      delete: (pathnames) => store.delete(pathnames),
    };

    const result = await run({ blobClient: failsToListAcme });

    expect(result.status).toBe("rotation-failed");
    expect(result.errorCode).toBe("BACKUP_ROTATION_FAILED");
    expect(result.organizations.map(({ status }) => status)).toEqual([
      "rotation-failed",
      "ok",
    ]);
    expect(store.pathnames()).toHaveLength(2);
  });

  it("answers export-failed and writes nothing when the directory lists no organization", async () => {
    const store = new InMemoryBlobStore(() => NOW);

    const result = await run({
      blobClient: store,
      directory: recordingDirectory([]),
    });

    expect(result).toEqual({
      status: "export-failed",
      errorCode: "BACKUP_EXPORT_FAILED",
      organizations: [],
    });
    expect(store.pathnames()).toEqual([]);
  });

  it("answers export-failed and writes nothing when the directory cannot list", async () => {
    const store = new InMemoryBlobStore(() => NOW);

    const result = await run({
      blobClient: store,
      directory: {
        listOrganizations: () => Promise.reject(new Error("connection lost")),
      },
    });

    expect(result.status).toBe("export-failed");
    expect(result.organizations).toEqual([]);
    expect(store.pathnames()).toEqual([]);
  });

  it("writes no error text to the log: an error's message can carry a connection string", async () => {
    const store = new InMemoryBlobStore(() => NOW);

    await run(
      { blobClient: store },
      new Map([[ACME.id, REJECTING_ROW_SOURCE]]),
    );

    const logged = vi
      .mocked(console.error)
      .mock.calls.map((call) => String(call[0]))
      .join("\n");
    expect(logged).toContain('"organizationId":3');
    expect(logged).not.toContain("secret");
  });
});
