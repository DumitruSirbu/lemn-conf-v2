// M21 W5 S10, the editor's notice: a save the server refused for a cabinet type the account may not use says so in the
// panel, in the notice's own kind and the catalogue's words, with nothing to press. The design stays editable: the status
// is no read-only state, and a panel that is read-only for its own reason says that reason instead.
import { describe, expect, it } from "vitest";

import { describePanel, type OpenPanel } from "@/panel/panel-model";
import type { SaveStatus } from "@/persistence/save-coalescer";
import { describeEditability } from "@/store/editability";

import { PAL_KITCHEN } from "../support/panel-material";
import { ro } from "../support/romanian-content";
import { occupiedMeta, offers } from "../support/selection-meta";
import { noWidthIsFree } from "../support/width-options";

function panelFor(
  saveStatus: SaveStatus,
  canWrite: boolean | "checking" = true,
): OpenPanel {
  const meta = occupiedMeta();
  const panel = describePanel({
    content: ro,
    material: PAL_KITCHEN,
    meta,
    offers: offers(3),
    rejection: null,
    widthOptions: noWidthIsFree(meta.widthMm, meta.sizesMm),
    buildableWidthSpanMm: undefined,
    isBodyProbeAttached: true,
    canWrite,
    saveStatus,
  });
  if (panel.kind !== "open") throw new Error("expected an open panel");
  return panel;
}

describe("the editor's notice for a premium-locked save", () => {
  it("says the catalogue's sentence, as an error with nothing to press, in a kind of its own", () => {
    const { notice } = panelFor("premium-locked");

    expect(notice?.kind).toBe("save-premium-locked");
    expect(notice?.tone).toBe("error");
    expect(notice?.message).toBe(ro.panel.premiumLockedNotice);
    expect(notice?.actions).toBeUndefined();
  });

  it("is not the sentence of a stopped save, which does not tell the customer to reload", () => {
    expect(ro.panel.premiumLockedNotice).not.toBe(ro.panel.saveStoppedNotice);
    expect(panelFor("stopped").notice?.message).toBe(
      ro.panel.saveStoppedNotice,
    );
  });

  it("keeps the design editable: the panel is not read-only and offers the sections it offered", () => {
    expect(
      describeEditability(
        { canWrite: true, saveStatus: "premium-locked" },
        ro.panel,
      ).isReadOnly,
    ).toBe(false);
    const locked = panelFor("premium-locked");
    const idle = panelFor("idle");

    expect(locked.sections.map(({ kind }) => kind)).toEqual(
      idle.sections.map(({ kind }) => kind),
    );
    expect(locked.notice?.kind).not.toBe("read-only-refused");
  });

  it("gives way to the read-only notice of a panel that cannot write at all", () => {
    const { notice } = panelFor("premium-locked", false);

    expect(notice?.kind).not.toBe("save-premium-locked");
  });
});
