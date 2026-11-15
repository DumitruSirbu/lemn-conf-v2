import type { PresetAuditEntry } from "@lemnaria/configurator-domain";

import { POSTGRES_INTEGER_MAX } from "./fake-preset-repository.js";
import type {
  PresetImageLookup,
  PresetShape,
  PresetStatus,
  PresetThumbnailType,
  PresetWalls,
} from "./preset-repository.js";
import { isPresetId } from "./preset-validation.js";
import type { SessionStore } from "./session-store.js";
import type { StaffActingSession } from "./staff-kitchen-actions-store.js";
import {
  STAFF_PRESET_LIST_CEILING,
  StaffPresetStoreError,
  judgeVisibilityRequest,
  planMove,
  visibilityEntryOf,
} from "./staff-preset-store.js";
import type {
  MovePresetRequest,
  MovePresetResult,
  PlannedMove,
  SetPresetVisibilityRequest,
  SetPresetVisibilityResult,
  StaffPreset,
  StaffPresetListing,
  StaffPresetOperation,
  StaffPresetStore,
} from "./staff-preset-store.js";

/** A row of `presets` as the fake holds it. `sortPosition` is `null` while the preset was never placed. */
export interface HeldStaffPreset {
  readonly id: string;
  readonly shape: PresetShape;
  readonly walls: PresetWalls;
  readonly heightMm: number;
  readonly typedName?: string;
  readonly thumbnail: Uint8Array;
  readonly thumbnailType: PresetThumbnailType;
  readonly status: PresetStatus;
  readonly sortPosition: number | null;
  readonly createdAt: Date;
}

/** A row of `staff_audit_events` this store wrote. `detail` is the entry's own detail. */
export interface HeldPresetAuditEvent {
  readonly occurredAt: Date;
  readonly actorAccountId: string;
  readonly entry: PresetAuditEntry;
}

export interface FakeStaffPresetStoreOptions {
  /** The database's clock, for `occurred_at`. */
  readonly now?: () => Date;
  /** The session table the actor is taken from, by the same liveness test the real statements repeat. */
  readonly sessions: SessionStore;
}

/**
 * In-memory `StaffPresetStore` with `NeonStaffPresetStore`'s contract: the actor is the account of the live session, a
 * call with no live session writes nothing and throws `not-recorded`, every live preset (published or hidden) is read
 * in `PRESET_ORDER_SQL`'s order, a change that changes nothing writes no audit row, a move compares the live order with
 * the one the caller saw before it writes, and the audit row is committed only together with the change.
 *
 * The decision after the session lookup is synchronous, so two concurrent moves from the same order give one `moved`
 * and one `order-changed`, as the lock does in the database. It cannot stand for the database's text collation (ties on
 * `created_at` break by code-unit order of `id`), for its microsecond clock, or for a retry after a lost acknowledgement.
 * A move renumbers in two passes, as the database does: the first sets the listed presets' positions to null, the second
 * writes 1..n and checks each against the unique index, so a stray position anywhere is healed by the next move, and a
 * first pass that left a position behind would make the second throw `database` and write nothing, as 23505 does. It
 * holds its audit rows itself and does not write them to the fake audit store, which does not know these
 * actions.
 */
export class FakeStaffPresetStore implements StaffPresetStore {
  private readonly rows = new Map<string, HeldStaffPreset>();
  private readonly auditEvents: HeldPresetAuditEvent[] = [];
  private readonly now: () => Date;
  private readonly sessions: SessionStore;
  private isNextAuditRowRefused = false;

  constructor({
    now = () => new Date(),
    sessions,
  }: FakeStaffPresetStoreOptions) {
    this.now = now;
    this.sessions = sessions;
  }

  /** Writes a row the way a script around the store would. The table's checks apply: a position is a whole number
   *  from 1, and no two rows share one. */
  plant(preset: HeldStaffPreset): void {
    if (!isPresetId(preset.id) || this.rows.has(preset.id)) {
      throw new Error("The table would refuse this planted preset's id.");
    }
    if (preset.sortPosition !== null) {
      this.requireFreePosition(preset.id, preset.sortPosition);
    }
    this.rows.set(preset.id, copyOf(preset));
  }

  /** Copies, so a test cannot change what the fake holds through what it read. Oldest first. */
  heldPresets(): readonly HeldStaffPreset[] {
    return [...this.rows.values()]
      .sort(byOldestFirst)
      .map((held) => copyOf(held));
  }

  /** Every audit row written, in the order written. */
  heldAuditEvents(): readonly HeldPresetAuditEvent[] {
    return this.auditEvents.map((event) => ({ ...event }));
  }

