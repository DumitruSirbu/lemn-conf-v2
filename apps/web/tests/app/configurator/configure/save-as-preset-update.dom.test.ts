// @vitest-environment happy-dom
//
// The save-as-preset button and dialog for a preset's working copy: label, target, what an update sends,
// what a stored one does to the editor's answer, and what each failure leaves alone.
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
import ruMessages from "../../../../src/messages/ru.json";
import { presetTargetFor } from "../../../support/design-page-first-frame";
import {
  createPresetDialogRig,
  namedPresetTargetFor,
  TARGET_TYPED_NAME,
} from "../../../support/preset-dialog-rig";

const DESIGN_ID = "design-under-update" as DesignId;
const PRESET_ID = "preset-under-update";
const TYPED_NAME = TARGET_TYPED_NAME;
const NEW_REVISION = 6;

const { mount, unmount, byTestId, textOf, press, settle } =
  createPresetDialogRig();

function targetAt(contentRevision: number): PresetToUpdate {
  return namedPresetTargetFor(PRESET_ID, contentRevision);
}

function unnamedTargetAt(contentRevision: number): PresetToUpdate {
  return presetTargetFor(PRESET_ID, contentRevision);
}

const originalMatchMedia = window.matchMedia;

function recordTarget(presetToUpdate: PresetToUpdate | null): void {
  act(() => {
    usePresetAuthoring.getState().record({
      designId: DESIGN_ID,
      canAuthorPresets: true,
      presetToUpdate,
    });
  });
}

function currentTarget(): PresetToUpdate | null {
  return usePresetAuthoring.getState().presetToUpdate;
}

async function openAndSave(): Promise<void> {
  press("save-as-preset");
  press("save-as-preset-confirm");
  await settle();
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

function nameFieldValue(): string {
  return (byTestId("save-as-preset-name") as HTMLInputElement).value;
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
  recordTarget(targetAt(5));
  savePresetMock.mockResolvedValue({ kind: "saved" });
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
  window.matchMedia = originalMatchMedia;
  savePresetMock.mockReset();
  updatePresetMock.mockReset();
  usePresetAuthoring.setState(usePresetAuthoring.getInitialState());
});

describe("the button", () => {
  it("reads the update label when the server named a preset", () => {
    expect(textOf("save-as-preset")).toBe(roMessages.presetUpdate.open);
  });

  it("reads the save label when it named none", () => {
    act(() => {
      unmount();
    });
    recordTarget(null);
    mount();

    expect(textOf("save-as-preset")).toBe(roMessages.presetSave.open);
  });

  it("reads Обновить пресет in Russian", () => {
    unmount();
    mount("ru");

    expect(textOf("save-as-preset")).toBe(ruMessages.presetUpdate.open);
  });
});

describe("the dialog's words and target", () => {
  it("names the target by its number, its name and its picture", () => {
    press("save-as-preset");

    expect(textOf("save-as-preset-target-position")).toBe("#3");
    expect(textOf("save-as-preset-target-name")).toBe(TYPED_NAME);
    expect(byTestId("save-as-preset-target-image")?.getAttribute("src")).toBe(
      presetTargetFor(PRESET_ID, 5).thumbnailUrl,
    );
  });

  it("names an unnamed target by the name it would be given", () => {
    unmount();
    recordTarget(unnamedTargetAt(5));
    mount();
    press("save-as-preset");

    const shownName = textOf("save-as-preset-target-name");
    expect(shownName).toMatch(/\d{4}/);
    expect(shownName).not.toContain("{");
    expect(nameFieldValue()).toBe("");
    expect(
      (byTestId("save-as-preset-name") as HTMLInputElement).placeholder,
    ).toBe(shownName);
  });

  it("speaks as an update: its title, its consequence line and its confirm button", () => {
    press("save-as-preset");

    expect(byTestId("save-as-preset-dialog")?.getAttribute("data-mode")).toBe(
      "update",
    );
    expect(
      byTestId("save-as-preset-dialog")?.querySelector("h2")?.textContent,
    ).toBe(roMessages.presetUpdate.open);
    expect(textOf("save-as-preset-confirm-body")).toBe(
      roMessages.presetUpdate.intro,
    );
    expect(textOf("save-as-preset-confirm")).toBe(
      roMessages.presetUpdate.confirm,
    );
  });

  it("is the save's own dialog, with no target, when the server named none", () => {
    unmount();
    recordTarget(null);
    mount();
    press("save-as-preset");

    expect(byTestId("save-as-preset-target")).toBeNull();
    expect(byTestId("save-as-preset-dialog")?.getAttribute("data-mode")).toBe(
      "save",
    );
    expect(textOf("save-as-preset-confirm")).toBe(
      roMessages.presetSave.confirm,
    );
    expect(textOf("save-as-preset-confirm-body")).toBe(
      roMessages.presetSave.intro,
    );
  });

  it("opens on the name the preset has, so an untouched field keeps it", () => {
    press("save-as-preset");

    expect(nameFieldValue()).toBe(TYPED_NAME);
  });
});

