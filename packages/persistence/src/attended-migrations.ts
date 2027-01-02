/**
 * The migrations the pipeline must never apply, because each needs an operator (ADR 0096 decision 5): every one drops
 * a key, rewrites a constraint, changes row security, drops a column default, creates a function or a trigger, or adds
 * a column with an inline check, which the unattended screen refuses.
 * The owner applies them by hand (`docs/runbooks/m18-deploy-order.md`).
 *
 * Written out by hand and never derived from the screen's output, which would agree with itself. Two checks hold the
 * list honest in both directions: `migrate:unattended-check` refuses a listed file the screen clears and a refused file
 * that is not listed, and `migrate:attended-pending-check` refuses a run while a listed file is still pending. A later
 * attended file is appended here, in the commit that adds it.
 */
export const ATTENDED_MIGRATIONS: readonly string[] = [
  "0048_accounts_keys_contract.sql",
  "0049_price_dashboard_keys_contract.sql",
  "0050_presets_and_translations_keys_contract.sql",
  "0051_organization_foreign_keys.sql",
  "0052_contact_and_digest_keys_contract.sql",
  "0053_csp_keys_contract.sql",
  "0054_enable_row_level_security.sql",
  "0055_organization_has_no_default.sql",
  "0057_create_organization_settings.sql",
  "0060_guard_provisioning_inserts.sql",
  "0061_create_daily_allowance_usage.sql",
  "0062_create_account_premium_passes.sql",
  "0063_organization_settings_revision_and_shop_phone.sql",
  "0064_create_credit_ledger_entries.sql",
  "0065_create_credit_balances.sql",
  "0066_create_payment_intents.sql",
  "0067_create_provider_events.sql",
];
