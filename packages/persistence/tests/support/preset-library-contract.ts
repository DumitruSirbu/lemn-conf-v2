import { describe, expect, it } from "vitest";

import type { OrganizationId } from "../../src/organization-directory.js";
import {
  PresetLibraryFullError,
  PresetRepositoryError,
} from "../../src/preset-repository.js";
import type { PresetRepository } from "../../src/preset-repository.js";
import { PRESET_LIBRARY_BOUND } from "../../src/preset-statements.js";
import { aPresetToRecord } from "./preset-library-bound-support.js";
import { aPresetIn, neighbourhoodOf } from "./preset-order-model.js";
import type { Room } from "./preset-order-model.js";
import { rejectionOf } from "./rejection-of.js";

/** What one arm (the fake, or the database) provides for one organization of a library both organizations share. */
export interface PresetWorld {
  readonly organizationId: OrganizationId;
  readonly repository: PresetRepository;
  /** The other organization over the same tables (F-1's organization B). */
  rival(): PresetWorld;
  /**
   * Plants live presets of this organization in `room`, as the owner credential writes them, at no position, and
   * answers their ids. `hidden` of them are hidden; the rest are published.
   */
  plant(count: number, options?: PlantOptions): Promise<string[]>;
  /** Every column of the row under `id`, whichever organization holds it; equal exactly when nothing wrote the row. */
  rawRow(id: string): Promise<unknown>;
  /** The organization that holds the row under `id`, whoever asks; `undefined` when no row holds it. */
  organizationOfRow(id: string): Promise<number | undefined>;
  /** How many live (published or hidden) presets this organization holds. */
  liveCount(): Promise<number>;
  /** The id the next `record` of any organization mints, instead of a fresh one. */
  forceNextId(id: string): void;
}

export interface PlantOptions {
  readonly room?: Room;
  readonly hidden?: number;
}

export interface PresetLibraryContractOptions {
  /** Where a case's planting of a whole library is slow, the case is given this long. */
  readonly timeoutMs: number;
}

/** The room every case lists and plants in, so a leak from the other organization would show in the listing. */
export const A_ROOM: Room = { shape: "L", walls: { aMm: 3560, bMm: 2600 } };
const STEP_ONE_LIMIT = 8;

/**
 * What two organizations sharing one `presets` table promise (M18 W6b-1 for the public reads, W6b-4 for `record`, W6b-6),
 * asked of the fake and of the Neon repository alike. Every comparison first asserts that the rows it compares are
 * there: a comparison with nothing planted proves nothing.
 */
