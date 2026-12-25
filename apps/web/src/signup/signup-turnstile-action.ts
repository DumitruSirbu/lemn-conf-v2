/**
 * The `action` the sign-up form's Turnstile widget is rendered with, which siteverify echoes and the submit route
 * demands. In `signup/` and not in `lib/server`, since the browser's form and the server's check both read it and the
 * two must never drift.
 */
export const SIGN_UP_TURNSTILE_ACTION = "signup";
