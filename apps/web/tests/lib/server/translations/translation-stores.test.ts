import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Next builds the page and the route handlers as separate module graphs, each with its own copy of the persistence
// package. A store made by one copy refuses the audit record another copy prepared (its brand is module-local) and
// throws an error class the other copy's `instanceof` does not know, so a store held on `globalThis` made every panel
// write answer `unavailable` once the page had rendered.

type StoresModule =
  typeof import("@/lib/server/translations/translation-stores");

async function loadAnotherModuleGraph(): Promise<StoresModule> {
  vi.resetModules();
  return import("@/lib/server/translations/translation-stores");
}

describe("the translation store of a module graph", () => {
  beforeEach(() => {
    vi.stubEnv(
      "DATABASE_URL",
      "postgres://user:secret@database.example.invalid/app",
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is made once per graph and handed to every caller of that graph", async () => {
    const graph = await loadAnotherModuleGraph();

    expect(graph.getTranslationStore()).toBe(graph.getTranslationStore());
  });

  it("is not shared with a second module graph, whose persistence copy would not recognise its records or errors", async () => {
    const firstGraph = await loadAnotherModuleGraph();
    const firstStore = firstGraph.getTranslationStore();
    const secondGraph = await loadAnotherModuleGraph();

    expect(secondGraph.getTranslationStore()).not.toBe(firstStore);
  });

  it("answers the unreachable store when no database is configured", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const graph = await loadAnotherModuleGraph();

    expect(graph.getTranslationStore()).toBe(
      graph.UNREACHABLE_TRANSLATION_STORE,
    );
  });
});
