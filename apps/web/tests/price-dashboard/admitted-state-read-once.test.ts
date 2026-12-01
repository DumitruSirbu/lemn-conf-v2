// A server render asks the store once for each read a page makes of the dashboard, however many of its parts ask. React's
// `cache` memoises per request only inside a server render; under Vitest it is a pass-through, so it is replaced here by a
// memoiser whose table is one request's, emptied between requests.
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  requestMemo: new Map<unknown, unknown>(),
  stateReads: 0,
  readingReads: 0,
  draftReads: 0,
}));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: <Read extends () => unknown>(read: Read): Read => {
    const memoised = (() => {
      if (!store.requestMemo.has(memoised)) {
        store.requestMemo.set(memoised, read());
      }
      return store.requestMemo.get(memoised);
    }) as Read;
    return memoised;
  },
}));
vi.mock("@/lib/server/price-dashboard/price-dashboard-service", () => ({
  readDashboardStateForAdmittedPage: () => {
    store.stateReads += 1;
    return Promise.resolve(undefined);
  },
  readDashboardReadingForAdmittedPage: () => {
    store.readingReads += 1;
    return Promise.resolve({ kind: "no-active-version" });
  },
  readDraftForAdmittedPage: () => {
    store.draftReads += 1;
    return Promise.resolve({ kind: "draft-unreadable", draftRevision: "1" });
  },
}));
vi.mock("@/lib/server/price-dashboard/admitted-failure", () => ({
  absorbStoreFailure: () => Promise.resolve(),
}));

const { readDraftReading, readStateOrNothing, readStateReading } = await import(
  "@/price-dashboard/admitted-state-read"
);

beforeEach(() => {
  store.requestMemo.clear();
  store.stateReads = 0;
  store.readingReads = 0;
  store.draftReads = 0;
});

describe("one server render", () => {
  it("reads the state for a page once, however many times its parts ask", async () => {
    await readStateOrNothing();
    await readStateOrNothing();
    await Promise.all([readStateOrNothing(), readStateOrNothing()]);

    expect(store.stateReads).toBe(1);
  });

  it("reads the state's reading once, however many times its parts ask", async () => {
    await readStateReading();
    await Promise.all([readStateReading(), readStateReading()]);

    expect(store.readingReads).toBe(1);
  });

  it("reads the draft for the staff frame once, however many times its parts ask", async () => {
    await readDraftReading();
    await Promise.all([readDraftReading(), readDraftReading()]);

    expect(store.draftReads).toBe(1);
  });

  it("asks the store again for the next request, which shares nothing with this one", async () => {
    await readStateOrNothing();
    store.requestMemo.clear();
    await readStateOrNothing();

    expect(store.stateReads).toBe(2);
  });
});
