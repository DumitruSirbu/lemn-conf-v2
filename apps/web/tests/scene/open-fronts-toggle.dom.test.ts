// @vitest-environment happy-dom
//
// The open-fronts switch over the scene (`scene/open-fronts-toggle.tsx`): turning it on clears the selection so the
// panel does not stay over a cabinet the next tap opens, its second chip opens or closes every cabinet, and turning it
// off shuts everything.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  deselect: vi.fn(),
  records: [{ id: "p1" }, { id: "p2" }],
}));

vi.mock("@/i18n/use-content", () => ({
  useContent: () => ({
    configure: {
      openFronts: {
        toggle: "open-fronts.toggle",
        openAll: "open-fronts.openAll",
        closeAll: "open-fronts.closeAll",
        hint: "open-fronts.hint",
      },
    },
  }),
}));

vi.mock("@/store/configurator-store", () => {
  const state = {
    deselect: harness.deselect,
    get records() {
      return harness.records;
    },
  };
  const useConfiguratorStore = (selector: (s: typeof state) => unknown) =>
    selector(state);
  useConfiguratorStore.getState = () => state;
  return { useConfiguratorStore };
});

import { useOpenFronts } from "@/scene/open-fronts-store";
import { OpenFrontsToggle } from "@/scene/open-fronts-toggle";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  harness.deselect.mockClear();
  useOpenFronts.getState().setOpenMode(false);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root.render(createElement(OpenFrontsToggle, { isBelowBadge: false }));
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

function click(testId: string): void {
  const button = container.querySelector<HTMLButtonElement>(
    `[data-testid="${testId}"]`,
  );
  if (!button) throw new Error(`no ${testId}`);
  act(() => {
    button.click();
  });
}

describe("the open-fronts switch", () => {
  it("is a switch, off at first, with no open-all chip", () => {
    const toggle = container.querySelector(
      '[data-testid="open-fronts-toggle"]',
    );
    expect(toggle?.getAttribute("role")).toBe("switch");
    expect(toggle?.getAttribute("aria-checked")).toBe("false");
    expect(
      container.querySelector('[data-testid="open-fronts-all"]'),
    ).toBeNull();
  });

  it("turning it on clears the selection and offers to open everything", () => {
    click("open-fronts-toggle");
    expect(harness.deselect).toHaveBeenCalledTimes(1);
    expect(useOpenFronts.getState().isOpenMode).toBe(true);
    expect(
      container.querySelector('[data-testid="open-fronts-all"]')?.textContent,
    ).toBe("open-fronts.openAll");
  });

  it("the second chip opens every cabinet, then closes them all", () => {
    click("open-fronts-toggle");
    click("open-fronts-all");
    expect([...useOpenFronts.getState().openIds]).toEqual(["p1", "p2"]);
    expect(
      container.querySelector('[data-testid="open-fronts-all"]')?.textContent,
    ).toBe("open-fronts.closeAll");
    click("open-fronts-all");
    expect(useOpenFronts.getState().openIds.size).toBe(0);
  });

  it("the open-all chip keeps its words as a tooltip and draws an icon, for the phone row where only the icon shows", () => {
    click("open-fronts-toggle");
    const all = container.querySelector('[data-testid="open-fronts-all"]');
    expect(all?.getAttribute("title")).toBe("open-fronts.openAll");
    expect(all?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    click("open-fronts-all");
    expect(all?.getAttribute("title")).toBe("open-fronts.closeAll");
  });

  it("turning it off shuts every cabinet and does not touch the selection", () => {
    click("open-fronts-toggle");
    useOpenFronts.getState().toggle("p1");
    harness.deselect.mockClear();
    click("open-fronts-toggle");
    expect(useOpenFronts.getState().isOpenMode).toBe(false);
    expect(useOpenFronts.getState().openIds.size).toBe(0);
    expect(harness.deselect).not.toHaveBeenCalled();
  });
});
