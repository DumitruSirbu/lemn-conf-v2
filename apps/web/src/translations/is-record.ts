/** A JSON object: not null, not an array. The one definition for the translations' documents and wire bodies. */
export function isRecord(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