export function describePresetLibraryContract(
  arm: string,
  newWorld: () => Promise<PresetWorld>,
  { timeoutMs }: PresetLibraryContractOptions,
): void {
  describe(`${arm}: reads under another organization's rows`, () => {
    it(
      "lists only its own presets when the other organization holds more, and newer, in the same room",
      async () => {
        const worldA = await newWorld();
        const worldB = worldA.rival();
        const ownIds = await recordedIn(worldA.repository, 2);
        const rivalIds = await worldB.plant(5);
        expect(rivalIds).toHaveLength(5);

        const listedByA = await idsListedBy(worldA.repository);
        const listedByB = await idsListedBy(worldB.repository);

        expect(listedByA).toEqual([...ownIds].reverse());
        expect([...listedByB].sort()).toEqual([...rivalIds].sort());
      },
      timeoutMs,
    );

    it(
      "answers none for the other organization's preset, by id and for its image, and finds its own",
      async () => {
        const worldA = await newWorld();
        const worldB = worldA.rival();
        const [ownId] = await recordedIn(worldA.repository, 1);
        const [rivalId] = await worldB.plant(1);
        expect(ownId).toBeDefined();
        expect(rivalId).toBeDefined();

        expect(await worldA.repository.loadPublished(rivalId ?? "")).toEqual({
          kind: "none",
        });
        expect(
          await worldA.repository.loadPublishedImage(rivalId ?? ""),
        ).toEqual({ kind: "none" });
        expect(await worldB.repository.loadPublished(ownId ?? "")).toEqual({
          kind: "none",
        });
        expect(await worldB.repository.loadPublishedImage(ownId ?? "")).toEqual(
          { kind: "none" },
        );
        expect((await worldA.repository.loadPublished(ownId ?? "")).kind).toBe(
          "found",
        );
        expect(
          (await worldA.repository.loadPublishedImage(ownId ?? "")).kind,
        ).toBe("found");
      },
      timeoutMs,
    );

    it(
      "writes a row that carries its own organization, and leaves every row of the other organization as it was",
      async () => {
        const worldA = await newWorld();
        const worldB = worldA.rival();
        const rivalIds = await worldB.plant(3, { hidden: 1 });
        const before = await Promise.all(
          rivalIds.map((id) => worldA.rawRow(id)),
        );
        expect(before).toHaveLength(3);

        const ownIds = await recordedIn(worldA.repository, 3);

        const after = await Promise.all(
          rivalIds.map((id) => worldA.rawRow(id)),
        );
        expect(after).toEqual(before);
        for (const id of ownIds) {
          expect(await worldA.organizationOfRow(id)).toBe(
            worldA.organizationId,
          );
        }
        for (const id of rivalIds) {
          expect(await worldA.organizationOfRow(id)).toBe(
            worldB.organizationId,
          );
        }
      },
      timeoutMs,
    );
  });

  describe(`${arm}: an id the other organization holds`, () => {
    it(
      "is the repository error and never recorded, when the other organization holds the same preset under it",
      async () => {
        const worldA = await newWorld();
        const worldB = worldA.rival();
        const preset = aPresetToRecord();
        const takenId = "T".repeat(21);
        worldB.forceNextId(takenId);
        await worldB.repository.record(preset);
        const rivalRow = await worldA.rawRow(takenId);
        expect(rivalRow).toBeDefined();

        worldA.forceNextId(takenId);
        const failure = await rejectionOf(worldA.repository.record(preset));

        expect(failure).toBeInstanceOf(PresetRepositoryError);
        expect(failure).not.toBeInstanceOf(PresetLibraryFullError);
        expect(await worldA.rawRow(takenId)).toEqual(rivalRow);
        expect(await worldA.organizationOfRow(takenId)).toBe(
          worldB.organizationId,
        );
        expect(await worldA.liveCount()).toBe(0);
        expect(await worldA.repository.loadPublished(takenId)).toEqual({
          kind: "none",
        });
      },
      timeoutMs,
    );
  });

  describe(`${arm}: the library bound is each organization's own`, () => {
    it(
      "refuses the save after the 200th live preset of its own, while the other organization is full too, and changes no count",
      async () => {
        const worldA = await newWorld();
        const worldB = worldA.rival();
        await worldB.plant(PRESET_LIBRARY_BOUND);
        await worldA.plant(PRESET_LIBRARY_BOUND - 1);
        expect(await worldB.liveCount()).toBe(PRESET_LIBRARY_BOUND);
        expect(await worldA.liveCount()).toBe(PRESET_LIBRARY_BOUND - 1);

        const { id } = await worldA.repository.record(aPresetToRecord());
        expect(await worldA.organizationOfRow(id)).toBe(worldA.organizationId);
        expect(await worldA.liveCount()).toBe(PRESET_LIBRARY_BOUND);
        expect(await worldB.liveCount()).toBe(PRESET_LIBRARY_BOUND);

        const refusal = await rejectionOf(
          worldA.repository.record(aPresetToRecord()),
        );

        expect(refusal).toBeInstanceOf(PresetLibraryFullError);
        expect(await worldA.liveCount()).toBe(PRESET_LIBRARY_BOUND);
        expect(await worldB.liveCount()).toBe(PRESET_LIBRARY_BOUND);
      },
      timeoutMs,
    );

    it(
      "takes a save while the other organization is full, and counts a hidden preset toward its own organization only",
      async () => {
        const worldA = await newWorld();
        const worldB = worldA.rival();
        await worldB.plant(PRESET_LIBRARY_BOUND, { hidden: 50 });
        expect(await worldB.liveCount()).toBe(PRESET_LIBRARY_BOUND);
        expect(await worldA.liveCount()).toBe(0);

        await worldA.repository.record(aPresetToRecord());

        expect(await worldA.liveCount()).toBe(1);
        expect(await worldB.liveCount()).toBe(PRESET_LIBRARY_BOUND);
      },
      timeoutMs,
    );

    it(
      "answers a full library as full, not as an id conflict, when the id it minted is held by the other organization",
      async () => {
        const worldA = await newWorld();
        const worldB = worldA.rival();
        await worldA.plant(PRESET_LIBRARY_BOUND);
        const takenId = "K".repeat(21);
        worldB.forceNextId(takenId);
        await worldB.repository.record(aPresetToRecord());
        expect(await worldB.organizationOfRow(takenId)).toBe(
          worldB.organizationId,
        );
        expect(await worldA.liveCount()).toBe(PRESET_LIBRARY_BOUND);

        worldA.forceNextId(takenId);
        const refusal = await rejectionOf(
          worldA.repository.record(aPresetToRecord()),
        );

        expect(refusal).toBeInstanceOf(PresetLibraryFullError);
      },
      timeoutMs,
    );

    it(
      "counts its own hidden presets toward its own bound",
      async () => {
        const worldA = await newWorld();
        await worldA.plant(PRESET_LIBRARY_BOUND, {
          hidden: PRESET_LIBRARY_BOUND / 2,
        });
        expect(await worldA.liveCount()).toBe(PRESET_LIBRARY_BOUND);

        const refusal = await rejectionOf(
          worldA.repository.record(aPresetToRecord()),
        );

        expect(refusal).toBeInstanceOf(PresetLibraryFullError);
      },
      timeoutMs,
    );
  });
}

async function recordedIn(
  repository: PresetRepository,
  count: number,
): Promise<string[]> {
  const ids: string[] = [];
  for (let made = 0; made < count; made += 1) {
    ids.push((await repository.record(aPresetIn(A_ROOM))).id);
  }
  return ids;
}

async function idsListedBy(repository: PresetRepository): Promise<string[]> {
  const { presets } = await repository.listPublishedNear(
    neighbourhoodOf(A_ROOM, 0, STEP_ONE_LIMIT),
  );
  return presets.map((preset) => preset.id);
}
