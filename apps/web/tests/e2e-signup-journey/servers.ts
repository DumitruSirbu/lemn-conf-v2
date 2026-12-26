import { SIGNUP_HOST, TENANT_APEX } from "../e2e-signup/servers";

// The servers and names of the journey run (M23 W6, decision D10). The sign-up run's two servers are here again on
// ports of their own, with two more: a local double of Gmail's mail server, and the control door through which a spec
// reads what that double was sent. The browser never names a port: `--host-resolver-rules` maps every host of the run
// to the https front, so a link out of a mail and the address a confirmation sends the browser to are followed as
// written, with no port in them.

export const NEXT_PORT = 4354;
export const FRONT_PORT = 4355;
/** The double's TLS port, where the server's mail adapter is sent in place of `smtp.gmail.com:465`. */
export const MAIL_PORT = 4356;
/** The double's plain loopback door, where a spec reads the messages the double was sent. */
export const MAIL_CONTROL_PORT = 4357;

export { SIGNUP_HOST, TENANT_APEX };

/** Lemnaria's own host: outside the apex, so the server serves it as the fallback organization (organization 2). */
export const LEMNARIA_HOST = "lemnaria-shop.test";

/** What the server is told its public origin is: a name that is not loopback, so the real sender is chosen. */
export const PUBLIC_ORIGIN = `https://${LEMNARIA_HOST}`;

export const SIGNUP_ORIGIN = `https://${SIGNUP_HOST}`;

export function originOfShop(slug: string): string {
  return `https://${slug}.${TENANT_APEX}`;
}

export function hostOfShop(slug: string): string {
  return `${slug}.${TENANT_APEX}`;
}

export const LEMNARIA_ORIGIN = `https://${LEMNARIA_HOST}`;

/** Every host of the run, mapped to the front. A rule's replacement may carry a port, which the browser applies. */
export const HOST_RESOLVER_RULES = [
  `MAP *.${TENANT_APEX} 127.0.0.1:${String(FRONT_PORT)}`,
  `MAP ${LEMNARIA_HOST} 127.0.0.1:${String(FRONT_PORT)}`,
].join(", ");

/** The server's readiness probe, on its own port: a page that answers whatever host asks. */
export const READINESS_URL = `http://localhost:${String(NEXT_PORT)}/ro/account/login`;

export const MAIL_CONTROL_URL = `http://127.0.0.1:${String(MAIL_CONTROL_PORT)}`;

/** Invented values: none of them is a credential of anything, and the double accepts any login. */
export const INVENTED_GOOGLE_EMAIL = "sender@mail-double.test";
export const INVENTED_GOOGLE_APP_PASSWORD =
  "invented-app-password-for-the-double";
export const INVENTED_LEAD_ADDRESS = "inbox@mail-double.test";
/** Not one of Cloudflare's documented test secrets, which the server refuses beside a public origin that is not loopback. */
export const INVENTED_TURNSTILE_SECRET = "journey-invented-turnstile-secret";
