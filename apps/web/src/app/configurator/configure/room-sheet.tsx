"use client";

// The phone's *Înapoi* (frame C4 M1 of `docs/design/mockups/Camera - forme 3D.dc.html`, ADR 0190): rather than leave
// at once, it asks where to — the room this design was built for (`RoomCard`), and *Rămân aici*. *De la zero* asks
// again inside the same sheet, never as a dialog over a dialog. The sheet is the question, so *Modifică camera* from
// here leaves without a second one.
import type { DesignRoom } from "@lemnaria/configurator-domain";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";

import { trapTab, useModalFocus } from "@/components/use-modal-focus";
import { ConfirmStep } from "@/settings/confirmation-dialog";
import settingsStyles from "@/settings/global-settings.module.css";
import { useConfiguratorStore } from "@/store/configurator-store";

import { recordEditedEditorLeft } from "./back-guard";
import { RoomCard } from "./room-card";
import styles from "./room-card.module.css";
import { useStartOver, useStartOverCopy } from "./start-over";

type SheetStep = "room" | "startOver";

/** Navigation is not a write: a browser that may not edit the design may still leave it. */
const NOT_LOCKED = { isReadOnly: false, disabledReason: "" } as const;

export function RoomSheet({
  room,
  roomHref,
  onStay,
}: {
  readonly room: DesignRoom;
  readonly roomHref: string;
  readonly onStay: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<SheetStep>("room");
  const labelId = useId();
  const titleId = useId();
  const bodyId = useId();

  useModalFocus({ hostRef, initialFocusRef: surfaceRef, dismiss: onStay });

  return (
    <div className={settingsStyles.dialogHost} ref={hostRef}>
      <div
        className={settingsStyles.scrim}
        aria-hidden="true"
        data-testid="room-sheet-scrim"
        onClick={onStay}
      />
      <div
        ref={surfaceRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={step === "room" ? labelId : titleId}
        {...(step === "startOver" ? { "aria-describedby": bodyId } : {})}
        tabIndex={-1}
        className={settingsStyles.surface}
        data-testid="room-sheet"
        data-step={step}
        onKeyDown={trapTab}
      >
        <span className={settingsStyles.grabber} aria-hidden="true" />
        {step === "room" ? (
          <RoomStep
            room={room}
            roomHref={roomHref}
            labelId={labelId}
            onStartOver={() => {
              setStep("startOver");
              surfaceRef.current?.focus();
            }}
            onStay={onStay}
          />
        ) : (
          <StartOverStep
            titleId={titleId}
            bodyId={bodyId}
            onStepBack={() => {
              setStep("room");
              surfaceRef.current?.focus();
            }}
          />
        )}
      </div>
    </div>
  );
}

function RoomStep({
  room,
  roomHref,
  labelId,
  onStartOver,
  onStay,
}: {
  readonly room: DesignRoom;
  readonly roomHref: string;
  readonly labelId: string;
  readonly onStartOver: () => void;
  readonly onStay: () => void;
}) {
  const translate = useTranslations();

  return (
    <div className={settingsStyles.body}>
      <RoomCard
        room={room}
        testId="room-sheet-card"
        labelId={labelId}
        actions={{
          changeHref: roomHref,
          onChange: () => {
            recordEditedEditorLeft(useConfiguratorStore.getState());
          },
          onStartOver,
        }}
      />
      <button
        type="button"
        className={styles.stay}
        data-testid="room-sheet-stay"
        onClick={onStay}
      >
        {translate("configure.roomCard.stay")}
      </button>
    </div>
  );
}

function StartOverStep({
  titleId,
  bodyId,
  onStepBack,
}: {
  readonly titleId: string;
  readonly bodyId: string;
  readonly onStepBack: () => void;
}) {
  const view = useStartOverCopy();
  const startOver = useStartOver();

  return (
    <>
      <div className={settingsStyles.head}>
        <h2 id={titleId} className={settingsStyles.title}>
          {view.title}
        </h2>
      </div>
      <ConfirmStep
        step={{ view, onConfirm: startOver, onStepBack }}
        editability={NOT_LOCKED}
        bodyId={bodyId}
        testIdPrefix="start-over"
        actionsAlignment="center"
      />
    </>
  );
}
