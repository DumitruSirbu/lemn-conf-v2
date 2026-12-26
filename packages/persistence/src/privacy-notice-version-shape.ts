/** `accounts_privacy_notice_version_shape`: the version of the terms an account accepted. */
export const PRIVACY_NOTICE_VERSION_SHAPE = /^[a-z0-9.-]{1,32}$/;

/**
 * Refuses a version of another shape with the rule's name and never the value. The check of `accounts` is the same
 * pattern, so what passes here is what the table takes.
 */
export function requirePrivacyNoticeVersionShape(
  value: unknown,
  operation: string,
): void {
  if (typeof value === "string" && PRIVACY_NOTICE_VERSION_SHAPE.test(value)) {
    return;
  }
  throw new Error(
    `Refusing to ${operation}: a privacy notice version must be 1 to 32 of a-z, 0-9, dot and hyphen ` +
      "(accounts_privacy_notice_version_shape).",
  );
}
