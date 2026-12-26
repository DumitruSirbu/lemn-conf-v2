import type { EveryManufacturerDigestRequest } from "@/lib/server/staff/run-staff-change-digest-for-manufacturers";

/** A night with all the time there is and no one listening for its outcomes, for a test of one organization. */
export const UNBOUNDED_NIGHT: Pick<
  EveryManufacturerDigestRequest,
  "msLeft" | "onOutcome"
> = {
  msLeft: () => Number.POSITIVE_INFINITY,
  onOutcome: () => undefined,
};
