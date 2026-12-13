import { isMintedId } from "./dashboard-store-shapes.js";
import type { FakeCatalogueAvailabilityStore } from "./fake-catalogue-availability-store.js";
import {
  isRevisionAhead,
  isRevisionShape,
  requireSameOrganization,
  settle,
} from "./fake-dashboard-support.js";
import type { FakePriceBookStore } from "./fake-price-book-store.js";
import {
  DashboardStoreError,
  NEVER_RECORDED,
  REVISION_AHEAD,
  UNKNOWN_VERSION,
} from "./m10-ports.js";
import type {
  AcknowledgedPrices,
  PriceNoticeStore,
  ReadAcknowledgedPricesResult,
  RecordAcknowledgedPricesResult,
} from "./m10-ports.js";
import type { DashboardStoreOperation } from "./m10-ports.js";
import type { OrganizationId } from "./organization-directory.js";
import { isActionableDesignId } from "./staff-kitchen-actions-store.js";

/** A row of `design_price_notices`, stamped with the organization whose store wrote it. */
export interface HeldNotice {
  readonly organizationId: OrganizationId;
  readonly pair: AcknowledgedPrices;
}

/**
 * `design_price_notices`, one row per global `design_id` (ADR 0197 d10): the key is a server-minted random id and stays
 * global, so a design id another organization holds is occupied for every store over the same tables.
 */
export class FakePriceNoticeTables {
  readonly markers = new Map<string, HeldNotice>();

  /** Test reading, as the owner credential could read it: the row under `designId`, whichever organization holds it. */
  rawMarker(designId: string): HeldNotice | undefined {
    const held = this.markers.get(designId);
    return held === undefined
      ? undefined
      : { organizationId: held.organizationId, pair: { ...held.pair } };
  }
}

export interface FakePriceNoticeStoreOptions {
  /** Where the versions an acknowledgement may name are read from: the price book of the same organization. */
  readonly priceBook: FakePriceBookStore;
  /** Where the availability head an acknowledgement may not be ahead of is read from: the same organization's. */
  readonly availability: FakeCatalogueAvailabilityStore;
  /** Pass another store's `tables` to be a second organization of the same database. */
  readonly tables?: FakePriceNoticeTables;
}

/**
 * In-memory `PriceNoticeStore` for one organization, with the contract the Neon store must honour: one marker per
 * design, across every organization (the key is global); a design another organization holds reads as never recorded,
 * and a first open or an acknowledgement of it writes nothing and is the store's `unexpected-answer`, as the Neon
 * store's guarded write that lands no row for this organization is (M18 F-8; which answer an acknowledgement owes is
 * the coordinator's question Q8). A first open records its pair only when the design has none and never overwrites;
 * an acknowledgement is judged against the versions and the availability head in the same turn it writes (an unknown
 * version is `unknown-version`, a revision greater than the head's is `revision-ahead`, the version judged first) and
 * replaces any marker the design holds; a refusal writes nothing. There is no audit row: the marker is a customer's
 * write. Whether the caller may edit the design is the route's. A first open's pair is not judged: it is the server's
 * own current one.
 */
export class FakePriceNoticeStore implements PriceNoticeStore {
  readonly organizationId: OrganizationId;
  private readonly tables: FakePriceNoticeTables;
  private readonly priceBook: FakePriceBookStore;
  private readonly availability: FakeCatalogueAvailabilityStore;

  constructor(
    organizationId: OrganizationId,
    {
      priceBook,
      availability,
      tables = new FakePriceNoticeTables(),
    }: FakePriceNoticeStoreOptions,
  ) {
    requireSameOrganization(organizationId, priceBook, "a price book");
    requireSameOrganization(
      organizationId,
      availability,
      "an availability log",
    );
    this.organizationId = organizationId;
    this.tables = tables;
    this.priceBook = priceBook;
    this.availability = availability;
  }

  readAcknowledged(designId: string): Promise<ReadAcknowledgedPricesResult> {
    return settle("read a design's acknowledged prices", () => {
      requireDesignId(designId, "read a design's acknowledged prices");
      const held = this.markerOfThisOrganization(designId);
      return held === undefined
        ? NEVER_RECORDED
        : { kind: "recorded", acknowledged: { ...held } };
    });
  }

  recordIfAbsent(designId: string, pair: AcknowledgedPrices): Promise<void> {
    const operation = "record a design's first-open prices";
    return settle(operation, () => {
      requireWritable(designId, pair, operation);
      if (this.isHeldByAnotherOrganization(designId)) {
        throw new DashboardStoreError(operation, "unexpected-answer");
      }
      if (!this.tables.markers.has(designId)) this.stamp(designId, pair);
    });
  }

  recordAcknowledged(
    designId: string,
    pair: AcknowledgedPrices,
  ): Promise<RecordAcknowledgedPricesResult> {
    const operation = "record a design's acknowledged prices";
    return settle(operation, () => {
      requireWritable(designId, pair, operation);
      if (!this.priceBook.hasHeldVersion(pair.versionId))
        return UNKNOWN_VERSION;
      if (
        isRevisionAhead(
          pair.availabilityRevision,
          this.availability.head.current(),
        )
      ) {
        return REVISION_AHEAD;
      }
      if (this.isHeldByAnotherOrganization(designId)) {
        throw new DashboardStoreError(operation, "unexpected-answer");
      }
      this.stamp(designId, pair);
      return { kind: "ok" };
    });
  }

  private markerOfThisOrganization(
    designId: string,
  ): AcknowledgedPrices | undefined {
    const held = this.tables.markers.get(designId);
    return held?.organizationId === this.organizationId ? held.pair : undefined;
  }

  private isHeldByAnotherOrganization(designId: string): boolean {
    const held = this.tables.markers.get(designId);
    return held !== undefined && held.organizationId !== this.organizationId;
  }

  private stamp(designId: string, pair: AcknowledgedPrices): void {
    this.tables.markers.set(designId, {
      organizationId: this.organizationId,
      pair: { ...pair },
    });
  }
}

function requireDesignId(
  designId: string,
  operation: DashboardStoreOperation,
): void {
  if (!isActionableDesignId(designId)) {
    throw new DashboardStoreError(operation, "invalid-request");
  }
}

function requireWritable(
  designId: string,
  pair: AcknowledgedPrices,
  operation: DashboardStoreOperation,
): void {
  requireDesignId(designId, operation);
  const isWellFormed =
    isMintedId(pair.versionId) && isRevisionShape(pair.availabilityRevision);
  if (!isWellFormed)
    throw new DashboardStoreError(operation, "invalid-request");
}
