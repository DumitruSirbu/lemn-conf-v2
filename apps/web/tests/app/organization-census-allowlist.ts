/**
 * The data of the organization census (M23 W1 plan section 7): which entry files may stay out of the census, and which
 * named functions count as "asks the organization". It holds data and no logic, and imports nothing from `src`, so that the
 * census can judge a planted source against it without loading the application.
 *
 * Paths of entry files are relative to `apps/web/src/app`. Module paths of readers are relative to `apps/web/src`, with
 * no extension.
 */

export interface AllowlistEntry {
  /** An exact entry file, relative to `src/app`. A glob would admit the next file added beside it without a word. */
  readonly path: string;
  readonly reason: string;
}

const CRON_REASON =
  "A cron route: it carries its own secret, iterates the organizations of every status and never resolves one by host (M18 W7).";
const INTERNAL_REASON =
  "An internal capture route behind an environment flag: it holds no customer data and no organization's content.";
const ALWAYS_NOT_FOUND_REASON =
  "Always answers not found and renders nothing of an organization.";

/** What section 7 names, plus the two account entries that are the same case as `[locale]/[...unmatched]`. */
export const ALLOWLIST: readonly AllowlistEntry[] = [
  { path: "api/cron/backup-designs/route.ts", reason: CRON_REASON },
  { path: "api/cron/backup-presets/route.ts", reason: CRON_REASON },
  { path: "api/cron/backup-price-dashboard/route.ts", reason: CRON_REASON },
  { path: "api/cron/prune-daily-allowance/route.ts", reason: CRON_REASON },
  { path: "api/cron/prune-rate-limits/route.ts", reason: CRON_REASON },
  { path: "api/cron/staff-change-digest/route.ts", reason: CRON_REASON },
  { path: "internal/[...unmatched]/route.ts", reason: INTERNAL_REASON },
  { path: "internal/layout.tsx", reason: INTERNAL_REASON },
  { path: "internal/mirror-shot/page.tsx", reason: INTERNAL_REASON },
  { path: "internal/scene-shot/page.tsx", reason: INTERNAL_REASON },
  {
    path: "api/[...unmatched]/route.ts",
    reason: "Every method answers the same empty 404, whatever the host.",
  },
  {
    path: "api/signup/availability/route.ts",
    reason:
      "Sign-up host only; resolves no organization (parent 5.1). Off, or on any other host, every method answers what `api/[...unmatched]` answers; on the sign-up host it asks the platform's own tables and counter.",
  },
  {
    path: "api/signup/submit/route.ts",
    reason:
      "Sign-up host only; resolves no organization (parent 5.1). Off, or on any other host, every method answers what `api/[...unmatched]` answers; on the sign-up host it asks the platform's own tables, counter and mail sender, for a sign-up that has no organization yet.",
  },
  {
    path: "api/signup/verify/read/route.ts",
    reason:
      "Sign-up host only; resolves no organization (parent 5.1). Off, or on any other host, every method answers what `api/[...unmatched]` answers; on the sign-up host it reads one sign-up link's state from the platform's own tables and provisions nothing.",
  },
  {
    path: "api/signup/verify/confirm/route.ts",
    reason:
      "Sign-up host only; resolves no organization (parent 5.1). Off, or on any other host, every method answers what `api/[...unmatched]` answers; on the sign-up host it creates the organization its link asks for, through the provisioning store, and resolves none, since none exists until it has.",
  },
  {
    path: "(platform)/[locale]/signup/layout.tsx",
    reason:
      "Sign-up host only; resolves no organization (parent 5.1). The sign-up group's root layout hands its provider every value itself, so next-intl never calls the request configuration, which would resolve one; it carries the deploy's sign-up words and no shop's.",
  },
  {
    path: "(platform)/[locale]/signup/page.tsx",
    reason:
      "Sign-up host only; resolves no organization (parent 5.1). It asks the surface and the request's own host first, answers the framework's 404 otherwise, and reads no directory, overlay or provider.",
  },
  {
    path: "(platform)/[locale]/signup/verify/page.tsx",
    reason:
      "Sign-up host only; resolves no organization (parent 5.1). It asks the surface and the request's own host first, answers the framework's 404 otherwise, and reads no directory, overlay or provider; its one client screen asks the sign-up routes.",
  },
  {
    path: "(platform)/[locale]/signup/not-found.tsx",
    reason:
      "Sign-up host only; resolves no organization (parent 5.1). Draws the sign-up group's 404 from the words its layout handed the browser, and reads nothing of an organization.",
  },
  {
    path: "[locale]/[...unmatched]/page.tsx",
    reason: ALWAYS_NOT_FOUND_REASON,
  },
  {
    path: "[locale]/account/[[...unmatched]]/page.tsx",
    reason: ALWAYS_NOT_FOUND_REASON,
  },
  {
    path: "[locale]/account/not-found.tsx",
    reason:
      "Draws the account area's 404 screen from the request's messages and reads nothing of an organization.",
  },
];

