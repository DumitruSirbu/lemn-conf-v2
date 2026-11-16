// @vitest-environment happy-dom
//
// The update dialog's presses while a send is out, back-to-back sends, a closed or unmounted dialog,
// a late answer for another design, and the keyboard in the dialog's states.
import { KITCHEN_L_DESIGN, type DesignId } from "@lemnaria/configurator-domain";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  PresetSaveOutcome,
  PresetSaveRequest,
  PresetUpdateOutcome,
  PresetUpdateRequest,
} from "@/persistence/preset-save-client";
import type { PresetToUpdate } from "@/persistence/fetch-configuration-repository";

const savePresetMock =
  vi.fn<(request: PresetSaveRequest) => Promise<PresetSaveOutcome>>();
const updatePresetMock =
  vi.fn<(request: PresetUpdateRequest) => Promise<PresetUpdateOutcome>>();

vi.mock("@/persistence/preset-save-client", () => ({
  savePreset: (request: PresetSaveRequest) => savePresetMock(request),
  updatePreset: (request: PresetUpdateRequest) => updatePresetMock(request),
}));
vi.mock("@/scene/capture-scene-image", () => ({
  captureSceneImage: () =>
    Promise.resolve({ imageType: "image/webp", base64: "AAAA" }),
}));

import { SAVED_NOTICE_VISIBLE_MS } from "@/app/configurator/configure/use-save-as-preset";
import { usePresetAuthoring } from "@/preset/preset-authoring-store";
import { useConfiguratorStore } from "@/store/configurator-store";
import roMessages from "../../../../src/messages/ro.json";
import {
  createPresetDialogRig,
  namedPresetTargetFor,
} from "../../../support/preset-dialog-rig";

const DESIGN_ID = "design-under-update" as DesignId;
const OTHER_DESIGN_ID = "another-design" as DesignId;
const PRESET_ID = "preset-under-update";
const FIRST_REVISION = 5;
const NEW_REVISION = 6;

const { mount, unmount, byTestId, elementOf, press, settle } =
  createPresetDialogRig();

function targetAt(
  contentRevision: number,
  presetId = PRESET_ID,
): PresetToUpdate {
  return namedPresetTargetFor(presetId, contentRevision);
}

function pressKey(key: string, on: Element = document.body): void {
  act(() => {
    on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

async function letTheSavedNoticeClose(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SAVED_NOTICE_VISIBLE_MS + 1000);
  });
}

function recordTarget(
  designId: DesignId,
  presetToUpdate: PresetToUpdate | null,
): void {
  act(() => {
    usePresetAuthoring
      .getState()
      .record({ designId, canAuthorPresets: true, presetToUpdate });
  });
}

function sentRevisions(): (number | undefined)[] {
  return updatePresetMock.mock.calls.map(
    ([request]) => request.expectedContentRevision,
  );
}

/** An update the test answers when it chooses, so a second press can arrive while the first is out. */
function holdNextUpdate(): (outcome: PresetUpdateOutcome) => Promise<void> {
  let answer: ((outcome: PresetUpdateOutcome) => void) | undefined;
  updatePresetMock.mockImplementationOnce(
    () =>
      new Promise<PresetUpdateOutcome>((resolve) => {
        answer = resolve;
      }),
  );
  return async (outcome) => {
    answer?.(outcome);
    await settle();
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  useConfiguratorStore.getState().hydrate({
    design: KITCHEN_L_DESIGN,
    designId: DESIGN_ID,
    revision: "1",
    canWrite: true,
  });
  recordTarget(DESIGN_ID, targetAt(FIRST_REVISION));
  updatePresetMock.mockResolvedValue({
    kind: "updated",
    contentRevision: NEW_REVISION,
  });
  mount();
});

afterEach(() => {
  unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  savePresetMock.mockReset();
  updatePresetMock.mockReset();
  usePresetAuthoring.setState(usePresetAuthoring.getInitialState());
});

describe("a press while the update is out", () => {
  it("sends once however often the button is pressed before the answer", async () => {
    const answer = holdNextUpdate();
    press("save-as-preset");

    press("save-as-preset-confirm");
    press("save-as-preset-confirm");
    press("save-as-preset-confirm");
    await settle();
    await answer({ kind: "updated", contentRevision: NEW_REVISION });

    expect(updatePresetMock).toHaveBeenCalledTimes(1);
    expect(savePresetMock).not.toHaveBeenCalled();
  });

  it("is not dismissed by Escape, the scrim or the close buttons, and answers on the same dialog", async () => {
    const answer = holdNextUpdate();
    press("save-as-preset");
    press("save-as-preset-confirm");
    await settle();

    pressKey("Escape");
    press("save-as-preset-scrim");
    press("save-as-preset-close");
    press("save-as-preset-confirm-back");

    expect(byTestId("save-as-preset-dialog")).not.toBeNull();
    await answer({ kind: "updated", contentRevision: NEW_REVISION });
    expect(byTestId("save-as-preset-status")?.textContent).toBe(
      roMessages.presetUpdate.saved.replace(
        "{name}",
        targetAt(NEW_REVISION).typedName ?? "",
      ),
    );
  });
});

