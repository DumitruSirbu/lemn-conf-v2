"use client";

import { useTranslations } from "next-intl";

import {
  AccountActions,
  AccountHeading,
  AccountPane,
  AccountShell,
  PrimaryAction,
} from "@/account/account-shell";
import { useReloadOnPageRestore } from "@/account/use-claim";
import { resolvePresetName } from "@/i18n/content";
import type { AppLocale } from "@/i18n/routing";
import { useAccountKitCopy, useStaffPresetsCopy } from "@/i18n/use-content";

import type { StaffPresetWire } from "./staff-preset-wire";
import styles from "./staff-presets.module.css";
import pageStyles from "./staff-kitchens.module.css";
import {
  FailedList,
  ListFailureNotice,
  useTextAfterFirstPaint,
} from "./staff-kitchens-states";
import {
  StaffForbiddenScreen,
  StaffShell,
  type StaffShellContext,
} from "./staff-shell";
import { useStaffPresets, type StaffPresetsReading } from "./use-staff-presets";

// "Presete" (frames S5A and S5C): every live preset, in the order Step 1 uses. The cards of S5B are not drawn yet; each
// preset is a line with its `#n` and its name. The states the frames do not draw reuse their drawn twins: a refused
// session is the frame's sheet, a staff account without `preset.manage` is S1D, and a list that could not be had is the
// kitchens list's notice with its one retry. Every name is a React text child: nothing here builds markup from one.

const SKELETON_CARD_COUNT = 4;

export function StaffPresetsScreen({
  locale,
  context,
}: {
  readonly locale: AppLocale;
  readonly context: StaffShellContext;
}) {
  const presets = useStaffPresets();
  useReloadOnPageRestore();
  if (presets.state.phase === "forbidden") {
    return (
      <StaffForbiddenScreen locale={locale} page="presets" context={context} />
    );
  }
  return (
    <StaffShell locale={locale} page="presets" context={context}>
      <StaffPresetsContent presets={presets} />
    </StaffShell>
  );
}

function StaffPresetsContent({
  presets,
}: {
  readonly presets: StaffPresetsReading;
}) {
  const copy = useStaffPresetsCopy();
  const { state } = presets;
  const isListed = state.phase === "ready" && state.presets.length > 0;
  return (
    <section className={pageStyles.page} data-testid="staff-presets-page">
      <h1 className={pageStyles.heading}>{copy.title}</h1>
      {state.phase === "loading" || isListed ? (
        <p className={styles.subtitle} data-testid="staff-presets-subtitle">
          {copy.createHint}
        </p>
      ) : null}
      <div className={pageStyles.results}>
        {state.phase === "loading" ? <LoadingPresets /> : null}
        {state.phase === "failed" ? (
          <FailedList failure={state.failure} onRetry={presets.retry} />
        ) : null}
        {state.phase === "ready" && state.presets.length === 0 ? (
          <EmptyPresets />
        ) : null}
        {isListed ? <PresetLines presets={state.presets} /> : null}
      </div>
    </section>
  );
}

/** The words are a live region for a screen reader; the cards are only for the eye. */
function LoadingPresets() {
  const copy = useStaffPresetsCopy();
  const announcement = useTextAfterFirstPaint(copy.loading);
  return (
    <>
      <p role="status" className={pageStyles.visuallyHidden}>
        {announcement}
      </p>
      <ul
        className={styles.skeletonCards}
        aria-hidden="true"
        data-testid="staff-presets-skeleton"
      >
        {Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => (
          <li key={index} className={styles.skeletonCard}>
            <span className={styles.skeletonThumb} />
            <span className={styles.skeletonLine} data-size="name" />
            <span className={styles.skeletonLine} data-size="meta" />
          </li>
        ))}
      </ul>
    </>
  );
}

/** Frame S5C: a library with nothing in it, with no line under the title: the hint is the hero's own body. */
function EmptyPresets() {
  const copy = useStaffPresetsCopy();
  return (
    <section className={pageStyles.state} data-testid="staff-presets-empty">
      <span className={pageStyles.stateMark} aria-hidden="true" />
      <h2 className={pageStyles.stateTitle}>{copy.emptyTitle}</h2>
      <p className={pageStyles.stateBody}>{copy.createHint}</p>
    </section>
  );
}

function PresetLines({
  presets,
}: {
  readonly presets: readonly StaffPresetWire[];
}) {
  const nameOf = usePresetNameOf();
  return (
    <ol className={styles.presetList} data-testid="staff-presets-list">
      {presets.map((preset) => (
        <li
          key={preset.id}
          className={styles.presetItem}
          data-testid="staff-preset-line"
        >
          <span
            className={styles.presetPosition}
          >{`#${String(preset.position)}`}</span>
          <span className={styles.presetName}>{nameOf(preset)}</span>
        </li>
      ))}
    </ol>
  );
}

/** The name Step 1 shows: the typed one, else the generated one, made of the facts the wire carries. */
function usePresetNameOf(): (preset: StaffPresetWire) => string {
  const translate = useTranslations();
  return (preset) =>
    preset.typedName ?? resolvePresetName(translate, preset.nameFacts);
}

/** The page when the server gate could not read the session store: nothing is known of the person, so no staff frame is
 *  drawn and no request is made, and the way on is the page itself asked for again. */
export function StaffPresetsUnavailableScreen({
  locale,
}: {
  readonly locale: AppLocale;
}) {
  const copy = useStaffPresetsCopy();
  const kit = useAccountKitCopy();
  return (
    <AccountShell locale={locale} isWide>
      <AccountPane>
        <AccountHeading title={copy.title} />
        <ListFailureNotice failure={{ kind: "unavailable" }} />
      </AccountPane>
      <AccountActions>
        <PrimaryAction
          onClick={() => {
            window.location.reload();
          }}
        >
          {kit.retry}
        </PrimaryAction>
      </AccountActions>
    </AccountShell>
  );
}
