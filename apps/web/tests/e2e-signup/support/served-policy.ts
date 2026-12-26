import {
  CONTENT_SECURITY_POLICY_MODE,
  cspResponseHeaderName,
} from "../../../src/lib/security-headers";

/** The policy a response was served with, as a string, read under the name the live mode gives it (empty if none). */
export function servedPolicyOf(
  headers: Readonly<Record<string, string | string[] | undefined>>,
): string {
  const name = cspResponseHeaderName(
    CONTENT_SECURITY_POLICY_MODE,
  ).toLowerCase();
  return String(headers[name] ?? "");
}
