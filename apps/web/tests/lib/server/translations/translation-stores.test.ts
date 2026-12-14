import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

// Next builds the page and the route handlers as separate module graphs, each with its own copy of the persistence
// package. A store made by one copy refuses the audit record another copy prepared (its brand is module-local) and
// throws an error class the other copy's `instanceof` does not know, so a store held on `globalThis` made every panel
// write answer `unavailable` once the page had rendered.

type StoresModule =
  typeof import("@/lib/server/translations/translation-stores");

const ORGANIZATION = LEMNARIA_ORGANIZATION_ID;
const ANOTHER_ORGANIZATION = 3 as OrganizationId;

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

  it("is made once per organization and graph and handed to every caller of that organization", async () => {
    const graph = await loadAnotherModuleGraph();

    expect(graph.getTranslationStore(ORGANIZATION)).toBe(
      graph.getTranslationStore(ORGANIZATION),
    );
  });

  it("is a store of its own for each organization", async () => {
    const graph = await loadAnotherModuleGraph();

    expect(graph.getTranslationStore(ANOTHER_ORGANIZATION)).not.toBe(
      graph.getTranslationStore(ORGANIZATION),
    );
  });

  it("is not shared with a second module graph, whose persistence copy would not recognise its records or errors", async () => {
    const firstGraph = await loadAnotherModuleGraph();
    const firstStore = firstGraph.getTranslationStore(ORGANIZATION);
    const secondGraph = await loadAnotherModuleGraph();

    expect(secondGraph.getTranslationStore(ORGANIZATION)).not.toBe(firstStore);
  });

  it("answers the unreachable store when no database is configured", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const graph = await loadAnotherModuleGraph();

    expect(graph.getTranslationStore(ORGANIZATION)).toBe(
      graph.UNREACHABLE_TRANSLATION_STORE,
    );
  });
});
