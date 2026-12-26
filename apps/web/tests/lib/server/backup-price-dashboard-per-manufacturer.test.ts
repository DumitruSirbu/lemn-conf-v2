import { EVERY, FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeOrganization,
  Organization,
  OrganizationDirectory,
  OrganizationFilter,
  OrganizationId,
} from "@lemnaria/persistence";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  TRANSLATION_AUDIT_CHECK_FAILED,
  TRANSLATION_AUDIT_MISMATCH,
  backupPriceDashboardOfEveryManufacturer,
  type BackupBlobClient,
  type BackupBlobInfo,
  type PriceDashboardRowSource,
} from "../../../src/lib/server/backup-price-dashboard";
import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
  LEMNARIA_ORGANIZATION,
} from "../../support/test-organizations";
import { ACME, BETA, SUSPENDED } from "./organization/directory-for-tests";

// W6a-16: the price-dashboard backup runs once per manufacturer. Every directory here lists test organizations only
// (ids of 3 and up); organization 2 is never listed, and a tripwire proves the run never touched it.

const NOW = new Date("2026-11-11T03:45:00.000Z");
const A_DAY_MS = 24 * 60 * 60 * 1000;
const CONSUMER = {
  ...ACME,
  id: 6 as OrganizationId,
  slug: "consumer",
  kind: "consumer",
} as const;
const MANUFACTURER_FILTER: OrganizationFilter = {
  kinds: ["manufacturer"],
  statuses: EVERY,
};

function prefixOf(organization: OrganizationId): string {
  return `backups/organizations/${String(organization)}/price-dashboard/`;
}

function directoryOf(
  organizations: readonly FakeOrganization[],
): OrganizationDirectory {
  return new FakeOrganizationDirectory({ organizations, domains: [] });
}

/** A source whose every row names its organization, so a file shows whose rows it holds. */
function rowSourceFor(
  organization: OrganizationId,
  failure?: Error,
): PriceDashboardRowSource {
  const marker = `rows-of-${String(organization)}`;
  const organizationId = String(organization);
  return {
    fetchVersionPage: () =>
      Promise.resolve([
        {
          id: marker,
          organization_id: organizationId,
          sequence_number: "1",
          label: marker,
          note: "",
          book: {},
          change_summary: [],
          change_count: 0,
          published_at: "2026-11-01T00:00:00.000Z",
          published_by_account_id: "account-1",
        },
      ]),
    fetchAvailabilityChangePage: () => Promise.resolve([]),
    fetchAvailabilityHead: () =>
      failure
        ? Promise.reject(failure)
        : Promise.resolve({ organization_id: organizationId, revision: "1" }),
    fetchKitchenDefaults: () =>
      Promise.resolve({
        organization_id: organizationId,
        revision: "1",
        defaults: { marker },
        saved_at: "2026-11-02T00:00:00.000Z",
        saved_by_account_id: null,
      }),
    fetchTranslationDraft: () =>
      Promise.resolve({
        organization_id: organizationId,
        revision: "1",
        changes: {},
        base_sequence_number: null,
        updated_at: "2026-11-04T00:00:00.000Z",
        updated_by_account_id: null,
      }),
    fetchTranslationVersionPage: () => Promise.resolve([]),
    fetchOrganizationSettings: () =>
      Promise.resolve({
        organization_id: organizationId,
        locales: ["ro"],
        default_locale: "ro",
        display_name: marker,
        notification_address: `${marker}@example.test`,
        uses_deployment_notification_address: false,
        uses_deployment_shop_phone: false,
        uses_deployment_origin: false,
      }),
    findUnauditedTranslationVersions: () => Promise.resolve([]),
  };
}

/** One shared Blob store that records every pathname and prefix it was asked about. */
class SharedBlobStore implements BackupBlobClient {
  readonly uploads = new Map<string, string>();
  readonly listedPrefixes: string[] = [];
  readonly deleted: string[] = [];
  private readonly blobs = new Map<string, BackupBlobInfo>();

  constructor(
    seed: readonly BackupBlobInfo[] = [],
    private readonly behaviour: {
      truncateUnder?: string;
      failListUnder?: string;
    } = {},
  ) {
    for (const blob of seed) this.blobs.set(blob.pathname, blob);
  }