describe("what an update sends", () => {
  it("updates the preset, holds the write to the revision the editor was built from, and never makes a new one", async () => {
    await openAndSave();

    expect(savePresetMock).not.toHaveBeenCalled();
    expect(updatePresetMock).toHaveBeenCalledTimes(1);
    expect(updatePresetMock.mock.calls[0]?.[0]).toMatchObject({
      designId: DESIGN_ID,
      revision: "1",
      name: TYPED_NAME,
      expectedContentRevision: 5,
    });
  });

  it("sends no name once the field is cleared, so the generated name is written again", async () => {
    press("save-as-preset");
    typeName("");
    press("save-as-preset-confirm");
    await settle();

    expect(updatePresetMock.mock.calls[0]?.[0].name).toBeUndefined();
  });

  it("makes a new preset, as it always did, when the server named none", async () => {
    unmount();
    recordTarget(null);
    mount();

    await openAndSave();

    expect(updatePresetMock).not.toHaveBeenCalled();
    expect(savePresetMock).toHaveBeenCalledTimes(1);
  });
});

describe("the verb is the one the press was made under", () => {
  async function pressThenRecord(
    presetToUpdate: PresetToUpdate | null,
  ): Promise<void> {
    press("save-as-preset");
    press("save-as-preset-confirm");
    // The scene capture is still out: the answer lands between the press and the send.
    recordTarget(presetToUpdate);
    await settle();
  }

  it("sends nothing, and does not turn an update into a new preset, when the target has gone by the send", async () => {
    await pressThenRecord(null);

    expect(updatePresetMock).not.toHaveBeenCalled();
    expect(savePresetMock).not.toHaveBeenCalled();
    expect(byTestId("save-as-preset-status")?.textContent).not.toBe(
      roMessages.presetSave.saved,
    );
  });

  it("sends nothing when the target's revision has changed by the send", async () => {
    await pressThenRecord(targetAt(NEW_REVISION));

    expect(updatePresetMock).not.toHaveBeenCalled();
    expect(savePresetMock).not.toHaveBeenCalled();
  });

  it("sends nothing, and does not turn a new preset into an update, when a target appears by the send", async () => {
    unmount();
    recordTarget(null);
    mount();

    await pressThenRecord(targetAt(5));

    expect(updatePresetMock).not.toHaveBeenCalled();
    expect(savePresetMock).not.toHaveBeenCalled();
  });
});

describe("after a stored update", () => {
  it("tells it in the frame's own line, with the name the preset now has", async () => {
    await openAndSave();

    expect(textOf("save-as-preset-status")).toBe(
      roMessages.presetUpdate.saved.replace("{name}", TYPED_NAME),
    );
  });

  it("records the revision the server now holds, with the new picture address and name", async () => {
    press("save-as-preset");
    typeName("Nume nou");
    press("save-as-preset-confirm");
    await settle();

    expect(currentTarget()).toEqual({
      id: PRESET_ID,
      typedName: "Nume nou",
      position: 3,
      contentRevision: NEW_REVISION,
      thumbnailUrl: presetTargetFor(PRESET_ID, NEW_REVISION).thumbnailUrl,
    });
  });

  it("records no name when the name was cleared", async () => {
    press("save-as-preset");
    typeName("");
    press("save-as-preset-confirm");
    await settle();

    expect(currentTarget()).not.toHaveProperty("typedName");
  });

  it("lets the next save expect the new revision, so it is not refused as stale", async () => {
    await openAndSave();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SAVED_NOTICE_VISIBLE_MS + 1000);
    });
    expect(byTestId("save-as-preset-dialog")).toBeNull();

    await openAndSave();

    expect(
      updatePresetMock.mock.calls.map(
        ([request]) => request.expectedContentRevision,
      ),
    ).toEqual([5, NEW_REVISION]);
  });
});

