# ADR 0206 — The provisioning role may read the invitation columns its guard judges

Status: **Proposed — 2026-12-27. Not decided under the owner's 12-hour delegation:** it makes an exception to ADR 0201,
which the owner accepted personally, so only the owner accepts it. Blocks M20 W6 only. Nothing is built or granted.
Type: Decision
Milestone: M20 W6

## Context

ADR 0201 lets `app_provisioning` create accounts and nothing on an existing organization: its guard
(`0060`, `SECURITY INVOKER`) refuses every such insert, and decision 2 gives the role no `SELECT`, `UPDATE` or `DELETE`
on any tenant table. Accepting a staff invitation inserts an account into an existing organization. The application role
cannot do it, because it cannot write `accounts.role` (ADR 0172 d7).

## Decision (proposed)

1. A new migration replaces the guard function. For `accounts` only, an insert into an existing organization passes when
   a live invitation matches the row's organization, address and role.
2. `app_provisioning` is granted exactly `SELECT (organization_id, email_normal_form, role, expires_at, accepted_at,
   revoked_at)` on `staff_invitations`, under that table's row security. Not the token hash, not the inviter.
3. Still no `UPDATE` or `DELETE` on a tenant table. `accepted_at` is written by `app_designs`.

## Why the application role cannot do the read

`app_designs` can read invitations and will look one up by its token. That check binds only the application. The guard
is the database's refusal of the provisioning credential itself, and an invoker function reads with the inserting role's
rights.

## Alternatives considered

- **A `SECURITY DEFINER` check function** reading the invitation with the owner's rights. No new grant, so ADR 0201 d2
  stands, but it is the first definer function here and widens what a mistake in it can reach. The owner may prefer it.
- **`app_designs` writes `role`.** Undoes ADR 0172 d7.
- **The owner creates each staff account.** No team page.

## What this does not protect

A compromised application process can create an invitation and then accept it. It can already forge an
administrator's session (`0060`'s header), so this adds persistence, not reach.
