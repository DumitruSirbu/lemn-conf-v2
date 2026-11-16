import type { UsageCountCharge } from "@/lib/server/price-dashboard/usage-count-charge";

/** A count of saved designs that is never refused: for a test about what the count reads, not what it costs. */
export const NO_USAGE_CHARGE: UsageCountCharge = () =>
  Promise.resolve(undefined);
