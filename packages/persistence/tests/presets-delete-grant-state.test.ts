import { describe, expect, it } from "vitest";

import {
  DELETE_NOT_GRANTED_SKIP_REASON,
  presetsDeleteGrantStateOf,
} from "./support/presets-delete-grant.js";

describe("presetsDeleteGrantStateOf", () => {
  it("names what was held, so a red privilege test says which grant is wrong", () => {
    expect(() =>
      presetsDeleteGrantStateOf(["DELETE", "SELECT", "TRUNCATE"]),
    ).toThrow("[DELETE, SELECT, TRUNCATE]");
  });

  it("does not change the list it is given", () => {
    const held = ["SELECT", "DELETE"];

    presetsDeleteGrantStateOf(held);

    expect(held).toEqual(["SELECT", "DELETE"]);
  });
});

describe("the reason the batch arm skips", () => {
  it("is the runbook's wording, and names the section the owner reads", () => {
    expect(DELETE_NOT_GRANTED_SKIP_REASON).toBe(
      "DELETE on public.presets is not granted on this database (runbook: Granting DELETE on presets)",
    );
  });
});
