import { ORGANIZATION_SETTINGS_LOG_CLASSIFICATIONS } from "./organization-settings-log-entries";
import { PLATFORM_CEILING_LOG_CLASSIFICATIONS } from "./platform-ceiling-log-entries";

/**
 * What every server module that writes to `console` says about the organization on its lines. A module is one of two
 * things, and a module that is neither fails the census.
 */
export type LogClassification =
  /** Every line it writes names its organization, shown by `test` (a file under `tests/`) holding a test titled `title`. */
  | {
      readonly kind: "carries";
      readonly test: string;
      readonly title: string;
      /** The module that defines the line's type, when that is not this one. */
      readonly lineTypeIn?: string;
      /** A line of the whole run, not of an organization, and why it names none. */
      readonly runLevelLines?: string;
    }
  /** About the process or a service shared by every organization, so it names none. */
  | { readonly kind: "allowlisted"; readonly reason: string };

const CRON_RUN_LEVEL_LINES =
  "the line that says the night could not list its organizations carries UNRESOLVED_ORGANIZATION";

const BACKUP_RUN_LEVEL_LINES =
  "the lines written before an organization is known (the listing's, and the designs legacy step's) carry UNRESOLVED_ORGANIZATION";

export const LOG_CLASSIFICATIONS: Readonly<Record<string, LogClassification>> =
  {
    "lib/server/price-book-log.ts": {
      kind: "carries",
      test: "lib/server/price-book-log.test.ts",
      title: "names the organization it was written for",
    },
    "lib/server/price-notice.ts": {
      kind: "carries",
      test: "lib/server/price-notice-organization.test.ts",
      title: "names the organization the notice was asked in",
    },
    "lib/server/price-dashboard/new-kitchen-defaults.ts": {
      kind: "carries",
      test: "lib/server/price-dashboard/new-kitchen-defaults.test.ts",
      title: "keeps one organization's lines from spending another's budget",
    },
    "app/api/cron/prune-rate-limits/route.ts": {
      kind: "carries",
      test: "lib/server/rate-limit/prune-every-organization.test.ts",
      title: "tags each of an organization's lines with its id",
      lineTypeIn: "lib/server/rate-limit/prune-rate-limits.ts",
      runLevelLines: CRON_RUN_LEVEL_LINES,
    },
    "app/api/cron/prune-daily-allowance/route.ts": {
      kind: "carries",
      test: "lib/server/entitlement/prune-daily-allowance.test.ts",
      title: "tags each of an organization's lines with its id",
      lineTypeIn: "lib/server/entitlement/prune-daily-allowance.ts",
      runLevelLines: CRON_RUN_LEVEL_LINES,
    },
    "lib/server/csp/csp-report-log.ts": {
      kind: "carries",
      test: "lib/server/csp/csp-report-log-organization.test.ts",
      title: "names the organization it was written for",
    },
    "lib/server/contact/sent-reference-log.ts": {
      kind: "carries",
      test: "lib/server/contact/sent-reference-log.test.ts",
      title: "names the organization it was written for",
    },
    "proxy.ts": {
      kind: "carries",
      test: "proxy-log-organization.test.ts",
      title: "names the organization it was written for",
      runLevelLines:
        "the host resolver's line and the sign-up page count's line are written where no organization is held, so they name none",
    },
    "app/api/cron/staff-change-digest/route.ts": {
      kind: "carries",
      test: "app/api/cron/staff-change-digest/route-every-manufacturer.test.ts",
      title: "logs only the failure by id",
      lineTypeIn:
        "lib/server/staff/run-staff-change-digest-for-manufacturers.ts",
      runLevelLines: CRON_RUN_LEVEL_LINES,
    },

    "lib/server/backup-designs.ts": {
      kind: "carries",
      test: "lib/server/qa-m18-w7-backup-lines-organization.test.ts",
      title:
        "names the organization on every line the designs backup writes for a listed organization",
      runLevelLines: BACKUP_RUN_LEVEL_LINES,
    },
    "lib/server/backup-price-dashboard.ts": {
      kind: "carries",
      test: "lib/server/qa-m18-w7-backup-lines-organization.test.ts",
      title:
        "names the organization on every line the price dashboard backup writes for a listed organization",
      runLevelLines: BACKUP_RUN_LEVEL_LINES,
    },
    "lib/server/design-failure-log.ts": {
      kind: "carries",
      test: "lib/server/design-failure-log-organization.test.ts",
      title:
        "names the organization it was written for on its failure, refusal, preset, unreadable and rejected-body lines",
      runLevelLines:
        "the e2e rate-limit policy notice is about the process's configuration, not an organization (it stays allowlisted by the module-state census as a process flag)",
    },
    "lib/server/backup-presets.ts": {
      kind: "carries",
      test: "lib/server/qa-m18-w7-presets-job-wire.test.ts",
      title:
        "names the organization on every failure line the presets backup writes",
      runLevelLines: BACKUP_RUN_LEVEL_LINES,
    },
    "lib/server/payments/payment-log.ts": {
      kind: "carries",
      test: "lib/server/payments/payment-log.test.ts",
      title: "names the organization it was written for",
    },
    "lib/server/account/account-log.ts": {
      kind: "carries",
      test: "lib/server/account/account-log.test.ts",
      title: "names the organization it was written for",
    },
    "lib/server/contact/contact-log.ts": {
      kind: "carries",
      test: "lib/server/contact/contact-log.test.ts",
      title: "names the organization it was written for",
    },
    "lib/server/contact/sent-kitchen-link.ts": {
      kind: "carries",
      test: "lib/server/contact/sent-kitchen-link.test.ts",
      title: "names the organization it was written for",
    },
    "lib/server/translations/effective-messages.ts": {
      kind: "carries",
      test: "lib/server/translations/effective-messages-log-organization.test.ts",
      title: "names the organization it was written for",
    },

    "lib/server/staff/getting-started.ts": {
      kind: "allowlisted",
      reason:
        "One constant event when a read of the panel's facts throws: it holds no tenant data, and the M20 W3 plan logs it by the event alone.",
    },
    "lib/server/account/password-hash.ts": {
      kind: "allowlisted",
      reason:
        "One constant line when the hashing module is missing: the process, with no tenant data.",
    },
    "lib/server/account/turnstile-verification.ts": {
      kind: "carries",
      test: "lib/server/account/turnstile-verification-organization.test.ts",
      title: "names the organization it was written for",
      runLevelLines:
        "the test-secret warning is the process's configuration, written once per process and never per organization",
    },
    "lib/server/mail/create-mail-sender.ts": {
      kind: "allowlisted",
      reason:
        "One constant warning that the fake sender is in use: the process.",
    },
    "lib/server/mail/create-customer-mail-sender.ts": {
      kind: "allowlisted",
      reason:
        "One constant warning that the fake sender is in use: the process.",
    },
    "lib/server/payments/payment-gateway-instance.ts": {
      kind: "allowlisted",
      reason:
        "One constant line when the payment selector holds an unrecognised value: the process's configuration, with no organization and no value.",
    },
    "lib/server/signup/signup-log.ts": {
      kind: "allowlisted",
      reason:
        "The platform's sign-up lines under `[signup]`: a closed set of an event with a count, a closed word (a stage, an operation, a setting's name, why a mail did not go out) or an error's type name and SQLSTATE, written for a night, a deployment's configuration or a visitor of the platform's own sign-up host, where no organization exists yet or is the visitor's. A line holds no address, name, slug, token, host or error text, and the writer copies the typed fields alone.",
    },
    ...ORGANIZATION_SETTINGS_LOG_CLASSIFICATIONS,
    ...PLATFORM_CEILING_LOG_CLASSIFICATIONS,
  };
