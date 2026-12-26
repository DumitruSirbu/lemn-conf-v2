// The two servers of the sign-up run, named once for the config that starts them and the specs that open them: a
// production `next start` on plain http, and a small https front before it (W5 plan, section 9). The browser only ever
// talks to the front, on hosts under a name no resolver answers (`.test`, RFC 6761) that `--host-resolver-rules` maps to
// the machine itself.

const DEFAULT_NEXT_PORT = 4350;
/** The ports another suite or an agent's own server uses: `4320` is the default suite's, `4323` and `4324` the plan's
 *  hand checks. A run never starts on one. */
const PORTS_OF_OTHER_SUITES = [4320, 4321, 4322, 4323, 4324] as const;

export const NEXT_PORT = Number(
  process.env.E2E_SIGNUP_PORT ?? DEFAULT_NEXT_PORT,
);
export const FRONT_PORT = NEXT_PORT + 1;

if (
  PORTS_OF_OTHER_SUITES.some(
    (port) => port === NEXT_PORT || port === FRONT_PORT,
  )
) {
  throw new Error(
    "E2E_SIGNUP_PORT would put a server of the sign-up run on a port another suite uses (4320 to 4324)",
  );
}

export const TENANT_APEX = "lemnaria-e2e.test";
export const SIGNUP_HOST = `signup.${TENANT_APEX}`;

/** What the server is told its own public origin is: a loopback one, which only the fake mail sender's flag admits. */
export const LOOPBACK_ORIGIN = `http://localhost:${String(NEXT_PORT)}`;

/** Where the browser opens the sign-up host: https, with the front's port. */
export const SIGNUP_ORIGIN = `https://${SIGNUP_HOST}:${String(FRONT_PORT)}`;

/** The sign-up host's `Host` header, as the browser sends it. */
export const SIGNUP_HOST_HEADER = `${SIGNUP_HOST}:${String(FRONT_PORT)}`;

export function originOfShop(slug: string): string {
  return `https://${slug}.${TENANT_APEX}:${String(FRONT_PORT)}`;
}

export function hostHeaderOfShop(slug: string): string {
  return `${slug}.${TENANT_APEX}:${String(FRONT_PORT)}`;
}

/** The address the confirmation page sends a new organization to: https, no port, a label under the apex. */
export function loginUrlOfShop(slug: string): string {
  return `https://${slug}.${TENANT_APEX}/ro/account/login`;
}

/** A page that answers on a host the server does not know: the readiness probe of the `next start` server. */
export const READINESS_URL = `${LOOPBACK_ORIGIN}/ro/account/login`;

export const FIXED_TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
/** Cloudflare's published always-pass secret: accepted only beside a loopback public origin and the fake sender. */
/** The one token the page's challenge double hands out; the server's outbound stub accepts no other at siteverify. */
export const E2E_CHALLENGE_TOKEN = "e2e-challenge-token";

export const DOCUMENTED_TEST_SECRET = "1x0000000000000000000000000000000AA";
