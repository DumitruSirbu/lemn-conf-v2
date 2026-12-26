import { isStoredHostShape } from "./organization-directory.js";

/** The `organizations_slug_is_a_dns_label` shape, which is the shape of any label of a host. */
const DNS_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** The host column holds 253 characters: the longest slug (63), a dot and the apex must fit in it. */
const HOST_COLUMN_LENGTH = 253;
const LONGEST_SLUG_LENGTH = 63;
export const LONGEST_TENANT_APEX =
  HOST_COLUMN_LENGTH - LONGEST_SLUG_LENGTH - ".".length;

/**
 * Whether the text is a plain lower-case host: no scheme, port, space, path or trailing dot, and every label a valid
 * DNS label. `isStoredHostShape` is the package's rule for a stored host and goes first, but it also admits a leading
 * `.`, `-` or `_`, an empty label and an underscore, so each label is then held to the label shape.
 */
export function isPlainHost(host: unknown): host is string {
  return (
    isStoredHostShape(host) &&
    (host as string).split(".").every((label) => DNS_LABEL.test(label))
  );
}

/**
 * Refuses an apex that is not a plain lower-case host of at least two labels, and of at most `LONGEST_TENANT_APEX`
 * characters, so that `<slug>.<apex>` is a host the table accepts and a resolver can reach. The value is left out of the
 * message.
 * @throws RangeError
 */
export function requireTenantApexShape(tenantApex: string): void {
  const isApex =
    isPlainHost(tenantApex) &&
    tenantApex.length <= LONGEST_TENANT_APEX &&
    tenantApex.split(".").length >= 2;
  if (isApex) return;
  throw new RangeError(
    `The tenant apex must be a lower-case host of at least two valid DNS labels and at most ${String(LONGEST_TENANT_APEX)} characters.`,
  );
}

/** The two hosts a provisioning store is built on. */
export interface ProvisioningStoreHosts {
  /** `TENANT_APEX`: every organization's host is `<slug>.<apex>`. */
  readonly tenantApex: string;
  /** `PLATFORM_SIGNUP_HOST`: no organization may have it as its host. */
  readonly platformSignUpHost: string;
}

/**
 * The check every provisioning store, the fake and the Neon one, makes of its options when it is made: a malformed host
 * would otherwise protect nothing without a sound. The refusal names the option and never carries its value.
 * @throws RangeError
 */
export function requireProvisioningStoreHosts({
  tenantApex,
  platformSignUpHost,
}: ProvisioningStoreHosts): void {
  requireTenantApexShape(tenantApex);
  if (isPlainHost(platformSignUpHost)) return;
  throw new RangeError(
    "The platform's sign-up host must be a plain lower-case host: no scheme, port, space or trailing dot.",
  );
}
