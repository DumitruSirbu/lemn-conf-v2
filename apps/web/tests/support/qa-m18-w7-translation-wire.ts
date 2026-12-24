import { rowsOf } from "./job-wire-database";
import type { WireQuery } from "./scoped-executor-wire";

const TEXT_TYPE_ID = 25;
const JSONB_TYPE_ID = 3802;
const VERSION_ID_LENGTH = 21;
const NEWEST_SEQUENCE_NUMBER = "1";

/** The id of the one published version a job's words read finds. */
export const PUBLISHED_VERSION_ID = "translation-version-1".padEnd(
  VERSION_ID_LENGTH,
  "x",
);

/** Whether a statement is a read of the published words (the translation store's), not of the job's own table. */
export function isWordsRead({ query }: WireQuery): boolean {
  return query.includes("translation_versions");
}

/**
 * The answer to a job's read of an organization's published words: one version whose texts overlay nothing, so the
 * files' words are the mail's and the read itself, which a job sends through its own executor, can be counted.
 */
export function answerToWordsRead({ query }: WireQuery) {
  if (query.includes("sequence_number")) {
    return rowsOf(
      [
        { name: "id", dataTypeID: TEXT_TYPE_ID },
        { name: "sequence_number", dataTypeID: TEXT_TYPE_ID },
      ],
      [[PUBLISHED_VERSION_ID, NEWEST_SEQUENCE_NUMBER]],
    );
  }
  return rowsOf([{ name: "texts", dataTypeID: JSONB_TYPE_ID }], [["{}"]]);
}
