/** What a `PRESET_MINIMUM_NOT_MET` refusal says the kitchen lacks, as the dialogs' own reasons. A `missing` list that
 *  names neither part (or is not a list) is `failed`: no sentence could say what to add. */
export type MissingPartsReason =
  | "missingSinkAndHob"
  | "missingSink"
  | "missingHob"
  | "failed";

export function missingPartsReason(missing: unknown): MissingPartsReason {
  const parts = Array.isArray(missing) ? (missing as unknown[]) : [];
  const lacksSink = parts.includes("sink");
  const lacksHob = parts.includes("hob");
  if (lacksSink && lacksHob) return "missingSinkAndHob";
  if (lacksSink) return "missingSink";
  return lacksHob ? "missingHob" : "failed";
}
