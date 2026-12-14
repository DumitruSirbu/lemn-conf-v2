/**
 * What every server module that writes to `console` says about the organization on its lines. A module is one of three
 * things, and a module that is none of them fails the census.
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
  | { readonly kind: "allowlisted"; readonly reason: string }
  /**
   * Still writes a line with no organization, and the slice that converts it. A module some of whose lines are
   * converted names them in `convertedLines`: it then uses the line type, which an owed module otherwise may not.
   */
  | {
      readonly kind: "owed";
      readonly slice: OwingSlice;
      readonly convertedLines?: {
        /** A file under `tests/` holding a test titled `title`, which shows the converted lines name their organization. */
        readonly test: string;
        readonly title: string;
        /** Which lines are converted, and so which are still owed. */
        readonly which: string;
      };
    };

/** The slices of `docs/milestones/M18-W7-cross-check-plan.md` §7 that convert a module. */
export type OwingSlice =
  | "A1"
  | "A6"
  | "B1"
  | "B4"
  | "B5a"
  | "B5b"
  /** The plan names no slice for this module's line. */
  | "unassigned Phase A"
  | "unassigned Phase B";

const CRON_RUN_LEVEL_LINES =
  "the line that says the night could not list its organizations is the run's own";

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
        "the host resolver's line is written because no organization is held yet, so it names none",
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
      kind: "owed",
      slice: "B5b",
      convertedLines: {
        test: "lib/server/design-failure-log-organization.test.ts",
        title: "names the organization it was written for",
        which:
          "the mint, share write, save, preset save and read limit lines (A7); owed to B5b: the failure and refusal lines, the preset read and listing lines, and the unreadable and rejected-body lines",
      },
    },
    "lib/server/backup-presets.ts": {
      kind: "carries",
      test: "lib/server/qa-m18-w7-presets-job-wire.test.ts",
      title:
        "names the organization on every failure line the presets backup writes",
      runLevelLines: BACKUP_RUN_LEVEL_LINES,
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

    "lib/server/account/password-hash.ts": {
      kind: "allowlisted",
      reason:
        "One constant line when the hashing module is missing: the process, with no tenant data.",
    },
    "lib/server/account/turnstile-verification.ts": {
      kind: "allowlisted",
      reason:
        "Constant lines naming a missing Turnstile setting, and the test-secret warning: the platform's shared service, not a request's organization.",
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
  };
