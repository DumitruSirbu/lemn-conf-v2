import {
  STAFF_KITCHEN_SEGMENTS,
  type StaffKitchenSegment,
} from "../staff/staff-kitchen-query.js";
import type { AdminOrganizationKind } from "./staff-pages.js";

/**
 * Which kitchens an organization's staff may reach: `sent-or-owned` (the manufacturer's) or `sent-only`, where an unsent
 * kitchen answers as an unknown id does. Every staff kitchen read and write takes it with no default, so a caller that
 * forgets it does not compile.
 */
export type StaffKitchenVisibility = "sent-or-owned" | "sent-only";

/** Only a manufacturer's staff reach an unsent kitchen, so a kind this function does not know fails closed. */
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

const SENT_ONLY_SEGMENTS: readonly StaffKitchenSegment[] = ["sent"];

/**
 * The list's segments a screen offers. Under `sent-only` "drafts" would always be empty and "all" would hold the rows of
 * "sent" again, so one segment is left.
 */
export function staffKitchenSegmentsOf(
  visibility: StaffKitchenVisibility,
): readonly StaffKitchenSegment[] {
  return includesUnsentKitchens(visibility)
    ? STAFF_KITCHEN_SEGMENTS
    : SENT_ONLY_SEGMENTS;
}
