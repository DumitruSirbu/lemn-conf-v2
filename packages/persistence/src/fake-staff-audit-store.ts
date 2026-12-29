import { includesUnsentKitchens } from "@lemnaria/configurator-domain";
import type { StaffKitchenVisibility } from "@lemnaria/configurator-domain";

import type { OrganizationId } from "./organization-directory.js";
import type { SessionStore } from "./session-store.js";
import {
  STAFF_AUDIT_PAGE_SIZE,
  STORED_ACTION_SHAPE,
  STORED_ID_SHAPE,
  StaffAuditStoreError,
  offsetOfStaffAuditPage,
  prepareStaffAuditRecord,
  presetIdNamedBy,
  presetRefOf,
  readingOfStoredEvent,
  requireValidPageRequest,
} from "./staff-audit-store.js";
import type {
  StaffAuditAccountRef,
  StaffAuditDesignRef,
  StaffAuditPage,
  StaffAuditPageRequest,
  StaffAuditPageRow,
  StaffAuditPresetRef,
  StaffAuditReading,
  StaffAuditRecord,
  StaffAuditStore,
  StoredPresetNameColumns,
} from "./staff-audit-store.js";

/** A row of `staff_audit_events` as it is held. `detail` is `null` for SQL null. */
export interface HeldStaffAuditEvent {
  readonly id: string;
  readonly occurredAt: Date;
  readonly actorAccountId: string;
  readonly action: string;
  readonly designId: string | null;
  readonly subjectAccountId: string | null;
  readonly detail: Readonly<Record<string, unknown>> | null;
}

/** A row a test plants, as a script run around the store would write it: any action of the table's shape. */
export type PlantedStaffAuditEvent = HeldStaffAuditEvent;

/** What the page reads from `accounts`; `undefined` is an account with no row. */
export interface StaffAuditDirectoryAccount {
  readonly email: string;
  readonly name: string | null;
}

/** What the page reads from `designs`; `undefined` is a design with no row. */
export interface StaffAuditDirectoryDesign {
  readonly name: string | null;
  /** Whether the kitchen was ever sent (`designs.sent_at is not null`). */
  readonly isSent: boolean;
  readonly ownerAccountId: string | null;
  readonly isDeletedByClient: boolean;
}

/** What the page reads from `presets`, the columns of a preset's name; `undefined` is a preset with no row. */
export type StaffAuditDirectoryPreset = StoredPresetNameColumns;

/** The three tables the page left-joins. Without one, every account, kitchen and preset reads as gone. */
export interface StaffAuditDirectory {
  accountOf(accountId: string): StaffAuditDirectoryAccount | undefined;
  designOf(designId: string): StaffAuditDirectoryDesign | undefined;
  presetOf(presetId: string): StaffAuditDirectoryPreset | undefined;
}

/** What one organization's store reads around its events. */
export interface FakeStaffAuditStoreOptions {
  /** The database's clock, for `occurred_at`. */
  readonly now?: () => Date;
  /** This organization's session table, which the actor is taken from by the liveness test the real statement repeats.
   *  A session of another organization is not in it, so it is not live here, as the real statement's join requires. */
  readonly sessions: SessionStore;
  /** This organization's accounts, kitchens and presets: the rows the page resolves. Another organization's are not
   *  in it, so a name of theirs resolves to nothing, as the real statement's joins require. */
  readonly directory?: StaffAuditDirectory;
}

interface HeldOrganizationEvent {
  readonly organizationId: OrganizationId;
  readonly event: HeldStaffAuditEvent;
}

/**
 * `staff_audit_events`: one table across every organization, with a primary key on `id` alone, as the table has it.
 * Stores over one instance share one database.
 */
export class FakeStaffAuditTables {
  readonly rows: HeldOrganizationEvent[] = [];
}

/** A prepared row that has passed every refusal and is not yet written. `commit` writes it, once. */
export interface StagedStaffAuditEvent {
  commit(): void;
}

const NOTHING_RESOLVES: StaffAuditDirectory = {
  accountOf: () => undefined,
  designOf: () => undefined,
  presetOf: () => undefined,
};

