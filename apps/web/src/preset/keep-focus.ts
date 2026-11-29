import type { MouseEvent as ReactMouseEvent } from "react";

/** A press on a dialog's scrim must not take focus from the dialog: the scrim is not focusable, so the page would get
 *  it. */
export function keepFocus(event: ReactMouseEvent<HTMLElement>): void {
  event.preventDefault();
}
