// @vitest-environment happy-dom
//
// M13 W6c: the two refusals that have a line of their own in the preset dialog. A full library (a new preset's save,
// `409 PRESET_LIBRARY_FULL`) can be tried again once a preset is deleted; an update answered 404 cannot, because the
// preset is gone or the copy no longer qualifies. Both keep the editor's design and the name as typed.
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

import { usePresetAuthoring } from "@/preset/preset-authoring-store";
import { useConfiguratorStore } from "@/store/configurator-store";
import roMessages from "../../../../src/messages/ro.json";
import ruMessages from "../../../../src/messages/ru.json";
import {
  createPresetDialogRig,
  namedPresetTargetFor,
} from "../../../support/preset-dialog-rig";

const DESIGN_ID = "design-w6c" as DesignId;
const PRESET_ID = "preset-w6c";
const TYPED_BY_THE_CUSTOMER = "Nume tastat";
const LOCALES = [
  ["ro", roMessages],
  ["ru", ruMessages],
] as const;

const { mount, unmount, byTestId, textOf, press, settle } =
  createPresetDialogRig();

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

function isConfirmDisabled(): boolean {
  return (byTestId("save-as-preset-confirm") as HTMLButtonElement).disabled;
}

async function typeAndPressConfirm(): Promise<void> {
  press("save-as-preset");
  typeName(TYPED_BY_THE_CUSTOMER);
  press("save-as-preset-confirm");
  await settle();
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

describe("a full library on a new preset's save", () => {
  beforeEach(() => {
    recordTarget(null);
    savePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "libraryFull",
    });
  });

  it.each(LOCALES)(
    "shows its own line in %s, keeps the design and the typed name, and leaves the button live",
    async (locale, messages) => {
      mount(locale);
      const designBefore = useConfiguratorStore.getState().design;

      await typeAndPressConfirm();

      expect(textOf("save-as-preset-status")).toBe(
        messages.presetSave.refusal.libraryFull,
      );
      expect(useConfiguratorStore.getState().design).toBe(designBefore);
      expect(nameFieldValue()).toBe(TYPED_BY_THE_CUSTOMER);
      expect(isConfirmDisabled()).toBe(false);
      expect(byTestId("save-as-preset-dialog")).not.toBeNull();
    },
  );

  it("is not the line of the creation cap's 429, nor the generic failure", async () => {
    mount();

    await typeAndPressConfirm();

    expect(textOf("save-as-preset-status")).not.toBe(
      roMessages.presetSave.refusal.presetLimit,
    );
    expect(textOf("save-as-preset-status")).not.toBe(
      roMessages.presetSave.refusal.failed,
    );
  });

  it("states no figure: the bound is provisional", () => {
    expect(roMessages.presetSave.refusal.libraryFull).not.toMatch(/\d/);
    expect(ruMessages.presetSave.refusal.libraryFull).not.toMatch(/\d/);
  });
});

describe("a 404 on an update: the preset is gone", () => {
  beforeEach(() => {
    recordTarget(namedPresetTargetFor(PRESET_ID, 5));
    updatePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "presetGone",
    });
  });

  it.each(LOCALES)(
    "shows its own line in %s, keeps the design, the name and the target, and offers no retry",
    async (locale, messages) => {
      mount(locale);
      const designBefore = useConfiguratorStore.getState().design;

      await typeAndPressConfirm();

      expect(textOf("save-as-preset-status")).toBe(messages.presetUpdate.gone);
      expect(useConfiguratorStore.getState().design).toBe(designBefore);
      expect(nameFieldValue()).toBe(TYPED_BY_THE_CUSTOMER);
      expect(usePresetAuthoring.getState().presetToUpdate).toEqual(
        namedPresetTargetFor(PRESET_ID, 5),
      );
      expect(isConfirmDisabled()).toBe(true);
      expect(updatePresetMock).toHaveBeenCalledTimes(1);
    },
  );

  it('is not S5K\'s "try again" line', async () => {
    mount();

    await typeAndPressConfirm();

    expect(textOf("save-as-preset-status")).not.toBe(
      roMessages.presetUpdate.failed,
    );
  });

  it("opens on the same line, and the same disabled press, after the dialog is closed and opened again", async () => {
    mount();
    await typeAndPressConfirm();

    press("save-as-preset-close");
    press("save-as-preset");

    expect(textOf("save-as-preset-status")).toBe(roMessages.presetUpdate.gone);
    expect(isConfirmDisabled()).toBe(true);
  });
});

describe("the two lines read the same at 390 and at 1440, in both languages, and never end in an ellipsis", () => {
  const WIDTHS = [390, 1440] as const;

  function mountAtWidth(width: number, locale: "ro" | "ru"): void {
    unmount();
    window.innerWidth = width;
    window.matchMedia = ((query: string) => {
      const minimum = /\(min-width:\s*(\d+)px\)/.exec(query)?.[1];
      return {
        matches: minimum !== undefined && width >= Number(minimum),
        media: query,
      };
    }) as typeof window.matchMedia;
    mount(locale);
  }

  async function lineAtEachWidth(
    locale: "ro" | "ru",
  ): Promise<readonly string[]> {
    const lines: string[] = [];
    for (const width of WIDTHS) {
      mountAtWidth(width, locale);
      await typeAndPressConfirm();
      lines.push(textOf("save-as-preset-status") ?? "");
    }
    return lines;
  }

  it.each(LOCALES)("the full-library line in %s", async (locale, messages) => {
    recordTarget(null);
    savePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "libraryFull",
    });

    const lines = await lineAtEachWidth(locale);

    expect(lines).toEqual([
      messages.presetSave.refusal.libraryFull,
      messages.presetSave.refusal.libraryFull,
    ]);
    expect(lines.join("")).not.toMatch(/…|\.\.\./);
  });

  it.each(LOCALES)("the gone line in %s", async (locale, messages) => {
    recordTarget(namedPresetTargetFor(PRESET_ID, 5));
    updatePresetMock.mockResolvedValue({
      kind: "refused",
      reason: "presetGone",
    });

    const lines = await lineAtEachWidth(locale);

    expect(lines).toEqual([
      messages.presetUpdate.gone,
      messages.presetUpdate.gone,
    ]);
    expect(lines.join("")).not.toMatch(/…|\.\.\./);
  });
});
