# ADR 0206 — How the provisioning guard admits an invited staff account

Status: **Proposed — 2026-12-27. Not decided under the owner's 12-hour delegation:** it changes the guard of ADR 0201,
which the owner accepted personally, so only the owner accepts it. Blocks M20 W6 only. Nothing is built or granted.
Type: Decision
Milestone: M20 W6

## Context

ADR 0201 lets `app_provisioning` create accounts and nothing on an existing organization: its guard
(`0060`, `SECURITY INVOKER`) refuses every such insert, and decision 2 gives the role no `SELECT`, `UPDATE` or `DELETE`
on any tenant table. Accepting a staff invitation inserts an account into an existing organization. The application role
cannot do it, because it cannot write `accounts.role` (ADR 0172 d7), and its own check of an invitation binds only the
application, not a process that holds the provisioning credential, which is what the guard exists for.

**A guard that only looks for a matching live invitation is unsafe.** Whoever holds that credential could read a pending
administrator invitation, insert the account with their own password and sign in, without the mailed token.

## Decision (proposed)

A new migration makes the guard, for `accounts` only, call a `SECURITY DEFINER` function owned by the migration owner,
with an empty `search_path`. `EXECUTE` is revoked from `PUBLIC`, which holds it by default, and granted to
`app_provisioning` alone. No migration forces row level security, so the function, running as the tables' owner, is not
bound by the policies and its organization filter is what scopes it. The accepting transaction sets the mailed token
transaction-locally. The function, filtering by the row's organization explicitly:

1. finds the invitation whose `token_hash` is the token's SHA-256, with the row's `email_normal_form` and `role`, not
   accepted, not revoked, not expired, and locks it;
2. requires `invited_by_account_id` to be an enabled, confirmed administrator of that organization;
3. sets `accepted_at`.

It reads `staff_invitations (organization_id, token_hash, email_normal_form, role, invited_by_account_id, expires_at,
accepted_at, revoked_at)` and `accounts (organization_id, id, role, email_verified_at, disabled_at)`, writes only
`accepted_at`, and returns a boolean. **The provisioning role gets no new grant on any tenant table.**

## Alternatives considered

- **Column grants instead of a definer function:** `SELECT` on the eight invitation columns above, the five account
  columns, and `UPDATE (accepted_at)` for the lock and the consume, the token still checked by hash. No definer
  function, but a real exception to ADR 0201 d2, and row security does not limit it: the role chooses its own
  organization, so it could read every organization's invitee addresses.
- **`app_designs` writes `role`.** Undoes ADR 0172 d7.
- **The owner creates each staff account.** No team page.

## Consequences

This is the first definer function here; a mistake in it runs with the owner's rights, so it takes no identifier or SQL
from its caller beyond the row being inserted and the token, and gets its own privilege and adversarial tests.

## What this does not protect

A compromised application process holds both credentials: it can create an invitation with a token it chose and accept
it. It can already forge an administrator's session (`0060`'s header), so this adds persistence, not reach.
