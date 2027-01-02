import { describe, expect, it } from "vitest";

import { generateOrderRef } from "../src/index.js";

const DRAWS = 10_000;

describe("generateOrderRef", () => {
  it("draws 10,000 distinct references of 21 URL-safe characters", () => {
    const references = Array.from({ length: DRAWS }, generateOrderRef);

    expect(new Set(references).size).toBe(DRAWS);
    for (const reference of references) {
      expect(reference).toMatch(/^[A-Za-z0-9_-]{21}$/);
    }
  });
});
