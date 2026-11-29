"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Keeps focus inside a preset dialog while its controls are disabled. While a request is out and once it is saved,
 * *Salvează* (and the name field, where the dialog has one) is disabled, which would drop focus to the page, outside
 * the Tab ring; it goes to *Închide* instead, and returns to *Salvează* if the request ends without closing the dialog.
 */
export function useFocusInsideWhileLocked({
  isLocked,
  closeAction,
  confirmAction,
  nameField,
}: {
  readonly isLocked: boolean;
  readonly closeAction: RefObject<HTMLElement | null>;
  readonly confirmAction: RefObject<HTMLElement | null>;
  /** The dialog's name field, when it has one: it is disabled in the same time, so focus on it is stranded too. */
  readonly nameField?: RefObject<HTMLElement | null>;
}): void {
  const wasMovedToClose = useRef(false);
  useEffect(() => {
    if (
      isLocked &&
      isFocusStranded(nameField?.current, confirmAction.current)
    ) {
      closeAction.current?.focus();
      wasMovedToClose.current = true;
    } else if (!isLocked && wasMovedToClose.current) {
      wasMovedToClose.current = false;
      if (document.activeElement === closeAction.current) {
        confirmAction.current?.focus();
      }
    }
  }, [isLocked, nameField, closeAction, confirmAction]);
}

/** True when focus is on the page or on a control that is about to be disabled. */
function isFocusStranded(
  ...disabling: readonly (HTMLElement | null | undefined)[]
): boolean {
  const active = document.activeElement;
  return active === document.body || disabling.includes(active as HTMLElement);
}
