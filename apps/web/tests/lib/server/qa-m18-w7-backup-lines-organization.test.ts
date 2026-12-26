import type {
  OrganizationDirectory,
  OrganizationId,
  PresetRowSource,
  PriceDashboardRowSource,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  backupEveryOrganization as backupDesignsOfEveryOrganization,
  type BackupBlobClient,
  type BackupFailureLine,
  type BackupRunLine,
  type DesignRowSource,
} from "@/lib/server/backup-designs";
import {
  backupEveryOrganization as backupPresetsOfEveryOrganization,
  type PresetBackupLine,
} from "@/lib/server/backup-presets";
import {
  backupPriceDashboardOfEveryManufacturer,
  type PriceDashboardBackupLine,
} from "@/lib/server/backup-price-dashboard";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";

import { ACME, BETA } from "./organization/directory-for-tests";

/**
 * M18 W7 B1 (criterion C3.2, closing A1's debt): every line the three backup jobs write names its organization, as a
 * type. A line written before an organization is known, the listing's and the legacy step's, carries
 * `UNRESOLVED_ORGANIZATION`, and no line of a listed organization does. A line whose input names no organization does
 * not compile: the `@ts-expect-error` fixtures below are what the compiler refuses.
 */
const NOW = new Date("2026-12-14T03:00:00.000Z");
const [FIRST, SECOND] = [ACME.id, BETA.id];

let written: Record<string, unknown>[];

