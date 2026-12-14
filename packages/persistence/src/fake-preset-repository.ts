import { CURRENT_SCHEMA_VERSION } from "@lemnaria/configurator-domain";
import type { Finish } from "@lemnaria/configurator-domain";

import { generateDesignId } from "./generate-design-id.js";
import type {
  PresetImageLookup,
  PresetListing,
  PresetLookup,
  PresetNeighbourhood,
  PresetRepository,
  PresetShape,
  PresetStatus,
  PresetThumbnailType,
  PresetToRecord,
  PresetWalls,
  StoredPreset,
} from "./preset-repository.js";
import type { OrganizationId } from "./organization-directory.js";
import {
  isIdShape,
  isWithinWindow,
  requireValidPresetNeighbourhood,
  requireValidPresetToRecord,
  storedFinishJsonOf,
} from "./preset-validation.js";
import {
  PresetLibraryFullError,
  PresetRepositoryError,
} from "./preset-repository.js";
import { PRESET_LIBRARY_BOUND } from "./preset-statements.js";
import { readablePresetOf } from "./readable-preset.js";

/** What the fake holds for one preset, for a test to read. The Neon repository has no such reading. */
export interface HeldPreset {
  readonly id: string;
  readonly shape: PresetShape;
  readonly walls: PresetWalls;
  readonly heightMm: number;
  readonly schemaVersion: number;
  readonly document: string;
  readonly typedName?: string;
  readonly thumbnail: Uint8Array;
  readonly thumbnailType: PresetThumbnailType;
  readonly status: PresetStatus;
  /** The administrator's place in the order, from 1; `null` while never placed (`presets.sort_position`). */
  readonly sortPosition: number | null;
  /** `content_revision`: 1 when saved, one more each time `reviseContent` stands for an update. */
  readonly contentRevision: number;
  /** The finish stored beside the document (`presets.finish`). Absent is SQL NULL. */
  readonly finish?: Finish;
}

/** The largest value of the `integer` column `sort_position`: one past it is the table's 22003, not a position. */
export const POSTGRES_INTEGER_MAX = 2_147_483_647;

/** A `presets` row as the owner credential reads it: the organization that holds it beside what it holds. */
export interface RawPresetRow extends HeldPreset {
  readonly organizationId: OrganizationId;
}

/**
 * The `presets` table, one row per global `id` and one per organization and `sort_position`: repositories over one
 * instance share one database (`presets_pkey` is `(id)` and `presets_organization_sort_position_unique` is
 * `(organization_id, sort_position)`, as on Neon after `0050`). Oldest first, so the newest is the last.
 */
export class FakePresetTables {
  readonly rowsOldestFirst: RawPresetRow[] = [];

  /** Test reading, as the owner credential could read it: every organization's rows, as copies. */
  rawRows(): readonly RawPresetRow[] {
    return this.rowsOldestFirst.map(copiedRow);
  }
}

/**
 * In-memory `PresetRepository` for tests that need the port's contract without a database, for one organization. It
 * cannot stand for a server's refusals beyond the shared checks and the library bound, nor for how the driver carries
 * bytes. A second organization of the same database is a second repository over the first one's `tables`.
 */
export class FakePresetRepository implements PresetRepository {
  readonly organizationId: OrganizationId;
  readonly tables: FakePresetTables;

