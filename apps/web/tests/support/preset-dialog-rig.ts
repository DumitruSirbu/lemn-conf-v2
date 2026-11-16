// The save-as-preset button and dialog mounted as the editor wires them, with the helpers a test reads and presses by.
// The test file keeps its own `vi.mock` calls.
import type { PresetToUpdate } from "@/persistence/fetch-configuration-repository";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";

import {
  SaveAsPresetButton,
  SaveAsPresetDialog,
  useSaveAsPresetControl,
} from "@/app/configurator/configure/save-as-preset";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { presetTargetFor } from "./design-page-first-frame";

export const TARGET_TYPED_NAME = "Kitchen of the shop window";
export const TARGET_POSITION = 3;

/** A target as the server names it, with the name and the number a card shows. */
export function namedPresetTargetFor(
  presetId: string,
  contentRevision: number,
): PresetToUpdate {
  return {
    ...presetTargetFor(presetId, contentRevision),
    typedName: TARGET_TYPED_NAME,
    position: TARGET_POSITION,
  };
}

/** The screen's own wiring of the button over the scene and the dialog. */
function Harness() {
  const control = useSaveAsPresetControl(true);
  return createElement(
    "main",
    null,
    createElement(SaveAsPresetButton, { control, isPanelOpen: false }),
    control.isOffered && control.isOpen
      ? createElement(SaveAsPresetDialog, { onClose: control.close })
      : null,
  );
}

export interface PresetDialogRig {
  readonly mount: (locale?: "ro" | "ru") => void;
  readonly unmount: () => void;
  readonly byTestId: (testId: string) => HTMLElement | null;
  readonly elementOf: (testId: string) => HTMLElement;
  readonly textOf: (testId: string) => string | null;
  readonly press: (testId: string) => void;
  /** Lets every promise and zero-delay timer run; the test uses fake timers. */
  readonly settle: () => Promise<void>;
}

export function createPresetDialogRig(): PresetDialogRig {
  let container: HTMLDivElement;
  let root: Root;

  function byTestId(testId: string): HTMLElement | null {
    return container.querySelector(`[data-testid="${testId}"]`);
  }

  function elementOf(testId: string): HTMLElement {
    const element = byTestId(testId);
    if (element === null) throw new Error(`nothing drawn as ${testId}`);
    return element;
  }

  return {
    mount: (locale = "ro") => {
      container = document.createElement("div");
      document.body.append(container);
      root = createRoot(container);
      act(() => {
        root.render(
          createElement(NextIntlClientProvider, {
            children: createElement(Harness),
            locale,
            messages: (locale === "ro"
              ? roMessages
              : ruMessages) as typeof roMessages,
            timeZone: "Europe/Chisinau",
          }),
        );
      });
    },
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
    byTestId,
    elementOf,
    textOf: (testId) => byTestId(testId)?.textContent ?? null,
    press: (testId) => {
      const element = elementOf(testId);
      act(() => {
        element.click();
      });
    },
    settle: async () => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
    },
  };
}