const FIXED_405_REASON =
  "Answers HEAD with a fixed 405 (`staffHeadRefusedResponse`) and runs nothing, so it has no organization to ask for.";

export interface MethodAllowlistEntry {
  /** `METHOD` and the route file's path relative to `src/app`, exactly as `HEAD api/staff/audit/route.ts`. */
  readonly method: string;
  readonly path: string;
  /** The status the method answers whoever asks: the test holds the entry to it, so a changed answer is a new decision. */
  readonly answers: number;
  readonly reason: string;
}

function headRefusals(paths: readonly string[]): MethodAllowlistEntry[] {
  return paths.map((path) => ({
    method: "HEAD",
    path,
    answers: 405,
    reason: FIXED_405_REASON,
  }));
}

const UNMATCHED_404_REASON =
  "Is `api/[...unmatched]`'s own handler, which answers the same empty 404 whatever the host (M22 plan D20).";

function unmatchedMethods(path: string): MethodAllowlistEntry[] {
  return ["DELETE", "GET", "OPTIONS", "PATCH", "PUT"].map((method) => ({
    method,
    path,
    answers: 404,
    reason: UNMATCHED_404_REASON,
  }));
}

const HEAD_REFUSALS = headRefusals([
  "api/staff/audit/route.ts",
  "api/staff/kitchens/route.ts",
  "api/staff/kitchens/[id]/route.ts",
  "api/staff/kitchens/[id]/3d/route.ts",
  "api/staff/kitchens/[id]/preset/route.ts",
  "api/staff/kitchens/changed-count/route.ts",
  "api/staff/presets/route.ts",
  "api/staff/presets/[id]/delete/route.ts",
  "api/staff/presets/[id]/image/route.ts",
  "api/staff/presets/[id]/position/route.ts",
  "api/staff/presets/[id]/visibility/route.ts",
  "api/staff/presets/[id]/working-copy/route.ts",
  "api/staff/prices/route.ts",
  "api/staff/prices/defaults/route.ts",
  "api/staff/prices/versions/route.ts",
  "api/staff/prices/versions/[id]/route.ts",
  "api/staff/translations/route.ts",
  "api/staff/translations/draft/route.ts",
  "api/staff/translations/preview/route.ts",
  "api/staff/translations/publish/route.ts",
  "api/staff/translations/versions/route.ts",
  "api/staff/translations/versions/[id]/restore/route.ts",
]);

/** Route methods, outside the files of `ALLOWLIST`, that may answer without asking the directory (the runtime census). */
export const METHOD_ALLOWLIST: readonly MethodAllowlistEntry[] = [
  ...HEAD_REFUSALS,
  ...unmatchedMethods("api/payments/callback/[provider]/route.ts"),
  ...unmatchedMethods("api/payments/checkout/route.ts"),
  ...unmatchedMethods("api/payments/mock/completion/route.ts"),
];

/**
 * How the census knows a named reader resolves.
 * - `driven`: `organization-entry-readers.test.ts` calls the real function under a counting directory, and requires the
 *   host to be asked and an unmapped host with no fallback to end in the framework's 404.
 * - `routes`: a service a route calls after it admits a session. It cannot be driven without that route, so the runtime
 *   census (`organization-census-routes.test.ts`) proves it by driving every route that calls it.
 */
export type ReaderProof = "driven" | "routes";

export interface EntryReader {
  readonly name: string;
  /** Relative to `apps/web/src`, no extension. */
  readonly module: string;
  readonly proof: ReaderProof;
}

const REQUEST_ORGANIZATION = "lib/server/organization/request-organization";
const PRICE_DASHBOARD_SERVICE =
  "lib/server/price-dashboard/price-dashboard-service";
const TRANSLATION_HANDLERS = "lib/server/translations/translation-handlers";
const CATALOG_LIB = "app/[locale]/staff/catalog/_lib";

function readersOf(
  module: string,
  proof: ReaderProof,
  names: readonly string[],
): EntryReader[] {
  return names.map((name) => ({ name, module, proof }));
}

/** The resolver itself: a page or route that calls it asks for the organization. */
export const RESOLVER: EntryReader = {
  name: "resolveRequestOrganization",
  module: REQUEST_ORGANIZATION,
  proof: "driven",
};

