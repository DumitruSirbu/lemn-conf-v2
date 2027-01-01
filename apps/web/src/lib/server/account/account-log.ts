import "server-only";

import type { OrganizationId } from "@lemnaria/persistence";

import type {
  LineOrganization,
  LoggedOrganization,
} from "@/lib/server/organization/log-organization";
import { isWholeCount } from "@/lib/server/whole-count";

// The account routes' lines, over closed lists. `reportAccountEvent` is handed the organization, an event kind, an
// outcome and the name of a limiter policy, and nothing else, so no line can hold a password, a token, a session value,
// an e-mail address or a phone number: there is no parameter to carry one (ADR 0172 decision 5; flow rules in M8B plan
// section 5). The organization is the one value a line gains: an id, or `"unresolved"` on the line written
// because the organization could not be told.

/** What happened, by kind. A closed list that also types the line. */
export const ACCOUNT_EVENTS = [
  "register",
  "confirm-email",
  "login",
  "logout",
  "password-reset-request",
  "password-reset-complete",
  "claim",
  "kitchens",
  "staff-kitchens",
  "staff-kitchen",
  "staff-audit",
  "staff-note",
  "staff-status",
  "staff-unhide",
  "staff-seen",
  "staff-changed-count",
  "staff-prices",
  "staff-price-draft",
  "staff-price-usage",
  "staff-presets",
  "staff-preset-image",
  "staff-preset-visibility",
  "staff-preset-move",
  "staff-preset-update",
  "staff-preset-working-copy",
  "staff-preset-delete",
  "staff-preset-from-kitchen",
  "staff-translations",
  "staff-translation-draft",
  "staff-translation-publish",
  "staff-translation-restore",
  "staff-translation-preview",
  "kitchen-rename",
  "kitchen-duplicate",
  "kitchen-hide",
  "kitchen-delete",
  "profile",
  "password-change",
  "email-change",
  "email-change-confirm",
  "email-change-revert",
  "export",
  "session-read",
  "session-revoke",
  "breach-check",
  "turnstile",
  "mail",
  "payment-checkout",
  "payment-completion",
  "payment-order-read",
] as const;

export type AccountEvent = (typeof ACCOUNT_EVENTS)[number];

/** How it ended. `unavailable` is the one that means something of ours could not be reached or judged. */
export const ACCOUNT_OUTCOMES = [
  "succeeded",
  "refused",
  "limited",
  "unavailable",
] as const;

export type AccountOutcome = (typeof ACCOUNT_OUTCOMES)[number];

/**
 * What a check that runs before any organization exists (the platform's own sign-up) writes where an organization's id
 * goes. `CheckScope` is the type the Turnstile and breach checks take; the line writer accepts it for any event, so the
 * restriction to those two checks is by their signatures, not by this type.
 */
export const THE_PLATFORM = "the platform";

/** Whose attempt a Turnstile or breach check is made for: an organization's, or the platform's sign-up. */
export type CheckScope = OrganizationId | typeof THE_PLATFORM;

/**
 * The host a visitor's challenge must have been passed on. `public-origin` is the host of the deployment's public origin,
 * which the caller's check reads itself: the organization uses the deployment's origin, or its settings could not be
 * read, so the rule is the one every organization had before hosts were per organization and Lemnaria's never depends
 * on a read it did not need. `none` is an organization whose own host is unusable or could not be read: nothing can
 * be expected, so nothing passes.
 */
export type VisitorHost =
  | { readonly kind: "public-origin" }
  | { readonly kind: "host"; readonly hostname: string }
  | { readonly kind: "none" };

export interface AccountEventReport {
  readonly organizationId: LoggedOrganization | typeof THE_PLATFORM;
  readonly event: AccountEvent;
  readonly outcome: AccountOutcome;
  /** The name of the limiter policy that decided it, for a `limited` outcome. */
  readonly policy?: string;
}

const LINE_LABEL = "[account]";
const OTHER_VALUE = "other";
const NO_POLICY_NAME = "none";

/** A policy name is lower-case words and hyphens, as `limit-policy.ts` writes them; anything else is not one. */
const POLICY_NAME_SHAPE = /^[a-z][a-z0-9-]{0,63}$/;

/**
 * Writes one line. The write may not throw: a diagnostic that can fail replaces the answer it exists to explain. A
 * value outside a list, which only a cast reaches, is written as `other`, and a policy name that is not shaped like
 * one is written as `none`.
 */
export function reportAccountEvent({
  organizationId,
  event,
  outcome,
  policy,
}: AccountEventReport): void {
  const line = {
    organizationId,
    event: ACCOUNT_EVENTS.find((known) => known === event) ?? OTHER_VALUE,
    outcome: ACCOUNT_OUTCOMES.find((known) => known === outcome) ?? OTHER_VALUE,
    ...(policy === undefined ? {} : { policy: sanitisedPolicyName(policy) }),
  };
  try {
    (outcome === "unavailable" ? console.error : console.warn)(
      LINE_LABEL,
      line,
    );
  } catch {
    // Nothing to fall back to, and nothing may escape.
  }
}

export interface UnreadableDesignsReport extends LineOrganization {
  readonly count: number;
}

/**
 * One line for a usage read that left saved designs out of its counts, when there are any. The organization and the
 * count are the only values it takes: a whole number above 0 is written, and anything else writes nothing.
 */
export function reportUnreadableDesigns({
  organizationId,
  count,
}: UnreadableDesignsReport): void {
  if (!isWholeCount(count) || count === 0) return;
  try {
    console.warn(LINE_LABEL, {
      organizationId,
      event: "staff-price-usage",
      unreadableDesigns: count,
    });
  } catch {
    // Nothing to fall back to, and nothing may escape.
  }
}

function sanitisedPolicyName(policy: unknown): string {
  return typeof policy === "string" && POLICY_NAME_SHAPE.test(policy)
    ? policy
    : NO_POLICY_NAME;
}