describe("sends made back to back", () => {
  it("expects the preset's old revision again after a failure that stored nothing, and the new one after the 200", async () => {
    updatePresetMock.mockResolvedValueOnce({
      kind: "refused",
      reason: "unavailable",
    });
    press("save-as-preset");
    press("save-as-preset-confirm");
    await settle();
    press("save-as-preset-confirm");
    await settle();
    await letTheSavedNoticeClose();

    press("save-as-preset");
    press("save-as-preset-confirm");
    await settle();

    expect(sentRevisions()).toEqual([
      FIRST_REVISION,
      FIRST_REVISION,
      NEW_REVISION,
    ]);
  });

  it("expects the new revision from a dialog opened again at once after a manual close during the saved notice", async () => {
    press("save-as-preset");
    press("save-as-preset-confirm");
    await settle();
    expect(byTestId("save-as-preset-status")?.textContent).toContain("„");

    press("save-as-preset-close");
    press("save-as-preset");
    press("save-as-preset-confirm");
    await settle();

    expect(sentRevisions()).toEqual([FIRST_REVISION, NEW_REVISION]);
  });

  it("still records the new revision when the editor is gone before the 200 arrives", async () => {
    const answer = holdNextUpdate();
    press("save-as-preset");
    press("save-as-preset-confirm");
    await settle();

    unmount();
    await answer({ kind: "updated", contentRevision: NEW_REVISION });
    mount();
    press("save-as-preset");
    press("save-as-preset-confirm");
    await settle();

    expect(sentRevisions()).toEqual([FIRST_REVISION, NEW_REVISION]);
  });
});

describe("an answer that lands after the page moved to another design", () => {
  it("leaves the other design's target as the server named it", async () => {
    const answer = holdNextUpdate();
    press("save-as-preset");
    press("save-as-preset-confirm");
    await settle();

    const otherTarget = targetAt(9, "another-preset");
    recordTarget(OTHER_DESIGN_ID, otherTarget);
    await answer({ kind: "updated", contentRevision: NEW_REVISION });

    const held = usePresetAuthoring.getState();
    expect(held.designId).toBe(OTHER_DESIGN_ID);
    expect(held.presetToUpdate).toEqual(otherTarget);
  });

  it("leaves a design that has no target without one", async () => {
    const answer = holdNextUpdate();
    press("save-as-preset");
    press("save-as-preset-confirm");
    await settle();

    recordTarget(OTHER_DESIGN_ID, null);
    await answer({ kind: "updated", contentRevision: NEW_REVISION });

    expect(usePresetAuthoring.getState().presetToUpdate).toBeNull();
  });
});

describe("a refusal that a second press cannot cure", () => {
  it.each(["presetChanged", "roomDiffers"] as const)(
    "is still not offered a live press when the dialog is closed and opened again after %s",
    async (reason) => {
      updatePresetMock.mockResolvedValueOnce({ kind: "refused", reason });
      press("save-as-preset");
      press("save-as-preset-confirm");
      await settle();

      press("save-as-preset-close");
      press("save-as-preset");

      expect(elementOf("save-as-preset-confirm")).toHaveProperty(
        "disabled",
        true,
      );
    },
  );
});

describe("the keyboard in the dialog's new states", () => {
  function isInsideTheDialog(element: Element | null): boolean {
    return (
      element !== null && elementOf("save-as-preset-dialog").contains(element)
    );
  }

  it("keeps focus on a live control inside the dialog after a 409 disables the save button", async () => {
    updatePresetMock.mockResolvedValueOnce({
      kind: "refused",
      reason: "presetChanged",
    });
    press("save-as-preset");
    elementOf("save-as-preset-confirm").focus();
    press("save-as-preset-confirm");
    await settle();

    const focused = document.activeElement;
    expect(focused).not.toBe(document.body);
    expect(isInsideTheDialog(focused)).toBe(true);
    expect(focused).toHaveProperty("disabled", false);
  });

  it("closes on Escape after a 409 and hands focus back to the editor's button", async () => {
    updatePresetMock.mockResolvedValueOnce({
      kind: "refused",
      reason: "roomDiffers",
    });
    press("save-as-preset");
    press("save-as-preset-confirm");
    await settle();

    pressKey("Escape");

    expect(byTestId("save-as-preset-dialog")).toBeNull();
    expect(document.activeElement).toBe(elementOf("save-as-preset"));
  });

  it("returns focus to the button, not the page, once a stored update closes the dialog by itself", async () => {
    elementOf("save-as-preset").focus();
    press("save-as-preset");
    press("save-as-preset-confirm");
    await settle();
    await letTheSavedNoticeClose();

    expect(byTestId("save-as-preset-dialog")).toBeNull();
    expect(document.activeElement).toBe(elementOf("save-as-preset"));
  });

  it("holds the dialog's one status line as a polite live region that carries the refusal's sentence alone", async () => {
    updatePresetMock.mockResolvedValueOnce({
      kind: "refused",
      reason: "presetChanged",
    });
    press("save-as-preset");
    press("save-as-preset-confirm");
    await settle();

    const status = elementOf("save-as-preset-status");
    expect(status.getAttribute("role")).toBe("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toBe(roMessages.presetUpdate.changed);
  });

  it("names the target's picture as decorative, so the number and name are what a screen reader reads", () => {
    press("save-as-preset");

    expect(elementOf("save-as-preset-target-image").getAttribute("alt")).toBe(
      "",
    );
    expect(elementOf("save-as-preset-target-position").textContent).toBe("#3");
  });
});