  async upload(
    pathname: string,
    body: ReadableStream<Uint8Array>,
  ): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value);
      if (
        this.behaviour.truncateUnder !== undefined &&
        pathname.startsWith(this.behaviour.truncateUnder)
      ) {
        await reader.cancel();
        break;
      }
    }
    this.uploads.set(pathname, text);
    this.blobs.set(pathname, { pathname, uploadedAt: NOW });
  }

  list(prefix: string): Promise<BackupBlobInfo[]> {
    this.listedPrefixes.push(prefix);
    if (prefix === this.behaviour.failListUnder) {
      return Promise.reject(new Error("list refused"));
    }
    return Promise.resolve(
      [...this.blobs.values()].filter((blob) =>
        blob.pathname.startsWith(prefix),
      ),
    );
  }

  delete(pathnames: string[]): Promise<void> {
    this.deleted.push(...pathnames);
    for (const pathname of pathnames) this.blobs.delete(pathname);
    return Promise.resolve();
  }

  holds(pathname: string): boolean {
    return this.blobs.has(pathname);
  }

  uploadsUnder(prefix: string): string[] {
    return [...this.uploads.keys()].filter((path) => path.startsWith(prefix));
  }

  everyPathnameAsked(): string[] {
    return [...this.uploads.keys(), ...this.listedPrefixes, ...this.deleted];
  }
}

function oldBlob(pathname: string, ageInDays: number): BackupBlobInfo {
  return {
    pathname,
    uploadedAt: new Date(NOW.getTime() - ageInDays * A_DAY_MS),
  };
}

/** Records the organizations a run made a source for, and refuses to make one for organization 2. */
function recordingSourceMaker(
  failures: ReadonlyMap<OrganizationId, Error | "cannot-be-made"> = new Map(),
) {
  const madeFor: OrganizationId[] = [];
  return {
    madeFor,
    rowSourceOf: (organization: OrganizationId): PriceDashboardRowSource => {
      madeFor.push(organization);
      const failure = failures.get(organization);
      if (failure === "cannot-be-made") throw new Error("no connection");
      return rowSourceFor(organization, failure);
    },
  };
}

