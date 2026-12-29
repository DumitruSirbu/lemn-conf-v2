import {
  DIGEST_STOPPING_STATUSES,
  DIGEST_WINDOW_MS,
  includesUnsentKitchens,
} from "@lemnaria/configurator-domain";
import type { StaffKitchenVisibility } from "@lemnaria/configurator-domain";

import {
  isCalendarDay,
  isStorableInstant,
  isStorableDesignRevision,
} from "./dashboard-store-shapes.js";
import type { DesignRevision } from "./design-revision.js";
import {
  effectiveSeenRevision,
  isChangedAfterSeen,
  isRevisionAhead,
  settle,
} from "./fake-dashboard-support.js";
import type { FakeDashboardAuditLedger } from "./fake-dashboard-support.js";
import {
  ALREADY_CLAIMED,
  DISPLAYED_REVISION_AHEAD,
  DashboardStoreError,
} from "./m10-ports.js";
import type {
  ClaimDigestDayResult,
  DigestDayKey,
  DigestEligibleKitchen,
  DigestedKitchen,
  KitchenChangeStore,
  MarkKitchenSeenRequest,
  MarkKitchenSeenResult,
} from "./m10-ports.js";
import type { OrganizationId } from "./organization-directory.js";
import { isActionableDesignId } from "./staff-kitchen-actions-store.js";

/** A kitchen as the seen mark and the digest read it: the columns of `designs` and what joins to them. */
export interface HeldChangeKitchen {
  readonly designId: string;
  readonly accountId?: string;
  /** The first send's instant; absent for a draft that was never sent. */
  readonly sentAt?: Date;
  readonly updatedAt: Date;
  readonly revision: DesignRevision;
  readonly isDeletedByClient: boolean;
  readonly kitchenName?: string;
  /** `accounts.name`, when the kitchen has an account that has one. */
  readonly customerName?: string;
  /** The request reference, printed when there is no account name; absent for a kitchen whose requests are gone. */
  readonly reference?: string;
  /** The stored request status; absent when none was saved. */
  readonly status?: string;
  /** The design revision on the kitchen's latest submission, which stands for the seen mark before there is one. */
  readonly latestSubmissionRevision?: DesignRevision;
}

/** A claimed day. Its day key is its identity: it is the round id the claim answers. */
export interface HeldDigestRound {
  readonly dayKey: DigestDayKey;
  readonly claimedAt: Date;
}

export interface FakeKitchenChangeStoreOptions {
  /** The database's clock, for `seen_at` and `ran_at`. */
  readonly now?: () => Date;
  readonly ledger: FakeDashboardAuditLedger;
}

/** A row of the seen table: the revision, and who set it and when. */
export interface HeldSeenMark {
  readonly seenRevision: DesignRevision;
  readonly seenByAccountId: string;
  readonly seenAt: Date;
}

interface HeldDigestEntry {
  readonly dayKey: DigestDayKey;
  readonly designId: string;
  readonly revision: DesignRevision;
}

/** One organization's rows of a table, by the key the table has within an organization. */
class RowsByOrganization<Held> {
  private readonly byOrganization = new Map<
    OrganizationId,
    Map<string, Held>
  >();

  of(organizationId: OrganizationId): Map<string, Held> {
    const held = this.byOrganization.get(organizationId);
    if (held !== undefined) return held;
    const created = new Map<string, Held>();
    this.byOrganization.set(organizationId, created);
    return created;
  }
}

/** A row of a table whose key is global, stamped with the organization that holds it. */
interface OfOrganization<Held> {
  readonly organizationId: OrganizationId;
  readonly held: Held;
}

/**
 * `designs`, `design_staff_seen`, `staff_change_digest_rounds` and `staff_change_digest_entries` across every
 * organization. A design id is unique across organizations, as the table's key has it, and so is a seen mark's: its key
 * is `design_id` alone, permanently, so one map holds every organization's marks, each stamped with its own. A round
 * and an entry are unique within an organization only, as the primary keys `(organization_id, day_key)` and
 * `(organization_id, day_key, design_id)` have them since `0052`. Stores over one instance share one database, each as
 * its own organization.
 */
