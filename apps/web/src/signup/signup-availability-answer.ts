/**
 * The answers to "may this name be taken?". `unanswerable` is never read as `available`; it does not say which port
 * failed, and the caller, which holds the ports, is the one who can log that.
 */
export type SignUpAvailability =
  | { readonly kind: "available" }
  | { readonly kind: "taken" }
  | { readonly kind: "reserved" }
  | { readonly kind: "invalid" }
  | { readonly kind: "unanswerable" };