function silenceConsoleError() {
  return vi.spyOn(console, "error").mockImplementation(() => undefined);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("backupPriceDashboardOfEveryManufacturer", () => {
  it("asks the directory for exactly every manufacturer of every status", async () => {
    const asked: OrganizationFilter[] = [];
    const inner = directoryOf([ACME]);
    const directory = {
      listOrganizations: (filter: OrganizationFilter) => {
        asked.push(filter);
        return inner.listOrganizations(filter);
      },
    };

    await backupPriceDashboardOfEveryManufacturer({
      directory,
      rowSourceOf: recordingSourceMaker().rowSourceOf,
      blobClient: new SharedBlobStore(),
      now: NOW,
    });

    expect(asked).toEqual([MANUFACTURER_FILTER]);
  });

  it("gives each manufacturer its own prefix and its own rows, in id order whatever order the directory lists", async () => {
    const blobClient = new SharedBlobStore();
    const maker = recordingSourceMaker();
    const unorderedListing: Pick<OrganizationDirectory, "listOrganizations"> = {
      listOrganizations: () =>
        Promise.resolve([BETA, ACME] satisfies Organization[]),
    };

    const run = await backupPriceDashboardOfEveryManufacturer({
      directory: unorderedListing,
      rowSourceOf: maker.rowSourceOf,
      blobClient,
      now: NOW,
    });

    expect(maker.madeFor).toEqual([ACME_ORGANIZATION, BETA_ORGANIZATION]);
    expect(run.status).toBe("ok");
    expect(
      run.organizations.map(({ organizationId }) => organizationId),
    ).toEqual([ACME_ORGANIZATION, BETA_ORGANIZATION]);
    for (const organization of [ACME_ORGANIZATION, BETA_ORGANIZATION]) {
      const files = blobClient.uploadsUnder(prefixOf(organization));
      expect(files).toHaveLength(1);
      const text = blobClient.uploads.get(files[0] ?? "") ?? "";
      expect(text).toContain(`rows-of-${String(organization)}`);
      const otherOrganization =
        organization === ACME_ORGANIZATION
          ? BETA_ORGANIZATION
          : ACME_ORGANIZATION;
      expect(text).not.toContain(`rows-of-${String(otherOrganization)}`);
    }
    expect(blobClient.listedPrefixes).toEqual([
      prefixOf(ACME_ORGANIZATION),
      prefixOf(BETA_ORGANIZATION),
    ]);
  });

  it("writes a record of every table that says whose it is, so a file moved out of its folder still names its organization (M18 W7 D4)", async () => {
    const blobClient = new SharedBlobStore();

    await backupPriceDashboardOfEveryManufacturer({
      directory: directoryOf([ACME, BETA]),
      rowSourceOf: recordingSourceMaker().rowSourceOf,
      blobClient,
      now: NOW,
    });

    for (const organization of [ACME_ORGANIZATION, BETA_ORGANIZATION]) {
      const [pathname] = blobClient.uploadsUnder(prefixOf(organization));
      const records = (blobClient.uploads.get(pathname ?? "") ?? "")
        .split("\n")
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as { table: string; row: object });
      expect(records.map(({ table }) => table)).toEqual([
        "price_book_versions",
        "catalogue_availability_head",
        "kitchen_defaults",
        "translation_draft",
        "organization_settings",
      ]);
      for (const { row } of records) {
        expect(row).toHaveProperty("organization_id", String(organization));
      }
    }
  });

  it("puts exactly one settings row in each file, the organization's own, while the other organization has a row too (M23 W2 S8)", async () => {
    const blobClient = new SharedBlobStore();

    await backupPriceDashboardOfEveryManufacturer({
      directory: directoryOf([ACME, BETA]),
      rowSourceOf: recordingSourceMaker().rowSourceOf,
      blobClient,
      now: NOW,
    });

    for (const organization of [ACME_ORGANIZATION, BETA_ORGANIZATION]) {
      const [pathname] = blobClient.uploadsUnder(prefixOf(organization));
      const settings = (blobClient.uploads.get(pathname ?? "") ?? "")
        .split("\n")
        .filter((line) => line.length > 0)
        .map(
          (line) =>
            JSON.parse(line) as {
              table: string;
              row: { organization_id: string; display_name: string };
            },
        )
        .filter(({ table }) => table === "organization_settings");
      expect(settings).toHaveLength(1);
      expect(settings[0]?.row).toMatchObject({
        organization_id: String(organization),
        display_name: `rows-of-${String(organization)}`,
      });
    }
  });

  it("backs up a suspended manufacturer, leaves a consumer out, and never touches organization 2", async () => {
    const blobClient = new SharedBlobStore();
    const maker = recordingSourceMaker();

    const run = await backupPriceDashboardOfEveryManufacturer({
      directory: directoryOf([ACME, SUSPENDED, CONSUMER]),
      rowSourceOf: maker.rowSourceOf,
      blobClient,
      now: NOW,
    });

    expect(maker.madeFor).toEqual([ACME_ORGANIZATION, SUSPENDED.id]);
    expect(maker.madeFor).not.toContain(LEMNARIA_ORGANIZATION);
    expect(run.status).toBe("ok");
    expect(
      blobClient.everyPathnameAsked().filter((path) => path.includes("/2/")),
    ).toEqual([]);
    expect(blobClient.uploadsUnder(prefixOf(CONSUMER.id))).toEqual([]);
  });

  it("rotates organization 3 under its own prefix only, never under 30 and never the root-level files", async () => {
    const own = oldBlob(`${prefixOf(ACME_ORGANIZATION)}old.ndjson`, 40);
    const neighbour = oldBlob(
      `${prefixOf(30 as OrganizationId)}old.ndjson`,
      40,
    );
    const rootLevel = oldBlob("backups/price-dashboard/old.ndjson", 40);
    const blobClient = new SharedBlobStore([own, neighbour, rootLevel]);

    const run = await backupPriceDashboardOfEveryManufacturer({
      directory: directoryOf([ACME]),
      rowSourceOf: recordingSourceMaker().rowSourceOf,
      blobClient,
      now: NOW,
    });

    expect(blobClient.listedPrefixes).toEqual([prefixOf(ACME_ORGANIZATION)]);
    expect(blobClient.deleted).toEqual([own.pathname]);
    expect(run.organizations[0]?.deletedPathnames).toEqual([own.pathname]);
    expect(blobClient.holds(neighbour.pathname)).toBe(true);
    expect(blobClient.holds(rootLevel.pathname)).toBe(true);
  });

  it("reports the translation cross-check per organization, names the one it found something in, and never changes the run's answer", async () => {
    const consoleError = silenceConsoleError();
    const maker = recordingSourceMaker();
    const rowSourceOf = (organization: OrganizationId) => ({
      ...maker.rowSourceOf(organization),
      findUnauditedTranslationVersions: () =>
        Promise.resolve(organization === ACME_ORGANIZATION ? ["2"] : []),
    });

    const run = await backupPriceDashboardOfEveryManufacturer({
      directory: directoryOf([ACME, BETA]),
      rowSourceOf,
      blobClient: new SharedBlobStore(),
      now: NOW,
    });

    expect(run.status).toBe("ok");
    const [acme, beta] = run.organizations;
    expect(acme).toMatchObject({
      organizationId: ACME_ORGANIZATION,
      status: "ok",
      translationAuditCode: TRANSLATION_AUDIT_MISMATCH,
    });
    expect(beta).toMatchObject({
      organizationId: BETA_ORGANIZATION,
      status: "ok",
    });
    expect(beta).not.toHaveProperty("translationAuditCode");
    expect(consoleError.mock.calls.map(([line]) => String(line))).toContain(
      JSON.stringify({
        operation: "backup-price-dashboard",
        stage: "organization",
        organizationId: ACME_ORGANIZATION,
        status: "ok",
        translationAuditCode: TRANSLATION_AUDIT_MISMATCH,
      }),
    );
  });

  describe("one organization failing", () => {
    const FAILING = ACME_ORGANIZATION;

    const scenarios: [
      string,
      {
        failures?: ReadonlyMap<OrganizationId, Error | "cannot-be-made">;
        truncateUnder?: string;
      },
    ][] = [
      [
        "its row source cannot be made",
        { failures: new Map([[FAILING, "cannot-be-made" as const]]) },
      ],
      [
        "its export throws",
        { failures: new Map([[FAILING, new Error("read failed")]]) },
      ],
      [
        "its upload ends before the walk does",
        { truncateUnder: prefixOf(FAILING) },
      ],
    ];

    it.each(scenarios)(
      "still backs up the next one, reports both by id and answers export-failed when %s",
      async (_label, scenario) => {
        const consoleError = silenceConsoleError();
        const blobClient = new SharedBlobStore([], {
          ...(scenario.truncateUnder === undefined
            ? {}
            : { truncateUnder: scenario.truncateUnder }),
        });
        const maker = recordingSourceMaker(scenario.failures);

        const run = await backupPriceDashboardOfEveryManufacturer({
          directory: directoryOf([ACME, BETA]),
          rowSourceOf: maker.rowSourceOf,
          blobClient,
          now: NOW,
        });

        expect(run.status).toBe("export-failed");
        expect(run.errorCode).toBe("BACKUP_EXPORT_FAILED");
        const [failed, backedUp] = run.organizations;
        expect(failed).toMatchObject({
          organizationId: FAILING,
          status: "export-failed",
          errorCode: "BACKUP_EXPORT_FAILED",
        });
        expect(backedUp).toMatchObject({
          organizationId: BETA_ORGANIZATION,
          status: "ok",
        });
        expect(blobClient.uploadsUnder(prefixOf(BETA_ORGANIZATION))).toEqual([
          backedUp?.backupPathname,
        ]);
        expect(blobClient.listedPrefixes).toContain(
          prefixOf(BETA_ORGANIZATION),
        );
        const lines = consoleError.mock.calls.map(
          ([line]) => JSON.parse(String(line)) as unknown,
        );
        expect(lines).toContainEqual(
          expect.objectContaining({
            operation: "backup-price-dashboard",
            stage: "organization",
            organizationId: FAILING,
            status: "export-failed",
          }),
        );
      },
    );

    it("deletes nothing under any pathname when every organization's own export failed, though each holds a blob old enough to prune", async () => {
      silenceConsoleError();
      const expired = [ACME_ORGANIZATION, BETA_ORGANIZATION].map(
        (organization) => oldBlob(`${prefixOf(organization)}old.ndjson`, 40),
      );
      const blobClient = new SharedBlobStore(expired);
      const failures = new Map<OrganizationId, Error | "cannot-be-made">([
        [ACME_ORGANIZATION, new Error("read failed")],
        [BETA_ORGANIZATION, "cannot-be-made"],
      ]);
      const maker = recordingSourceMaker(failures);

      const run = await backupPriceDashboardOfEveryManufacturer({
        directory: directoryOf([ACME, BETA]),
        rowSourceOf: maker.rowSourceOf,
        blobClient,
        now: NOW,
      });

      expect(maker.madeFor).toEqual([ACME_ORGANIZATION, BETA_ORGANIZATION]);
      expect(run.organizations.map(({ status }) => status)).toEqual([
        "export-failed",
        "export-failed",
      ]);
      expect(blobClient.deleted).toEqual([]);
      for (const blob of expired)
        expect(blobClient.holds(blob.pathname)).toBe(true);
    });

    it("reports the cross-check as not run for an organization whose row source cannot be made", async () => {
      silenceConsoleError();

      const run = await backupPriceDashboardOfEveryManufacturer({
        directory: directoryOf([ACME]),
        rowSourceOf: recordingSourceMaker(
          new Map([[ACME_ORGANIZATION, "cannot-be-made" as const]]),
        ).rowSourceOf,
        blobClient: new SharedBlobStore(),
        now: NOW,
      });

      expect(run.organizations[0]?.translationAuditCode).toBe(
        TRANSLATION_AUDIT_CHECK_FAILED,
      );
    });

    it("answers rotation-failed when only one organization's rotation failed, and the other is done", async () => {
      silenceConsoleError();
      const blobClient = new SharedBlobStore([], {
        failListUnder: prefixOf(ACME_ORGANIZATION),
      });

      const run = await backupPriceDashboardOfEveryManufacturer({
        directory: directoryOf([ACME, BETA]),
        rowSourceOf: recordingSourceMaker().rowSourceOf,
        blobClient,
        now: NOW,
      });

      expect(run.status).toBe("rotation-failed");
      expect(run.organizations.map(({ status }) => status)).toEqual([
        "rotation-failed",
        "ok",
      ]);
    });
  });

  describe("a directory that names no one", () => {
    it("answers export-failed and writes nothing when it lists no manufacturer", async () => {
      silenceConsoleError();
      const blobClient = new SharedBlobStore();
      const maker = recordingSourceMaker();

      const run = await backupPriceDashboardOfEveryManufacturer({
        directory: directoryOf([CONSUMER]),
        rowSourceOf: maker.rowSourceOf,
        blobClient,
        now: NOW,
      });

      expect(run).toEqual({
        status: "export-failed",
        errorCode: "BACKUP_EXPORT_FAILED",
        organizations: [],
      });
      expect(maker.madeFor).toEqual([]);
      expect(blobClient.everyPathnameAsked()).toEqual([]);
    });

    it("answers export-failed and writes nothing when the listing fails", async () => {
      silenceConsoleError();
      const blobClient = new SharedBlobStore();
      const maker = recordingSourceMaker();

      const run = await backupPriceDashboardOfEveryManufacturer({
        directory: {
          listOrganizations: () => Promise.reject(new Error("no connection")),
        },
        rowSourceOf: maker.rowSourceOf,
        blobClient,
        now: NOW,
      });

      expect(run.status).toBe("export-failed");
      expect(run.organizations).toEqual([]);
      expect(maker.madeFor).toEqual([]);
      expect(blobClient.everyPathnameAsked()).toEqual([]);
    });
  });
});
