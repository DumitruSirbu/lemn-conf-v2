/**
 * What the review's one call to action does: ask a manufacturer for a quote, or hand a consumer a PDF of the kitchen.
 * Decided on the server from the kind of the organization the host names (`withActivePriceBook`), never from anything
 * the browser sends.
 *
 * A module of its own, with no client directive, so the pure models can name the type without reaching the provider.
 */
export type ReviewMode = "quote" | "pdf";
