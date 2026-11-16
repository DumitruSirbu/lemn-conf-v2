"use client";

import type { KitchenViewed3dVersion } from "@lemnaria/configurator-domain";
import { useCallback, useState } from "react";

import { captureOrNothing } from "@/preset/capture-or-nothing";

import { raiseStaffSessionExpired } from "./staff-session-expiry";
import {
  sendPresetFromKitchen,
  type PresetFromKitchenRefusal,
} from "./staff-preset-from-kitchen-client";
import { useHasScreenLeft } from "./use-has-screen-left";

// The work behind *Salvează ca preset* on the staff 3D page (M13 W8b): capture the scene, then ask the route to make
// the preset from the copy the page shows. It is held by the control, above the dialog and above the portal the dialog
// is drawn through, so a scene that replaces its own screen while a request is out neither drops the answer nor offers
// an enabled button in the dialog that is drawn next.

export type PresetFromKitchenPhase =
  | { readonly kind: "idle" }
  | { readonly kind: "sending" }
  | { readonly kind: "saved" }
  | {
      readonly kind: "refused";
      readonly reason: PresetFromKitchenRefusal;
    };

const IDLE = { kind: "idle" } as const;
const SENDING = { kind: "sending" } as const;

export interface PresetFromKitchen {
  readonly phase: PresetFromKitchenPhase;
  /** A save may be pressed: nothing is out and nothing has been made. A refusal may be tried again. */
  readonly canSubmit: boolean;
  readonly submit: () => void;
  /** Forgets an earlier refusal, for a dialog that opens afresh. A request in flight and a preset made are kept. */
  readonly forgetRefusal: () => void;
}

/**
 * A refused session closes the dialog (`onClose`) and raises the staff session sheet, which says so over the page;
 * nothing is kept of what was refused, and the administrator presses *Salvează* again once signed in. A page that has
 * gone by the time the scene is captured sends nothing, and an answer that arrives after it did nothing at all: no
 * close, no sheet, no state.
 */
export function usePresetFromKitchen({
  kitchenId,
  version,
  onClose,
}: {
  readonly kitchenId: string;
  readonly version: KitchenViewed3dVersion;
  readonly onClose: () => void;
}): PresetFromKitchen {
  const [phase, setPhase] = useState<PresetFromKitchenPhase>(IDLE);
  const hasLeft = useHasScreenLeft();

  const submit = useCallback(() => {
    setPhase(SENDING);
    void makePreset({ kitchenId, version, hasLeft }).then((outcome) => {
      if (hasLeft()) return;
      if (outcome.kind === "unauthenticated") {
        setPhase(IDLE);
        onClose();
        raiseStaffSessionExpired();
        return;
      }
      setPhase(outcome);
    });
  }, [kitchenId, version, hasLeft, onClose]);

  const forgetRefusal = useCallback(() => {
    setPhase((held) => (held.kind === "refused" ? IDLE : held));
  }, []);

  const canSubmit = phase.kind === "idle" || phase.kind === "refused";
  return { phase, canSubmit, submit, forgetRefusal };
}

type MadePreset =
  | { readonly kind: "unauthenticated" }
  | Extract<PresetFromKitchenPhase, { kind: "saved" | "refused" }>;

async function makePreset({
  kitchenId,
  version,
  hasLeft,
}: {
  readonly kitchenId: string;
  readonly version: KitchenViewed3dVersion;
  readonly hasLeft: () => boolean;
}): Promise<MadePreset> {
  const image = await captureOrNothing();
  if (image === undefined) return { kind: "refused", reason: "failed" };
  // The caller drops the answer of an abandoned press by the same flag; this keeps the request unsent.
  if (hasLeft()) return { kind: "refused", reason: "failed" };
  return sendPresetFromKitchen({ kitchenId, version, image });
}