/**
 * In-memory `StaffAuditStore` with `NeonStaffAuditStore`'s contract, for one organization: it writes, lists and counts
 * that organization's events only. The actor is the account of the live session, a
 * session that is not live writes nothing and throws `not-recorded`, the same code refusals, `detail` as null for an
 * entry without one, newest first by `(occurred_at desc, id desc)`, and a page that keeps a row whose actor, subject,
 * kitchen or preset no longer resolves and reads one the domain refuses as `unrecognised`. It cannot stand for the
 * database's microsecond clock (it holds milliseconds), for its text collation (ties on `occurred_at` break by
 * code-unit order of `id`), or for a retry after a lost acknowledgement.
 *
 * `stage` is the seam for a store whose write must commit its audit row with the change: it runs every refusal and the
 * session test first and returns the row to `commit` after the change is made, so a refusal leaves the change unmade,
 * as the Neon batch does by rolling it back.
 */
export class FakeStaffAuditStore implements StaffAuditStore {
  readonly organizationId: OrganizationId;
  private readonly tables: FakeStaffAuditTables;
  private readonly now: () => Date;
  private readonly sessions: SessionStore;
  private readonly directory: StaffAuditDirectory;

  /** Pass another store's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    {
      now = () => new Date(),
      sessions,
      directory = NOTHING_RESOLVES,
    }: FakeStaffAuditStoreOptions,
    tables: FakeStaffAuditTables = new FakeStaffAuditTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
    this.now = now;
    this.sessions = sessions;
    this.directory = directory;
  }

  async record(record: StaffAuditRecord): Promise<void> {
    const staged = await this.stage(record);
    staged.commit();
  }

  async stage(record: StaffAuditRecord): Promise<StagedStaffAuditEvent> {
    const prepared = prepareStaffAuditRecord(record);
    const lookup = await this.sessions.findLive({
      tokenHash: prepared.sessionTokenHash,
      idleLifetimeSeconds: prepared.idleLifetimeSeconds,
    });
    if (lookup.kind === "none") {
      throw new StaffAuditStoreError(
        "record a staff audit event",
        "not-recorded",
      );
    }
    let isCommitted = false;
    return {
      commit: () => {
        if (isCommitted) return;
        isCommitted = true;
        this.hold({
          id: prepared.id,
          occurredAt: this.now(),
          actorAccountId: lookup.account.id,
          action: prepared.entry.action,
          designId: prepared.designId,
          subjectAccountId: prepared.subjectAccountId,
          detail:
            prepared.entry.detail === null
              ? null
              : { ...prepared.entry.detail },
        });
      },
    };
  }

  page(
    request: StaffAuditPageRequest,
    visibility: StaffKitchenVisibility,
  ): Promise<StaffAuditPage> {
    try {
      requireValidPageRequest(request);
      return Promise.resolve(this.pageOf(request, visibility));
    } catch (refusal) {
      return Promise.reject(refusal as Error);
    }
  }

  /** Writes a row the way a script around the store would: the table's shape checks apply, the domain's do not. */
  plant(event: PlantedStaffAuditEvent): void {
    this.checkedForPlanting(event)();
  }

  /**
   * The table's checks on a row a script would write, made now; the returned function writes it. For a store that must
   * know its audit row would be accepted before it makes its change, and that cannot be refused after.
   */
  checkedForPlanting(event: PlantedStaffAuditEvent): () => void {
    const isShaped =
      STORED_ID_SHAPE.test(event.id) &&
      STORED_ID_SHAPE.test(event.actorAccountId) &&
      STORED_ACTION_SHAPE.test(event.action) &&
      (event.designId === null || STORED_ID_SHAPE.test(event.designId)) &&
      (event.subjectAccountId === null ||
        STORED_ID_SHAPE.test(event.subjectAccountId));
    const isIdTaken = this.tables.rows.some(
      ({ event: held }) => held.id === event.id,
    );
    if (!isShaped || isIdTaken) {
      throw new Error("The table would refuse this planted audit row.");
    }
    const row = { ...event };
    return () => {
      this.hold(row);
    };
  }

