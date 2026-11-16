"use client";

import type { KitchenViewed3dVersion } from "@lemnaria/configurator-domain";
import { useRef } from "react";

import { useReloadOnPageRestore } from "@/account/use-claim";
import { SharedDesignView } from "@/app/s/[token]/shared-design-view";
import type { AppLocale } from "@/i18n/routing";
import { useStaffKitchenCopy } from "@/i18n/use-content";

import { StaffPresetFromKitchen } from "./staff-preset-from-kitchen-dialog";
import { FailedKitchens } from "./staff-kitchens-states";
import {
  CannotShowNotice,
  KitchenHeader,
  KitchenNotAvailable,
  LoadingKitchen,
} from "./staff-kitchen-states";
import {
  StaffForbiddenScreen,
  StaffShell,
  type StaffShellContext,
} from "./staff-shell";
import styles from "./staff-kitchen.module.css";
import type { ShownDesign } from "./shown-design";
import {
  useStaffKitchen3d,
  type StaffKitchen3dState,
} from "./use-staff-kitchen-3d";

// The scene fills the viewport; every other state is drawn in the staff frame, whose language links keep the 3D view.

export function StaffKitchen3dScreen({
  locale,
  context,
  designId,
  version,
}: {
  readonly locale: AppLocale;
  readonly context: StaffShellContext;
  readonly designId: string;
  readonly version: KitchenViewed3dVersion | undefined;
}) {
  useReloadOnPageRestore();
  const { state, retry } = useStaffKitchen3d({ designId, version });
  if (state.phase === "ready") {
    return (
      <ReadyScene
        locale={locale}
        context={context}
        designId={designId}
        version={version}
        shown={state.shown}
      />
    );
  }
  if (state.phase === "forbidden") {
    return (
      <StaffForbiddenScreen
        locale={locale}
        page="kitchens"
        kitchenId={designId}
        kitchen3d={{ version }}
        context={context}
      />
    );
  }
  return (
    <StaffShell
      locale={locale}
      page="kitchens"
      kitchenId={designId}
      kitchen3d={{ version }}
      context={context}
    >
      <section className={styles.page} data-testid="staff-kitchen-3d-page">
        <NoSceneStates locale={locale} state={state} onRetry={retry} />
      </section>
    </StaffShell>
  );
}

/**
 * The read-only scene, and over it, for an administrator alone, the button that makes a preset from the copy on screen
 * (ADR 0186 decision 13). Anyone else gets the scene as before, with nothing else mounted: the server refuses them too.
 */
function ReadyScene({
  locale,
  context,
  designId,
  version,
  shown,
}: {
  readonly locale: AppLocale;
  readonly context: StaffShellContext;
  readonly designId: string;
  readonly version: KitchenViewed3dVersion | undefined;
  readonly shown: ShownDesign;
}) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const scene = (
    <SharedDesignView
      design={shown.design}
      localeQuery={version === undefined ? undefined : { version }}
    />
  );
  if (context.role !== "administrator") return scene;
  return (
    <div ref={sceneRef}>
      {scene}
      <StaffPresetFromKitchen
        sceneRef={sceneRef}
        locale={locale}
        email={context.email}
        kitchenId={designId}
        version={versionShownBy(shown)}
      />
    </div>
  );
}

/** The copy the page actually shows, which is not the one the address names when that one could not be read: the
 *  preset is made from what is on screen. */
function versionShownBy(shown: ShownDesign): KitchenViewed3dVersion {
  return shown.source === "current" ? "current" : "sent";
}

function NoSceneStates({
  locale,
  state,
  onRetry,
}: {
  readonly locale: AppLocale;
  readonly state: Exclude<
    StaffKitchen3dState,
    { phase: "ready" | "forbidden" }
  >;
  readonly onRetry: () => void;
}) {
  const copy = useStaffKitchenCopy();
  switch (state.phase) {
    case "loading":
      return (
        <>
          <KitchenHeader
            locale={locale}
            title={copy.title}
            sub={copy.loadingSub}
          />
          <LoadingKitchen />
        </>
      );
    case "failed":
      return (
        <>
          <KitchenHeader locale={locale} title={copy.title} />
          <FailedKitchens failure={state.failure} onRetry={onRetry} />
        </>
      );
    case "not-found":
      return <KitchenNotAvailable locale={locale} />;
    case "unreadable":
      return (
        <>
          <KitchenHeader locale={locale} title={copy.title} />
          <CannotShowNotice />
        </>
      );
  }
}
