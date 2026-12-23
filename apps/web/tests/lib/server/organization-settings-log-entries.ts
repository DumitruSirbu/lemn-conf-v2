import type { LogClassification } from "./log-organization-census-entries";

/** W2's log writers, classified for `log-organization-census-entries.ts` (M23 P0 seam, owned by W2's wave). */
export const ORGANIZATION_SETTINGS_LOG_CLASSIFICATIONS: Readonly<
  Record<string, LogClassification>
> = {
  "lib/server/organization/organization-settings-reader.ts": {
    kind: "carries",
    test: "lib/server/organization/organization-settings-reader.test.ts",
    title: "names the organization it was written for",
  },
};
