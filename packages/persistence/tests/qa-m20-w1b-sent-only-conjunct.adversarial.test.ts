import { INITIAL_REQUEST_STATUS } from "@lemnaria/configurator-domain";
import type {
  StaffKitchenQuery,
  StaffKitchenVisibility,
} from "@lemnaria/configurator-domain";
import { describe, expect, it, vi } from "vitest";

import { markSeenStatement } from "../src/kitchen-change-statements.js";
import { NeonStaffKitchenReader } from "../src/neon-staff-kitchen-reader.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import type { StatementListBuilder } from "../src/scoped-executor.js";
import {
  addNoteStatement,
  saveStatusStatement,
  sessionStatementInputOf,
  statusFactsStatement,
  unhideStatement,
} from "../src/staff-kitchen-actions-statements.js";
import {
  staffKitchenListStatement,
  staffKitchenNotesStatement,
  staffKitchenStatement,
} from "../src/staff-kitchen-statements.js";
import {
  answerTransactionWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import { prepareStaffAuditRecord } from "../src/staff-audit-store.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * M20 Q5, W1 second slice, QA of claim (d): the one conjunct `(d.sent_at is not null or <bound>::boolean)` is in every
 * statement that reaches one kitchen (eight places in seven statements), sits right after the visibility test it
 * narrows, and is bound true for `sent-or-owned` and false for `sent-only`. The existing statement tests pin the value
 * for the reader's two statements and for `sent-or-owned` only; this table covers each place under both visibilities, so
 * a statement that drops the conjunct, binds the other value, or has it twice fails here by its name.
 */

const ORGANIZATION = parseOrganizationId(424_242);
const DESIGN_ID = "D".repeat(21);
const SESSION = {
  sessionTokenHash: "a".repeat(64),
  idleLifetimeSeconds: { client: 1, operator: 1, administrator: 1 },
};
const AUDIT = prepareStaffAuditRecord({
  ...SESSION,
  entry: { action: "kitchen-seen", detail: {} },
  designId: DESIGN_ID,
  subjectAccountId: null,
} as never);

const VISIBILITIES: readonly StaffKitchenVisibility[] = [
  "sent-or-owned",
  "sent-only",
];

const ALIASED_VISIBILITY =
  "(d.sent_at is not null or d.account_id is not null)";
const BARE_VISIBILITY = "(sent_at is not null or account_id is not null)";
const ALIASED_CONJUNCT = /and \(d\.sent_at is not null or \$(\d+)::boolean\)/g;
const BARE_CONJUNCT = /and \(sent_at is not null or \$(\d+)::boolean\)/g;

function listQuery(overrides: Partial<StaffKitchenQuery>): StaffKitchenQuery {
  return { segment: "sent", status: null, search: null, page: 1, ...overrides };
}

interface Site {
  readonly name: string;
  readonly build: (
    visibility: StaffKitchenVisibility,
  ) => StatementListBuilder<RecordedStatement>;
  /** What must stand immediately before each aliased conjunct, and how many there are of them. */
  readonly aliasedAfter: string;
  readonly aliasedCount: number;
  /** The unhide's update names no alias; its conjunct follows the bare test. */
  readonly bareCount: number;
}

const SITES: readonly Site[] = [
  ...(["sent", "drafts", "all"] as const).map(
    (segment): Site => ({
      name: `the list's matching rows, segment ${segment}`,
      build: (visibility) => (scope) => [
        staffKitchenListStatement(scope, listQuery({ segment }), visibility),
      ],
      aliasedAfter: "end)",
      aliasedCount: 1,
      bareCount: 0,
    }),
  ),
  {
    name: "the list with every filter set",
    build: (visibility) => (scope) => [
      staffKitchenListStatement(
        scope,
        listQuery({
          segment: "all",
          status: "closed",
          search: "ana",
          page: 3,
          onlyChanged: true,
        }),
        visibility,
      ),
    ],
    aliasedAfter: "end)",
    aliasedCount: 1,
    bareCount: 0,
  },
  {
    name: "the one-kitchen read",
    build: (visibility) => (scope) => [
      staffKitchenStatement(scope, DESIGN_ID, visibility),
    ],
    aliasedAfter: ALIASED_VISIBILITY,
    aliasedCount: 1,
    bareCount: 0,
  },
  {
    name: "the note's kitchen",
    build: (visibility) => (scope) => [
      addNoteStatement(scope, {
        noteId: "n".repeat(21),
        designId: DESIGN_ID,
        text: "hello",
        session: SESSION,
        visibility,
      }),
    ],
    aliasedAfter: ALIASED_VISIBILITY,
    aliasedCount: 1,
    bareCount: 0,
  },
  {
    name: "the status save's kitchen",
    build: (visibility) => (scope) => [
      saveStatusStatement(scope, {
        designId: DESIGN_ID,
        status: "contacted" as never,
        expectedStored: INITIAL_REQUEST_STATUS as never,
        session: SESSION,
        visibility,
      }),
    ],
    aliasedAfter: ALIASED_VISIBILITY,
    aliasedCount: 1,
    bareCount: 0,
  },
  {
    name: "the status facts' kitchen",
    build: (visibility) => (scope) => [
      statusFactsStatement(
        scope,
        DESIGN_ID,
        sessionStatementInputOf(SESSION),
        visibility,
      ),
    ],
    aliasedAfter: ALIASED_VISIBILITY,
    aliasedCount: 1,
    bareCount: 0,
  },
  {
    name: "the unhide's kitchen and its update",
    build: (visibility) => (scope) => [
      unhideStatement(scope, DESIGN_ID, visibility),
    ],
    aliasedAfter: ALIASED_VISIBILITY,
    aliasedCount: 1,
    bareCount: 1,
  },
  {
    name: "the seen mark's kitchen",
    build: (visibility) => (scope) => [
      markSeenStatement(scope, {
        designId: DESIGN_ID,
        displayedRevision: "2",
        audit: AUDIT,
        visibility,
      }),
    ],
    aliasedAfter: ALIASED_VISIBILITY,
    aliasedCount: 1,
    bareCount: 0,
  },
];

function squashed(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

async function statementOf(
  site: Site,
  visibility: StaffKitchenVisibility,
): Promise<{ readonly text: string; readonly values: readonly unknown[] }> {
  const [statement] = await statementsBuiltUnder(
    ORGANIZATION,
    site.build(visibility),
  );
  if (statement === undefined) throw new Error(`${site.name} built nothing`);
  return { text: squashed(statement.numberedText), values: statement.values };
}

function boundValuesOf(
  text: string,
  conjunct: RegExp,
  values: readonly unknown[],
): readonly unknown[] {
  return [...text.matchAll(conjunct)].map(([, placeholder]) => {
    const position = Number(placeholder) - 1;
    expect(position).toBeGreaterThanOrEqual(0);
    expect(position).toBeLessThan(values.length);
    return values[position];
  });
}

describe("the sent-only conjunct, in every statement that reaches one kitchen", () => {
  it.each(SITES.map((site) => [site.name, site] as const))(
    "%s holds the conjunct the stated number of times, in the stated place",
    async (_name, site) => {
      for (const visibility of VISIBILITIES) {
        const { text } = await statementOf(site, visibility);

        expect(text.match(ALIASED_CONJUNCT) ?? []).toHaveLength(
          site.aliasedCount,
        );
        expect(text.match(BARE_CONJUNCT) ?? []).toHaveLength(site.bareCount);
        expect(text).toContain(
          `${site.aliasedAfter} and (d.sent_at is not null or $`,
        );
        if (site.bareCount > 0) {
          expect(text).toMatch(
            new RegExp(
              `${BARE_VISIBILITY.replace(/[()]/g, "\\$&")} and \\(sent_at is not null or \\$\\d+::boolean\\) returning id`,
            ),
          );
        }
      }
    },
  );

  it.each(SITES.map((site) => [site.name, site] as const))(
    "%s binds true for sent-or-owned and false for sent-only, at every place, by placeholder position",
    async (_name, site) => {
      const owned = await statementOf(site, "sent-or-owned");
      const sentOnly = await statementOf(site, "sent-only");

      const ownedBound = [
        ...boundValuesOf(owned.text, ALIASED_CONJUNCT, owned.values),
        ...boundValuesOf(owned.text, BARE_CONJUNCT, owned.values),
      ];
      const sentOnlyBound = [
        ...boundValuesOf(sentOnly.text, ALIASED_CONJUNCT, sentOnly.values),
        ...boundValuesOf(sentOnly.text, BARE_CONJUNCT, sentOnly.values),
      ];

      expect(ownedBound).toEqual(
        Array.from({ length: site.aliasedCount + site.bareCount }, () => true),
      );
      expect(sentOnlyBound).toEqual(
        Array.from({ length: site.aliasedCount + site.bareCount }, () => false),
      );
    },
  );

  it.each(SITES.map((site) => [site.name, site] as const))(
    "%s differs between the two visibilities in the bound conjunct values and in nothing else",
    async (_name, site) => {
      const owned = await statementOf(site, "sent-or-owned");
      const sentOnly = await statementOf(site, "sent-only");

      expect(sentOnly.text).toBe(owned.text);
      expect(sentOnly.values).toHaveLength(owned.values.length);
      const differing = owned.values
        .map((value, index) => [value, sentOnly.values[index], index] as const)
        .filter(([ownedValue, sentOnlyValue]) => ownedValue !== sentOnlyValue);
      expect(differing.map(([ownedValue]) => ownedValue)).toEqual(
        Array.from({ length: site.aliasedCount + site.bareCount }, () => true),
      );
      expect(differing.map(([, sentOnlyValue]) => sentOnlyValue)).toEqual(
        Array.from({ length: site.aliasedCount + site.bareCount }, () => false),
      );
    },
  );

  it("leaves the notes' statement without the conjunct, so what keeps a note of an unsent kitchen unread is the reader", async () => {
    const [notes] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      staffKitchenNotesStatement(scope, DESIGN_ID),
    ]);

    expect(squashed(notes?.numberedText ?? "")).not.toContain(
      "sent_at is not null",
    );
  });
});

describe("the reader under sent-only, where the notes' statement has no conjunct", () => {
  const AN_UNSENT_KITCHENS_NOTE = {
    id: "note-0",
    body: "LEAK-OF-AN-UNSENT-KITCHEN",
    created_ms: "1790000000000",
    author_id: "S".repeat(21),
    author_email: "staff@example.test",
    author_name: "Staff",
  };

  it("answers none, and carries none of the notes the second statement returned, when the kitchen's statement finds no row", async () => {
    resetQueryDriver();
    answerTransactionWith([[], [], [AN_UNSENT_KITCHENS_NOTE]]);
    const reader = new NeonStaffKitchenReader(
      openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
    );

    const reading = await reader.readOne(DESIGN_ID, "sent-only");

    expect(reading).toStrictEqual({ kind: "none" });
    expect(JSON.stringify(reading)).not.toContain("LEAK");
    expect(queryDriver.transactions).toHaveLength(1);
  });
});
