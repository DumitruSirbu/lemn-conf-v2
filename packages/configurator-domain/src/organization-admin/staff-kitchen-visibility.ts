import type { AdminOrganizationKind } from "./staff-pages.js";

/**
 * Which kitchens an organization's staff may see. It is a required argument of every staff kitchen read and write, with
 * no default, so a caller that forgets to pass it does not compile:
 * - `sent-or-owned`: a kitchen that was sent, or that an account owns (the manufacturer's rule).
 * - `sent-only`: a kitchen that was sent. An unsent one answers as an unknown id does (M20 Q5).
 */
export type StaffKitchenVisibility = "sent-or-owned" | "sent-only";

/** The visibility of the staff of an organization of this kind: only a manufacturer sees an unsent one, so an unknown kind fails closed. */
export function staffKitchenVisibilityOf(
  kind: AdminOrganizationKind,
): StaffKitchenVisibility {
  return kind === "manufacturer" ? "sent-or-owned" : "sent-only";
}

/** Whether staff of this visibility may see a kitchen that was never sent. */
export function includesUnsentKitchens(
  visibility: StaffKitchenVisibility,
): boolean {
  return visibility === "sent-or-owned";
}
