// @vitest-environment happy-dom
//
// Panel header: the cabinet sheet's header price and its flagged-total line are the real `usePanelView`
// feeding the real `EditorPanel`. Under a hidden display, with an ACTIVE book, the header holds neither (ADR 0199
// decision 3: no price means two lines and no empty "de la"); under "shown" the same state draws both, so a header that
// drew nothing at all cannot pass.
//
// Only `usePanelView` is driven: a `describePanel`-only case would not notice a hook that still hands the model its
// pricing.
import {
  declaresASink,
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  type Design,
  type DesignId,
} from "@lemnaria/configurator-domain";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});

import { EditorPanel } from "@/panel/editor-panel";
import { usePanelView } from "@/panel/use-panel-view";
import {
  PriceBookProvider,
  type PriceDisplay,
} from "@/price/price-book-provider";
import { useConfiguratorStore } from "@/store/configurator-store";

import { createFakeProbeFactory } from "../support/fake-body-probe";
import { AN_AMOUNT } from "../support/figures-in-text";
import { ro } from "../support/romanian-content";
import { SAMPLE_PRICE_ROOT } from "../support/sample-price-root";

const PAST_THE_WALL_END_MM = 500;

let container: HTMLDivElement;
let root: Root;

function PanelAsTheScreenMountsIt() {
  return createElement(EditorPanel, { view: usePanelView() });
}

function flaggedKitchen(): Design {
  const onWallA = KITCHEN_L_DESIGN.placements.find(
    (placement) =>
      placement.wall === "A" &&
      !declaresASink(KITCHEN_L_BODY_CATALOG.get(placement.body.buildId)),
  );
  if (!onWallA) throw new Error("the seeded design has no wall A placement");
  return {
    ...KITCHEN_L_DESIGN,
    placements: KITCHEN_L_DESIGN.placements.map((placement) =>
      placement.id === onWallA.id
        ? {
            ...placement,
            alongMm: KITCHEN_L_DESIGN.room.widthMm + PAST_THE_WALL_END_MM,
          }
        : placement,
    ),
  };
}

function openThePanelOn(design: Design, display: PriceDisplay): void {
  useConfiguratorStore.getState().hydrate({
    design,
    designId: "consumer-panel-price" as DesignId,
    revision: "1",
    canWrite: true,
  });
  useConfiguratorStore.getState().attachBodyProbe(createFakeProbeFactory());
  useConfiguratorStore.getState().select({ kind: "placement", id: "p0" });
  act(() => {
    root.render(
      createElement(PriceBookProvider, {
        reviewMode: "quote",
        catalogue: undefined,
        root: SAMPLE_PRICE_ROOT,
        display,
        children: createElement(PanelAsTheScreenMountsIt),
      }),
    );
  });
}

function elementAt(testId: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

describe("the sheet's header price, under the display of the page", () => {
  it("draws the figure of a priced kitchen when prices are shown", () => {
    openThePanelOn(KITCHEN_L_DESIGN, "shown");

    expect(elementAt("panel-price")?.textContent).toMatch(AN_AMOUNT);
  });

  it("draws no figure, and no price line at all, for the same kitchen when prices are hidden", () => {
    openThePanelOn(KITCHEN_L_DESIGN, "hidden");

    expect(elementAt("panel-price")).toBeNull();
    expect(elementAt("panel-price-total")).toBeNull();
    expect(container.textContent).not.toMatch(AN_AMOUNT);
  });

  it("draws the flagged-total sentence of an overflowing kitchen when prices are shown", () => {
    openThePanelOn(flaggedKitchen(), "shown");

    expect(elementAt("panel-price-overflow")?.textContent).toBe(
      ro.price.overflowingTotalWarning,
    );
  });

  it("draws no flagged-total sentence for the same kitchen when prices are hidden, and keeps the status region mounted", () => {
    openThePanelOn(flaggedKitchen(), "hidden");

    expect(elementAt("panel-price-overflow")).toBeNull();
    expect(container.textContent).not.toContain(
      ro.price.overflowingTotalWarning,
    );
    expect(elementAt("panel-price-flag-region")?.getAttribute("role")).toBe(
      "status",
    );
  });

  it("keeps the rest of the header: the bin and the check", () => {
    openThePanelOn(KITCHEN_L_DESIGN, "hidden");

    expect(elementAt("panel-remove")).not.toBeNull();
    expect(elementAt("panel-done")).not.toBeNull();
  });
});
