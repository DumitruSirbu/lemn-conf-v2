// @vitest-environment happy-dom
//
// M13 W6c QA (adversarial): what the implementer's rows leave open. A full library is a refusal that can be tried again
// and is never held; a gone preset is held for its own design only, and only for an update, until the server answers
// again. Each row names the production line whose removal it would catch.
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

import {
  updateBlockOf,
  usePresetAuthoring,
} from "@/preset/preset-authoring-store";
import { useConfiguratorStore } from "@/store/configurator-store";
import roMessages from "../../../../src/messages/ro.json";
import {
  createPresetDialogRig,
  namedPresetTargetFor,
} from "../../../support/preset-dialog-rig";

const DESIGN_ID = "design-w6c-a" as DesignId;
const OTHER_DESIGN_ID = "design-w6c-b" as DesignId;
const PRESET_ID = "preset-w6c-qa";
const TYPED_NAME = "Nume tastat";

const { mount, unmount, byTestId, textOf, press, settle } =
  createPresetDialogRig();

function hydrateEditorWith(designId: DesignId): void {
  act(() => {
    useConfiguratorStore.getState().hydrate({
      design: KITCHEN_L_DESIGN,
      designId,
      revision: "1",
      canWrite: true,
    });
  });
}

function recordAnswer(
  designId: DesignId,
  presetToUpdate: PresetToUpdate | null,
): void {
  act(() => {
    usePresetAuthoring.getState().record({
      designId,
      canAuthorPresets: true,
      presetToUpdate,
    });
  });
}

function typeName(name: string): void {
  const field = byTestId("save-as-preset-name") as HTMLInputElement;
  const valueProperty = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  );
  act(() => {
    valueProperty?.set?.call(field, name);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function isConfirmDisabled(): boolean {
  return (byTestId("save-as-preset-confirm") as HTMLButtonElement).disabled;
}

async function openTypeAndConfirm(): Promise<void> {
  press("save-as-preset");
  typeName(TYPED_NAME);
  press("save-as-preset-confirm");
  await settle();
}

function reopenTheDialog(): void {
  press("save-as-preset-close");
  press("save-as-preset");
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  hydrateEditorWith(DESIGN_ID);
});

afterEach(() => {
  unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  savePresetMock.mockReset();
  updatePresetMock.mockReset();
  usePresetAuthoring.setState(usePresetAuthoring.getInitialState());
});

describe("a full library is a refusal to try again, never a held one", () => {
  beforeEach(() => {
    recordAnswer(DESIGN_ID, null);
  });

  it("a second press after the refusal sends the typed name again and ends on the saved line", async () => {
    savePresetMock
      .mockResolvedValueOnce({ kind: "refused", reason: "libraryFull" })
      .mockResolvedValueOnce({ kind: "saved" });
    mount();
    await openTypeAndConfirm();

    press("save-as-preset-confirm");
    await settle();

    expect(savePresetMock).toHaveBeenCalledTimes(2);
    expect(savePresetMock.mock.calls[1]?.[0].name).toBe(TYPED_NAME);
    expect(textOf("save-as-preset-status")).toBe(roMessages.presetSave.saved);
  });

  it("is not held: the dialog closed and opened again says nothing and can be pressed", async () => {
    savePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "libraryFull",
    });
    mount();
    await openTypeAndConfirm();
    expect(textOf("save-as-preset-status")).toBe(
      roMessages.presetSave.refusal.libraryFull,
    );

    reopenTheDialog();

    expect(textOf("save-as-preset-status") ?? "").toBe("");
    expect(isConfirmDisabled()).toBe(false);
  });

  it("leaves the update block of the authoring store alone", async () => {
    savePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "libraryFull",
    });
    mount();

    await openTypeAndConfirm();

    expect(usePresetAuthoring.getState().updateBlock).toBeNull();
  });

  it("can be refused again and again: every press asks the server", async () => {
    savePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "libraryFull",
    });
    mount();
    await openTypeAndConfirm();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      press("save-as-preset-confirm");
      await settle();
    }

    expect(savePresetMock).toHaveBeenCalledTimes(4);
    expect(isConfirmDisabled()).toBe(false);
  });
});

