// M21 W5 QA (W5-6, sequences): a 422 PREMIUM_CABINET_LOCKED through the app's own session store, its one coalescer and the
// real repository, with only `fetch` replaced. The S10 tests hold the latch at the coalescer and the sentence at the model;
// none walks the customer from the refused design to another and back, which is where the store's `hydrate` resets
// `saveStatus` to idle.
//
// Checked at every step: within one load a refused design is sent once, however many edits follow; a fresh load of it
// shows the stored copy, so its next edit is sent again (and refused again here, so its notice returns); the other
// design is always written; and the refused design stays editable (`canWrite` and the edit apply).
import { KITCHEN_L_DESIGN, type DesignId } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DESIGN_A = "qa-w5-design-a" as DesignId;
const DESIGN_B = "qa-w5-design-b" as DesignId;
const SETTLE_MS = 20_000;

interface Sent {
  readonly method: string;
  readonly designId: string;
}

let sent: Sent[];
let refuseWith: Map<string, () => Response>;
let nextRevision: number;

type SessionStore = Awaited<ReturnType<typeof importSessionStore>>;

async function importSessionStore() {
  vi.resetModules();
  const module = await import("../../src/store/configurator-store");
  return module.useConfiguratorStore;
}

function answerSave(url: string, init: RequestInit): Promise<Response> {
  const designId = url.split("/").at(-1) ?? "";
  sent.push({ method: init.method ?? "GET", designId });
  const refusal = refuseWith.get(designId);
  if (refusal !== undefined) return Promise.resolve(refusal());
  nextRevision += 1;
  return Promise.resolve(
    new Response(
      JSON.stringify({ id: designId, revision: String(nextRevision) }),
      { status: 200 },
    ),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 27, 9, 0, 0) });
  sent = [];
  refuseWith = new Map();
  nextRevision = 10;
  vi.stubGlobal("fetch", answerSave);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function load(store: SessionStore, designId: DesignId): void {
  store.getState().hydrate({
    designId,
    design: structuredClone(KITCHEN_L_DESIGN),
    revision: "1",
    canWrite: true,
  });
}

/** One edit that always applies: the first body that may be removed. */
function edit(store: SessionStore): void {
  const state = store.getState();
  const removable = state.records.find((record) => record.canDelete);
  if (removable === undefined) throw new Error("nothing removable to edit");
  state.select({ kind: "placement", id: removable.id });
  state.remove();
}

async function pass(): Promise<void> {
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
}

function putsTo(designId: DesignId): number {
  return sent.filter(
    (request) => request.designId === designId && request.method === "PUT",
  ).length;
}

describe("a refused design, another design, and the refused design again", () => {
  it("sends the refused design once more after a fresh load, and brings the premium-locked status back when it is refused again", async () => {
    refuseWith.set(DESIGN_A, () => {
      return new Response(JSON.stringify({ code: "PREMIUM_CABINET_LOCKED" }), {
        status: 422,
      });
    });
    const store = await importSessionStore();
    load(store, DESIGN_A);
    edit(store);
    await pass();
    expect(store.getState().saveStatus).toBe("premium-locked");
    expect(putsTo(DESIGN_A)).toBe(1);

    load(store, DESIGN_B);
    expect(store.getState().saveStatus).toBe("idle");
    edit(store);
    await pass();
    expect(putsTo(DESIGN_B)).toBe(1);
    expect(store.getState().saveStatus).toBe("idle");

    load(store, DESIGN_A);
    expect(store.getState().saveStatus).toBe("idle");
    const designBeforeEdit = store.getState().design;
    edit(store);
    await pass();

    expect(store.getState().design).not.toBe(designBeforeEdit);
    expect(store.getState().saveStatus).toBe("premium-locked");
    expect(store.getState().canWrite).toBe(true);
    expect(putsTo(DESIGN_A)).toBe(2);

    edit(store);
    edit(store);
    await pass();
    expect(store.getState().saveStatus).toBe("premium-locked");
    expect(putsTo(DESIGN_A), "within one load it is sent once").toBe(2);
  });

  it("does not let the refused design's latch silence another design's saves, and sends the refused design once per fresh load, however often it is revisited", async () => {
    refuseWith.set(DESIGN_A, () => {
      return new Response(JSON.stringify({ code: "PREMIUM_CABINET_LOCKED" }), {
        status: 422,
      });
    });
    const store = await importSessionStore();
    load(store, DESIGN_A);
    edit(store);
    await pass();

    for (const round of [1, 2, 3]) {
      load(store, DESIGN_B);
      edit(store);
      await pass();
      expect(putsTo(DESIGN_B), `round ${String(round)}`).toBe(round);
      expect(store.getState().saveStatus).toBe("idle");

      load(store, DESIGN_A);
      edit(store);
      edit(store);
      await pass();
      expect(store.getState().saveStatus).toBe("premium-locked");
      expect(putsTo(DESIGN_A), `round ${String(round)}`).toBe(1 + round);
    }
    expect(putsTo(DESIGN_A)).toBe(4);
  });

  it("keeps the design editable and offers no session-expired state while the status is premium-locked", async () => {
    refuseWith.set(DESIGN_A, () => {
      return new Response(JSON.stringify({ code: "PREMIUM_CABINET_LOCKED" }), {
        status: 422,
      });
    });
    const store = await importSessionStore();
    load(store, DESIGN_A);
    edit(store);
    await pass();

    const countBefore = store.getState().design.placements.length;
    edit(store);
    edit(store);
    await pass();

    expect(store.getState().design.placements.length).toBe(countBefore - 2);
    expect(store.getState().saveStatus).toBe("premium-locked");
    expect(store.getState().saveStatus).not.toBe("unauthorized");
    expect(putsTo(DESIGN_A)).toBe(1);
  });

  it("stays stopped, and not premium-locked, for a 422 whose code is another", async () => {
    refuseWith.set(DESIGN_A, () => {
      return new Response(JSON.stringify({ code: "SOMETHING_ELSE" }), {
        status: 422,
      });
    });
    const store = await importSessionStore();
    load(store, DESIGN_A);
    edit(store);
    await pass();

    expect(store.getState().saveStatus).toBe("stopped");
    expect(putsTo(DESIGN_A)).toBe(1);
  });
});
