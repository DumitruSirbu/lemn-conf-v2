// Pure and free of `server-only`, like `host-source.ts`: the proxy will read both variables, and the environment is handed in.

export const TENANT_APEX_VARIABLE = "TENANT_APEX";
export const PLATFORM_SIGNUP_HOST_VARIABLE = "PLATFORM_SIGNUP_HOST";

export type PlatformHostEnvironment = Readonly<
  Record<string, string | undefined>
>;

type PlatformHostVariable =
  | typeof TENANT_APEX_VARIABLE
  | typeof PLATFORM_SIGNUP_HOST_VARIABLE;

/**
 * What one of the two variables says. `absent` is the owner's "off" (no organization is provisioned, no sign-up host
 * exists); `malformed` is a value somebody wrote that cannot be a host, which an operator must be able to tell from
 * `absent`: the caller refuses in both cases, and writes the two differently. A host is never trimmed or normalised.
 */
export type PlatformHostReading<Variable extends PlatformHostVariable> =
  | { readonly kind: "configured"; readonly host: string }
  | { readonly kind: "absent"; readonly variable: Variable }
  | { readonly kind: "malformed"; readonly variable: Variable };

const LONGEST_HOST_LENGTH = 253;
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** A name whose last label starts with a digit reads as an address to the URL standard, which rewrites it. */
const TOP_LEVEL_LABEL = /^[a-z]/;

/** The domain every tenant's host sits one label under: `<slug>.<TENANT_APEX>`. Absent means provisioning refuses. */
export function readTenantApex(
  environment: PlatformHostEnvironment,
): PlatformHostReading<typeof TENANT_APEX_VARIABLE> {
  return readHostVariable(environment, TENANT_APEX_VARIABLE);
}

/** The one host of the sign-up surface. Absent means sign-up is off everywhere. */
export function readPlatformSignupHost(
  environment: PlatformHostEnvironment,
): PlatformHostReading<typeof PLATFORM_SIGNUP_HOST_VARIABLE> {
  return readHostVariable(environment, PLATFORM_SIGNUP_HOST_VARIABLE);
}

/**
 * Absent is no own member, or an own member that is `undefined`. Anything else present, the empty string included, is a
 * value somebody wrote: it is a host or it is malformed, as `selectHostSource` treats `TRUSTED_HOST_SOURCE`. A getter that
 * throws is malformed too, so a reader never throws.
 */
function readHostVariable<Variable extends PlatformHostVariable>(
  environment: PlatformHostEnvironment,
  variable: Variable,
): PlatformHostReading<Variable> {
  const value = ownValueOf(environment, variable);
  if (value === undefined) return { kind: "absent", variable };
  return isPlainDnsName(value)
    ? { kind: "configured", host: value }
    : { kind: "malformed", variable };
}

function ownValueOf(
  environment: PlatformHostEnvironment,
  variable: string,
): unknown {
  try {
    return Object.hasOwn(environment, variable)
      ? (environment[variable] as unknown)
      : undefined;
  } catch {
    return null;
  }
}

/**
 * Lower-case letters, digits and inner hyphens in dot-separated labels: no port, no trailing dot, no upper case, no
 * space, no Unicode (an internationalized name is written in punycode), and no name the URL standard would read as an
 * address. A single label is a host (`localhost`, which a browser check uses as its apex).
 */
function isPlainDnsName(value: unknown): value is string {
  if (typeof value !== "string" || value.length > LONGEST_HOST_LENGTH) {
    return false;
  }
  const labels = value.split(".");
  return (
    labels.every((label) => DNS_LABEL.test(label)) &&
    TOP_LEVEL_LABEL.test(labels[labels.length - 1] ?? "")
  );
}
