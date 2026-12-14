import type {
  CensusEntry,
  Classification,
  TestReference,
} from "../../support/module-state-census";
import type { ModuleStateForm } from "../../support/module-state-scanner";

/**
 * M-6's classification of every module-level state under `apps/web/src/lib/server` and in `proxy.ts` (M18 W7 D7). A
 * binding is one of three things: keyed by organization with a two-organization test that is named here and checked by
 * the census; holding no tenant data, with the reason; or owed to a wave that has not merged. Adding state to a module
 * adds a finding, which is red until it is classified here.
 */

const SERVER = "lib/server";
const NO_VIA = "";

const STORE_GETTER_TEST =
  "makes another store for another organization, each over its own executor";
const READER_GETTER_TEST =
  "makes another reader for another organization, each over its own executor";

function keyedBy(...tests: TestReference[]): Classification {
  return { kind: "keyed", tests };
}

function noTenantData(reason: string): Classification {
  return { kind: "no-tenant-data", reason };
}

function owedToW6b(reason: string): Classification {
  return { kind: "owed", owner: "W6b", reason };
}

function binding(
  path: string,
  name: string,
  form: ModuleStateForm,
  via: string,
  classification: Classification,
): CensusEntry {
  return {
    path: `${SERVER}/${path}`,
    binding: name,
    form,
    via,
    classification,
  };
}

/** Every finding of `form` built by `via` in the module: a table of constants made by one function. */
function everyBuiltBy(
  path: string,
  form: ModuleStateForm,
  via: string,
  classification: Classification,
): CensusEntry {
  return { path: `${SERVER}/${path}`, form, via, classification };
}

/** A list of `[module path, binding name]` pairs, typed as pairs so each can be taken apart. */
function pairs(
  list: readonly (readonly [string, string])[],
): readonly (readonly [string, string])[] {
  return list;
}

function storeMapOf(
  path: string,
  name: string,
  testFile: string,
  title: string,
): CensusEntry {
  return binding(path, name, "new", "Map", keyedBy({ file: testFile, title }));
}

const LOG_SUPPRESSION =
  "Log-suppression state: it records which lines this process has written, and holds no row, id, address or secret. " +
  "It suppresses a line across organizations, which is C3.3's to fix (W7 log slices A5 to A7 and B5), not a cache that answers a read.";

const PROCESS_FLAG =
  "A process-wide flag for a line about the platform (a missing library, a test secret, an e2e policy), which names " +
  "no organization; the W7 log rule (D3) allowlists these lines.";

const FROZEN_CONSTANT =
  "A constant built once at load from literals and shipped code, the same for every organization; nothing in the tree writes to it.";

