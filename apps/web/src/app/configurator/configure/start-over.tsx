"use client";

// *Începe de la zero* (frames C3 / C4, ADR 0190): leave the editor for an empty Step 1. Nothing is deleted — the
// design stays at its own link, as it does when the customer goes back to the room (ADR 0111 decision 5) — so the
// question says what is kept, and confirming is a navigation and nothing else.
import { useTranslations } from "next-intl";
import { useCallback } from "react";

import { useRouter } from "@/i18n/navigation";
import {
  ConfirmationDialog,
  type ConfirmationCopy,
} from "@/settings/confirmation-dialog";
import { useConfiguratorStore } from "@/store/configurator-store";

import { recordEditedEditorLeft } from "./back-guard";

/** Step 1 with no room in its URL: the form over the default room (ADR 0189 decision 1). */
export const START_OVER_HREF = "/configurator/room";

const TEST_ID_PREFIX = "start-over";

/** Leaves for an empty Step 1, telling Step 1 that an edited editor was left, as the back question does (U15-4). */
export function useStartOver(): () => void {
  const router = useRouter();

  return useCallback(() => {
    recordEditedEditorLeft(useConfiguratorStore.getState());
    router.push(START_OVER_HREF);
  }, [router]);
}

export function useStartOverCopy(): ConfirmationCopy {
  const translate = useTranslations();

  return {
    title: translate("configure.startOver.title"),
    body: translate("configure.startOver.body"),
    confirmLabel: translate("configure.startOver.confirm"),
    backLabel: translate("configure.startOver.stay"),
  };
}

/** The desktop card's question, as a dialog of its own. The phone asks it inside its sheet (`room-sheet.tsx`). */
export function StartOverDialog({ onStay }: { readonly onStay: () => void }) {
  const startOver = useStartOver();

  return (
    <ConfirmationDialog
      view={useStartOverCopy()}
      testIdPrefix={TEST_ID_PREFIX}
      onConfirm={startOver}
      onStay={onStay}
    />
  );
}
