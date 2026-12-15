import { describe, expect, it } from "vitest";

import {
  collapseWhitespace,
  fencedBlocksOf,
  readRepositoryFile,
  repositoryFileExists,
  sorted,
  tablesForcedBy0054,
  textBetween,
  valuesListOf,
} from "./support/m18-runbook-text.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";

/**
 * The deploy-order runbook read as text, with no database (M18 W8b, W8b-14; parent plan W8-3). Each stop condition is a
 * sentence the runbook must keep, in order. The window block is compared with a copy committed here, so a change to
 * either one is a deliberate edit of both. What the pre-flight and the catalogue query read from real rows is the
 * owner's and the coordinator's, not this file's.
 */
const RUNBOOK_PATH = "docs/runbooks/m18-deploy-order.md";
const PREFLIGHT_PATH = "docs/runbooks/m18-contract-preflight.sql";
const GRANTS_RUNBOOK_PATH =
  "docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md";

const runbook = readRepositoryFile(RUNBOOK_PATH);
const flatRunbook = collapseWhitespace(runbook);

/** W8a plan section 5.2, the block its hand-off asks to be carried between step 2 and step 3, copied once. */
const WINDOW_BLOCK_LINES: readonly string[] = [
  "> **Between step 2 and step 3** (M18 code on the expand-only schema, minutes, attended), four same-organization",
  "> **races** answer a store error instead of their normal answer, and so does one single-request case: a contact",
  "> request whose freshly drawn reference is already held (fifth row) [live: QA1.2 probe].",
  ">",
  "> | Race | Normal answer | Answer in the window | Why |",
  "> | --- | --- | --- | --- |",
  "> | A confirmation or a revert of an e-mail change racing any write that takes the same address (another confirmation, a revert, a registration) | `invalid` | `AccountStoreError` (the route's store-failure answer) | `accounts_email_normal_form_is_unique` fires first, and the matcher accepts only `0044`'s name |",
  "> | Two records of one contact request id | the replay | `ContactSubmissionStoreError` | the old PK `contact_submissions_pkey` is a non-arbiter, so 23505 |",
  "> | Two digest claims of one day | `already-claimed` | the claim fails loudly (`DIGEST_CLAIM_FAILED`) | the old PK `staff_change_digest_rounds_pkey` is a non-arbiter, so 23505 |",
  "> | Two publishes at one sequence number (price book or translations) | `changed-meanwhile` | `database` | the old global sequence constraint fires first, and the matcher accepts only the per-organization name |",
  "> | A single contact request whose drawn reference is already held (40 random bits, so about one chance in 10¹² per stored request) | a new draw, then the recording | `ContactSubmissionStoreError` | `contact_submissions_reference_is_unique` (`0008`) fires first, and the matcher accepts only `0045`'s name |",
  ">",
  "> None writes a wrong row; each is a refused request. Run step 3 immediately after step 2 is verified, and do not",
  "> treat a store error seen in that window as a defect without first checking whether it is one of these five.",
];
const WINDOW_BLOCK = WINDOW_BLOCK_LINES.join("\n");

/** The identity row of plan D8, as the runbook must print it. */
const IDENTITY_ROW =
  "select current_user, r.rolbypassrls, (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace " +
  "where n.nspname = 'public' and c.relrowsecurity) as tables_with_row_security from pg_roles r " +
  "where r.rolname = current_user";

const VALIDITY_RULE =
  "an answer to the pre-flight or to a count counts only from a role whose `rolbypassrls` is true";

/** Every refusal of W8-3, as the distinctive opening of its **Stop** sentence, in the order the runbook reaches it. */
const STOP_SENTENCES: readonly string[] = [
  "**Stop** if `rolbypassrls` is false",
  "**Stop** before step 1 unless the ledger ends at `0035`",
  "**Stop** before step 1 unless step 0's instant",
  "**Stop** before step 2 unless step 1 left the ledger at `0047`",
  "**Stop** before steps 3 to 5 if the SHA differs from the merge commit",
  "**Stop** before steps 3 to 5 unless the ledger ends at `0047` and the files pending are exactly `0048` to `0054`",
  "**Stop** if it names any other file, or none",
  "**Stop** on any other answer",
];

const STEP_HEADINGS: readonly string[] = [
  "## The open gate: S0.1",
  "## The identity row",
  "## Pre-check A",
  "## Step 0: the restore point",
  "## Step 1: expand",
  "## Step 1b: the column grants",
  "## Step 2: merge",
  "## Between step 2 and step 3: the window",
  "## Pre-check C",
  "## Steps 3 to 5",
  "## After",
  "## If M18 code misbehaves under the policies",
  "## Merge note, for the coordinator",
];

const MEASURED_POLICY_LITERAL_BODY =
  "(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS \"nullif\"))";

