// The status of a payment intent: what a provider reports, and `unknown` for a charge whose outcome nobody saw
// (ADR 0200 d2).

export const INTENT_STATUSES = Object.freeze([
  "pending",
  "succeeded",
  "declined",
  "unknown",
  "refunded",
] as const);

export type IntentStatus = (typeof INTENT_STATUSES)[number];

// `pending → refunded` is allowed, so that money refunded before its success was reported is never granted later.
// `unknown` has no move in code: a person settles it (M22 plan D12).
const NEXT_STATUSES: Readonly<Record<IntentStatus, readonly IntentStatus[]>> = {
  pending: ["succeeded", "declined", "unknown", "refunded"],
  succeeded: ["refunded"],
  declined: [],
  unknown: [],
  refunded: [],
};

/** Whether an intent may move from `from` to `to`; staying where it is counts as no move. */
export function isAllowedIntentTransition(
  from: IntentStatus,
  to: IntentStatus,
): boolean {
  return NEXT_STATUSES[from].includes(to);
}
