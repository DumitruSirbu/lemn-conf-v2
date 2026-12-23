import type { LogClassification } from "./log-organization-census-entries";

/** The identity module's line, classified for `log-organization-census-entries.ts`. */
export const ORGANIZATION_MAIL_LOG_CLASSIFICATIONS: Readonly<
  Record<string, LogClassification>
> = {
  "lib/server/organization/organization-mail-identity.ts": {
    kind: "carries",
    test: "lib/server/organization/organization-mail-identity.test.ts",
    title: "names the organization it was written for",
  },
};