export class FakeKitchenChangeTables {
  readonly kitchens = new Map<string, OfOrganization<HeldChangeKitchen>>();
  readonly marks = new Map<string, OfOrganization<HeldSeenMark>>();
  readonly rounds = new RowsByOrganization<HeldDigestRound>();
  readonly entries = new RowsByOrganization<HeldDigestEntry>();
}

/**
 * In-memory `KitchenChangeStore` (ADR 0178 A-12, A-13) for one organization: it marks, lists, claims and records its
 * own organization's rows only, as the real statements' `organization_id` conjuncts do, so two organizations each claim
 * their own round of the same day. A seen row another organization holds under the design id (its key is global for
 * good) is left as it is, and the mark answers `not-found` and writes no audit row. Judged on revisions, never
 * instants: a seen mark records the revision the page displayed and only ever rises, and a kitchen is held by a digest
 * entry (not merely a claimed day) above the effective seen revision, so a stale mark does not send a digested revision
 * again. The customer is named by `btrim`, which strips spaces only. Every call judges and writes in one turn of the
 * event loop, so the fake cannot stand for two claims racing at a unique index.
 */
export class FakeKitchenChangeStore implements KitchenChangeStore {
  readonly organizationId: OrganizationId;
  private readonly tables: FakeKitchenChangeTables;
  private readonly rounds: Map<string, HeldDigestRound>;
  private readonly entries: Map<string, HeldDigestEntry>;
  private readonly now: () => Date;
  private readonly ledger: FakeDashboardAuditLedger;

  /** Pass another store's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    { now = () => new Date(), ledger }: FakeKitchenChangeStoreOptions,
    tables: FakeKitchenChangeTables = new FakeKitchenChangeTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
    this.rounds = tables.rounds.of(organizationId);
    this.entries = tables.entries.of(organizationId);
    this.now = now;
    this.ledger = ledger;
  }

  /**
   * Writes the kitchen's row, replacing the one held: how a test saves a kitchen, or has its client delete it. A design
   * id is the table's key across organizations, so one held by another organization is refused.
   */
  plantKitchen(kitchen: HeldChangeKitchen): void {
    const taken = this.tables.kitchens.get(kitchen.designId);
    if (taken !== undefined && taken.organizationId !== this.organizationId) {
      throw new Error("The designs key is held by another organization.");
    }
    this.tables.kitchens.set(kitchen.designId, {
      organizationId: this.organizationId,
      held: structuredClone(kitchen),
    });
  }

  /**
   * Writes the seen row as a holder of the application credential could: any revision, no audit row, and not held to the
   * kitchen's own. A design id is the table's key across organizations, so one another organization marked is refused.
   */
  plantSeenMark(
    designId: string,
    seenRevision: DesignRevision,
    seenByAccountId: string,
  ): void {
    if (this.isMarkedByAnotherOrganization(designId)) {
      throw new Error(
        "The design_staff_seen key is held by another organization.",
      );
    }
    this.tables.marks.set(designId, {
      organizationId: this.organizationId,
      held: { seenRevision, seenByAccountId, seenAt: this.now() },
    });
  }

  heldSeenRevision(designId: string): DesignRevision | undefined {
    return this.ownMarkOf(designId)?.seenRevision;
  }

  heldSeenAt(designId: string): Date | undefined {
    return this.ownMarkOf(designId)?.seenAt;
  }

  heldSeenMark(designId: string): HeldSeenMark | undefined {
    const mark = this.ownMarkOf(designId);
    return mark === undefined ? undefined : { ...mark };
  }

  heldRounds(): readonly HeldDigestRound[] {
    return [...this.rounds.values()].map((round) => ({ ...round }));
  }

  heldDigestEntries(): readonly DigestedKitchen[] {
    return [...this.entries.values()].map(({ designId, revision }) => ({
      designId,
      revision,
    }));
  }