  /** The next change's audit row is refused, as a primary-key collision refuses it: the change is not made. */
  refuseNextAuditRow(): void {
    this.isNextAuditRowRefused = true;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- a failure rejects, as the Neon store's does.
  async listLive(): Promise<StaffPresetListing> {
    const live = this.liveInListingOrder();
    if (live.length > STAFF_PRESET_LIST_CEILING) return { kind: "too-many" };
    return {
      kind: "listed",
      presets: live.map((held, index) => staffPresetOf(held, index + 1)),
    };
  }

  async setVisibility(
    request: SetPresetVisibilityRequest,
  ): Promise<SetPresetVisibilityResult> {
    const { session, presetId, status } = judgeVisibilityRequest(request);
    const actorAccountId = await this.liveActorOf(
      "set a preset's visibility",
      session,
    );
    const held = this.rows.get(presetId);
    if (held === undefined) return { kind: "preset-not-found" };
    if (held.status === status) return { kind: "unchanged" };
    this.commit("set a preset's visibility", actorAccountId, {
      entry: visibilityEntryOf(presetId, status),
      apply: () => this.rows.set(presetId, { ...held, status }),
    });
    return { kind: "changed" };
  }

  async moveTo(request: MovePresetRequest): Promise<MovePresetResult> {
    const plan = planMove(request);
    const actorAccountId = await this.liveActorOf(
      "move a preset",
      plan.session,
    );
    const liveOrder = this.liveInListingOrder().map(({ id }) => id);
    if (!isSameOrder(liveOrder, plan.expectedOrder)) {
      return { kind: "order-changed" };
    }
    if (isSameOrder(plan.expectedOrder, plan.nextOrder)) {
      return { kind: "unchanged" };
    }
    this.commit("move a preset", actorAccountId, {
      entry: {
        action: "preset-moved",
        detail: { presetId: plan.presetId, from: plan.from, to: plan.to },
      },
      apply: () => {
        this.renumber(plan);
      },
    });
    return { kind: "moved", order: plan.nextOrder };
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see listLive.
  async loadImage(presetId: string): Promise<PresetImageLookup> {
    const held = isPresetId(presetId) ? this.rows.get(presetId) : undefined;
    if (held === undefined) return { kind: "none" };
    return {
      kind: "found",
      bytes: Uint8Array.from(held.thumbnail),
      type: held.thumbnailType,
    };
  }

  /** The change and its audit row, together or not at all. */
  private commit(
    operation: StaffPresetOperation,
    actorAccountId: string,
    change: { readonly entry: PresetAuditEntry; readonly apply: () => void },
  ): void {
    if (this.isNextAuditRowRefused) {
      this.isNextAuditRowRefused = false;
      throw new StaffPresetStoreError(operation, "database");
    }
    change.apply();
    this.auditEvents.push({
      occurredAt: this.now(),
      actorAccountId,
      entry: change.entry,
    });
  }

  /** Two passes over a copy of the rows, kept only if the second never meets a position another row holds. */
  private renumber({ nextOrder }: PlannedMove): void {
    const renumbered = new Map(this.rows);
    for (const id of nextOrder) {
      const held = renumbered.get(id);
      if (held !== undefined) {
        renumbered.set(id, { ...held, sortPosition: null });
      }
    }
    nextOrder.forEach((id, index) => {
      const held = renumbered.get(id);
      if (held === undefined) return;
      if (isPositionHeld(renumbered, id, index + 1)) {
        throw new StaffPresetStoreError("move a preset", "database");
      }
      renumbered.set(id, { ...held, sortPosition: index + 1 });
    });
    this.rows.clear();
    for (const [id, held] of renumbered) this.rows.set(id, held);
  }

  private async liveActorOf(
    operation: StaffPresetOperation,
    session: StaffActingSession,
  ): Promise<string> {
    const lookup = await this.sessions.findLive({
      tokenHash: session.sessionTokenHash,
      idleLifetimeSeconds: session.idleLifetimeSeconds,
    });
    if (lookup.kind === "none") {
      throw new StaffPresetStoreError(operation, "not-recorded");
    }
    return lookup.account.id;
  }

  private requireFreePosition(id: string, position: number): void {
    if (
      !Number.isInteger(position) ||
      position < 1 ||
      position > POSTGRES_INTEGER_MAX
    ) {
      throw new Error(`sort_position ${String(position)} is refused`);
    }
    if (isPositionHeld(this.rows, id, position)) {
      throw new Error(`sort_position ${String(position)} is already held`);
    }
  }

  private liveInListingOrder(): HeldStaffPreset[] {
    return [...this.rows.values()].sort(byListingOrder);
  }
}

/** The unique index on `sort_position`: another row already holds the position. */
function isPositionHeld(
  rows: ReadonlyMap<string, HeldStaffPreset>,
  id: string,
  position: number,
): boolean {
  return [...rows.values()].some(
    (other) => other.id !== id && other.sortPosition === position,
  );
}

function copyOf(held: HeldStaffPreset): HeldStaffPreset {
  return {
    ...held,
    walls: { ...held.walls },
    thumbnail: Uint8Array.from(held.thumbnail),
  };
}

function staffPresetOf(held: HeldStaffPreset, position: number): StaffPreset {
  return {
    id: held.id,
    position,
    status: held.status,
    shape: held.shape,
    walls: { ...held.walls },
    heightMm: held.heightMm,
    ...(held.typedName === undefined ? {} : { typedName: held.typedName }),
    thumbnailType: held.thumbnailType,
  };
}

function isSameOrder(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length === right.length &&
    left.every((id, index) => id === right[index])
  );
}

/** `sort_position asc nulls last, created_at desc, id`. */
function byListingOrder(left: HeldStaffPreset, right: HeldStaffPreset): number {
  if (left.sortPosition !== right.sortPosition) {
    if (left.sortPosition === null) return 1;
    if (right.sortPosition === null) return -1;
    return left.sortPosition - right.sortPosition;
  }
  const byNewest = right.createdAt.getTime() - left.createdAt.getTime();
  if (byNewest !== 0) return byNewest;
  return left.id < right.id ? -1 : 1;
}

function byOldestFirst(left: HeldStaffPreset, right: HeldStaffPreset): number {
  const byAge = left.createdAt.getTime() - right.createdAt.getTime();
  if (byAge !== 0) return byAge;
  return left.id < right.id ? -1 : 1;
}
