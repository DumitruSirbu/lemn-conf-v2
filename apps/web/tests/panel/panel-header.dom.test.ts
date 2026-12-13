// @vitest-environment happy-dom
//
// ADR 0199 decisions 2 to 4: the sheet has no footer, and its header carries the price, the bin and the ✓. happy-dom
// lays nothing out, so what is asserted here is the structure the stylesheet relies on: which element is where, in
// what order, under which name. Sizes, the grid's spans and the 44 / 52 px boxes are measured in the browser
// (`tests/e2e/editor-panel.e2e.spec.ts`, `tests/e2e/price-header-growth.e2e.spec.ts`).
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

import { PAL_KITCHEN } from "../support/panel-material";
import { ro } from "../support/romanian-content";
import { occupiedMeta } from "../support/selection-meta";
import { noWidthIsFree } from "../support/width-options";

type OpenPanel = Extract<PanelView, { kind: "open" }>;

const A_PRICE = { label: "De la", amountText: "86 000 MDL" } as const;

describe("the sheet's header carries what its footer used to", () => {
  it("has no footer and no × button", () => {
    const panel = renderedPanel(openPanel());

    expect(panel.querySelector("footer")).toBeNull();
    expect(panel.querySelector('[data-testid="panel-close"]')).toBeNull();
  });

  it("puts the bin and the ✓ inside the header, named by their labels, with the icons hidden from a reader", () => {
    const header = headerOf(renderedPanel(openPanel()));

    for (const [testId, name] of [
      ["panel-remove", ro.panel.remove],
      ["panel-done", ro.panel.done],
    ] as const) {
      const button = requireIn(header, `[data-testid="${testId}"]`);
      expect(button.getAttribute("aria-label"), testId).toBe(name);
      expect(button.textContent, testId).toBe("");
      expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
        "true",
      );
    }
  });

  it("orders the header as text column, actions, then the flag region, and keeps the price in the text column", () => {
    const header = headerOf(renderedPanel(pricedAndFlagged(openPanel())));
    const [text, actions, region] = [...header.children];

    expect(header.children).toHaveLength(3);
    expect(text?.querySelector('[data-testid="panel-price"]')).not.toBeNull();
    expect(actions?.querySelector('[data-testid="panel-done"]')).not.toBeNull();
    expect(region?.getAttribute("data-testid")).toBe("panel-price-flag-region");
    expect(region?.getAttribute("role")).toBe("status");
    expect(
      region?.querySelector('[data-testid="panel-price-overflow"]')
        ?.textContent,
    ).toBe(ro.price.overflowingTotalWarning);
  });

  it("keeps the flag region mounted, as the header's third child, when there is nothing to flag", () => {
    const header = headerOf(renderedPanel(openPanel()));

    expect(header.children[2]?.getAttribute("data-testid")).toBe(
      "panel-price-flag-region",
    );
    expect(header.children[2]?.children).toHaveLength(0);
  });

  it("draws exactly one price in the whole panel, and none at all when there is no figure", () => {
    expect(pricesIn(renderedPanel(pricedAndFlagged(openPanel())))).toBe(1);
    expect(pricesIn(renderedPanel(openPanel()))).toBe(0);
  });

  it("leaves the bin and its reason out when the body cannot be deleted, and keeps the ✓", () => {
    const view = openPanel({ canWrite: false });
    const header = headerOf(
      renderedPanel({ ...view, footer: { ...view.footer, canDelete: false } }),
    );

    expect(header.querySelector('[data-testid="panel-remove"]')).toBeNull();
    expect(
      header.querySelector('[data-testid="panel-remove-reason"]'),
    ).toBeNull();
    expect(header.querySelector('[data-testid="panel-done"]')).not.toBeNull();
  });

  it("shows a read-only browser's reason under the disabled bin, inside the actions cluster", () => {
    const header = headerOf(renderedPanel(openPanel({ canWrite: false })));
    const actions = header.children[1];

    expect(
      actions
        ?.querySelector('[data-testid="panel-remove"]')
        ?.hasAttribute("disabled"),
    ).toBe(true);
    expect(
      actions?.querySelector('[data-testid="panel-remove-reason"]')
        ?.textContent,
    ).toBe(ro.panel.readOnlyReason);
  });
});

function openPanel(
  overrides: Partial<Parameters<typeof describePanel>[0]> = {},
): OpenPanel {
  const meta = occupiedMeta();
  const panel = describePanel({
    content: ro,
    material: PAL_KITCHEN,
    meta,
    offers: [],
    rejection: null,
    widthOptions: noWidthIsFree(meta.widthMm, meta.sizesMm),
    buildableWidthSpanMm: undefined,
    isBodyProbeAttached: true,
    canWrite: true,
    saveStatus: "idle",
    ...overrides,
  });
  if (panel.kind !== "open") throw new Error("expected an open panel");
  return panel;
}

/** The model's own priced, flagged footer is asserted in `panel-footer-price.test.ts`; here only its shape matters. */
function pricedAndFlagged(view: OpenPanel): OpenPanel {
  return {
    ...view,
    footer: {
      ...view.footer,
      price: A_PRICE,
      overflowWarning: ro.price.overflowingTotalWarning,
    },
  };
}

function renderedPanel(view: OpenPanel): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(createElement(EditorPanel, { view }));
  return requireIn(host, '[data-testid="editor-panel"]');
}

function headerOf(panel: HTMLElement): HTMLElement {
  return requireIn(panel, ":scope > header");
}

function pricesIn(panel: HTMLElement): number {
  return panel.querySelectorAll('[data-testid="panel-price"]').length;
}

function requireIn(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (element === null) throw new Error(`nothing matches ${selector}`);
  return element;
}