export const CENSUS_ENTRIES: readonly CensusEntry[] = [
  // The store getters: one entry per organization, each over its own executor.
  storeMapOf(
    "account/account-store-instance.ts",
    "storesByOrganization",
    "lib/server/account/per-organization-store-getters.test.ts",
    STORE_GETTER_TEST,
  ),
  storeMapOf(
    "account/session-store-instance.ts",
    "storesByOrganization",
    "lib/server/account/per-organization-store-getters.test.ts",
    STORE_GETTER_TEST,
  ),
  storeMapOf(
    "account/account-kitchen-store-instance.ts",
    "storesByOrganization",
    "lib/server/account/per-organization-store-getters.test.ts",
    STORE_GETTER_TEST,
  ),
  storeMapOf(
    "contact/sent-mark-store-instance.ts",
    "storesByOrganization",
    "lib/server/account/per-organization-store-getters.test.ts",
    STORE_GETTER_TEST,
  ),
  storeMapOf(
    "contact/contact-submission-store-instance.ts",
    "storesByOrganization",
    "lib/server/contact/contact-submission-store-instance.test.ts",
    STORE_GETTER_TEST,
  ),
  storeMapOf(
    "csp/csp-report-store-instance.ts",
    "storesByOrganization",
    "lib/server/csp/csp-report-store-instance.test.ts",
    STORE_GETTER_TEST,
  ),
  storeMapOf(
    "rate-limit/rate-limit-store-instance.ts",
    "storesByOrganization",
    "lib/server/rate-limit/rate-limit-store-instance.test.ts",
    STORE_GETTER_TEST,
  ),
  storeMapOf(
    "staff/kitchen-change-store-instance.ts",
    "storesByOrganization",
    "lib/server/staff/kitchen-change-store-instance.test.ts",
    STORE_GETTER_TEST,
  ),
  storeMapOf(
    "staff/staff-audit-store-instance.ts",
    "storesByOrganization",
    "lib/server/staff/staff-audit-store-instance.test.ts",
    STORE_GETTER_TEST,
  ),
  storeMapOf(
    "staff/staff-kitchen-actions-store-instance.ts",
    "storesByOrganization",
    "lib/server/staff/staff-kitchen-actions-store-instance.test.ts",
    STORE_GETTER_TEST,
  ),
  storeMapOf(
    "staff/staff-kitchen-reader-instance.ts",
    "readersByOrganization",
    "lib/server/staff/staff-kitchen-reader-instance.test.ts",
    READER_GETTER_TEST,
  ),
  ...pairs([
    ["account/design-claim-instance.ts", "claimRepositoriesByOrganization"],
    ["repository.ts", "configurationRepositories"],
    ["repository.ts", "shareLinkRepositories"],
    ["repository.ts", "sentKitchenViewRepositories"],
  ]).map(([path, name]) =>
    storeMapOf(
      path,
      name,
      "lib/server/repository-getters.test.ts",
      "%s answers the same instance for the same organization and another for another",
    ),
  ),

  // The memos: each holds an organization's answer under that organization.
  binding(
    "price-dashboard/deletion-facts.ts",
    "rememberedByOrganization",
    "new",
    "Map",
    keyedBy({
      file: "lib/server/price-dashboard/deletion-facts-page-memo.test.ts",
      title:
        "never answer one another: B's remembered count is not A's page read",
    }),
  ),
  binding(
    "price-dashboard/new-kitchen-defaults.ts",
    "rememberedReadingByOrganization",
    "new",
    "Map",
    keyedBy({
      file: "lib/server/price-dashboard/new-kitchen-defaults.bounds.test.ts",
      title: "never answer one another: B's remembered reading is not A's read",
    }),
  ),
  binding(
    "staff/changed-count-cache.ts",
    "sharedCounts",
    "new",
    "Map",
    keyedBy({
      file: "lib/server/staff/changed-count-cache.test.ts",
      title:
        "never answers one organization's poll from the other's held count, though one reader stands for both",
    }),
  ),
  binding(
    "price-stores.ts",
    "globalThis",
    "globalThis",
    NO_VIA,
    keyedBy({
      file: "lib/server/price-stores-per-organization.test.ts",
      title:
        "gives each organization a world of its own: A's publish leaves B's active version where it was",
    }),
  ),

  // Owed to W6b (presets and translations), which converts each of these. B3 reclassifies them after the merge.
  binding(
    "repository.ts",
    "presetRepository",
    "let",
    NO_VIA,
    owedToW6b(
      "The preset repository is still one module-level singleton; at 0ebb0a40 (W6b) it is replaced by a per-organization getter in preset/preset-repository-instance.ts.",
    ),
  ),
  binding(
    "staff/staff-preset-store-instance.ts",
    "staffPresetStore",
    "let",
    NO_VIA,
    owedToW6b(
      "The staff preset store is still one module-level singleton; at 0ebb0a40 (W6b) it is replaced by a per-organization getter.",
    ),
  ),
  binding(
    "translations/translation-stores.ts",
    "madeStore",
    "let",
    NO_VIA,
    owedToW6b(
      "A handle with no state of its own (its comment says so), but not yet bound to an organization: W6b converts the translation store.",
    ),
  ),
  binding(
    "translations/effective-messages.ts",
    "processLoader",
    "call",
    "createEffectiveMessagesLoader",
    owedToW6b(
      "The loader's memo of a version's texts sits inside the factory, keyed by version id alone, and it reads Lemnaria's created rows through a temporary organization-2 bridge; W6b threads the organization (M18 plan, W6b row).",
    ),
  ),
  binding(
    "translations/translation-created-rows.ts",
    "rowsByBookVersionId",
    "new",
    "Map",
    owedToW6b(
      "R3.3: keyed by price version id alone and capped at two process-wide, so one organization's versions can evict another's. W6b's branch at 0ebb0a40 changes no file under translations/ (git diff e46fbc2e 0ebb0a40), so it is not yet re-keyed; the W7 plan records W6b D4 (c) as doing so.",
    ),
  ),

  // Holds no tenant data.
  binding(
    "organization/host-resolution-cache.ts",
    "answersByDirectory",
    "new",
    "WeakMap",
    noTenantData(
      "Directory routing data: the answer to 'which organization owns this host', kept per directory and per host for 30 seconds " +
        "and bounded at 500 hosts. It holds no tenant row. Keyed by host, so B's host never answers A's (organization-of-request.test.ts, 'keeps two hosts apart').",
    ),
  ),
  binding(
    "organization/organization-directory-instance.ts",
    "organizationDirectory",
    "let",
    NO_VIA,
    noTenantData(
      "The connection to the directory of organizations, which lists the tenants and is not one of their tables. One per process by design; it caches nothing itself.",
    ),
  ),
  binding(
    "price-dashboard/shipped-catalogue.ts",
    "shippedCatalog",
    "let",
    NO_VIA,
    noTenantData(
      "The catalogue the shipped domain code builds at the default depth: identical for every organization, derived from no row.",
    ),
  ),
  binding(
    "price-dashboard/staff-item-usage.ts",
    "ACCOUNTS_COUNTING",
    "new",
    "Set",
    noTenantData(
      "The account ids with a usage count in flight, a busy flag that frees within the count's deadline. Account ids are global random ids (ADR 0197 d10; W6a plan 5.6), so they cannot collide across organizations; it holds no row.",
    ),
  ),
  binding(
    "price-dashboard/price-dashboard-service.ts",
    "REPORTED_BY_THE_BUCKET",
    "new",
    "WeakSet",
    noTenantData(
      "A WeakSet of response objects the bucket has already reported, so the same refusal is not written twice. It outlives no response and holds no row.",
    ),
  ),
  binding(
    "price-dashboard/new-kitchen-defaults.ts",
    "windowByOrganizationAndCause",
    "new",
    "Map",
    noTenantData(
      "A log-line budget: how many fallback lines each (organization, cause) has written in the current window. Counts only; no row.",
    ),
  ),
  binding(
    "rate-limit/bucket-subject.ts",
    "MADE_SUBJECTS",
    "new",
    "WeakSet",
    noTenantData(
      "A WeakSet that answers only 'did this module make this subject object'. It returns no data and holds the objects weakly.",
    ),
  ),

  // Log-suppression sets: not caches that answer a read, but they do suppress across organizations (C3.3).
  ...pairs([
    ["contact/contact-log.ts", "refusalsWritten"],
    ["contact/sent-kitchen-link.ts", "causesWritten"],
    ["design-failure-log.ts", "announcedShareReadFailures"],
    ["design-failure-log.ts", "announcedPresetReadFailures"],
  ]).map(([path, name]) =>
    binding(path, name, "new", "Set", noTenantData(LOG_SUPPRESSION)),
  ),
  // Converted by B4: the exemption lookup's failure is written once for an organization and cause.
  binding(
    "rate-limit/limit-exemption.ts",
    "causesReported",
    "new",
    "Set",
    keyedBy({
      file: "lib/server/rate-limit/limit-exemption.test.ts",
      title:
        "keeps A's first line from hiding B's, and still suppresses A's second",
    }),
  ),
  // Converted by A7: a refusal or a served-unjudged read is written once for an organization, so one organization's line
  // never hides another's.
  binding(
    "design-failure-log.ts",
    "policiesWithARefusalWritten",
    "new",
    "Set",
    keyedBy({
      file: "lib/server/design-failure-log-organization.test.ts",
      title:
        "keeps A's first save refusal from hiding B's, and still suppresses A's second",
    }),
  ),
  binding(
    "design-failure-log.ts",
    "presetPoliciesWithARefusalWritten",
    "new",
    "Set",
    keyedBy({
      file: "lib/server/design-failure-log-organization.test.ts",
      title:
        "keeps A's first preset save refusal from hiding B's, and still suppresses A's second",
    }),
  ),
  binding(
    "design-failure-log.ts",
    "announcedReadLines",
    "new",
    "Set",
    keyedBy(
      {
        file: "lib/server/design-failure-log-organization.test.ts",
        title:
          "keeps A's first read refusal from hiding B's, and still suppresses A's second",
      },
      {
        file: "lib/server/design-failure-log-organization.test.ts",
        title:
          "keeps A's first read served unjudged of a cause from hiding B's, and still suppresses A's second",
      },
    ),
  ),
  // Converted by A6: each is written once for an organization, so one organization's line never hides another's.
  binding(
    "csp/csp-report-log.ts",
    "linesWritten",
    "new",
    "Set",
    keyedBy(
      {
        file: "lib/server/csp/csp-report-log-organization.test.ts",
        title:
          "keeps A's first unavailable line from hiding B's, and still suppresses A's second",
      },
      {
        file: "lib/server/csp/csp-report-log-organization.test.ts",
        title:
          "keeps A's first unstored line from hiding B's, and still suppresses A's second",
      },
    ),
  ),
  binding(
    "csp/csp-report-log.ts",
    "hourOfLastLimitedLineByOrganization",
    "new",
    "Map",
    keyedBy({
      file: "lib/server/csp/csp-report-log-organization.test.ts",
      title:
        "keeps A's limited line of a window from hiding B's, and still suppresses A's second in that window",
    }),
  ),
  binding(
    "contact/sent-reference-log.ts",
    "causesWritten",
    "new",
    "Set",
    keyedBy({
      file: "lib/server/contact/sent-reference-log.test.ts",
      title:
        "does not let A's first line of a cause hide B's first line of that cause",
    }),
  ),
  binding(
    "design-failure-log.ts",
    "announcedUnlistedPresetCounts",
    "new",
    "Set",
    noTenantData(
      "Log-suppression state whose keys are a pair of counts of unreadable presets, derived from one organization's rows (two numbers; no row, id or name). " +
        "It suppresses across organizations, which is C3.3's to fix (W7 log slice B5b).",
    ),
  ),

  // Process flags for lines about the platform.
  binding(
    "account/password-hash.ts",
    "hasReportedMissingArgon2",
    "let",
    NO_VIA,
    noTenantData(PROCESS_FLAG),
  ),
  binding(
    "account/turnstile-verification.ts",
    "hasWarnedOfTestSecret",
    "let",
    NO_VIA,
    noTenantData(PROCESS_FLAG),
  ),
  binding(
    "design-failure-log.ts",
    "hasAnnouncedE2ePolicy",
    "let",
    NO_VIA,
    noTenantData(PROCESS_FLAG),
  ),

  // Constants built by a call or a constructor.
  binding(
    "account/password-hash.ts",
    "DUMMY_PHC",
    "call",
    "formatHash",
    noTenantData(
      "A hash string of zero bytes that login verifies against to take the same time for an unknown account. " +
        FROZEN_CONSTANT,
    ),
  ),
  binding(
    "account/turnstile-verification.ts",
    "DOCUMENTED_TEST_SECRETS",
    "new",
    "Set",
    noTenantData(
      "The three secrets Cloudflare publishes for tests, the set the warning compares against. " +
        FROZEN_CONSTANT,
    ),
  ),
  binding(
    "contact/contact-log.ts",
    "POLICY_NAMES",
    "new",
    "Set",
    noTenantData(
      "The names of the limit policies, built from the policy table at load. " +
        FROZEN_CONSTANT,
    ),
  ),
  binding(
    "contact/contact-responses.ts",
    "CONTACT_REFUSAL_CODES",
    "call",
    "Object.keys",
    noTenantData(
      "The refusal codes, frozen keys of a constant record. " + FROZEN_CONSTANT,
    ),
  ),
  binding(
    "csp/csp-report.ts",
    "BLOCKED_KEYWORDS",
    "new",
    "Set",
    noTenantData(
      "The three CSP keywords a report may name. " + FROZEN_CONSTANT,
    ),
  ),
  binding(
    "digest/digest-secret.ts",
    "USABLE_SECRET",
    "new",
    "RegExp",
    noTenantData(
      "A pattern that judges a secret's shape and holds none. " +
        FROZEN_CONSTANT,
    ),
  ),
  binding(
    "mail/lead-notification-html.ts",
    "CALL_HREF",
    "new",
    "RegExp",
    noTenantData("A pattern for a tel: link. " + FROZEN_CONSTANT),
  ),
  binding(
    "mail/lead-notification-html.ts",
    "WHATSAPP_HREF",
    "new",
    "RegExp",
    noTenantData("A pattern for a wa.me link. " + FROZEN_CONSTANT),
  ),
  binding(
    "mail/lead-notification-html.ts",
    "BODY_STYLE",
    "call",
    "styleOf",
    noTenantData("An inline style string. " + FROZEN_CONSTANT),
  ),
  binding(
    "mail/lead-notification-html.ts",
    "PREHEADER_STYLE",
    "call",
    "styleOf",
    noTenantData("An inline style string. " + FROZEN_CONSTANT),
  ),
  binding(
    "mail/lead-notification-html.ts",
    "APPENDIX_TEXT",
    "call",
    "textStyle",
    noTenantData("An inline style string. " + FROZEN_CONSTANT),
  ),
  binding(
    "mail/smtp-answer.ts",
    "REFUSED_ERROR_CODES",
    "new",
    "Set",
    noTenantData("The SMTP error codes read as a refusal. " + FROZEN_CONSTANT),
  ),
  binding(
    "mail/smtp-mail-sender.ts",
    "PLAIN_DNS_NAME",
    "new",
    "RegExp",
    noTenantData("A pattern for a DNS name. " + FROZEN_CONSTANT),
  ),
  binding(
    "mail/staff-change-digest.ts",
    "EMPTY_FENCE",
    "call",
    "isolated",
    noTenantData("The text fence of the empty string. " + FROZEN_CONSTANT),
  ),
  binding(
    "preset/preset-save-body.ts",
    "MAX_PRESET_SAVE_BODY_BYTES",
    "call",
    "Math.ceil",
    noTenantData("A byte limit computed from constants. " + FROZEN_CONSTANT),
  ),
  binding(
    "price-dashboard/created-ids.ts",
    "UNBIASED_BYTE_LIMIT",
    "call",
    "Math.floor",
    noTenantData("A number computed from the id alphabet. " + FROZEN_CONSTANT),
  ),
  binding(
    "price-dashboard/draft-address.ts",
    "DELETABLE_ITEM_KINDS",
    "call",
    "Object.keys",
    noTenantData(
      "The item kinds, keys of a constant record. " + FROZEN_CONSTANT,
    ),
  ),
  binding(
    "price-dashboard/identifier-shape.ts",
    "MINTED_ID_CHARACTERS",
    "new",
    "RegExp",
    noTenantData("A pattern for a minted id. " + FROZEN_CONSTANT),
  ),
  binding(
    "price-dashboard/kitchen-defaults-save.ts",
    "ALL_FIELDS",
    "call",
    "DEFAULTS_ROW_ORDER.map",
    noTenantData(
      "The defaults fields, mapped from a constant order. " + FROZEN_CONSTANT,
    ),
  ),
  binding(
    "price-dashboard/staff-item-usage.ts",
    "BUSY_RETRY_AFTER_SECONDS",
    "call",
    "Math.ceil",
    noTenantData(
      "A number of seconds computed from a deadline constant. " +
        FROZEN_CONSTANT,
    ),
  ),
  binding(
    "public-origin.ts",
    "LOOPBACK_HOSTS",
    "new",
    "Set",
    noTenantData("The loopback host names. " + FROZEN_CONSTANT),
  ),
  binding(
    "rate-limit/client-network.ts",
    "IPV6_BLOCK_TEXT",
    "new",
    "RegExp",
    noTenantData("A pattern for an IPv6 block. " + FROZEN_CONSTANT),
  ),
  binding(
    "rate-limit/limit-policy.ts",
    "TWINS_OF_PURPOSE",
    "call",
    "sameInProduction",
    noTenantData(
      "The table of production and e2e policy twins. " + FROZEN_CONSTANT,
    ),
  ),
  binding(
    "rate-limit/limit-policy.ts",
    "ALL_LIMIT_POLICIES",
    "new",
    "Set",
    noTenantData("Every policy once, frozen at load. " + FROZEN_CONSTANT),
  ),
  binding(
    "rate-limit/limit-policy.ts",
    "E2E_TWINS",
    "new",
    "Set",
    noTenantData(
      "The e2e twins, derived from the table at load. " + FROZEN_CONSTANT,
    ),
  ),
  everyBuiltBy(
    "rate-limit/limit-policy.ts",
    "call",
    "policyOf",
    noTenantData(
      "Each is a limit policy: a name, a default figure and a window, frozen by policyOf at load. It holds no counter; counters are in the store, per organization. " +
        FROZEN_CONSTANT,
    ),
  ),
  everyBuiltBy(
    "project-price-book.ts",
    "call",
    "membersOf",
    noTenantData(
      "Each is the list of a price-book section's member names, which membersOf type-checks against the declared type. " +
        FROZEN_CONSTANT,
    ),
  ),
  binding(
    "translations/translation-deployed.ts",
    "LEAVES_BY_LOCALE",
    "call",
    "flattenMessages",
    noTenantData("The shipped message files, flattened. " + FROZEN_CONSTANT),
  ),
  binding(
    "translations/translation-deployed.ts",
    "DEPLOYED_ONLY_CATALOGUE",
    "call",
    "keyCatalogueOf",
    noTenantData("The catalogue of no created rows. " + FROZEN_CONSTANT),
  ),
  binding(
    "translations/translation-mail-preview.ts",
    "PREVIEW_TOKEN",
    "call",
    '"preview_".repeat',
    noTenantData(
      "A fixed sample token for the mail preview. " + FROZEN_CONSTANT,
    ),
  ),
  binding(
    "translations/translation-panel-read.ts",
    "DEPLOYED_ROW_LAYOUT",
    "call",
    "(function)",
    noTenantData(
      "The shipped keys grouped by row, built once from the key list. " +
        FROZEN_CONSTANT,
    ),
  ),
  {
    path: "proxy.ts",
    binding: "announcedFailures",
    form: "new",
    via: "Set",
    classification: keyedBy(
      {
        file: "proxy-log-organization.test.ts",
        title:
          "keeps A's first limiter line from hiding B's, and still suppresses A's second and B's second",
      },
      {
        file: "proxy-log-organization.test.ts",
        title:
          "keeps A's first exemption line from hiding B's, and still suppresses A's second and B's second",
      },
    ),
  },
  {
    path: "proxy.ts",
    binding: "handleLocaleRouting",
    form: "call",
    via: "createMiddleware",
    classification: noTenantData(
      "The locale middleware next-intl builds from the routing table: stateless, and it reads no organization.",
    ),
  },
  {
    path: "proxy.ts",
    binding: "resolverModules",
    form: "let",
    via: NO_VIA,
    classification: noTenantData(
      "The promise of the resolver's two module imports, made once per process and forgotten on failure; it holds code, not an answer.",
    ),
  },
];
