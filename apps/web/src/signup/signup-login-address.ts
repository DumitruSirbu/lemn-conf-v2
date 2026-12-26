// The one address the confirmation page ever navigates to: the login of an organization it just made.

const LOGIN_PATH = /^\/[a-z]{2}\/account\/login$/;

/**
 * The login address as the page may follow it: `https`, a host that is exactly one label under the apex, no port,
 * credentials, query or fragment, and the account login's own path. Anything else is `undefined`: the page never navigates to an
 * address the server's answer merely names.
 */
export function followableLoginUrl(
  raw: string,
  tenantApex: string,
): string | undefined {
  const url = parsedOrUndefined(raw);
  if (url === undefined) return undefined;
  const isUnderTheApex = isOneLabelUnder(url.hostname, tenantApex);
  const isPlain =
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    url.search === "" &&
    url.hash === "";
  return isUnderTheApex && isPlain && LOGIN_PATH.test(url.pathname)
    ? url.href
    : undefined;
}

/** `acme.apex`, never `apex`, `.apex` or `a.b.apex`: the sign-up makes exactly one label under the apex. */
function isOneLabelUnder(hostname: string, tenantApex: string): boolean {
  const suffix = `.${tenantApex}`;
  if (!hostname.endsWith(suffix)) return false;
  const label = hostname.slice(0, -suffix.length);
  return label !== "" && !label.includes(".");
}

function parsedOrUndefined(raw: string): URL | undefined {
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
}