  /** Every row this organization holds, in the order written. */
  heldEvents(): readonly HeldStaffAuditEvent[] {
    return this.eventsOfThisOrganization().map((event) => ({ ...event }));
  }

  private hold(event: HeldStaffAuditEvent): void {
    this.tables.rows.push({ organizationId: this.organizationId, event });
  }

  private eventsOfThisOrganization(): HeldStaffAuditEvent[] {
    return this.tables.rows
      .filter(({ organizationId }) => organizationId === this.organizationId)
      .map(({ event }) => event);
  }

  private pageOf(
    request: StaffAuditPageRequest,
    visibility: StaffKitchenVisibility,
  ): StaffAuditPage {
    const matching = this.eventsOfThisOrganization()
      .filter(
        (event) =>
          isMatching(event, request) && this.isShownTo(event, visibility),
      )
      .sort(newestFirst);
    const offset = offsetOfStaffAuditPage(request.page);
    return {
      total: matching.length,
      page: request.page,
      pageSize: STAFF_AUDIT_PAGE_SIZE,
      events: matching
        .slice(offset, offset + STAFF_AUDIT_PAGE_SIZE)
        .map((event) => this.rowOf(event)),
    };
  }

  /** Under `sent-only`, a row naming a kitchen that exists and was never sent is shown to no one. */
  private isShownTo(
    event: HeldStaffAuditEvent,
    visibility: StaffKitchenVisibility,
  ): boolean {
    if (includesUnsentKitchens(visibility) || event.designId === null) {
      return true;
    }
    return this.directory.designOf(event.designId)?.isSent !== false;
  }

  private rowOf(event: HeldStaffAuditEvent): StaffAuditPageRow {
    const reading = readingOfStoredEvent(event.action, event.detail);
    return {
      id: event.id,
      occurredAt: event.occurredAt,
      actor: this.accountRefOf(event.actorAccountId),
      subject:
        event.subjectAccountId === null
          ? null
          : this.accountRefOf(event.subjectAccountId),
      design: event.designId === null ? null : this.designRefOf(event.designId),
      preset: this.presetRefFrom(reading),
      reading,
    };
  }

  private presetRefFrom(
    reading: StaffAuditReading,
  ): StaffAuditPresetRef | null {
    const presetId = presetIdNamedBy(reading);
    if (presetId === null) return null;
    return presetRefOf(presetId, this.directory.presetOf(presetId));
  }

  private accountRefOf(accountId: string): StaffAuditAccountRef {
    const account = this.directory.accountOf(accountId);
    return {
      id: accountId,
      email: account?.email ?? null,
      name: account?.name ?? null,
    };
  }

  private designRefOf(designId: string): StaffAuditDesignRef {
    const design = this.directory.designOf(designId);
    if (design === undefined || design.isDeletedByClient) {
      return { id: designId, name: null, client: null };
    }
    return {
      id: designId,
      name: design.name,
      client:
        design.ownerAccountId === null
          ? null
          : this.accountRefOf(design.ownerAccountId),
    };
  }
}

function isMatching(
  event: HeldStaffAuditEvent,
  {
    actorAccountId,
    action,
    occurredFrom,
    occurredBefore,
  }: StaffAuditPageRequest,
): boolean {
  return (
    (actorAccountId === null || event.actorAccountId === actorAccountId) &&
    (action === null || event.action === action) &&
    (occurredFrom === null ||
      event.occurredAt.getTime() >= occurredFrom.getTime()) &&
    (occurredBefore === null ||
      event.occurredAt.getTime() < occurredBefore.getTime())
  );
}

function newestFirst(
  left: HeldStaffAuditEvent,
  right: HeldStaffAuditEvent,
): number {
  const byTime = right.occurredAt.getTime() - left.occurredAt.getTime();
  if (byTime !== 0) return byTime;
  if (left.id === right.id) return 0;
  return left.id < right.id ? 1 : -1;
}