describe("a gone preset is held for its own design's update and for nothing else", () => {
  const goneBlockOnDesignA = async (): Promise<void> => {
    recordAnswer(DESIGN_ID, namedPresetTargetFor(PRESET_ID, 5));
    updatePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "presetGone",
    });
    mount();
    await openTypeAndConfirm();
    expect(usePresetAuthoring.getState().updateBlock).toBe("presetGone");
  };

  it("is not pressed again by a second press of the disabled button", async () => {
    await goneBlockOnDesignA();

    press("save-as-preset-confirm");
    await settle();

    expect(updatePresetMock).toHaveBeenCalledTimes(1);
    expect(savePresetMock).not.toHaveBeenCalled();
  });

  it("does not block another design: the dialog of design B opens idle and its press updates", async () => {
    await goneBlockOnDesignA();
    press("save-as-preset-close");
    unmount();
    hydrateEditorWith(OTHER_DESIGN_ID);
    recordAnswer(OTHER_DESIGN_ID, namedPresetTargetFor("preset-b", 2));
    updatePresetMock.mockResolvedValue({
      kind: "updated",
      contentRevision: 3,
    });

    mount();
    press("save-as-preset");

    expect(textOf("save-as-preset-status") ?? "").toBe("");
    expect(isConfirmDisabled()).toBe(false);
    press("save-as-preset-confirm");
    await settle();
    expect(updatePresetMock).toHaveBeenCalledTimes(2);
    expect(updatePresetMock.mock.calls[1]?.[0].designId).toBe(OTHER_DESIGN_ID);
  });

  it("a block cannot be recorded against a design the store does not hold the answer for", () => {
    recordAnswer(DESIGN_ID, namedPresetTargetFor(PRESET_ID, 5));

    act(() => {
      usePresetAuthoring.getState().blockUpdate(OTHER_DESIGN_ID, "presetGone");
    });

    expect(usePresetAuthoring.getState().updateBlock).toBeNull();
  });

  it("is read for its own design only, never for another", () => {
    recordAnswer(DESIGN_ID, namedPresetTargetFor(PRESET_ID, 5));
    act(() => {
      usePresetAuthoring.getState().blockUpdate(DESIGN_ID, "presetGone");
    });
    const held = usePresetAuthoring.getState();

    expect(updateBlockOf(held, DESIGN_ID)).toBe("presetGone");
    expect(updateBlockOf(held, OTHER_DESIGN_ID)).toBeNull();
    expect(updateBlockOf(held, null)).toBeNull();
  });

  it("is let go when the server answers again with no target (a create flow): the dialog saves a new preset", async () => {
    await goneBlockOnDesignA();
    press("save-as-preset-close");

    recordAnswer(DESIGN_ID, null);
    savePresetMock.mockResolvedValue({ kind: "saved" });
    press("save-as-preset");

    expect(usePresetAuthoring.getState().updateBlock).toBeNull();
    expect(textOf("save-as-preset-status") ?? "").toBe("");
    expect(isConfirmDisabled()).toBe(false);
    press("save-as-preset-confirm");
    await settle();
    expect(savePresetMock).toHaveBeenCalledTimes(1);
    expect(updatePresetMock).toHaveBeenCalledTimes(1);
  });

  it("is let go when the server answers again with a target: the new answer is pressable", async () => {
    await goneBlockOnDesignA();
    press("save-as-preset-close");

    recordAnswer(DESIGN_ID, namedPresetTargetFor("preset-reborn", 1));
    press("save-as-preset");

    expect(textOf("save-as-preset-status") ?? "").toBe("");
    expect(isConfirmDisabled()).toBe(false);
  });
});