  async markSeen(
    request: MarkKitchenSeenRequest,
  ): Promise<MarkKitchenSeenResult> {
    const { designId, displayedRevision, visibility } = request;
    if (!isStorableDesignRevision(displayedRevision)) {
      throw new DashboardStoreError(
        "mark a kitchen as seen",
        "invalid-request",
      );
    }
    if (!isActionableDesignId(designId)) return { kind: "not-found" };
    const staged = await this.ledger.stage({
      operation: "mark a kitchen as seen",
      record: request.audit,
      accepts: ["kitchen-seen"],
      onlyStaff: true,
      designId,
    });
    const kitchen = this.visibleKitchen(designId, visibility);
    if (kitchen === undefined) return { kind: "not-found" };
    if (isRevisionAhead(displayedRevision, kitchen.revision)) {
      return DISPLAYED_REVISION_AHEAD;
    }
    if (this.isMarkedByAnotherOrganization(designId)) {
      return { kind: "not-found" };
    }
    const held = this.ownMarkOf(designId)?.seenRevision;
    const isGreater =
      held === undefined || isRevisionAhead(displayedRevision, held);
    if (isGreater) {
      this.tables.marks.set(designId, {
        organizationId: this.organizationId,
        held: {
          seenRevision: displayedRevision,
          seenByAccountId: staged.actorAccountId,
          seenAt: this.now(),
        },
      });
    }
    staged.commit();
    return { kind: "ok", changedAfterSeen: this.isChangedSinceSeen(kitchen) };
  }

  claimDigestDay(dayKey: DigestDayKey): Promise<ClaimDigestDayResult> {
    return settle("claim a digest day", () => {
      if (!isCalendarDay(dayKey)) {
        throw new DashboardStoreError("claim a digest day", "invalid-request");
      }
      if (this.rounds.has(dayKey)) return ALREADY_CLAIMED;
      this.rounds.set(dayKey, { dayKey, claimedAt: this.now() });
      return { kind: "claimed", roundId: dayKey };
    });
  }

  listDigestEligible(now: Date): Promise<readonly DigestEligibleKitchen[]> {
    return settle("list the kitchens a digest holds", () => {
      if (!isStorableInstant(now)) {
        throw new DashboardStoreError(
          "list the kitchens a digest holds",
          "invalid-request",
        );
      }
      return this.ownKitchens()
        .filter((kitchen) => this.isDigestEligible(kitchen, now))
        .sort(bySentThenId)
        .flatMap((kitchen) => {
          const row =
            kitchen.sentAt === undefined
              ? undefined
              : digestRowOf(kitchen, kitchen.sentAt);
          return row === undefined ? [] : [row];
        });
    });
  }

  recordDigested(
    roundId: string,
    entries: readonly DigestedKitchen[],
  ): Promise<void> {
    return settle("record a digest", () => {
      const isWellFormed =
        this.rounds.has(roundId) &&
        entries.every(
          (entry) =>
            isActionableDesignId(entry.designId) &&
            isStorableDesignRevision(entry.revision),
        );
      if (!isWellFormed) {
        throw new DashboardStoreError("record a digest", "invalid-request");
      }
      for (const { designId, revision } of entries) {
        const key = entryKey(roundId, designId);
        if (!this.entries.has(key)) {
          this.entries.set(key, { dayKey: roundId, designId, revision });
        }
      }
    });
  }

  /** The staff kitchens' visibility: not deleted by its client, and sent or held by an account (ADR 0173 P-L3-4). */
  private visibleKitchen(
    designId: string,
    visibility: StaffKitchenVisibility,
  ): HeldChangeKitchen | undefined {
    const kitchen = this.ownKitchenOf(designId);
    const isVisible =
      kitchen !== undefined &&
      !kitchen.isDeletedByClient &&
      (kitchen.sentAt !== undefined || kitchen.accountId !== undefined) &&
      (kitchen.sentAt !== undefined || includesUnsentKitchens(visibility));
    return isVisible ? kitchen : undefined;
  }

  private ownMarkOf(designId: string): HeldSeenMark | undefined {
    const row = this.tables.marks.get(designId);
    return row?.organizationId === this.organizationId ? row.held : undefined;
  }

