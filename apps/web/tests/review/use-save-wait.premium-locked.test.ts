// @vitest-environment happy-dom
//
// M21 W5 S10, the review's unsaved-edit line: with a premium-locked save the review says the editor's own sentence, as a
// failure, and does not send the customer to settle it in the editor, since reloading is the only recovery.
import { KITCHEN_L_DESIGN, type DesignId } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useSaveWait, type SaveWait } from "@/review/use-save-wait";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../src/messages/ro.json";

let container: HTMLDivElement;
let root: Root;
let latest: SaveWait | undefined;

function Probe() {
  latest = useSaveWait();
  return null;
}

beforeEach(() => {
  useConfiguratorStore.getState().hydrate({
    design: KITCHEN_L_DESIGN,
    designId: "design-premium-locked" as DesignId,
    revision: "4",
    canWrite: true,
  });
  latest = undefined;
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

function mountWithSaveStatus(status: "premium-locked" | "stopped"): void {
  useConfiguratorStore.setState({
    design: { ...KITCHEN_L_DESIGN, presetId: "edited-and-not-yet-saved" },
  });
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "ro",
        messages: roMessages,
        timeZone: "Europe/Chisinau",
        children: createElement(Probe),
      }),
    );
  });
  act(() => {
    useConfiguratorStore.getState().setSaveStatus(status);
  });
}

describe("useSaveWait with a premium-locked save", () => {
  it("tells the editor's sentence, as a failure, and does not send the customer to the editor", () => {
    mountWithSaveStatus("premium-locked");

    expect(latest).toEqual({
      kind: "waiting",
      sentence: roMessages.panel.premiumLockedNotice,
      isSettledInTheEditor: false,
      hasFailed: true,
    });
  });

  it("is the sentence of a premium-locked save and not a stopped save's", () => {
    mountWithSaveStatus("stopped");

    expect(latest).toMatchObject({
      sentence: roMessages.panel.saveStoppedNotice,
    });
    expect(roMessages.panel.premiumLockedNotice).not.toBe(
      roMessages.panel.saveStoppedNotice,
    );
  });
});
