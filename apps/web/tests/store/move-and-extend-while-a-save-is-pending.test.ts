// The store's `onDesignChanged` seam wired to the real save coalescer over a repository that holds the first write
// open: a move and an extend taken while a save is in flight must not block, must not write two designs at once, and
// must leave the last write carrying the final design. Previews are never writes.
import type { Design, DesignId } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createSaveCoalescer,
  type ClientSaveRepository,
  type CoalescedSaveRequest,
  type CoalescedSaveResult,
} from "../../src/persistence/save-coalescer";
import {
  createRigStore,
  FRIDGE_STRIP_IDS,
  PANTRY_ID,
  removeThroughTheStore,
  selectPlacement,
} from "../support/position-action-rig";

const REVISION = "1";

class HoldingRepository implements ClientSaveRepository {
  readonly writes: Design[] = [];
  maxInFlight = 0;
  private inFlight = 0;
  private holdNext = 0;
  private readonly releases: (() => void)[] = [];

  holdTheNextWrite(): void {
    this.holdNext += 1;
  }

  releaseHeldWrites(): void {
    for (const release of this.releases.splice(0)) release();
  }

  save({ id, design }: CoalescedSaveRequest): Promise<CoalescedSaveResult> {
    this.writes.push(design);
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    const answer = { id: id ?? ("saved" as DesignId), revision: REVISION };
    const held = this.holdNext > 0;
    if (held) this.holdNext -= 1;
    return new Promise<CoalescedSaveResult>((resolve) => {
      const settle = () => {
        this.inFlight -= 1;
        resolve(answer);
      };
      if (held) this.releases.push(settle);
      else settle();
    });
  }
}

let repository: HoldingRepository;

function savingStore() {
  const coalescer = createSaveCoalescer({
    repository,
    getDesignId: () => "pending-save-design" as DesignId,
    getGeneration: () => 0,
    getRevision: () => REVISION,
    readCurrentRevision: () => Promise.resolve(REVISION),
    onSaved: () => undefined,
    onSaveStatusChange: () => undefined,
  });
  const store = createRigStore({
    onDesignChanged: (design) => {
      coalescer.scheduleSave(design);
    },
  });
  removeThroughTheStore(store, FRIDGE_STRIP_IDS);
  return store;
}

beforeEach(() => {
  vi.useFakeTimers();
  repository = new HoldingRepository();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("position actions while the first write is still in flight", () => {
  it("applies each action at once and writes the final design last, one write at a time", async () => {
    const store = savingStore();
    await vi.runAllTimersAsync();
    repository.writes.length = 0;
    selectPlacement(store, PANTRY_ID);
    repository.holdTheNextWrite();

    store.getState().extendSelected("higher");
    const afterExtend = store.getState().design;
    await vi.runAllTimersAsync();
    expect(repository.writes).toEqual([afterExtend]);
    store.getState().moveSelected("lower");
    store.getState().positionPreview({ kind: "move", side: "higher" });
    store.getState().moveSelected("higher");
    const finalDesign = store.getState().design;

    expect(store.getState().selection).toEqual({
      kind: "placement",
      id: PANTRY_ID,
    });
    await vi.runAllTimersAsync();
    expect(repository.writes).toEqual([afterExtend]);

    repository.releaseHeldWrites();
    await vi.runAllTimersAsync();

    expect(repository.writes.at(-1)).toBe(finalDesign);
    expect(repository.maxInFlight).toBe(1);
    expect(repository.writes.length).toBeLessThanOrEqual(3);
  });

  it("writes nothing for a preview, a refusal or an extend nobody offered", async () => {
    const store = savingStore();
    await vi.runAllTimersAsync();
    repository.writes.length = 0;
    selectPlacement(store, PANTRY_ID);

    store.getState().positionPreview({ kind: "move", side: "higher" });
    store.getState().positionPreview({ kind: "extend", side: "lower" });
    store.getState().extendSelected("lower");
    store.getState().deselect();
    store.getState().moveSelected("lower");
    await vi.runAllTimersAsync();

    expect(repository.writes).toEqual([]);
  });
});
