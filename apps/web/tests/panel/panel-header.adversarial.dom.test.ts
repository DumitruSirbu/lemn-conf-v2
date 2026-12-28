// @vitest-environment happy-dom
//
// M19 W2 adversarial QA (plan §6 AC-H5's property, AC-H1 to AC-H4's structural halves, "never two copies"; §7 rows 10,
// 11 and 13). The developer's header test sets `footer.canDelete` by hand after `describePanel` has answered, which
// skips the model's own rule; here every case goes through `describePanel` from its inputs, over the whole finite
// product of write access, save status and whether the body can be deleted, so the bin, its reason and the notice are
// what the application would render for that state. happy-dom lays nothing out: sizes and boxes are the e2e spec's.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});

vi.mock("@/store/configurator-store", async (importActual) => {
  const actual =
    await importActual<typeof import("@/store/configurator-store")>();
  return {
    ...actual,
    useConfiguratorStore: (selector: (state: unknown) => unknown) =>
      selector({ lastRejection: null, deselect: () => undefined }),
  };
});

import { EditorPanel } from "@/panel/editor-panel";
import { describePanel, type PanelView } from "@/panel/panel-model";
import type { SaveStatus } from "@/persistence/save-coalescer";
import type { WriteAccess } from "@/store/configurator-store";

import { PAL_KITCHEN } from "../support/panel-material";
import { ro } from "../support/romanian-content";
import { occupiedMeta } from "../support/selection-meta";
import { noWidthIsFree } from "../support/width-options";

type OpenPanel = Extract<PanelView, { kind: "open" }>;

/** Keyed by the union, so a new save status is a compile error here until the sweep covers it. */
const EVERY_SAVE_STATUS: Readonly<Record<SaveStatus, true>> = {
  idle: true,
  saving: true,
  error: true,
  stopped: true,
  unauthorized: true,
  "premium-locked": true,
  conflict: true,
};
const SAVE_STATUSES = Object.keys(EVERY_SAVE_STATUS) as SaveStatus[];
const WRITE_ACCESSES: readonly WriteAccess[] = [
  true,
  false,
  "checking",
  "check-failed",
];
/** A failed save with a stated time is a pause, a different notice; without one it is the failure's own. */
const RESUME_TIMES: readonly (number | undefined)[] = [
  undefined,
  1_765_000_000_000,
];
const CAN_DELETE = [true, false] as const;
const WRITABLE_AND_IDLE: HeaderCase = {
  canWrite: true,
  saveStatus: "idle",
  saveResumesAtMs: undefined,
  canDelete: true,
};

interface HeaderCase {
  readonly canWrite: WriteAccess;
  readonly saveStatus: SaveStatus;
  readonly saveResumesAtMs: number | undefined;
  readonly canDelete: boolean;
}

const EVERY_CASE: readonly HeaderCase[] = WRITE_ACCESSES.flatMap((canWrite) =>
  SAVE_STATUSES.flatMap((saveStatus) =>
    RESUME_TIMES.flatMap((saveResumesAtMs) =>
      CAN_DELETE.map((canDelete) => ({
        canWrite,
        saveStatus,
        saveResumesAtMs,
        canDelete,
      })),
    ),
  ),
);

const A_FLAGGED_PRICE = {
  price: { label: "De la", amountText: "86 000 MDL" },
  overflowWarning: ro.price.overflowingTotalWarning,
} as const;

describe("the header's remove reason over every write access, save status and deletability (AC-H5, §7 row 13)", () => {
  it("covers the whole product: 4 write accesses x 7 save statuses x 2 resume times x 2 deletabilities", () => {
    expect(EVERY_CASE).toHaveLength(112);
  });

  it.each(EVERY_CASE.map((headerCase) => [caseName(headerCase), headerCase]))(
    "%s",
    (_name, headerCase) => {
      const view = panelFor(headerCase);
      const panel = renderedPanel(view);
      const header = headerOf(panel);
      const actions = header.children[1];
      const bin = header.querySelector('[data-testid="panel-remove"]');
      const reason = header.querySelector(
        '[data-testid="panel-remove-reason"]',
      );
      const notice = panel.querySelector('[data-testid="panel-notice"]');

      // The model's own answer, so the rule is read off the model and not restated here.
      const shouldShowReason =
        view.footer.canDelete && view.footer.isRemoveDisabled;
      expect(view.footer.canDelete).toBe(headerCase.canDelete);
      expect(view.footer.isRemoveDisabled).toBe(
        headerCase.canWrite !== true ||
          headerCase.saveStatus === "unauthorized",
      );

      expect(bin !== null).toBe(headerCase.canDelete);
      expect(reason !== null).toBe(shouldShowReason);
      if (bin) {
        expect(bin.hasAttribute("disabled")).toBe(view.footer.isRemoveDisabled);
        expect(actions?.contains(bin)).toBe(true);
      }
      if (reason) {
        expect(actions?.contains(reason)).toBe(true);
        expect(reason.textContent).not.toBe("");
        expect(notice?.textContent ?? "").not.toBe("");
      }
      expect(header.querySelector('[data-testid="panel-done"]')).not.toBeNull();
    },
  );
});

