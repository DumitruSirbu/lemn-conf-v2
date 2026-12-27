/**
 * The name the platform speaks under wherever it speaks for itself: the sign-up and confirmation pages and their
 * titles, and the sign-up mail's subject, body and sender name (plan section 10, *The name*; owner, 2026-12-25). It is
 * passed as `{brand}` and held in no message file, because `brand` there is the deployed shop's own name, and a new
 * manufacturer's first mail must not say it. In `signup/` and not in `lib/server`, since the browser's pages and the
 * server's mail both read it.
 */
export const PLATFORM_NAME = "Furniture Builder";
