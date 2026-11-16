// @vitest-environment happy-dom
import type { DesignId } from "@lemnaria/configurator-domain";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  usePresetAuthoring,
  usePresetToUpdateFor,
} from "@/preset/preset-authoring-store";

const HELD_DESIGN = "design-held" as DesignId;
const OTHER_DESIGN = "design-other" as DesignId;
const TARGET = {
  id: "preset-under-update",
  position: 2,
  contentRevision: 5,
  thumbnailUrl: "/api/staff/presets/preset-under-update/image?v=5",
};

let container: HTMLDivElement;
let root: Root;

function Probe({ designId }: { designId: DesignId | null }) {
  return createElement(
    "span",
    null,
    JSON.stringify(usePresetToUpdateFor(designId)),
  );
}

function answerFor(designId: DesignId | null): string {
  act(() => {
    root.render(createElement(Probe, { designId }));
  });
  return container.textContent;
}

beforeEach(() => {
  usePresetAuthoring.setState(usePresetAuthoring.getInitialState());
  usePresetAuthoring.getState().record({
    designId: HELD_DESIGN,
    canAuthorPresets: true,
    presetToUpdate: TARGET,
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

describe("usePresetToUpdateFor", () => {
  it("answers the held target for the design it was recorded for", () => {
    expect(answerFor(HELD_DESIGN)).toBe(JSON.stringify(TARGET));
  });

  it("answers null for any other design, and for none", () => {
    expect(answerFor(OTHER_DESIGN)).toBe("null");
    expect(answerFor(null)).toBe("null");
  });
});
