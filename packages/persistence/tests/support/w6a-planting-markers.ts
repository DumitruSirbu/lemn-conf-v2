/**
 * The slug markers of the W6a live files that plant a second organization's price book versions far above Lemnaria's
 * newest (`plantVersions`). A killed run leaves such a plant behind, and the next run's `appendPriceVersionForTests` (or
 * publish) for Lemnaria takes the whole-table `max + 1`, which would number organization 2 from there for good. So every
 * live file that appends, plants or publishes sweeps every marker below before its first write, not only its own
 * (`w6a-version-plants.ts`). Free of any driver import, so a static check may read it without becoming a live suite.
 */
export const PRICE_BOOK_LIVE_MARKER = "w6a-price-book-live-";
export const ROW_SOURCE_LIVE_MARKER = "w6a-row-source-live-";
export const PRICE_DASHBOARD_JOB_COUNTS_MARKER =
  "w6a-price-dashboard-job-counts-live-";

export const W6A_VERSION_PLANTING_MARKERS: readonly string[] = [
  PRICE_BOOK_LIVE_MARKER,
  ROW_SOURCE_LIVE_MARKER,
  PRICE_DASHBOARD_JOB_COUNTS_MARKER,
];
