import type { LogClassification } from "./log-organization-census-entries";

/**
 * The writer of the organization lines that say settings or a mail identity cannot be used (M23 W2, W2b). The reader and
 * the identity module reach `console` through it and nowhere else, so this is the module the census holds to its
 * organization.
 */
export const ORGANIZATION_SETTINGS_LOG_CLASSIFICATIONS: Readonly<
  Record<string, LogClassification>
> = {
  "lib/server/organization/organization-first-line.ts": {
    kind: "carries",
    test: "lib/server/organization/organization-first-line.test.ts",
    title: "names the organization it was written for",
    lineTypeIn: "lib/server/organization/log-organization.ts",
  },
};
