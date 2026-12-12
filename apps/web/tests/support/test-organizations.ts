import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";
import { ACME, BETA } from "../lib/server/organization/directory-for-tests";

/** Organization 2, the fallback: every limiter suite that is not about two organizations counts under it. */
export const LEMNARIA_ORGANIZATION = LEMNARIA_ORGANIZATION_ID;

/** Two further test organizations, for a suite that holds one's buckets against another's. */
export const ACME_ORGANIZATION = ACME.id;
export const BETA_ORGANIZATION = BETA.id;