describe("never two copies, and nothing left at the foot (AC-H1 to AC-H4, §7 rows 10 and 11)", () => {
  it.each(EVERY_CASE.map((headerCase) => [caseName(headerCase), headerCase]))(
    "%s, priced and flagged: one price, one flag region, one ✓, at most one bin, no footer, no ×",
    (_name, headerCase) => {
      const panel = renderedPanel(pricedAndFlagged(panelFor(headerCase)));
      const header = headerOf(panel);

      for (const testId of [
        "panel-price",
        "panel-price-total",
        "panel-price-flag-region",
        "panel-price-overflow",
        "panel-done",
      ]) {
        expect(countIn(panel, testId), testId).toBe(1);
        expect(countIn(header, testId), `${testId} in the header`).toBe(1);
      }
      expect(countIn(panel, "panel-remove")).toBe(headerCase.canDelete ? 1 : 0);
      expect(countIn(panel, "panel-close")).toBe(0);
      expect(panel.querySelectorAll("footer")).toHaveLength(0);
      expect(panel.querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
    },
  );

  it("keeps the price in the text column and the flag region as the header's third child, never inside the text column", () => {
    const header = headerOf(
      renderedPanel(pricedAndFlagged(panelFor(WRITABLE_AND_IDLE))),
    );
    const [text, actions, region] = [...header.children];

    expect(header.children).toHaveLength(3);
    expect(text?.querySelector('[data-testid="panel-price"]')).not.toBeNull();
    expect(
      text?.querySelector('[data-testid="panel-price-flag-region"]'),
    ).toBeNull();
    expect(
      actions?.querySelector('[data-testid="panel-price-flag-region"]'),
    ).toBeNull();
    expect(region?.getAttribute("data-testid")).toBe("panel-price-flag-region");
    expect(region?.getAttribute("role")).toBe("status");
    expect(region?.textContent).toBe(ro.price.overflowingTotalWarning);
  });

  it("with no price the text column holds the title and the details and nothing else: no empty 'de la', no 0 and no dash", () => {
    const view = panelFor(WRITABLE_AND_IDLE);
    const header = headerOf(renderedPanel(view));
    const text = header.children[0];

    expect(view.footer.price).toBeUndefined();
    expect(countIn(header, "panel-price")).toBe(0);
    expect(text?.textContent).toBe(`${view.header.label}${view.header.detail}`);
    expect(
      header.querySelector('[data-testid="panel-price-flag-region"]')
        ?.textContent,
    ).toBe("");
  });

  it("puts the bin before the ✓ in the actions cluster, and the reason after both", () => {
    const header = headerOf(
      renderedPanel(
        panelFor({
          canWrite: false,
          saveStatus: "idle",
          saveResumesAtMs: undefined,
          canDelete: true,
        }),
      ),
    );
    const order = [
      ...(header.children[1]?.querySelectorAll("[data-testid]") ?? []),
    ].map((element) => element.getAttribute("data-testid"));

    expect(order).toEqual([
      "panel-remove",
      "panel-done",
      "panel-remove-reason",
    ]);
  });
});

function caseName(headerCase: HeaderCase): string {
  return `canWrite ${String(headerCase.canWrite)}, ${headerCase.saveStatus}${
    headerCase.saveResumesAtMs === undefined ? "" : " with a resume time"
  }, canDelete ${String(headerCase.canDelete)}`;
}

function panelFor(headerCase: HeaderCase): OpenPanel {
  const meta = occupiedMeta({ canDelete: headerCase.canDelete });
  const panel = describePanel({
    content: ro,
    material: PAL_KITCHEN,
    meta,
    offers: [],
    rejection: null,
    widthOptions: noWidthIsFree(meta.widthMm, meta.sizesMm),
    buildableWidthSpanMm: undefined,
    isBodyProbeAttached: true,
    canWrite: headerCase.canWrite,
    saveStatus: headerCase.saveStatus,
    saveResumesAtMs: headerCase.saveResumesAtMs,
  });
  if (panel.kind !== "open") throw new Error("expected an open panel");
  return panel;
}

/** The model's own priced, flagged footer is asserted in `panel-footer-price.test.ts`; only the shape matters here. */
function pricedAndFlagged(view: OpenPanel): OpenPanel {
  return { ...view, footer: { ...view.footer, ...A_FLAGGED_PRICE } };
}

function renderedPanel(view: OpenPanel): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(createElement(EditorPanel, { view }));
  const panel = host.querySelector<HTMLElement>('[data-testid="editor-panel"]');
  if (!panel) throw new Error("no editor panel rendered");
  return panel;
}

function headerOf(panel: HTMLElement): HTMLElement {
  const header = panel.querySelector<HTMLElement>(":scope > header");
  if (!header) throw new Error("the panel has no header of its own");
  return header;
}

function countIn(root: ParentNode, testId: string): number {
  return root.querySelectorAll(`[data-testid="${testId}"]`).length;
}