/** The named entry readers. A name here that no entry file calls fails the census, so the list cannot hold stale names. */
export const ENTRY_READERS: readonly EntryReader[] = [
  RESOLVER,
  ...readersOf(
    "lib/server/organization/read-organization-or-refuse",
    "driven",
    ["readOrganizationOrRefuse"],
  ),
  ...readersOf("lib/server/account/route-organization", "driven", [
    "readRouteOrganization",
  ]),
  ...readersOf("lib/server/design-route-organization", "driven", [
    "readDesignRouteOrganization",
    "readPresetRouteOrganization",
  ]),
  ...readersOf("lib/server/visitor-resume", "driven", ["resumeVisitorRoute"]),
  ...readersOf("lib/server/payments/payment-surface", "driven", [
    "admitPaymentRoute",
    "admitPaymentPage",
  ]),
  ...readersOf("lib/server/account/signed-in-page", "driven", [
    "readSignedInPage",
  ]),
  ...readersOf("lib/server/account/profile-page", "driven", [
    "readProfilePage",
  ]),
  ...readersOf("lib/server/staff/staff-page", "driven", ["readStaffPage"]),
  ...readersOf(`${CATALOG_LIB}/read-catalog-page`, "driven", [
    "readCatalogPage",
  ]),
  ...readersOf(`${CATALOG_LIB}/render-catalog-page`, "driven", [
    "renderCatalogPage",
  ]),
  ...readersOf(
    "lib/server/organization/require-organization-or-outage",
    "driven",
    ["requireOrganizationOrOutage", "resolveRequestOrganizationOrOutage"],
  ),
  ...readersOf("lib/server/with-active-price-book", "driven", [
    "withActivePriceBook",
  ]),
  ...readersOf(PRICE_DASHBOARD_SERVICE, "routes", [
    "answerReadForStaff",
    "bulkChangeDraftAsStaff",
    "changeDraftAsStaff",
    "createAccessoryAsStaff",
    "createHardwareClassAsStaff",
    "listVersionsForStaff",
    "publishAsStaff",
    "readDashboardForStaff",
    "readVersionForStaff",
    "restoreAsStaff",
    "revertDraftAsStaff",
  ]),
  ...readersOf("lib/server/price-dashboard/kitchen-defaults-save", "routes", [
    "saveKitchenDefaultsAsStaff",
  ]),
  ...readersOf("lib/server/price-dashboard/staff-item-usage", "routes", [
    "readItemUsageAsStaff",
  ]),
  ...readersOf("lib/server/catalogue-availability", "routes", [
    "setItemActiveAsStaff",
  ]),
  ...readersOf(TRANSLATION_HANDLERS, "routes", [
    "previewTranslationMailAsStaff",
    "publishTranslationsAsStaff",
    "readTranslationVersionsAsStaff",
    "readTranslationsAsStaff",
    "restoreTranslationVersionAsStaff",
    "saveTranslationDraftAsStaff",
  ]),
];

/**
 * Functions that read the organization only when a failure line is about to be written. A route that calls one and
 * nothing else has not asked for its organization on the happy path, so none of them may stand in `ENTRY_READERS`.
 */
export const FAILURE_LINE_READERS: readonly string[] = [
  "organizationOfFailedRequest",
  "organizationOfAbsorbedFailure",
  "refuseWithLineOfRequest",
  "answerUnavailableOnFailureOfRequest",
];

/** A file that calls one of these loads the request's messages, and `i18n/request.ts` resolves the organization (O17). */
export const MESSAGE_LOADERS: readonly { module: string; name: string }[] = [
  { module: "next-intl/server", name: "getTranslations" },
  { module: "next-intl/server", name: "getMessages" },
];

/** The 34 route files under `api/staff`, written by hand (backlog 401, the enumeration half). */
export const STAFF_API_ROUTES: readonly string[] = [
  "api/staff/audit/route.ts",
  "api/staff/kitchens/[id]/3d/route.ts",
  "api/staff/kitchens/[id]/notes/route.ts",
  "api/staff/kitchens/[id]/preset/route.ts",
  "api/staff/kitchens/[id]/route.ts",
  "api/staff/kitchens/[id]/seen/route.ts",
  "api/staff/kitchens/[id]/status/route.ts",
  "api/staff/kitchens/[id]/unhide/route.ts",
  "api/staff/kitchens/changed-count/route.ts",
  "api/staff/kitchens/route.ts",
  "api/staff/presets/[id]/delete/route.ts",
  "api/staff/presets/[id]/image/route.ts",
  "api/staff/presets/[id]/position/route.ts",
  "api/staff/presets/[id]/visibility/route.ts",
  "api/staff/presets/[id]/working-copy/route.ts",
  "api/staff/presets/route.ts",
  "api/staff/prices/availability/route.ts",
  "api/staff/prices/bulk/route.ts",
  "api/staff/prices/defaults/route.ts",
  "api/staff/prices/draft/accessory/route.ts",
  "api/staff/prices/draft/hardware-class/route.ts",
  "api/staff/prices/draft/route.ts",
  "api/staff/prices/publish/route.ts",
  "api/staff/prices/route.ts",
  "api/staff/prices/usage/route.ts",
  "api/staff/prices/versions/[id]/restore/route.ts",
  "api/staff/prices/versions/[id]/route.ts",
  "api/staff/prices/versions/route.ts",
  "api/staff/translations/draft/route.ts",
  "api/staff/translations/preview/route.ts",
  "api/staff/translations/publish/route.ts",
  "api/staff/translations/route.ts",
  "api/staff/translations/versions/[id]/restore/route.ts",
  "api/staff/translations/versions/route.ts",
];
