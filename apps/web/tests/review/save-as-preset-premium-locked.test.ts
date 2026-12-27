// M21 W5 S10: Save as preset treats a premium-locked save as it treats a stopped one: blocked, never "waiting", since no
// save will land and a dialog that waits for one would wait for ever.
import { KITCHEN_L_DESIGN, type DesignId } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { presetSaveReadinessOf } from "@/app/configurator/configure/use-save-as-preset";
import type { SaveStatus } from "@/persistence/save-coalescer";

function readinessFor(saveStatus: SaveStatus): string {
  return presetSaveReadinessOf({
    design: KITCHEN_L_DESIGN,
    savedDesign: KITCHEN_L_DESIGN,
    saveStatus,
    revision: "2",
    designId: "design-1" as DesignId,
  });
}

describe("Save as preset's readiness over every save status", () => {
  it.each(["stopped", "premium-locked", "unauthorized", "conflict"] as const)(
    "is blocked for %s",
    (status) => {
      expect(readinessFor(status)).toBe("blocked");
    },
  );

  it("is ready only for a settled idle save, and waiting while one is under way or backing off", () => {
    expect(readinessFor("idle")).toBe("ready");
    expect(readinessFor("saving")).toBe("waiting");
    expect(readinessFor("error")).toBe("waiting");
  });
});
