import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FakePresetRepository,
  FakePresetTables,
} from "../src/fake-preset-repository.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import { forcedEventId } from "./support/forced-event-id.js";
import { aPresetToRecord } from "./support/preset-library-bound-support.js";
import {
  A_ROOM,
  describePresetLibraryContract,
} from "./support/preset-library-contract.js";
import type {
  PlantOptions,
  PresetWorld,
} from "./support/preset-library-contract.js";
import { aPresetIn } from "./support/preset-order-model.js";

vi.mock("nanoid", async (importOriginal) =>
  (await import("./support/forced-event-id.js")).passingThrough(
    await importOriginal<typeof import("nanoid")>(),
  ),
);

/**
 * M18 W6b-1, W6b-4 and W6b-6 against the fake: two organizations over one `FakePresetTables`, the contract the Neon
 * repository is held to in `neon-preset-repository.cross-organization.live.test.ts`, and what only the fake decides.
 */
afterEach(() => {
  forcedEventId.next = undefined;
});

function worldOf(
  presets: FakePresetRepository,
  rivalOrganization: typeof FAKE_ORGANIZATION_A,
): PresetWorld {
  const { tables, organizationId } = presets;
  return {
    organizationId,
    repository: presets,
    rival: () =>
      worldOf(
        new FakePresetRepository(rivalOrganization, tables),
        organizationId,
      ),
    async plant(count, options: PlantOptions = {}) {
      const room = options.room ?? A_ROOM;
      const ids: string[] = [];
      for (let made = 0; made < count; made += 1) {
        ids.push((await presets.record(aPresetIn(room))).id);
      }
      ids.slice(0, options.hidden ?? 0).forEach((id) => {
        presets.hide(id);
      });
      return ids;
    },
    rawRow: (id) =>
      Promise.resolve(
        JSON.stringify(tables.rawRows().find((row) => row.id === id)),
      ),
    organizationOfRow: (id) =>
      Promise.resolve(
        tables.rawRows().find((row) => row.id === id)?.organizationId,
      ),
    liveCount: () => Promise.resolve(presets.heldPresets().length),
    forceNextId: (id) => {
      forcedEventId.next = id;
    },
  };
}

describePresetLibraryContract(
  "FakePresetRepository",
  () =>
    Promise.resolve(
      worldOf(
        new FakePresetRepository(FAKE_ORGANIZATION_A, new FakePresetTables()),
        FAKE_ORGANIZATION_B,
      ),
    ),
  { timeoutMs: 20_000 },
);

describe("what the fake decides itself about two organizations", () => {
  function twoRepositories() {
    const tables = new FakePresetTables();
    return {
      tables,
      a: new FakePresetRepository(FAKE_ORGANIZATION_A, tables),
      b: new FakePresetRepository(FAKE_ORGANIZATION_B, tables),
    };
  }

  it("holds each organization's presets apart: heldPresets answers its own, and the owner's reading answers both", async () => {
    const { tables, a, b } = twoRepositories();
    await a.record(aPresetToRecord());
    await b.record(aPresetToRecord());
    await b.record(aPresetToRecord());

    expect(a.heldPresets()).toHaveLength(1);
    expect(b.heldPresets()).toHaveLength(2);
    expect(tables.rawRows().map((row) => row.organizationId)).toEqual([
      FAKE_ORGANIZATION_A,
      FAKE_ORGANIZATION_B,
      FAKE_ORGANIZATION_B,
    ]);
  });

  it("takes a position the other organization holds, because the sort-position key is per organization since 0050", async () => {
    const { a, b } = twoRepositories();
    const { id: ownId } = await a.record(aPresetToRecord());
    const { id: rivalId } = await b.record(aPresetToRecord());
    b.place(rivalId, 1);

    a.place(ownId, 1);

    expect(a.heldPresets()[0]?.sortPosition).toBe(1);
    expect(b.heldPresets()[0]?.sortPosition).toBe(1);
  });

  it("refuses a position a preset of the same organization holds", async () => {
    const { a } = twoRepositories();
    const { id: firstId } = await a.record(aPresetToRecord());
    const { id: secondId } = await a.record(aPresetToRecord());
    a.place(firstId, 1);

    expect(() => {
      a.place(secondId, 1);
    }).toThrow(/already held/);
  });

  it("does not act on the other organization's preset: remove, hide and place answer as for a preset it does not hold", async () => {
    const { a, b } = twoRepositories();
    const { id: rivalId } = await b.record(aPresetToRecord());

    expect(() => {
      a.remove(rivalId);
    }).toThrow(/no preset/);
    expect(() => {
      a.place(rivalId, 1);
    }).toThrow(/no preset/);
    a.hide(rivalId);
    expect(b.heldPresets()[0]?.status).toBe("published");
  });
});
