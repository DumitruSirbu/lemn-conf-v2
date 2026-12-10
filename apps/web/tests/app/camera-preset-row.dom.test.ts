// @vitest-environment happy-dom
//
// The phone's camera row (`camera-preset-row.tsx`): folded it is the chip of the view shown and a chevron; the chevron
// (or that chip) opens it onto every view, and choosing one stands the camera there and folds it again.
import type { CameraPresetId } from "@lemnaria/three-adapter";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", () => ({
  useContent: () => ({
    configure: {
      cameraGroupLabel: "camera.group",
      cameraRowExpand: "camera.expand",
      cameraRowCollapse: "camera.collapse",
      cameraPresets: {
        overview: "camera.overview",
        wallA: "camera.wallA",
        wallB: "camera.wallB",
        wallC: "camera.wallC",
      },
    },
  }),
}));

import { CameraPresetRow } from "@/app/configurator/configure/camera-preset-row";

const PRESETS: readonly CameraPresetId[] = ["overview", "wallA", "wallB"];

let container: HTMLDivElement;
let root: Root;
let standAt: ReturnType<typeof vi.fn<(presetId: CameraPresetId) => void>>;

function Harness() {
  const [isOpen, setIsOpen] = useState(false);
  return createElement(CameraPresetRow, {
    presetIds: PRESETS,
    shownPresetId: "overview",
    isBelowBadge: false,
    isOpen,
    onOpenChange: setIsOpen,
    onStandAt: standAt,
  });
}

function rowOpen(): string | null {
  return container.firstElementChild?.getAttribute("data-open") ?? null;
}

function chip(label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === label,
  );
  if (!found) throw new Error(`no ${label} chip`);
  return found;
}

function press(button: HTMLElement): void {
  act(() => {
    button.click();
  });
}

function fold(): HTMLElement {
  const button = container.querySelector<HTMLElement>(
    '[data-testid="camera-row-fold"]',
  );
  if (!button) throw new Error("no fold chevron");
  return button;
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width"),
  }));
  standAt = vi.fn<(presetId: CameraPresetId) => void>();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root.render(createElement(Harness));
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

describe("the phone's camera row folds to the view shown and opens to the right", () => {
  it("starts folded, its chevron offering to show every view", () => {
    expect(rowOpen()).toBe("false");
    expect(fold().getAttribute("aria-expanded")).toBe("false");
    expect(fold().getAttribute("aria-label")).toBe("camera.expand");
  });

  it("the chevron opens it, and choosing another view stands the camera there and folds it", () => {
    press(fold());
    expect(rowOpen()).toBe("true");
    expect(fold().getAttribute("aria-label")).toBe("camera.collapse");

    press(chip("camera.wallA"));

    expect(standAt).toHaveBeenCalledWith("wallA");
    expect(rowOpen()).toBe("false");
  });

  it("a tap on the shown view's chip brings the camera back to it and opens or folds the row", () => {
    press(chip("camera.overview"));
    expect(rowOpen()).toBe("true");
    press(chip("camera.overview"));
    expect(rowOpen()).toBe("false");
    expect(standAt).toHaveBeenCalledTimes(2);
    expect(standAt).toHaveBeenLastCalledWith("overview");
  });

  it("keeps the chevron out of the chips' group, which holds only the views", () => {
    const group = container.querySelector('[role="group"]');
    expect(group?.querySelectorAll("button")).toHaveLength(PRESETS.length);
  });
});