describe("a failed update keeps the design and the name", () => {
  const FAILURES = [
    ["a 503", "unavailable", () => roMessages.presetUpdate.failed],
    [
      "a 404 or a network failure",
      "failed",
      () => roMessages.presetUpdate.failed,
    ],
  ] as const;

  it.each(FAILURES)(
    "after %s: the frame's failure line, the design as it was, the name as typed, and the button live again",
    async (_case, reason, expectedLine) => {
      updatePresetMock.mockResolvedValue({ kind: "refused", reason });
      const designBefore = useConfiguratorStore.getState().design;
      press("save-as-preset");
      typeName("Nume tastat");

      press("save-as-preset-confirm");
      await settle();

      expect(textOf("save-as-preset-status")).toBe(expectedLine());
      expect(useConfiguratorStore.getState().design).toBe(designBefore);
      expect(nameFieldValue()).toBe("Nume tastat");
      expect(currentTarget()).toEqual(targetAt(5));
      expect(byTestId("save-as-preset-confirm")).toHaveProperty(
        "disabled",
        false,
      );
    },
  );

  it("says the preset changed meanwhile for a 409, and does not offer the same press again", async () => {
    updatePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "presetChanged",
    });
    const designBefore = useConfiguratorStore.getState().design;

    await openAndSave();

    expect(textOf("save-as-preset-status")).toBe(
      roMessages.presetUpdate.changed,
    );
    expect(byTestId("save-as-preset-confirm")).toHaveProperty("disabled", true);
    expect(useConfiguratorStore.getState().design).toBe(designBefore);
    expect(nameFieldValue()).toBe(TYPED_NAME);
    expect(currentTarget()).toEqual(targetAt(5));
  });

  it("opens on the same line, and the same disabled press, after the dialog is closed and opened again", async () => {
    updatePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "presetChanged",
    });
    await openAndSave();

    press("save-as-preset-close");
    press("save-as-preset");

    expect(textOf("save-as-preset-status")).toBe(
      roMessages.presetUpdate.changed,
    );
    expect(byTestId("save-as-preset-confirm")).toHaveProperty("disabled", true);
  });

  it("lifts the block when the server answers again for the design", async () => {
    updatePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "presetChanged",
    });
    await openAndSave();
    press("save-as-preset-close");

    recordTarget(targetAt(6));
    press("save-as-preset");

    expect(byTestId("save-as-preset-confirm")).toHaveProperty(
      "disabled",
      false,
    );
  });

  it("says the room differs for a 409 that will repeat, and does not offer a retry", async () => {
    updatePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "roomDiffers",
    });

    await openAndSave();

    expect(textOf("save-as-preset-status")).toBe(
      roMessages.presetUpdate.roomDiffers,
    );
    expect(byTestId("save-as-preset-confirm")).toHaveProperty("disabled", true);
    expect(updatePresetMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the save's own sentence for a refusal of the kitchen itself", async () => {
    updatePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "missingSink",
    });

    await openAndSave();

    expect(textOf("save-as-preset-status")).toBe(
      roMessages.presetSave.refusal.missingSink,
    );
  });

  it("tells a limit by the rate-limited line, not by the failure line, and lets the press be tried later", async () => {
    updatePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "saveLimit",
    });

    await openAndSave();

    expect(textOf("save-as-preset-status")).toBe(
      roMessages.presetSave.refusal.saveLimit,
    );
    expect(textOf("save-as-preset-status")).not.toBe(
      roMessages.presetUpdate.failed,
    );
    expect(byTestId("save-as-preset-confirm")).toHaveProperty(
      "disabled",
      false,
    );
  });
});

describe("A5g-2: the label and the dialog do not depend on the width", () => {
  const FIRST_FRAME_WIDTHS = [390, 1440] as const;

  /** Ids come from a counter that differs from one mount to the next; they name nothing the customer reads. */
  function withoutGeneratedIds(markup: string): string {
    return markup.replace(
      /\s(?:id|for|aria-labelledby|aria-describedby)="[^"]*"/g,
      "",
    );
  }

  function atWidth(width: number): { label: string | null; dialog: string } {
    unmount();
    window.innerWidth = width;
    window.matchMedia = ((query: string) => {
      const minimum = /\(min-width:\s*(\d+)px\)/.exec(query)?.[1];
      return {
        matches: minimum !== undefined && width >= Number(minimum),
        media: query,
      };
    }) as typeof window.matchMedia;
    mount();
    const label = textOf("save-as-preset");
    press("save-as-preset");
    return {
      label,
      dialog: withoutGeneratedIds(
        byTestId("save-as-preset-dialog")?.outerHTML ?? "",
      ),
    };
  }

  it("draws the same label and the same dialog markup at 390 and at 1440", () => {
    const [narrow, wide] = FIRST_FRAME_WIDTHS.map(atWidth);

    expect(narrow?.label).toBe(roMessages.presetUpdate.open);
    expect(narrow?.dialog).toContain(roMessages.presetUpdate.intro);
    expect(wide).toEqual(narrow);
  });
});
