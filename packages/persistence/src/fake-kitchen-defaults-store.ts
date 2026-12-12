import type { FakeCatalogueAvailabilityStore } from "./fake-catalogue-availability-store.js";
import {
  isCountableProbeSet,
  storableDefaultsJsonOf,
} from "./dashboard-store-shapes.js";
import {
  FakeRevisionHead,
  isRevisionShape,
  requireSameOrganization,
  settle,
} from "./fake-dashboard-support.js";
import type { FakeDashboardAuditLedger } from "./fake-dashboard-support.js";
import { FakeHeldDesigns } from "./fake-held-designs.js";
import type { HeldDesignUsage } from "./fake-held-designs.js";
import {
  AVAILABILITY_CHANGED_MEANWHILE,
  CHANGED_MEANWHILE,
  DashboardStoreError,
  NONE_SAVED,
} from "./m10-ports.js";
import type {
  ItemUsageProbe,
  KitchenDefaultsStore,
  KitchenUsageReader,
  KitchenUsageResult,
  ReadKitchenDefaultsResult,
  SaveKitchenDefaultsRequest,
  SaveKitchenDefaultsResult,
} from "./m10-ports.js";
import type { OrganizationId } from "./organization-directory.js";

/** The one `kitchen_defaults` row an organization holds. A row saved with `{}` is saved, and `savedAt` is its mark. */
interface HeldDefaultsRow {
  readonly revision: FakeRevisionHead;
  defaults: unknown;
  savedAt: Date | undefined;
}

/** `kitchen_defaults`, one row per organization: stores over one instance share one database. */
export class FakeKitchenDefaultsTables {
  private readonly rowByOrganization = new Map<
    OrganizationId,
    HeldDefaultsRow
  >();

  /** The organization's row, which exists from the first time anything asks for it. */
  rowOf(organizationId: OrganizationId): HeldDefaultsRow {
    const held = this.rowByOrganization.get(organizationId);
    if (held !== undefined) return held;
    const created = {
      revision: new FakeRevisionHead(),
      defaults: {},
      savedAt: undefined,
    };
    this.rowByOrganization.set(organizationId, created);
    return created;
  }
}

export interface FakeKitchenDefaultsStoreOptions {
  readonly now?: () => Date;
  readonly ledger: FakeDashboardAuditLedger;
  /** The head the defaults save advances with the availability write: the availability fake of the same organization. */
  readonly availability: FakeCatalogueAvailabilityStore;
  /**
   * The saved designs usage counts, of the same organization. A world that also holds a price book passes the table the
   * book's guard reads.
   */
  readonly designs?: FakeHeldDesigns;
  /** Pass another store's `tables` to be a second organization of the same database. */
  readonly tables?: FakeKitchenDefaultsTables;
}

/**
 * In-memory `KitchenDefaultsStore` and `KitchenUsageReader` (ADR 0178). A row saved with `{}` is saved, not `NONE_SAVED`:
 * it holds the revision the next save needs. A save advances the defaults revision and the availability head together,
 * with no row in the availability log; it cannot read the book, so whether an item may be the default is the caller's
 * judgement under the head's compare-and-set. Usage counts the planted designs their client has not deleted, by the
 * items each was planted as using: it reads no probe's facts (a fallback, a set of build ids, a predicate), which only the
 * Neon reader's own tests can exercise.
 */
export class FakeKitchenDefaultsStore
  implements KitchenDefaultsStore, KitchenUsageReader
{
  readonly organizationId: OrganizationId;
  private readonly row: HeldDefaultsRow;
  private readonly designs: FakeHeldDesigns;
  private readonly now: () => Date;
  private readonly ledger: FakeDashboardAuditLedger;
  private readonly availability: FakeCatalogueAvailabilityStore;

  constructor(
    organizationId: OrganizationId,
    {
      now = () => new Date(),
      ledger,
      availability,
      designs = new FakeHeldDesigns(organizationId),
      tables = new FakeKitchenDefaultsTables(),
    }: FakeKitchenDefaultsStoreOptions,
  ) {
    requireSameOrganization(
      organizationId,
      availability,
      "an availability log",
    );
    requireSameOrganization(organizationId, designs, "saved designs");
    this.organizationId = organizationId;
    this.row = tables.rowOf(organizationId);
    this.designs = designs;
    this.now = now;
    this.ledger = ledger;
    this.availability = availability;
  }

  plantDesign(design: HeldDesignUsage): void {
    this.designs.plant(design);
  }

  read(): Promise<ReadKitchenDefaultsResult> {
    return settle("read the kitchen defaults", () => {
      if (this.row.savedAt === undefined) return NONE_SAVED;
      return {
        kind: "saved",
        saved: {
          revision: this.row.revision.current(),
          defaults: structuredClone(this.row.defaults),
          savedAt: new Date(this.row.savedAt),
        },
      };
    });
  }

  async save(
    request: SaveKitchenDefaultsRequest,
  ): Promise<SaveKitchenDefaultsResult> {
    requireSavable(request);
    const staged = await this.ledger.stage({
      operation: "save the kitchen defaults",
      record: request.audit,
      accepts: ["kitchen-defaults-saved"],
      organizationId: this.organizationId,
    });
    if (request.expectedRevision !== this.row.revision.current()) {
      return CHANGED_MEANWHILE;
    }
    if (
      request.expectedAvailabilityRevision !== this.availability.head.current()
    ) {
      return AVAILABILITY_CHANGED_MEANWHILE;
    }
    this.row.defaults = structuredClone(request.defaults);
    this.row.savedAt = this.now();
    const revision = this.row.revision.advance();
    const availabilityRevision = this.availability.head.advance();
    staged.commit();
    return { kind: "ok", revision, availabilityRevision };
  }

  countEach(
    probes: readonly ItemUsageProbe[],
    signal?: AbortSignal,
  ): Promise<KitchenUsageResult> {
    return settle("count the kitchens using an item", () => {
      signal?.throwIfAborted();
      if (!isCountableProbeSet(probes)) {
        throw new DashboardStoreError(
          "count the kitchens using an item",
          "invalid-request",
        );
      }
      const isWalked = probes.some(({ via }) => via === "migrated-design");
      return {
        counts: probes.map(({ item }) => ({
          item,
          designCount: this.designs.countUsing(item),
        })),
        unreadableDesigns: isWalked ? this.designs.countUnreadable() : 0,
      };
    });
  }
}

function requireSavable({
  defaults,
  expectedRevision,
  expectedAvailabilityRevision,
}: SaveKitchenDefaultsRequest): void {
  const isWellFormed =
    isRevisionShape(expectedRevision) &&
    isRevisionShape(expectedAvailabilityRevision) &&
    storableDefaultsJsonOf(defaults) !== undefined;
  if (!isWellFormed) {
    throw new DashboardStoreError(
      "save the kitchen defaults",
      "invalid-request",
    );
  }
}