function positionOf(text: string, fragment: string): number {
  const position = text.indexOf(fragment);
  if (position === -1) throw new Error(`not found: ${fragment}`);
  return position;
}

function expectAscending(positions: readonly number[]): void {
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
}

describe("the deploy-order runbook (W8b-14)", () => {
  it("holds the steps in order, from the open gate to the merge note", () => {
    const positions = STEP_HEADINGS.map((heading) =>
      positionOf(runbook, heading),
    );

    expectAscending(positions);
  });

  it("holds every stop condition as a sentence beginning Stop, in order", () => {
    const positions = STOP_SENTENCES.map((sentence) =>
      positionOf(flatRunbook, sentence),
    );

    expectAscending(positions);
  });

  it("opens every refusal with the bold word Stop, so none hides in prose", () => {
    const refusals =
      flatRunbook.match(/\*\*Stop\*\* (?:before|if|on)\b/g) ?? [];

    expect(refusals).toHaveLength(STOP_SENTENCES.length);
  });

  it("names the pre-flight by path, the file exists, and the file is not pasted", () => {
    const aLineOfThePreflight =
      "found.is_present = (found.kind <> 'new constraint')";

    expect(runbook).toContain(PREFLIGHT_PATH);
    expect(repositoryFileExists(PREFLIGHT_PATH)).toBe(true);
    expect(runbook).not.toContain(aLineOfThePreflight);
  });

  it("prints the identity row and its validity rule before the pre-flight is used", () => {
    expect(flatRunbook).toContain(IDENTITY_ROW);
    expect(flatRunbook).toContain(VALIDITY_RULE);
    expectAscending([
      positionOf(runbook, "## The identity row"),
      positionOf(runbook, "## Pre-check C"),
    ]);
  });

  it("carries the W8a section 5.2 block verbatim, between step 2 and step 3", () => {
    expect(runbook).toContain(WINDOW_BLOCK);
    expectAscending([
      positionOf(runbook, "## Step 2: merge"),
      positionOf(runbook, WINDOW_BLOCK),
      positionOf(runbook, "## Pre-check C"),
    ]);
  });

  it("names the pipeline's refusal, the S0.1 gate as open, and no URL", () => {
    expect(runbook).toContain("migrate:attended-pending-check <environment>");
    expect(flatRunbook).toContain(
      "refuses (exit 1) while an attended file is pending",
    );
    expect(flatRunbook).toContain("S0.1");
    expect(flatRunbook).toContain("**not met**");
    expect(runbook).not.toContain("://");
  });

  it("tells the coordinator to expect exit 1 naming 0054 alone on the test database", () => {
    const mergeNote = collapseWhitespace(
      runbook.slice(positionOf(runbook, "## Merge note, for the coordinator")),
    );

    expect(mergeNote).toContain("migrate:attended-pending-check test");
    expect(mergeNote).toContain("exit 1 naming `0054` alone");
    expect(mergeNote).toContain("lemn_conf_m18_test");
  });

  it("lists step 1b's grant sections by headings that exist in the grants runbook", () => {
    const grantsHeadings = readRepositoryFile(GRANTS_RUNBOOK_PATH)
      .split("\n")
      .filter((line) => line.startsWith("## "))
      .map((line) => line.replaceAll("`", ""));
    const step1b = textBetween(runbook, "## Step 1b:", "## Step 2:");
    const named = [...step1b.matchAll(/^- `(## [^\n]+)`$/gm)].map((match) =>
      (match[1] ?? "").replaceAll("`", ""),
    );

    expect(named).toHaveLength(5);
    for (const heading of named) {
      expect(grantsHeadings).toContain(heading);
    }
  });
});

describe("the catalogue query of the After section (W8-2)", () => {
  const catalogueSql = fencedBlocksOf(
    textBetween(
      runbook,
      "<!-- begin catalogue-check -->",
      "<!-- end catalogue-check -->",
    ),
  ).join("\n");

  it("lists the tables migration 0054 forces, read from the SQL file, and the hand-written tenant tables", () => {
    const listed = valuesListOf(catalogueSql);

    expect(sorted(listed)).toEqual(sorted(tablesForcedBy0054()));
    expect(sorted(listed)).toEqual(sorted(TENANT_TABLES));
    expect(listed).toHaveLength(27);
  });

  it("compares the policy text with the measured form, quotes doubled and case kept, for qual and with check", () => {
    const occurrences =
      catalogueSql.split(MEASURED_POLICY_LITERAL_BODY).length - 1;

    expect(occurrences).toBe(2);
  });

  it("is marked as not run, awaiting the coordinator's S3 run", () => {
    expect(flatRunbook).toContain(
      "**NOT RUN — the coordinator session runs it at S3**",
    );
  });
});
