import { PROVISIONING_STEPS } from "./provisioning-batch.js";
import type { ProvisioningStepName } from "./provisioning-batch.js";
import { templatePriceBookVersion } from "./provisioning-template-price-book.js";

/** One stored row, as plain data a test can compare by value. */
export type FakeRow = Readonly<Record<string, unknown>>;

/** What a sign-up row holds that provisioning copies from, as the fake's tables keep it. */
export interface FakeSignUpSource {
  readonly slug: string;
  readonly displayName: string;
  readonly email: string | null;
  readonly emailNormalForm: string | null;
  readonly locales: readonly string[];
  readonly defaultLocale: string;
}

export interface RowContext {
  readonly organizationId: number;
  readonly signUp: FakeSignUpSource;
  readonly accountId: string;
  /** The administrator's hash: the call's, or a planted one. */
  readonly passwordHash: string;
  /** The version of the terms: the committing call's, or a planted one. */
  readonly consentVersion: string;
  readonly versionId: string;
  readonly tenantApex: string;
  readonly nowMs: number;
}

type InsertStepName = Exclude<ProvisioningStepName, "guard">;

/**
 * The row each insert step writes, as the real statements write it: the migrations' literals for the singletons, the
 * defaults for what the role may not write, and the sign-up row's values for what it copies. Keyed by the batch's own
 * step names, so a step added to the batch without a row here does not compile.
 */
const ROW_OF_STEP: Readonly<
  Record<InsertStepName, (context: RowContext) => FakeRow>
> = {
  organization: ({ organizationId, signUp, nowMs }) => ({
    id: organizationId,
    slug: signUp.slug,
    kind: "manufacturer",
    display_name: signUp.displayName,
    status: "active",
    is_fallback_for_unmapped_hosts: false,
    created_at: nowMs,
  }),
  "canonical-domain": ({ organizationId, signUp, tenantApex, nowMs }) => ({
    host: `${signUp.slug}.${tenantApex}`,
    organization_id: organizationId,
    kind: "subdomain",
    verified_at: nowMs,
    is_canonical: true,
  }),
  administrator: ({
    organizationId,
    signUp,
    accountId,
    passwordHash,
    consentVersion,
    nowMs,
  }) => ({
    organization_id: organizationId,
    id: accountId,
    email: signUp.email,
    email_normal_form: signUp.emailNormalForm,
    email_verified_at: nowMs,
    password_hash: passwordHash,
    role: "administrator",
    locale: signUp.defaultLocale,
    privacy_notice_version: consentVersion,
  }),
  settings: ({ organizationId, signUp }) => ({
    organization_id: organizationId,
    locales: [...signUp.locales],
    default_locale: signUp.defaultLocale,
    display_name: signUp.displayName,
    notification_address: signUp.email,
    uses_deployment_notification_address: false,
    uses_deployment_shop_phone: false,
    uses_deployment_origin: false,
  }),
  "csp-report-cursor": ({ organizationId }) => ({
    organization_id: organizationId,
    singleton: true,
    last_number: 0,
  }),
  "catalogue-availability-head": ({ organizationId }) => ({
    organization_id: organizationId,
    singleton: true,
    revision: 0,
  }),
  "kitchen-defaults": ({ organizationId }) => ({
    organization_id: organizationId,
    singleton: true,
    revision: 0,
    defaults: {},
  }),
  "translation-version-one": ({ organizationId }) => ({
    organization_id: organizationId,
    id: "translationVersion001",
    sequence_number: 1,
    texts: {},
    reviews: {},
    change_count: 0,
    published_by_account_id: null,
  }),
  "price-book-version-one": ({ organizationId, versionId, accountId }) => {
    const { label, note, bookJson } = templatePriceBookVersion(versionId);
    return {
      organization_id: organizationId,
      id: versionId,
      sequence_number: 1,
      label,
      note,
      book: JSON.parse(bookJson) as unknown,
      change_summary: [],
      change_count: 0,
      published_by_account_id: accountId,
    };
  },
  "translation-draft": ({ organizationId }) => ({
    organization_id: organizationId,
    singleton: true,
    revision: 0,
    changes: {},
  }),
  "price-book-draft": ({ organizationId, versionId }) => ({
    organization_id: organizationId,
    singleton: true,
    revision: 0,
    changes: [],
    base_version_id: versionId,
  }),
};

/** The table an insert step writes, from the batch's own list. */
export function tableOfStep(step: InsertStepName): string {
  const found = PROVISIONING_STEPS.find(({ name }) => name === step);
  if (found?.table === undefined) {
    throw new Error(`The provisioning batch has no insert step named ${step}.`);
  }
  return found.table;
}

/** The row an insert step writes for one organization. */
export function rowOfStep(step: InsertStepName, context: RowContext): FakeRow {
  return ROW_OF_STEP[step](context);
}

export type { InsertStepName };
