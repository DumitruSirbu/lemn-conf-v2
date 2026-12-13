import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";

import { FakePresetRepository } from "../../src/fake-preset-repository.js";
import { NeonPresetRepository } from "../../src/neon-preset-repository.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import type { PresetToRecord } from "../../src/preset-repository.js";
import { ScopedExecutor } from "../../src/scoped-executor.js";
import type { StatementBuilder } from "../../src/scoped-executor.js";
import { FAKE_ORGANIZATION_A } from "./fake-organizations.js";
import { mockedScopedDriver } from "./mocked-neon-query-driver.js";
import { aPresetIn } from "./preset-order-model.js";
import type { Room } from "./preset-order-model.js";
import { statementsBuiltUnder } from "./recording-scoped-executor.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";
import { asNeonExecutor } from "./recording-scoped-executor.js";

/** Where `insertUnlessHeldStatement` binds the minted id: after the bound and the organization it is named under twice. */
export const RECORDED_ID_VALUE_INDEX = 3;

/** The one statement `build` makes, as the executor would hand it to the driver, under `organization`. */
export async function builtStatement(
  build: StatementBuilder<RecordedStatement>,
  organization: OrganizationId = FAKE_ORGANIZATION_A,
): Promise<RecordedStatement> {
  const [statement, ...others] = await statementsBuiltUnder(
    organization,
    (scope) => [build(scope)],
  );
  if (statement === undefined || others.length > 0) {
    throw new Error("the builder did not make exactly one statement");
  }
  return statement;
}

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

export function neonRepository(
  organization: OrganizationId = FAKE_ORGANIZATION_A,
): NeonPresetRepository {
  return new NeonPresetRepository(
    asNeonExecutor(new ScopedExecutor(organization, mockedScopedDriver)),
  );
}

export async function fakeLibraryOf(
  size: number,
  mix: LibraryMix,
  presets = new FakePresetRepository(FAKE_ORGANIZATION_A),
): Promise<FakePresetRepository> {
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
