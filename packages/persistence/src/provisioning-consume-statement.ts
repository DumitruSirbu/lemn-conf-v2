import type { StatementScope } from "./scoped-executor.js";

/**
 * The last statement of the provisioning batch: the sign-up row is consumed, linked to the organization just made, and
 * its personal data erased, so that an address and a password hash never outlive the row's use.
 *
 * It is the only `update` of the batch and it touches nothing but the columns the provisioning role may update
 * (`consumed_at`, `organization_id`, `email`, `email_normal_form`, `password_hash`); it reads `id` and `consumed_at`
 * only to find its row. The guard locked that row earlier in the same transaction, so the update cannot match nothing;
 * if it did, nothing would abort, which is why it must stay after the guard and never be sent alone.
 *
 * It is not yet one of `PROVISIONING_STEPS`. The store that sends the batch joins them: it appends this statement after
 * the last step, in the same `queryAll` and with `repeat: "never"`. That store does not exist yet, and `PROVISIONING_STEPS`
 * stays the inserts and the guard until it does.
 */
export function consumeSignUpStatement<Statement>(
  scope: StatementScope<Statement>,
  { signUpId }: { readonly signUpId: string },
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    update organization_signups
    set consumed_at = now(),
      organization_id = ${organizationId}::bigint,
      email = null,
      email_normal_form = null,
      password_hash = null
    where id = ${signUpId}::text and consumed_at is null
  `;
}