beforeEach(() => {
  written = [];
  vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
    for (const part of parts) {
      if (typeof part !== "string") continue;
      try {
        written.push(JSON.parse(part) as Record<string, unknown>);
      } catch {
        // A label that is not a line.
      }
    }
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function linesNaming(organization: unknown): Record<string, unknown>[] {
  return written.filter((line) => line.organizationId === organization);
}

function listing(
  ids: readonly OrganizationId[],
): Pick<OrganizationDirectory, "listOrganizations"> {
  return {
    listOrganizations: () =>
      Promise.resolve(
        ids.map((id) => ({ ...ACME, id, slug: `org-${String(id)}` })),
      ),
  };
}

const throwingListing: Pick<OrganizationDirectory, "listOrganizations"> = {
  listOrganizations: () => Promise.reject(new Error("directory down")),
};

async function drain(body: ReadableStream<Uint8Array>): Promise<void> {
  const reader = body.getReader();
  for (;;) {
    const { done } = await reader.read();
    if (done) return;
  }
}

/** A blob store that takes every upload and lists nothing, unless told its listing fails. */
function blobs(options: { failListing?: boolean } = {}): BackupBlobClient {
  return {
    async upload(_pathname, body) {
      await drain(body);
    },
    list: () =>
      options.failListing
        ? Promise.reject(new Error("the store is down"))
        : Promise.resolve([]),
    delete: () => Promise.resolve(),
  };
}

describe("the designs backup's lines", () => {
  const honest: DesignRowSource = {
    fetchDesignPage: () => Promise.resolve([]),
  };
  const failing: DesignRowSource = {
    fetchDesignPage: () => Promise.reject(new Error("down")),
  };

  function run(
    directory: Pick<OrganizationDirectory, "listOrganizations">,
    options: {
      rowSourceOf?: (organization: OrganizationId) => DesignRowSource;
      blobClient?: BackupBlobClient;
    } = {},
  ) {
    const runLines: BackupRunLine[] = [];
    return backupDesignsOfEveryOrganization({
      directory,
      rowSourceOf: options.rowSourceOf ?? (() => honest),
      blobClient: options.blobClient ?? blobs(),
      now: NOW,
      report: (line) => runLines.push(line),
    }).then((outcome) => ({ outcome, runLines }));
  }

  it("names the organization on every line the designs backup writes for a listed organization, and 'unresolved' on no such line", async () => {
    await run(listing([FIRST, SECOND]), {
      rowSourceOf: (organization) =>
        organization === FIRST ? failing : honest,
      blobClient: blobs({ failListing: true }),
    });

    expect(written.length).toBeGreaterThan(0);
    for (const line of written) {
      expect([FIRST, SECOND]).toContain(line.organizationId);
    }
    expect(linesNaming(FIRST).map(({ stage }) => stage)).toContain("export");
    expect(linesNaming(SECOND).map(({ stage }) => stage)).toEqual(["rotation"]);
    expect(linesNaming(UNRESOLVED_ORGANIZATION)).toEqual([]);
  });

  it.each([
    ["names none", listing([]), "none-listed"],
    ["cannot be listed", throwingListing, "list-failed"],
  ])(
    "marks the line written because the listing %s as 'unresolved'",
    async (_case, directory, cause) => {
      const { runLines } = await run(directory);

      expect(runLines).toEqual([
        {
          event: "designs-backup-organizations-unavailable",
          organizationId: UNRESOLVED_ORGANIZATION,
          cause,
        },
      ]);
    },
  );

  it("marks the legacy step's failure line as 'unresolved', since it belongs to no listed organization", async () => {
    const legacyListFails: BackupBlobClient = {
      ...blobs(),
      list: (prefix) =>
        prefix === "backups/designs/"
          ? Promise.reject(new Error("the store is down"))
          : Promise.resolve([]),
    };

    const { runLines } = await run(listing([FIRST]), {
      blobClient: legacyListFails,
    });

    expect(runLines).toEqual([
      {
        event: "designs-backup-legacy-rotation-failed",
        organizationId: UNRESOLVED_ORGANIZATION,
      },
    ]);
  });

  it("is a type error to write a line that names no organization", () => {
    const writesWithoutOrganization = (): void => {
      // @ts-expect-error `organizationId` is required on a run line, so this does not compile.
      const run: BackupRunLine = {
        event: "designs-backup-legacy-rotation-failed",
      };
      // @ts-expect-error `organizationId` is required on a stage line, so this does not compile.
      const stage: BackupFailureLine = {
        stage: "export",
        code: "BACKUP_EXPORT_FAILED",
        errorName: "Error",
      };
      void [run, stage];
    };

    expect(typeof writesWithoutOrganization).toBe("function");
  });
});

describe("the presets backup's lines", () => {
  const honest: PresetRowSource = {
    fetchPresetPage: () => Promise.resolve([]),
  };

  function run(
    directory: Pick<OrganizationDirectory, "listOrganizations">,
    rowSourceOf: (organization: OrganizationId) => PresetRowSource = () =>
      honest,
  ) {
    return backupPresetsOfEveryOrganization({
      directory,
      rowSourceOf,
      blobClient: blobs(),
      now: NOW,
    });
  }

  it("names the organization on every line the presets backup writes for a listed organization, and 'unresolved' on no such line", async () => {
    await run(listing([FIRST, SECOND]), (organization) => {
      if (organization === FIRST) {
        return { fetchPresetPage: () => Promise.reject(new Error("down")) };
      }
      return honest;
    });

    expect(linesNaming(FIRST).map(({ stage }) => stage)).toEqual(["export"]);
    expect(written).toHaveLength(1);
  });

  it.each([
    ["names none", listing([]), "none-listed"],
    ["cannot be listed", throwingListing, "list-failed"],
  ])(
    "marks the line written because the listing %s as 'unresolved', and no other line",
    async (_case, directory, cause) => {
      await run(directory);

      expect(written).toEqual([
        expect.objectContaining({
          stage: "directory",
          organizationId: UNRESOLVED_ORGANIZATION,
          cause,
        }),
      ]);
    },
  );

  it("is a type error to write a line that names no organization", () => {
    const writesWithoutOrganization = (): void => {
      // @ts-expect-error `organizationId` is required, so this does not compile.
      const line: PresetBackupLine = { stage: "export", errorName: "Error" };
      void line;
    };

    expect(typeof writesWithoutOrganization).toBe("function");
  });
});

describe("the price dashboard backup's lines", () => {
  function honestRowSource(): PriceDashboardRowSource {
    const singleton = () => Promise.resolve({ revision: "1" });
    return {
      fetchVersionPage: () => Promise.resolve([]),
      fetchAvailabilityChangePage: () => Promise.resolve([]),
      fetchAvailabilityHead: singleton,
      fetchKitchenDefaults: singleton,
      fetchTranslationDraft: singleton,
      fetchTranslationVersionPage: () => Promise.resolve([]),
      fetchOrganizationSettings: singleton,
      findUnauditedTranslationVersions: () => Promise.resolve([]),
    } as unknown as PriceDashboardRowSource;
  }

  function run(
    directory: Pick<OrganizationDirectory, "listOrganizations">,
    options: {
      failingOrganization?: OrganizationId;
      blobClient?: BackupBlobClient;
    } = {},
  ) {
    return backupPriceDashboardOfEveryManufacturer({
      directory,
      rowSourceOf: (organization) =>
        organization === options.failingOrganization
          ? ({
              ...honestRowSource(),
              fetchAvailabilityHead: () => Promise.reject(new Error("down")),
            } as unknown as PriceDashboardRowSource)
          : honestRowSource(),
      blobClient: options.blobClient ?? blobs(),
      now: NOW,
    });
  }

  it("names the organization on every line the price dashboard backup writes for a listed organization, and 'unresolved' on no such line", async () => {
    await run(listing([FIRST, SECOND]), {
      failingOrganization: FIRST,
      blobClient: blobs({ failListing: true }),
    });

    expect(written.length).toBeGreaterThan(0);
    for (const line of written) {
      expect([FIRST, SECOND]).toContain(line.organizationId);
    }
    expect(linesNaming(FIRST).map(({ stage }) => stage)).toContain("export");
    expect(linesNaming(SECOND).map(({ stage }) => stage)).toEqual([
      "rotation",
      "organization",
    ]);
    expect(linesNaming(UNRESOLVED_ORGANIZATION)).toEqual([]);
  });

  it.each([
    ["names none", listing([]), "none-listed"],
    ["cannot be listed", throwingListing, "list-failed"],
  ])(
    "marks the line written because the listing %s as 'unresolved', and no other line",
    async (_case, directory, cause) => {
      await run(directory);

      expect(written).toEqual([
        {
          operation: "backup-price-dashboard",
          stage: "organizations",
          organizationId: UNRESOLVED_ORGANIZATION,
          cause,
        },
      ]);
    },
  );

  it("is a type error to write a line that names no organization", () => {
    const writesWithoutOrganization = (): void => {
      // @ts-expect-error `organizationId` is required, so this does not compile.
      const line: PriceDashboardBackupLine = {
        stage: "organizations",
        cause: "none-listed",
      };
      void line;
    };

    expect(typeof writesWithoutOrganization).toBe("function");
  });
});
