import type { StatementScope } from "./scoped-executor.js";

/** `NeonPremiumPassStore`'s statement on `account_premium_passes`, written once so the privilege test plans what the
 *  store sends. */

/** This organization's pass of one account: no row when it holds none. */
export function expiryOfStatement<Statement>(
  scope: StatementScope<Statement>,
  accountId: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select expires_at from account_premium_passes
    where organization_id = ${organizationId}::bigint and account_id = ${accountId}::text
  `;
}
