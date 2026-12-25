// Pure and free of `server-only` and of every package: `proxy.ts` reaches it statically, through `signup-surface.ts`, and the resolver builds its
// stored-shape check over it, so the two read a host one way.
import { domainToASCII } from "node:url";

const PORT_SUFFIX = /:\d*$/;

/**
 * The form a host is compared in: lower case, port removed, internationalized names in punycode, trailing dot removed.
 * A string that is no domain name becomes the empty string, which is no host. It does not check that the result is a
 * stored-shape host: a caller that needs one checks it, and a caller that compares with a host already validated needs
 * nothing more.
 */
export function hostNormalForm(value: string): string {
  const withoutPort = value.toLowerCase().replace(PORT_SUFFIX, "");
  return withoutTrailingDot(domainToASCII(withoutPort));
}

function withoutTrailingDot(host: string): string {
  return host.endsWith(".") ? host.slice(0, -1) : host;
}