  /** The upsert's `do update` guard: a seen row of another organization under this design id is left as it is. */
  private isMarkedByAnotherOrganization(designId: string): boolean {
    const row = this.tables.marks.get(designId);
    return row !== undefined && row.organizationId !== this.organizationId;
  }

  private ownKitchenOf(designId: string): HeldChangeKitchen | undefined {
    const row = this.tables.kitchens.get(designId);
    return row?.organizationId === this.organizationId ? row.held : undefined;
  }

  private ownKitchens(): HeldChangeKitchen[] {
    return [...this.tables.kitchens.values()]
      .filter(({ organizationId }) => organizationId === this.organizationId)
      .map(({ held }) => held);
  }

  private isDigestEligible(kitchen: HeldChangeKitchen, now: Date): boolean {
    const { sentAt } = kitchen;
    if (kitchen.isDeletedByClient || sentAt === undefined) return false;
    return (
      now.getTime() - sentAt.getTime() < DIGEST_WINDOW_MS &&
      !DIGEST_STOPPING_STATUSES.some(
        (stopping) => stopping === kitchen.status,
      ) &&
      this.isChangedSinceSeen(kitchen) &&
      !this.isDigestedSinceSeen(kitchen)
    );
  }

  /** The revision the kitchen's changes are measured from: see `effectiveSeenRevision`. */
  private effectiveSeenRevisionOf(
    kitchen: HeldChangeKitchen,
  ): DesignRevision | undefined {
    return effectiveSeenRevision({
      revision: kitchen.revision,
      seenRevision: this.ownMarkOf(kitchen.designId)?.seenRevision,
      latestSubmissionRevision: kitchen.latestSubmissionRevision,
    });
  }

  private isChangedSinceSeen(kitchen: HeldChangeKitchen): boolean {
    return isChangedAfterSeen({
      isSent: kitchen.sentAt !== undefined,
      revision: kitchen.revision,
      seenRevision: this.ownMarkOf(kitchen.designId)?.seenRevision,
      latestSubmissionRevision: kitchen.latestSubmissionRevision,
    });
  }

  /**
   * A digest entry, not merely a claimed day, whose revision is above the effective seen one and not above the
   * kitchen's own: an entry for a revision the kitchen has not reached holds nothing.
   */
  private isDigestedSinceSeen(kitchen: HeldChangeKitchen): boolean {
    const effectiveSeen = this.effectiveSeenRevisionOf(kitchen);
    return (
      effectiveSeen !== undefined &&
      [...this.entries.values()].some(
        (entry) =>
          entry.designId === kitchen.designId &&
          isRevisionAhead(entry.revision, effectiveSeen) &&
          !isRevisionAhead(entry.revision, kitchen.revision),
      )
    );
  }
}

function entryKey(dayKey: DigestDayKey, designId: string): string {
  return `${dayKey}\u0000${designId}`;
}

function digestRowOf(
  kitchen: HeldChangeKitchen,
  sentAt: Date,
): DigestEligibleKitchen | undefined {
  const customerName = nullIfBlank(kitchen.customerName);
  const customer =
    customerName !== undefined
      ? { customerName }
      : kitchen.reference === undefined
        ? undefined
        : { reference: kitchen.reference };
  if (customer === undefined) return undefined;
  return {
    designId: kitchen.designId,
    ...(kitchen.kitchenName === undefined
      ? {}
      : { kitchenName: kitchen.kitchenName }),
    ...customer,
    sentAt: new Date(sentAt),
    updatedAt: new Date(kitchen.updatedAt),
    revision: kitchen.revision,
  };
}

/** `nullif(btrim(name), '')`: SQL's `btrim` strips spaces only, so that is what is stripped here. */
function nullIfBlank(name: string | undefined): string | undefined {
  const trimmed = name?.replace(/^ +| +$/g, "");
  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

function bySentThenId(
  left: HeldChangeKitchen,
  right: HeldChangeKitchen,
): number {
  const bySent = (left.sentAt?.getTime() ?? 0) - (right.sentAt?.getTime() ?? 0);
  if (bySent !== 0) return bySent;
  return left.designId < right.designId ? -1 : 1;
}
