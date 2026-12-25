import type { CensusEntry } from "../../support/module-state-census";

/** W3's module-level state, classified for `module-state-census-entries.ts` (M23 P0 seam, owned by W3's wave). */

const LIMIT_POLICY = "lib/server/rate-limit/limit-policy.ts";
const CONSTANT = "Frozen at load and never written after.";

function ceilingConstant(binding: string): CensusEntry {
  return {
    path: LIMIT_POLICY,
    binding,
    form: "call",
    via: "ceilingOf",
    classification: {
      kind: "no-tenant-data",
      reason: `A platform ceiling: a name, a figure, a window and what it counts, with no organization and no counter; the counts are in the platform store. ${CONSTANT}`,
    },
  };
}

export const PLATFORM_CEILING_STATE_ENTRIES: readonly CensusEntry[] = [
  ceilingConstant("SIGNUP_SUBMIT_BY_BLOCK_CEILING"),
  ceilingConstant("SIGNUP_SUBMIT_BY_ADDRESS_CEILING"),
  ceilingConstant("SIGNUP_SUBMIT_BY_PLATFORM_CEILING"),
  ceilingConstant("SIGNUP_AVAILABILITY_BY_BLOCK_CEILING"),
  ceilingConstant("SIGNUP_VERIFY_BY_BLOCK_CEILING"),
  ceilingConstant("SIGNUP_PAGE_BY_BLOCK_CEILING"),
  ceilingConstant("DIRECTORY_MISS_BY_BLOCK_CEILING"),
  ceilingConstant("MAIL_SENT_CEILING"),
  ceilingConstant("E2E_MAIL_SENT_CEILING"),
  {
    path: LIMIT_POLICY,
    binding: "CEILING_TWINS_OF_PURPOSE",
    form: "call",
    via: "sameCeilingInProduction",
    classification: {
      kind: "no-tenant-data",
      reason: `The table of production and e2e platform ceilings by purpose. ${CONSTANT}`,
    },
  },
  {
    path: LIMIT_POLICY,
    binding: "PLATFORM_CEILINGS",
    form: "new",
    via: "Set",
    classification: {
      kind: "no-tenant-data",
      reason: `Every platform ceiling once, for the check that a ceiling is one of the closed set. ${CONSTANT}`,
    },
  },
  {
    path: "lib/server/rate-limit/platform-rate-limit-store-instance.ts",
    binding: "platformStore",
    form: "let",
    via: "",
    classification: {
      kind: "no-tenant-data",
      reason:
        "The one counter of what every organization shares, made on first use. It holds no organization and no tenant row: its table has no organization column.",
    },
  },
];
