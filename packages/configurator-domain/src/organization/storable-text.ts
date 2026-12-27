import { isUnstorableText } from "../unstorable-text.js";

/** Whether a Postgres `text` column can hold the value: a string with no NUL and no half of a surrogate pair. */
export function isStorableText(candidate: unknown): candidate is string {
  return typeof candidate === "string" && !isUnstorableText(candidate);
}
