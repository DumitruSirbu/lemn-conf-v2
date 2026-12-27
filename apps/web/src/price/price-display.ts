/**
 * Whether the customer of a request is shown a price. Decided on the server from the kind of the organization the host
 * names (`withActivePriceBook`) and never from anything the browser sends. Hiding is a rendering decision only: pricing,
 * the review's eligibility and the contact request keep running on the book.
 *
 * A module of its own, with no client directive, so the pure models can name the type without reaching the provider.
 */
export type PriceDisplay = "shown" | "hidden";
