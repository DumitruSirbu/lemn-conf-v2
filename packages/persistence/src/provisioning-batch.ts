import {
  insertAdministratorStatement,
  insertCanonicalDomainStatement,
  insertOrganizationSettingsStatement,
  insertOrganizationStatement,
  liveSignUpGuardStatement,
} from "./provisioning-sign-up-statements.js";
import {
  seedCatalogueAvailabilityHeadStatement,
  seedCspReportCursorStatement,
  seedKitchenDefaultsStatement,
  seedPriceBookDraftStatement,
  seedPriceBookVersionOneStatement,
  seedTranslationDraftStatement,
  seedTranslationVersionOneStatement,
} from "./provisioning-seed-statements.js";
import type { StatementScope } from "./scoped-executor.js";

/** What the batch is built from: the sign-up it creates from, the ids the process drew, and the deployment's apex. */
export interface ProvisioningInput {
  /** The sign-up row the batch locks, copies from and (last) consumes. */
  readonly signUpId: string;
  /** The administrator's account id: 21 characters, drawn by the process. */
  readonly accountId: string;
  /** The first price book version's id: 21 characters, drawn by the process. */
  readonly versionId: string;
  /** `TENANT_APEX`: the canonical host is `<slug>.<tenantApex>`. */
  readonly tenantApex: string;
}

/** One statement of the batch: what it is called, the table it writes (none for the guard), and how it is built. */
export interface ProvisioningStep {
  readonly name: string;
  readonly kind: "guard" | "insert";
  readonly table: string | undefined;
  readonly build: <Statement>(
    scope: StatementScope<Statement>,
    input: ProvisioningInput,
  ) => Statement;
}

/**
 * The batch in the order it is sent, as one list: the guard first, so that nothing is written before
 * the sign-up is known to be live; then the organization, its host and its administrator; then its settings, the
 * rows a migration seeded for the first shop, and the first price book version with the draft already pointed at it.
 *
 * **The step after these, and the last, is not here.** It consumes the sign-up row and erases its address and hash,
 * which is an `update`, and this file holds inserts and a guard only. It belongs to the store that sends the batch,
 * which sends it after the last of these in the same transaction. **These statements are never sent without it.**
 *
 * That the guard aborts the whole batch, and what a second submit then sees, is probe P6 and stays owed: this list
 * shows an order and not a behaviour.
 */
export const PROVISIONING_STEPS = [
  {
    name: "guard",
    kind: "guard",
    table: undefined,
    build: (scope, { signUpId }) =>
      liveSignUpGuardStatement(scope, { signUpId }),
  },
  {
    name: "organization",
    kind: "insert",
    table: "organizations",
    build: (scope, { signUpId }) =>
      insertOrganizationStatement(scope, { signUpId }),
  },
  {
    name: "canonical-domain",
    kind: "insert",
    table: "organization_domains",
    build: (scope, { signUpId, tenantApex }) =>
      insertCanonicalDomainStatement(scope, { signUpId, tenantApex }),
  },
  {
    name: "administrator",
    kind: "insert",
    table: "accounts",
    build: (scope, { signUpId, accountId }) =>
      insertAdministratorStatement(scope, { signUpId, accountId }),
  },
  {
    name: "settings",
    kind: "insert",
    table: "organization_settings",
    build: (scope, { signUpId }) =>
      insertOrganizationSettingsStatement(scope, { signUpId }),
  },
  {
    name: "csp-report-cursor",
    kind: "insert",
    table: "csp_report_cursor",
    build: (scope) => seedCspReportCursorStatement(scope),
  },
  {
    name: "catalogue-availability-head",
    kind: "insert",
    table: "catalogue_availability_head",
    build: (scope) => seedCatalogueAvailabilityHeadStatement(scope),
  },
  {
    name: "kitchen-defaults",
    kind: "insert",
    table: "kitchen_defaults",
    build: (scope) => seedKitchenDefaultsStatement(scope),
  },
  {
    name: "translation-version-one",
    kind: "insert",
    table: "translation_versions",
    build: (scope) => seedTranslationVersionOneStatement(scope),
  },
  {
    name: "price-book-version-one",
    kind: "insert",
    table: "price_book_versions",
    build: (scope, { versionId, accountId }) =>
      seedPriceBookVersionOneStatement(scope, {
        versionId,
        publishedByAccountId: accountId,
      }),
  },
  {
    name: "translation-draft",
    kind: "insert",
    table: "translation_draft",
    build: (scope) => seedTranslationDraftStatement(scope),
  },
  {
    name: "price-book-draft",
    kind: "insert",
    table: "price_book_draft",
    build: (scope, { versionId }) =>
      seedPriceBookDraftStatement(scope, { versionId }),
  },
] as const satisfies readonly ProvisioningStep[];

export type ProvisioningStepName = (typeof PROVISIONING_STEPS)[number]["name"];

/** The steps' names in the order they are sent. */
export const PROVISIONING_STEP_ORDER: readonly ProvisioningStepName[] =
  PROVISIONING_STEPS.map(({ name }) => name);

/** The batch's statements, in `PROVISIONING_STEPS`' order, built under the scope of the organization being created. */
export function provisioningStatements<Statement>(
  scope: StatementScope<Statement>,
  input: ProvisioningInput,
): readonly Statement[] {
  return PROVISIONING_STEPS.map((step) => step.build(scope, input));
}
