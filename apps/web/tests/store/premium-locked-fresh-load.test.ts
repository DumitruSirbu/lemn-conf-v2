// A premium-locked refusal belongs to the document the server refused. A fresh load of the same design shows the
// stored copy, not that document, so the next edit of it is sent; every other refusal, and a write this tab still
// holds, keep their latch across the same trip. Through the app's own session store, its one coalescer and the real
// repository, with only `fetch` replaced.
import { KITCHEN_L_DESIGN, type DesignId } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DESIGN_A = "fresh-load-design-a" as DesignId;
const DESIGN_B = "fresh-load-design-b" as DesignId;
const SETTLE_MS = 20_000;
const PREMIUM_LOCKED = { status: 422, code: "PREMIUM_CABINET_LOCKED" };

interface Refusal {
  readonly status: number;
  readonly code?: string;
}

interface Sent {
  readonly method: string;
  readonly designId: string;
}

let sent: Sent[];
let refusals: Map<string, Refusal>;
let heldAnswers: Map<string, (() => void)[]>;
let designsToHold: Set<string>;
let nextRevision: number;

type SessionStore = Awaited<ReturnType<typeof importSessionStore>>;

async function importSessionStore() {
  vi.resetModules();
  const module = await import("../../src/store/configurator-store");
  return module.useConfiguratorStore;
}

function answerOf(designId: string): Response {
  const refusal = refusals.get(designId);
  if (refusal !== undefined) {
    const body = refusal.code === undefined ? {} : { code: refusal.code };
    return new Response(JSON.stringify(body), { status: refusal.status });
  }
  nextRevision += 1;
  return new Response(
    JSON.stringify({ id: designId, revision: String(nextRevision) }),
    { status: 200 },
  );
}

function answerSave(url: string, init: RequestInit): Promise<Response> {
  const designId = url.split("/").at(-1) ?? "";
  sent.push({ method: init.method ?? "GET", designId });
  if (!designsToHold.has(designId)) return Promise.resolve(answerOf(designId));
  return new Promise((resolve) => {
    const releases = heldAnswers.get(designId) ?? [];
    releases.push(() => {
      resolve(answerOf(designId));
    });
    heldAnswers.set(designId, releases);
  });
}

/** Answers every request of `designId` held back so far, with whatever it is refused with or given now. */
async function answerHeld(designId: DesignId): Promise<void> {
  for (const release of heldAnswers.get(designId) ?? []) release();
  heldAnswers.delete(designId);
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 27, 9, 0, 0) });
  sent = [];
  refusals = new Map();
  heldAnswers = new Map();
  designsToHold = new Set();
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

/** A refused design A, a visit to B that is saved, and a fresh load of A. */
async function refusedThenAwayAndBack(refusal: Refusal): Promise<SessionStore> {
  refusals.set(DESIGN_A, refusal);
  const store = await importSessionStore();
  load(store, DESIGN_A);
  edit(store);
  await pass();
  expect(putsTo(DESIGN_A)).toBe(1);

  load(store, DESIGN_B);
  edit(store);
  await pass();
  load(store, DESIGN_A);
  return store;
}

describe("a premium-locked refusal, then another design, then a fresh load of the first", () => {
  it("sends the next harmless edit, which the server accepts, and the design ends saved", async () => {
    const store = await refusedThenAwayAndBack(PREMIUM_LOCKED);
    refusals.delete(DESIGN_A);
    const revisionBefore = store.getState().revision;

    edit(store);
    await pass();

    expect(putsTo(DESIGN_A)).toBe(2);
    expect(store.getState().saveStatus).toBe("idle");
    expect(store.getState().revision).not.toBe(revisionBefore);
    expect(store.getState().savedDesign).toEqual(store.getState().design);
  });

  it("is told premium-locked again, once, if the server refuses the new edit as well", async () => {
    const store = await refusedThenAwayAndBack(PREMIUM_LOCKED);

    edit(store);
    await pass();
    expect(putsTo(DESIGN_A)).toBe(2);
    expect(store.getState().saveStatus).toBe("premium-locked");

    edit(store);
    edit(store);
    await pass();
    expect(putsTo(DESIGN_A)).toBe(2);
    expect(store.getState().saveStatus).toBe("premium-locked");
  });

  it("does not send a design the screen never replaced: nothing is cleared until a load shows the stored copy", async () => {
    refusals.set(DESIGN_A, PREMIUM_LOCKED);
    const store = await importSessionStore();
    load(store, DESIGN_A);
    edit(store);
    await pass();

    refusals.delete(DESIGN_A);
    edit(store);
    await pass();

    expect(putsTo(DESIGN_A)).toBe(1);
    expect(store.getState().saveStatus).toBe("premium-locked");
  });
});

