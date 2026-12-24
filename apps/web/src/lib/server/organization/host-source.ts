export const TRUSTED_HOST_SOURCE_VARIABLE = "TRUSTED_HOST_SOURCE";

export type HostEnvironment = Readonly<Record<string, string | undefined>>;

/**
 * The header each accepted source names: the one that source's platform sets or preserves as the address the client
 * asked for. Only `host` is accepted; a forwarded-header source is added where the origin is reachable solely through
 * the edge that rewrites `Host` (ADR 0197 decision 6).
 */
const HEADER_OF_HOST_SOURCE = { host: "host" } as const;

type HostSourceName = keyof typeof HEADER_OF_HOST_SOURCE;

export type HostSource =
  | { readonly kind: "header"; readonly header: string }
  | { readonly kind: "none" }
  | {
      readonly kind: "misconfigured";
      readonly variable: typeof TRUSTED_HOST_SOURCE_VARIABLE;
    };

/**
 * Pure, and free of `server-only` because `proxy.ts` imports it statically. The variable is the owner's. Absent is
 * none: no header is read and every request resolves to the fallback organization. Present as an own member with
 * anything else in it, whatever it holds and the empty string included, is misconfigured and the request is refused,
 * never resolved to the fallback.
 */
export function selectHostSource(environment: HostEnvironment): HostSource {
  if (!Object.hasOwn(environment, TRUSTED_HOST_SOURCE_VARIABLE)) {
    return { kind: "none" };
  }
  const value = environment[TRUSTED_HOST_SOURCE_VARIABLE];
  if (isSourceName(value)) {
    return { kind: "header", header: HEADER_OF_HOST_SOURCE[value] };
  }
  return { kind: "misconfigured", variable: TRUSTED_HOST_SOURCE_VARIABLE };
}

function isSourceName(value: unknown): value is HostSourceName {
  return (
    typeof value === "string" && Object.hasOwn(HEADER_OF_HOST_SOURCE, value)
  );
}
