import {
  FakeStaffPresetStore,
  type FakeStaffAuditStore,
  type StaffAuditDirectory,
  type HeldStaffPreset,
  type StaffPresetStore,
} from "@lemnaria/persistence";

import { aDesignId, currentAccountWorld } from "./account-world";
import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";

// The fake staff preset store joined to the account world's sessions: mock the instance module with
// `staffPresetStoreModule()` and call `freshStaffPresetWorld()` after `freshAccountWorld()`. Port calls are recorded.

export interface StaffPresetWorld {
  readonly fake: FakeStaffPresetStore;
  readonly port: StaffPresetStore;
  /** Every port method the route called, in order, as `store.listLive` or `store.moveTo`. */
  readonly calls: string[];
  /** Makes every port method reject with this error. */
  failWith: Error | undefined;
  /** Awaited after `loadLiveContent` has read and before it answers, so a test can hold two reads at the same moment. */
  afterContentRead: (() => Promise<void>) | undefined;
}

let current: StaffPresetWorld | undefined;
let plantedCount = 0;

export function currentStaffPresetWorld(): StaffPresetWorld {
  if (current === undefined) {
    throw new Error(
      "No staff preset world: call freshStaffPresetWorld() in beforeEach",
    );
  }
  return current;
}

/** `audit` is the log the fake commits its audit rows to, for a test that reads them back through the audit page. */
export function freshStaffPresetWorld(
  options: { readonly audit?: FakeStaffAuditStore } = {},
): StaffPresetWorld {
  const { sessions, now } = currentAccountWorld();
  const fake = new FakeStaffPresetStore({
    organizationId: LEMNARIA_ORGANIZATION_ID,
    sessions,
    now,
    ...options,
  });
  const calls: string[] = [];
  const world: StaffPresetWorld = {
    fake,
    calls,
    failWith: undefined,
    afterContentRead: undefined,
    port: {
      listLive: () => {
        calls.push("store.listLive");
        return answerOrFail(world, () => fake.listLive());
      },
      loadImage: (presetId) => {
        calls.push("store.loadImage");
        return answerOrFail(world, () => fake.loadImage(presetId));
      },
      setVisibility: (request) => {
        calls.push("store.setVisibility");
        return answerOrFail(world, () => fake.setVisibility(request));
      },
      moveTo: (request) => {
        calls.push("store.moveTo");
        return answerOrFail(world, () => fake.moveTo(request));
      },
      deletePreset: (request) => {
        calls.push("store.deletePreset");
        return answerOrFail(world, () => fake.deletePreset(request));
      },
      replaceContent: (request) => {
        calls.push("store.replaceContent");
        return answerOrFail(world, () => fake.replaceContent(request));
      },
      recordPresetFromKitchen: (request) => {
        calls.push("store.recordPresetFromKitchen");
        return answerOrFail(world, () => fake.recordPresetFromKitchen(request));
      },
      bindWorkingCopy: (request) => {
        calls.push("store.bindWorkingCopy");
        return answerOrFail(world, () => fake.bindWorkingCopy(request));
      },
      bindingOf: (designId) => {
        calls.push("store.bindingOf");
        return answerOrFail(world, () => fake.bindingOf(designId));
      },
      loadLiveContent: (presetId) => {
        calls.push("store.loadLiveContent");
        return answerOrFail(world, async () => {
          const lookup = await fake.loadLiveContent(presetId);
          await world.afterContentRead?.();
          return lookup;
        });
      },
    },
  };
  current = world;
  plantedCount = 0;
  return world;
}

function answerOrFail<Answer>(
  world: StaffPresetWorld,
  answer: () => Promise<Answer>,
): Promise<Answer> {
  return world.failWith === undefined
    ? answer()
    : Promise.reject(world.failWith);
}

export function staffPresetStoreModule() {
  return { getStaffPresetStore: () => currentStaffPresetWorld().port };
}

/** The bytes a planted image holds: a few, so a test can tell them from another preset's. */
export function imageBytesOf(label: string): Uint8Array {
  return new TextEncoder().encode(`IMAGE-${label}`);
}

/** A live preset in the room of the fake's default, planted with an id of its own; each is newer than the last. */
export function plantStaffPreset(
  fields: Partial<HeldStaffPreset> = {},
): HeldStaffPreset {
  plantedCount += 1;
  const id = fields.id ?? aDesignId();
  const preset: HeldStaffPreset = {
    id,
    shape: "L",
    walls: { aMm: 3560, bMm: 2920 },
    heightMm: 2600,
    thumbnail: imageBytesOf(id),
    thumbnailType: "image/png",
    status: "published",
    sortPosition: null,
    createdAt: new Date(Date.UTC(2026, 9, 1, 0, plantedCount)),
    ...fields,
  };
  currentStaffPresetWorld().fake.plant(preset);
  return preset;
}

/** `count` live presets placed 1 to `count`, in the order a person sees them. */
export function plantPlacedPresets(count: number): readonly string[] {
  return Array.from(
    { length: count },
    (_, index) => plantStaffPreset({ sortPosition: index + 1 }).id,
  );
}

/** The ids of every preset the fake holds, in the order the staff list shows them. */
export async function shownPresetOrder(): Promise<readonly string[]> {
  const listing = await currentStaffPresetWorld().fake.listLive();
  if (listing.kind !== "listed") throw new Error("the fake listed too many");
  return listing.presets.map(({ id }) => id);
}

/** What the audit page names a preset by while its row is held; a deleted preset has none, so it reads as gone. */
export function auditNameColumnsOf(
  presetId: string,
): ReturnType<StaffAuditDirectory["presetOf"]> {
  const held = currentStaffPresetWorld()
    .fake.heldPresets()
    .find(({ id }) => id === presetId);
  if (held === undefined) return undefined;
  const { aMm, bMm } = held.walls;
  return {
    typedName: held.typedName ?? null,
    shape: held.shape,
    wallsMm: [aMm, bMm],
    finish: null,
  };
}
