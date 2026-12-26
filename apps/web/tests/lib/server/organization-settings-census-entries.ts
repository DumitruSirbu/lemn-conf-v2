import type { CensusEntry } from "../../support/module-state-census";

/** W2's module-level state, classified for `module-state-census-entries.ts` (M23 P0 seam, owned by W2's wave). */

const READER = "lib/server/organization/organization-settings-reader.ts";
const READER_TEST =
  "lib/server/organization/organization-settings-reader.test.ts";

export const ORGANIZATION_SETTINGS_STATE_ENTRIES: readonly CensusEntry[] = [
  {
    path: READER,
    binding: "globalThis",
    form: "globalThis",
    via: "",
    classification: {
      kind: "keyed",
      tests: [
        {
          file: READER_TEST,
          title:
            "answers each organization its own settings, and never A's for B, though A's is the one held",
        },
      ],
    },
  },
  {
    path: READER,
    binding: "readsInFlight",
    form: "new",
    via: "Map",
    classification: {
      kind: "keyed",
      tests: [
        {
          file: READER_TEST,
          title:
            "does not share a read under way between organizations: each is asked, and each answered its own",
        },
      ],
    },
  },
  {
    path: READER,
    binding: "announcedCauses",
    form: "new",
    via: "Set",
    classification: {
      kind: "keyed",
      tests: [
        {
          file: READER_TEST,
          title:
            "writes one line for an organization and cause however many reads fail, one for another organization, and one for another cause",
        },
      ],
    },
  },
  {
    path: "lib/server/organization/organization-mail-identity.ts",
    binding: "announcedReasons",
    form: "new",
    via: "Set",
    classification: {
      kind: "keyed",
      tests: [
        {
          file: "lib/server/organization/organization-mail-identity.test.ts",
          title:
            "writes its line once for an organization and a reason, however many mails ask, and again for another organization or reason",
        },
      ],
    },
  },
  {
    path: "lib/server/organization/organization-settings-instance.ts",
    binding: "getOrganizationSettingsStore",
    form: "call",
    via: "perOrganization",
    classification: {
      kind: "keyed",
      tests: [
        {
          file: "lib/server/organization/organization-settings-instance.test.ts",
          title:
            "makes another store for another organization, each over its own executor",
        },
      ],
    },
  },
  {
    path: "proxy.ts",
    binding: "settingsReaderModule",
    form: "let",
    via: "",
    classification: {
      kind: "no-tenant-data",
      reason:
        "The promise of the settings reader's one module import, made once per process and forgotten on failure; it holds code, not an answer.",
    },
  },
  {
    path: "lib/server/organization/organization-locale-rule.ts",
    binding: "platformLocaleMiddleware",
    form: "call",
    via: "createMiddleware",
    classification: {
      kind: "no-tenant-data",
      reason:
        "The locale middleware next-intl builds from the routing table: stateless, and it reads no organization.",
    },
  },
  {
    path: "lib/server/organization/organization-locale-rule.ts",
    binding: "localeMiddlewareByOffer",
    form: "new",
    via: "Map",
    classification: {
      kind: "no-tenant-data",
      reason:
        "The locale middleware next-intl builds for a language list, keyed by that list and its default: a subset of the platform's locales, so no organization, no row and no id is in it, and one entry serves every organization that offers the same list.",
    },
  },
];
