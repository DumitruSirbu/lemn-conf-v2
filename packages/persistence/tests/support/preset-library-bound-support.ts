import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";

import { FakePresetRepository } from "../../src/fake-preset-repository.js";
import { NeonPresetRepository } from "../../src/neon-preset-repository.js";
import type { PresetToRecord } from "../../src/preset-repository.js";
import type { StatementTag } from "../../src/preset-statements.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./leaked-connection-markers.js";
import { aPresetIn } from "./preset-order-model.js";
import type { Room } from "./preset-order-model.js";

export interface Recorded {
  readonly text: string;
  readonly values: readonly unknown[];
}

export const recorder: StatementTag<Recorded> = (strings, ...values) => ({
  text: strings.join("?"),
  values,
});

export function normalised(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** The status mix a library is filled with: every row published, every row hidden, or alternately. */
export const LIBRARY_MIXES = ["published", "hidden", "alternating"] as const;
export type LibraryMix = (typeof LIBRARY_MIXES)[number];

const A_LIBRARY_ROOM: Room = {
  shape: "L",
  walls: {
    aMm: KITCHEN_L_DESIGN.room.widthMm,
    bMm: KITCHEN_L_DESIGN.room.depthMm,
  },
};

export function aPresetToRecord(): PresetToRecord {
  return aPresetIn(A_LIBRARY_ROOM);
}

export function neonRepository(): NeonPresetRepository {
  return new NeonPresetRepository(WELL_FORMED_UNREACHABLE_VALUE);
}

export async function fakeLibraryOf(
  size: number,
  mix: LibraryMix,
): Promise<FakePresetRepository> {
  const presets = new FakePresetRepository();
  for (let index = 0; index < size; index += 1) {
    const { id } = await presets.record(aPresetToRecord());
    if (isHiddenAt(index, mix)) presets.hide(id);
  }
  return presets;
}

function isHiddenAt(index: number, mix: LibraryMix): boolean {
  if (mix === "alternating") return index % 2 === 0;
  return mix === "hidden";
}