describe("every other terminal refusal stays latched across the same trip", () => {
  it.each([
    ["stopped", { status: 422, code: "SOMETHING_ELSE" }],
    ["unauthorized", { status: 401 }],
    ["conflict", { status: 409 }],
  ] as const)("%s", async (status, refusal) => {
    const store = await refusedThenAwayAndBack(refusal);
    refusals.delete(DESIGN_A);

    edit(store);
    await pass();

    expect(store.getState().saveStatus).toBe(status);
    expect(putsTo(DESIGN_A)).toBe(1);
  });
});

describe("answers that arrive after the switch", () => {
  it("does not let another design's refusal, answered after the fresh load of A, re-latch A or touch its status", async () => {
    refusals.set(DESIGN_A, PREMIUM_LOCKED);
    const store = await importSessionStore();
    load(store, DESIGN_A);
    edit(store);
    await pass();

    designsToHold.add(DESIGN_B);
    load(store, DESIGN_B);
    edit(store);
    await vi.advanceTimersByTimeAsync(1);
    load(store, DESIGN_A);
    refusals.delete(DESIGN_A);
    refusals.set(DESIGN_B, PREMIUM_LOCKED);

    await answerHeld(DESIGN_B);
    expect(store.getState().saveStatus).toBe("idle");
    expect(store.getState().designId).toBe(DESIGN_A);

    edit(store);
    await pass();
    expect(putsTo(DESIGN_A)).toBe(2);
    expect(store.getState().saveStatus).toBe("idle");
  });

  it("does not let another design's success, answered after the fresh load of A, clear or set anything on A", async () => {
    refusals.set(DESIGN_A, PREMIUM_LOCKED);
    const store = await importSessionStore();
    load(store, DESIGN_A);
    edit(store);
    await pass();

    designsToHold.add(DESIGN_B);
    load(store, DESIGN_B);
    edit(store);
    await vi.advanceTimersByTimeAsync(1);
    load(store, DESIGN_A);
    const revisionOfA = store.getState().revision;

    await answerHeld(DESIGN_B);
    expect(store.getState().designId).toBe(DESIGN_A);
    expect(store.getState().revision).toBe(revisionOfA);
    expect(store.getState().saveStatus).toBe("idle");
  });

  it("keeps the latch when A's own refused write is still unanswered at the fresh load, and sends nothing more", async () => {
    designsToHold.add(DESIGN_A);
    refusals.set(DESIGN_A, PREMIUM_LOCKED);
    const store = await importSessionStore();
    load(store, DESIGN_A);
    edit(store);
    await vi.advanceTimersByTimeAsync(1);
    expect(putsTo(DESIGN_A)).toBe(1);

    load(store, DESIGN_B);
    load(store, DESIGN_A);
    expect(store.getState().saveStatus).toBe("saving");
    await answerHeld(DESIGN_A);
    expect(store.getState().saveStatus).toBe("premium-locked");

    refusals.delete(DESIGN_A);
    edit(store);
    await pass();
    expect(putsTo(DESIGN_A)).toBe(1);
    expect(store.getState().saveStatus).toBe("premium-locked");
  });
});
