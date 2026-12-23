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
// The apex is held to what the provisioning batch accepts: `<slug>.<apex>` must fit the 253 characters of the host
// column, so 189 = 253 - 63 (the longest slug) - 1 (the dot), and a single label is no apex.
const LONGEST_TENANT_APEX_LENGTH = 189;
const FEWEST_TENANT_APEX_LABELS = 2;
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** A name whose last label starts with a digit reads as an address to the URL standard, which rewrites it. */
const TOP_LEVEL_LABEL = /^[a-z]/;

interface HostBounds {
  readonly longest: number;
  readonly fewestLabels: number;
}

const SIGNUP_HOST_BOUNDS: HostBounds = {
  longest: LONGEST_HOST_LENGTH,
  fewestLabels: 1,
};
const TENANT_APEX_BOUNDS: HostBounds = {
  longest: LONGEST_TENANT_APEX_LENGTH,
  fewestLabels: FEWEST_TENANT_APEX_LABELS,
};

/** The domain every tenant's host sits one label under: `<slug>.<TENANT_APEX>`. Absent means provisioning refuses. */
export function readTenantApex(
  environment: PlatformHostEnvironment,
): PlatformHostReading<typeof TENANT_APEX_VARIABLE> {
  return readHostVariable(
    environment,
    TENANT_APEX_VARIABLE,
    TENANT_APEX_BOUNDS,
  );
}

/** The one host of the sign-up surface. Absent means sign-up is off everywhere. */
export function readPlatformSignupHost(
  environment: PlatformHostEnvironment,
): PlatformHostReading<typeof PLATFORM_SIGNUP_HOST_VARIABLE> {
  return readHostVariable(
    environment,
    PLATFORM_SIGNUP_HOST_VARIABLE,
    SIGNUP_HOST_BOUNDS,
  );
}

/**
 * Absent is no own member, or an own member that is `undefined`. Anything else present, the empty string included, is a
 * value somebody wrote: it is a host or it is malformed, as `selectHostSource` treats `TRUSTED_HOST_SOURCE`. A getter that
 * throws is malformed too, so a reader never throws.
 */
function readHostVariable<Variable extends PlatformHostVariable>(
  environment: PlatformHostEnvironment,
  variable: Variable,
  bounds: HostBounds,
): PlatformHostReading<Variable> {
  const value = ownValueOf(environment, variable);
  if (value === undefined) return { kind: "absent", variable };
  return isPlainDnsName(value, bounds)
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
 * address.
 */
function isPlainDnsName(value: unknown, bounds: HostBounds): value is string {
  if (typeof value !== "string" || value.length > bounds.longest) return false;
  const labels = value.split(".");
  return (
    labels.length >= bounds.fewestLabels &&
    labels.every((label) => DNS_LABEL.test(label)) &&
    TOP_LEVEL_LABEL.test(labels[labels.length - 1] ?? "")
  );
}