  constructor(
    organizationId: OrganizationId,
    tables: FakePresetTables = new FakePresetTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- a refusal rejects, as the Neon repository's does.
  async record(preset: PresetToRecord): Promise<{ readonly id: string }> {
    const document = requireValidPresetToRecord(preset);
    const finishJson = storedFinishJsonOf(preset.design);
    if (this.liveCount() >= PRESET_LIBRARY_BOUND) {
      throw new PresetLibraryFullError();
    }
    const id = generateDesignId();
    if (this.tables.rowsOldestFirst.some((held) => held.id === id)) {
      throw new PresetRepositoryError("record a preset");
    }
    this.tables.rowsOldestFirst.push({
      organizationId: this.organizationId,
      id,
      shape: preset.shape,
      walls: { ...preset.walls },
      heightMm: preset.heightMm,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      document,
      ...(preset.typedName === undefined
        ? {}
        : { typedName: preset.typedName }),
      thumbnail: Uint8Array.from(preset.thumbnail),
      thumbnailType: preset.thumbnailType,
      status: "published",
      sortPosition: null,
      contentRevision: 1,
      ...(finishJson === null
        ? {}
        : { finish: JSON.parse(finishJson) as Finish }),
    });
    return { id };
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see record.
  async listPublishedNear(
    neighbourhood: PresetNeighbourhood,
  ): Promise<PresetListing> {
    requireValidPresetNeighbourhood(neighbourhood);
    const matching = this.publishedInListingOrder()
      .filter(
        (held) =>
          held.shape === neighbourhood.shape &&
          isWithinWindow(
            held.walls,
            neighbourhood.walls,
            neighbourhood.windowMm,
          ),
      )
      .slice(0, neighbourhood.limit);
    const readable = matching
      .map(storedPresetOf)
      .filter((preset): preset is StoredPreset => preset !== undefined);
    return {
      presets: readable,
      unreadableCount: matching.length - readable.length,
    };
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see record.
  async loadPublished(id: string): Promise<PresetLookup> {
    const held = this.publishedWithId(id);
    const preset = held === undefined ? undefined : storedPresetOf(held);
    return preset === undefined ? { kind: "none" } : { kind: "found", preset };
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see record.
  async loadPublishedImage(id: string): Promise<PresetImageLookup> {
    const held = this.publishedWithId(id);
    if (held === undefined) return { kind: "none" };
    return {
      kind: "found",
      bytes: Uint8Array.from(held.thumbnail),
      type: held.thumbnailType,
    };
  }

  /** Test support only, standing for the owner's delete in the console, which frees a slot of the library. */
  remove(id: string): void {
    const index = this.indexOfHeld(id);
    if (index === -1) throw new Error(`no preset ${id}`);
    this.tables.rowsOldestFirst.splice(index, 1);
  }

  /** Test support only, standing for the staff screen's hide (ADR 0186), which the port does not have. */
  hide(id: string): void {
    const index = this.indexOfHeld(id);
    const held = this.tables.rowsOldestFirst[index];
    if (held !== undefined) {
      this.tables.rowsOldestFirst[index] = { ...held, status: "hidden" };
    }
  }

  /**
   * Test support only, standing for the staff screen's content update, which the port does not have: it
   * replaces the image and moves the revision up by one, as the update statement does. The document and the finish
   * stay as saved; it does not re-derive the finish the way the real update does.
   */
  reviseContent(
    id: string,
    image: {
      readonly thumbnail: Uint8Array;
      readonly thumbnailType: PresetThumbnailType;
    },
  ): void {
    const index = this.indexOfHeld(id);
    const held = this.tables.rowsOldestFirst[index];
    if (held === undefined) throw new Error(`no preset ${id}`);
    this.tables.rowsOldestFirst[index] = {
      ...held,
      thumbnail: Uint8Array.from(image.thumbnail),
      thumbnailType: image.thumbnailType,
      contentRevision: held.contentRevision + 1,
    };
  }

  /**
   * Test support only, standing for the administrator's move on the staff screen, which the port does not have. It
   * refuses what the table refuses: a position below 1, a fraction, and a position another preset of the same
   * organization holds. Since `0050` dropped `presets_sort_position_unique`, another organization's preset is no
   * collision, as on Neon.
   */
  place(id: string, sortPosition: number | null): void {
    const index = this.indexOfHeld(id);
    const held = this.tables.rowsOldestFirst[index];
    if (held === undefined) throw new Error(`no preset ${id}`);
    if (sortPosition !== null) this.requireFreePosition(held, sortPosition);
    this.tables.rowsOldestFirst[index] = { ...held, sortPosition };
  }

  /** Copies, so a test cannot change what the fake holds through what it read. This organization's rows, oldest
   *  first, hidden rows included. */
  heldPresets(): readonly HeldPreset[] {
    return this.ownRowsOldestFirst().map(heldPresetOf);
  }

  /** Placed rows by position, then the rest newest first. The sort is stable, and no two rows share a time here, so a
   *  tie on `id` (the last key of the SQL order) cannot arise. */
  private publishedInListingOrder(): HeldPreset[] {
    return this.ownRowsOldestFirst()
      .filter(
        (held) =>
          held.status === "published" &&
          held.schemaVersion <= CURRENT_SCHEMA_VERSION,
      )
      .reverse()
      .sort(byPlacedPositionThenKeepOrder);
  }

  /** The index in the shared table of this organization's row under `id`; `-1` for none, whoever else holds the id. */
  private indexOfHeld(id: string): number {
    return this.tables.rowsOldestFirst.findIndex(
      (held) => held.id === id && this.isOwn(held),
    );
  }

  private ownRowsOldestFirst(): RawPresetRow[] {
    return this.tables.rowsOldestFirst
      .filter((held) => this.isOwn(held))
      .map(copiedRow);
  }

  private isOwn(held: RawPresetRow): boolean {
    return held.organizationId === this.organizationId;
  }

  /** Every held row is published or hidden, which is `PRESET_IS_LIVE_SQL`'s live: hiding a preset frees no slot. */
  private liveCount(): number {
    return this.tables.rowsOldestFirst.filter((held) => this.isOwn(held))
      .length;
  }

  private requireFreePosition(held: HeldPreset, sortPosition: number): void {
    if (!Number.isInteger(sortPosition) || sortPosition < 1) {
      throw new Error(`sort_position ${String(sortPosition)} is not above 0`);
    }
    if (sortPosition > POSTGRES_INTEGER_MAX) {
      throw new Error(
        `sort_position ${String(sortPosition)} is past the integer column`,
      );
    }
    const isTaken = this.tables.rowsOldestFirst.some(
      (other) =>
        this.isOwn(other) &&
        other.id !== held.id &&
        other.sortPosition === sortPosition,
    );
    if (isTaken) {
      throw new Error(`sort_position ${String(sortPosition)} is already held`);
    }
  }

  private publishedWithId(id: string): HeldPreset | undefined {
    if (!isIdShape(id)) return undefined;
    return this.publishedInListingOrder().find((held) => held.id === id);
  }
}

/** `sort_position asc nulls last`; a comparison of 0 keeps the order the rows came in. */
function byPlacedPositionThenKeepOrder(
  left: HeldPreset,
  right: HeldPreset,
): number {
  if (left.sortPosition === right.sortPosition) return 0;
  if (left.sortPosition === null) return 1;
  if (right.sortPosition === null) return -1;
  return left.sortPosition - right.sortPosition;
}

function heldPresetOf({ organizationId, ...preset }: RawPresetRow): HeldPreset {
  void organizationId;
  return preset;
}

function copiedRow(held: RawPresetRow): RawPresetRow {
  return {
    ...held,
    walls: { ...held.walls },
    thumbnail: Uint8Array.from(held.thumbnail),
    ...(held.finish === undefined ? {} : { finish: { ...held.finish } }),
  };
}

function storedPresetOf(held: HeldPreset): StoredPreset | undefined {
  return readablePresetOf({
    id: held.id,
    shape: held.shape,
    walls: held.walls,
    heightMm: held.heightMm,
    schemaVersion: held.schemaVersion,
    document: JSON.parse(held.document),
    typedName: held.typedName,
    thumbnailType: held.thumbnailType,
    contentRevision: held.contentRevision,
  });
}
