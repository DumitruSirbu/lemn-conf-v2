import { describe, expect, it } from "vitest";

import {
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
  ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
} from "../../src/organization/index.js";
import * as published from "../../src/index.js";

describe("the organization display name's length", () => {
  it("is a range of whole characters that holds at least one", () => {
    expect(Number.isInteger(ORGANIZATION_DISPLAY_NAME_MIN_LENGTH)).toBe(true);
    expect(Number.isInteger(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH)).toBe(true);
    expect(ORGANIZATION_DISPLAY_NAME_MIN_LENGTH).toBeGreaterThanOrEqual(1);
    expect(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH).toBeGreaterThanOrEqual(
      ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
    );
  });

  it("is published with the package's other organization rules", () => {
    expect(published.ORGANIZATION_DISPLAY_NAME_MIN_LENGTH).toBe(
      ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
    );
    expect(published.ORGANIZATION_DISPLAY_NAME_MAX_LENGTH).toBe(
      ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
    );
  });
});
