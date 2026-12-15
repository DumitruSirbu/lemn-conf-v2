import { describe, expect, it } from "vitest";

import { upsertContactSubmissionStatement } from "../src/contact-submission-statements.js";
import {
  claimDigestDayStatement,
  recordDigestedStatement,
} from "../src/kitchen-change-statements.js";
import { aDesignSubmission } from "./support/contact-submission-fixtures.js";
import { recordingScopeOf } from "./support/captured-scope.js";
import {
  CLAIM_DAY_TEXT,
  CONTACT_UPSERT_TEXT,
  RECORD_DIGESTED_TEXT,
} from "./support/m18-rehearsal-d10-texts.js";

/** The text with each `$n` reduced to `$` and every run of whitespace to one space: what the server plans. */
function comparableText(sql: string): string {
  return sql.replace(/\$\d+/g, "$").replace(/\s+/g, " ").trim();
}

describe("the statement texts the M18 rehearsal runs against a live database", () => {
  it("are the text the contact submission store's upsert builder renders", async () => {
    const scope = await recordingScopeOf();

    const built = upsertContactSubmissionStatement(scope, {
      submission: aDesignSubmission("a-rehearsal-request"),
      snapshotJson: { document: "{}", priced: "{}" },
      reference: "LM-AAAAAAAA",
    });

    expect(comparableText(built.numberedText)).toBe(
      comparableText(CONTACT_UPSERT_TEXT),
    );
  });

  it("are the text the kitchen change store's day-claim builder renders", async () => {
    const scope = await recordingScopeOf();

    const built = claimDigestDayStatement(scope, "2026-11-30");

    expect(comparableText(built.numberedText)).toBe(
      comparableText(CLAIM_DAY_TEXT),
    );
  });

  it("are the text the kitchen change store's record-digested builder renders", async () => {
    const scope = await recordingScopeOf();

    const built = recordDigestedStatement(scope, {
      roundId: "2026-11-30",
      designIds: ["a-design"],
      revisions: ["1"],
    });

    expect(comparableText(built.numberedText)).toBe(
      comparableText(RECORD_DIGESTED_TEXT),
    );
  });
});
