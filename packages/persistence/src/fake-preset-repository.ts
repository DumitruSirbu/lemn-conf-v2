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
import {
  isIdShape,
  isWithinWindow,
  requireValidPresetNeighbourhood,
  requireValidPresetToRecord,
  storedFinishJsonOf,
} from "./preset-validation.js";
import { PresetLibraryFullError } from "./preset-repository.js";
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

/**
 * In-memory `PresetRepository` for tests that need the port's contract without a database. It cannot stand for a
 * server's refusals beyond the shared checks and the library bound, nor for how the driver carries bytes.
 */
export class FakePresetRepository implements PresetRepository {
  /** Oldest first, so the newest is the last: the table's `created_at` order without a clock. */
  private readonly presetsOldestFirst: HeldPreset[] = [];

  // eslint-disable-next-line @typescript-eslint/require-await -- a refusal rejects, as the Neon repository's does.
  async record(preset: PresetToRecord): Promise<{ readonly id: string }> {
    const document = requireValidPresetToRecord(preset);
    const finishJson = storedFinishJsonOf(preset.design);
    if (this.liveCount() >= PRESET_LIBRARY_BOUND) {
      throw new PresetLibraryFullError();
    }
    const id = generateDesignId();
    this.presetsOldestFirst.push({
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
    this.presetsOldestFirst.splice(index, 1);
  }

  /** Test support only, standing for the staff screen's hide (ADR 0186), which the port does not have. */
  hide(id: string): void {
    const index = this.indexOfHeld(id);
    const held = this.presetsOldestFirst[index];
    if (held !== undefined) {
      this.presetsOldestFirst[index] = { ...held, status: "hidden" };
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
    const index = this.presetsOldestFirst.findIndex((held) => held.id === id);
    const held = this.presetsOldestFirst[index];
    if (held === undefined) throw new Error(`no preset ${id}`);
    this.presetsOldestFirst[index] = {
      ...held,
      thumbnail: Uint8Array.from(image.thumbnail),
      thumbnailType: image.thumbnailType,
      contentRevision: held.contentRevision + 1,
    };
  }

  /**
   * Test support only, standing for the administrator's move on the staff screen, which the port does not have. It
   * refuses what the table refuses: a position below 1, a fraction, and a position another preset holds.
   */
  place(id: string, sortPosition: number | null): void {
    const index = this.presetsOldestFirst.findIndex((held) => held.id === id);
    const held = this.presetsOldestFirst[index];
    if (held === undefined) throw new Error(`no preset ${id}`);
    if (sortPosition !== null) this.requireFreePosition(held, sortPosition);
    this.presetsOldestFirst[index] = { ...held, sortPosition };
  }

  /** Copies, so a test cannot change what the fake holds through what it read. Oldest first, hidden rows included. */
  heldPresets(): readonly HeldPreset[] {
    return this.presetsOldestFirst.map((held) => ({
      ...held,
      walls: { ...held.walls },
      thumbnail: Uint8Array.from(held.thumbnail),
      ...(held.finish === undefined ? {} : { finish: { ...held.finish } }),
    }));
  }

  /** Placed rows by position, then the rest newest first. The sort is stable, and no two rows share a time here, so a
   *  tie on `id` (the last key of the SQL order) cannot arise. */
  private publishedInListingOrder(): HeldPreset[] {
    return this.presetsOldestFirst
      .filter(
        (held) =>
          held.status === "published" &&
          held.schemaVersion <= CURRENT_SCHEMA_VERSION,
      )
      .reverse()
      .sort(byPlacedPositionThenKeepOrder);
  }

  private indexOfHeld(id: string): number {
    return this.presetsOldestFirst.findIndex((held) => held.id === id);
  }

  /** Every held row is published or hidden, which is `PRESET_IS_LIVE_SQL`'s live: hiding a preset frees no slot. */
  private liveCount(): number {
    return this.presetsOldestFirst.length;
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
    const isTaken = this.presetsOldestFirst.some(
      (other) => other.id !== held.id && other.sortPosition === sortPosition,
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
