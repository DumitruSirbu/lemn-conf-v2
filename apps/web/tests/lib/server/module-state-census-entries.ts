import type {
  CensusEntry,
  Classification,
  TestReference,
} from "../../support/module-state-census";
import type { ModuleStateForm } from "../../support/module-state-scanner";
import { ORGANIZATION_SETTINGS_STATE_ENTRIES } from "./organization-settings-census-entries";
import { PLATFORM_CEILING_STATE_ENTRIES } from "./platform-ceiling-census-entries";

/**
 * M-6's classification of every module-level state under `apps/web/src/lib/server` and in `proxy.ts` (M18 W7 D7). A
 * binding is one of two things: keyed by organization with a two-organization test that is named here and checked by
 * the census, or holding no tenant data, with the reason. No entry is owed to a wave: W6b's bindings are classified at
 * its merge (W7 B3). Adding state to a module adds a finding, which is red until it is classified here.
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
    "entitlement/daily-allowance-store-instance.ts",
    "storesByOrganization",
    "lib/server/entitlement/daily-allowance-store-instance.test.ts",
    STORE_GETTER_TEST,
  ),
  storeMapOf(
    "payments/payment-intent-store-instance.ts",
    "storesByOrganization",
    "lib/server/payments/payment-intent-store-instance.test.ts",
    STORE_GETTER_TEST,
  ),
  storeMapOf(
    "entitlement/premium-pass-store-instance.ts",
    "storesByOrganization",
    "lib/server/entitlement/premium-pass-store-instance.test.ts",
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

  // W6b's bindings (presets and translations), classified against the merged code (W7 B3). Each keyed entry's proof is
  // the line that keys it and the test that makes two organizations meet on one key.

  // `preset/preset-repository-instance.ts:17-19`: `getPresetRepository = perOrganization<PresetRepository>((organization)
  // => new NeonPresetRepository(openScopedExecutor(organization)))`; the one Map, `per-organization.ts:10`, is keyed by
  // `OrganizationId`. It replaced `repository.ts`'s singleton, which no longer mentions a preset repository.
  binding(
    "preset/preset-repository-instance.ts",
    "getPresetRepository",
    "call",
    "perOrganization",
    keyedBy({
      file: "lib/server/preset/preset-repository-instance.test.ts",
      title:
        "makes another repository for another organization, each over its own executor",
    }),
  ),
  // `staff/staff-preset-store-instance.ts:16-18`: the same shape over `NeonStaffPresetStore`.
  binding(
    "staff/staff-preset-store-instance.ts",
    "getStaffPresetStore",
    "call",
    "perOrganization",
    keyedBy({
      file: "lib/server/staff/staff-preset-store-instance.test.ts",
      title: STORE_GETTER_TEST,
    }),
  ),
  // `translations/translation-stores.ts:37-39`: `madeStoreOf = perOrganization<TranslationStore>((organization) => new
  // NeonTranslationStore(openScopedExecutor(organization)))`, read at `:54` as `madeStoreOf(organization)`. It replaced
  // the `madeStore` handle, which was one store for the process.
  binding(
    "translations/translation-stores.ts",
    "madeStoreOf",
    "call",
    "perOrganization",
    keyedBy({
      file: "lib/server/translations/translation-stores.test.ts",
      title: "is a store of its own for each organization",
    }),
  ),
  // R3.3, closed: `rowsByBookVersionId`, keyed by price version id alone and capped at two for the process, is now
  // `translations/translation-created-rows.ts:49-51` `rowsOfOrganization = perOrganization(() => new Map<string,
  // ActiveCreatedRows>())`. Every read (`:65`) and write (`:83`) goes through `rowsOfOrganization(organization)`, and the
  // cap of two (`:33`, evicted at `:85` and `:89-94`) applies to that organization's map alone.
  binding(
    "translations/translation-created-rows.ts",
    "rowsOfOrganization",
    "call",
    "perOrganization",
    keyedBy(
      {
        file: "lib/server/translations/translation-created-rows.test.ts",
        title:
          "answers each organization its own rows, and never B's for A, when both books carry one version id",
      },
      {
        file: "lib/server/translations/translation-created-rows.test.ts",
        title: "evicts none of B's books when A's memo is filled past its cap",
      },
    ),
  ),
  // `translations/effective-messages.ts:497`: `loaderOf = createEffectiveMessagesLoaders(...)`, whose
  // `perOrganization(...)` (`:489-494`) makes one loader, with its own version memo, back-offs and throttle, per
  // organization; the module reads it as `loaderOf(overlayOrganization)` (`:517`). This was `processLoader`, one loader
  // keyed by version id alone. The test goes through this module-level `loaderOf`.
  binding(
    "translations/effective-messages.ts",
    "loaderOf",
    "call",
    "createEffectiveMessagesLoaders",
    keyedBy({
      file: "lib/server/translations/effective-messages-process-wiring.test.ts",
      title:
        "serves each organization the texts of its own store, though both newest versions share one id",
    }),
  ),

  // Holds no tenant data.
  binding(
    "translations/effective-messages.ts",
    "reportDirectoryFailure",
    "call",
    "createDirectoryFailureReporter",
    noTenantData(
      "The throttle of the one line written when the directory could not say which organization a request is of (`effective-messages.ts:565`, `lastLineAtByCause`): its keys are the closed list of causes and its values are times. " +
        "No organization is known on that path, so it has none to key by and its line names `UNRESOLVED_ORGANIZATION` (`:575`). It holds no row, id or text.",
    ),
  ),
  binding(
    "organization/request-organization.ts",
    "resolveRequestOrganization",
    "call",
    "cache",
    noTenantData(
      "The binding holds React's `cache` wrapper and no answer: an answer is kept in the store React makes for one server render and drops with it, " +
        "and outside a render nothing is kept, so two requests never share one (request-organization-once.test.ts, 'asks again in another render').",
    ),
  ),
  binding(
    "organization/snapshot-organization-directory.ts",
    "globalThis",
    "globalThis",
    NO_VIA,
    noTenantData(
      'Directory routing data: the one snapshot of every organization and the hosts mapped to it, under `Symbol.for("lemnaria.hostDirectorySnapshot")`, ' +
        "refreshed at most every 30 seconds. It is the answer to 'which organization owns this host' for all hosts at once, so it is keyed by nothing and " +
        "holds no tenant row, only settled plain data. It is shared on purpose by every module copy in the process (snapshot-organization-directory.test.ts, 'asks nothing when another module copy has already loaded the snapshot'); a test world never sees it because the decorator is made only inside the instance module, which the test setup replaces (D1).",
    ),
  ),
  binding(
    "organization/organization-directory-instance.ts",
    "organizationDirectory",
    "let",
    NO_VIA,
    noTenantData(
      "The connection to the directory of organizations, which lists the tenants and is not one of their tables, wrapped in the snapshot decorator. One per process by design; the decorator's only shared state is the `globalThis` slot classified under snapshot-organization-directory.ts.",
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

  // Converted by B5a: a refusal or a kitchen-link failure is written once for an organization, so one organization's
  // line never hides another's.
  binding(
    "contact/contact-log.ts",
    "refusalsWritten",
    "new",
    "Set",
    keyedBy(
      {
        file: "lib/server/contact/contact-log.test.ts",
        title:
          "keeps A's first limit refusal from hiding B's, and still suppresses A's second",
      },
      {
        file: "lib/server/contact/contact-log.test.ts",
        title:
          "keeps A's first refusal of a code from hiding B's, and still suppresses A's second",
      },
    ),
  ),
  binding(
    "contact/sent-kitchen-link.ts",
    "causesWritten",
    "new",
    "Set",
    keyedBy({
      file: "lib/server/contact/sent-kitchen-link.test.ts",
      title:
        "keeps A's first line from hiding B's, and still suppresses A's second",
    }),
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
    "announcedShareReadFailures",
    "new",
    "Set",
    keyedBy({
      file: "lib/server/design-failure-log-organization.test.ts",
      title:
        "keeps A's first share read failure from hiding B's, and still suppresses A's second",
    }),
  ),
  binding(
    "design-failure-log.ts",
    "announcedPresetReadFailures",
    "new",
    "Set",
    keyedBy(
      {
        file: "lib/server/design-failure-log-organization.test.ts",
        title:
          "keeps A's first preset read failure from hiding B's, and still suppresses A's second",
      },
      {
        file: "lib/server/design-failure-log-organization.test.ts",
        title:
          "keeps A's first staff preset list overflow from hiding B's, and still suppresses A's second",
      },
    ),
  ),
  binding(
    "design-failure-log.ts",
    "announcedUnlistedPresetCounts",
    "new",
    "Set",
    keyedBy({
      file: "lib/server/design-failure-log-organization.test.ts",
      title:
        "keeps A's first unlisted preset count from hiding B's, and still suppresses A's second",
    }),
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

  binding(
    "payments/payment-gateway-instance.ts",
    "globalThis",
    "globalThis",
    NO_VIA,
    noTenantData(
      "The one payment stand-in of the process, which plays an external provider that the whole platform shares, and the flag of its one configuration line. Its records are that provider's play payments, refused in production; nothing under src reads them back, and a completion is signed only from what its caller hands over.",
    ),
  ),

  binding(
    "payments/payment-log.ts",
    "writtenFirstLines",
    "new",
    "Set",
    noTenantData(
      "Which payment lines this process has already written: an organization's id or the word for none, then a fixed word or an error's clamped name. No order, account, payment or money.",
    ),
  ),

  // Constants built by a call or a constructor.
  binding(
    "payments/read-signed-body.ts",
    "EXACT_UTF8",
    "new",
    "TextDecoder",
    noTenantData(
      "A UTF-8 decoder that is never given part of a character to keep, since every call decodes a whole body. It holds no request's bytes between calls.",
    ),
  ),
  everyBuiltBy(
    "payments/payment-configuration.ts",
    "call",
    "placeholderPack",
    noTenantData("The placeholder credit packs. " + FROZEN_CONSTANT),
  ),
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
    binding: "signUpPageCountModule",
    form: "let",
    via: NO_VIA,
    classification: noTenantData(
      "The promise of the sign-up page count's module import, made once per process and forgotten on failure; it holds code, not an answer.",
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
  // Account mail's own line for an organization with no origin: once per organization and reason.
  binding(
    "account/queue-account-mail.ts",
    "announcedMissingOrigins",
    "new",
    "Set",
    keyedBy({
      file: "lib/server/account/prepare-account-mail.test.ts",
      title:
        "writes its missing-origin line once for an organization and a reason, however many mails ask, and again for another organization or reason",
    }),
  ),
  ...ORGANIZATION_SETTINGS_STATE_ENTRIES,
  ...PLATFORM_CEILING_STATE_ENTRIES,
  binding(
    "signup/signup-services.ts",
    "signUps",
    "let",
    NO_VIA,
    noTenantData(
      "The public side's store over the platform's own sign-up table, made on first use. The store object keeps a connection and no row. A construction that throws is not kept.",
    ),
  ),
  binding(
    "signup/signup-services.ts",
    "liveNames",
    "let",
    NO_VIA,
    noTenantData(
      "The live name directory over the application's connection, made on first use and asked one question about two names. It keeps a connection and no row, and no answer. A construction that throws is not kept.",
    ),
  ),
  binding(
    "signup/signup-services.ts",
    "provisioning",
    "let",
    NO_VIA,
    noTenantData(
      "The provisioning store, made on first use and only while the sign-up surface is on. It keeps a connection and the two hosts the surface serves, and no row. A construction that throws is not kept.",
    ),
  ),
  binding(
    "signup/signup-log.ts",
    "announcedCeilingFailures",
    "new",
    "Set",
    noTenantData(
      "The sign-up ceilings and causes whose failure to be judged has been written down in this process, so each is written once. It holds a ceiling's name and a closed cause, and no organization.",
    ),
  ),
  binding(
    "signup/signup-log.ts",
    "announcedAvailabilityFailures",
    "new",
    "Set",
    noTenantData(
      "The availability questions and error types whose failure has been written down in this process, so each is written once. It holds a question's name and a clamped type name, never a message, a slug or an address, and no organization.",
    ),
  ),
  binding(
    "signup/signup-log.ts",
    "announcedSubmissionFailures",
    "new",
    "Set",
    noTenantData(
      "The stages, type names and SQLSTATEs of the submit route's failures that have been written down in this process, so each is written once. It holds a closed stage word, a clamped type name and a code accepted by its shape, never a message, a constraint name, an address or a slug, and no organization.",
    ),
  ),
  binding(
    "signup/signup-log.ts",
    "announcedUnsettledFailures",
    "new",
    "Set",
    noTenantData(
      "The steps and type names of the confirmation routes' failures that have been written down in this process, so each is written once. It holds a closed step word and a clamped type name, never a message, a token, an address or a slug, and no organization.",
    ),
  ),
  binding(
    "signup/signup-services.ts",
    "announcedVariables",
    "new",
    "Set",
    noTenantData(
      "The names of the sign-up settings whose malformed value has been written down in this process, so each is written once. It holds a variable's name, never a value, and no organization.",
    ),
  ),
];
