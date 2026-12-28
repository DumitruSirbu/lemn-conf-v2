import { describe, expect, it } from "vitest";

import { INITIAL_REQUEST_STATUS } from "@lemnaria/configurator-domain";
import type { StaffKitchenQuery } from "@lemnaria/configurator-domain";

import {
  contactSubmissionByClientRequestIdStatement,
  latestSentReferenceStatement,
  markNotifiedStatement,
  upsertContactSubmissionStatement,
} from "../src/contact-submission-statements.js";
import { judgeSubmission } from "../src/contact-submission-store.js";
import {
  claimDigestDayStatement,
  claimedDayStatement,
  listDigestEligibleStatement,
  markSeenStatement,
  recordDigestedStatement,
} from "../src/kitchen-change-statements.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { staffAuditPageStatement } from "../src/staff-audit-statements.js";
import { staffAuditInsertStatement } from "../src/neon-staff-audit-store.js";
import {
  addNoteStatement,
  saveStatusStatement,
  statusFactsStatement,
  unhideStatement,
  sessionStatementInputOf,
} from "../src/staff-kitchen-actions-statements.js";
import {
  staffChangedCountStatement,
  staffKitchenListStatement,
  staffKitchenNotesStatement,
  staffKitchenStatement,
} from "../src/staff-kitchen-statements.js";
import { prepareStaffAuditRecord } from "../src/staff-audit-store.js";
import { aDesignSubmission } from "./support/contact-submission-fixtures.js";
import type { StatementListBuilder } from "../src/scoped-executor.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * M18 W5, QA: the statement rule of plan section 5.2, checked as a rule over every statement the five stores build and
 * not as a list of clauses. Each table that holds a tenant's rows, wherever a statement names it (a `from`, a `join`,
 * an `update`, an `insert`, in a sub-select, a CTE or a lateral), must be matched by one
 * `organization_id = <the scope's>` conjunct of its alias, and an `on conflict` must name its target and guard its
 * `do update`. Counting the conjuncts against the references makes a statement that scopes one `designs d` and forgets
 * the other fail, which a search for the word does not.
 */

/** A value no other bound value of these statements can equal, so a placeholder holding it is the organization. */
const ORGANIZATION = parseOrganizationId(424_242);

const TENANT_TABLES = [
  "contact_submissions",
  "contact_submission_views",
  "designs",
  "accounts",
  "account_sessions",
  "presets",
  "design_request_states",
  "design_staff_seen",
  "design_notes",
  "staff_audit_events",
  "staff_change_digest_rounds",
  "staff_change_digest_entries",
];
const SQL_WORDS_AFTER_A_TABLE = new Set([
  "on",
  "where",
  "left",
  "right",
  "inner",
  "cross",
  "join",
  "set",
  "returning",
  "using",
  "group",
  "order",
  "limit",
  "offset",
  "as",
  "union",
  "values",
  "select",
  "on conflict",
  "not",
  "and",
  "or",
]);
/** The conflict targets of the keys `0052` promoted and of the keys that stay; a target never goes missing. */
const CONFLICT_TARGETS = [
  "design_id",
  "organization_id, client_request_id",
  "organization_id, day_key",
  "organization_id, day_key, design_id",
];

/**
 * The floor under the tenant-table references the statements hold in all. A reading that stopped recognising the
 * statements' syntax finds none or few, and a rule that checks each of nothing passes; the statements held well over
 * this when it was set, so a drop below it means the reading broke, not that statements were removed.
 */
const MINIMUM_TENANT_REFERENCES = 50;
/** The same floor under the `on conflict` targets read: the stores' upserts and claims are at least this many. */
const MINIMUM_CONFLICT_TARGETS = 5;

const SESSION = {
  sessionTokenHash: "a".repeat(64),
  idleLifetimeSeconds: { client: 1, operator: 1, administrator: 1 },
};
const DESIGN_ID = "D".repeat(21);
const NOW_ISO = "2026-10-27T05:00:00.000Z";

interface TableReference {
  readonly table: string;
  readonly alias: string;
}

interface Reading {
  readonly references: TableReference[];
  readonly insertsWithoutOrganizationColumn: string[];
  readonly insertCount: number;
  readonly conflictsWithoutTarget: number;
  readonly conflictTargets: string[];
  readonly doUpdatesWithoutGuard: number;
  readonly unscopedAliases: string[];
  readonly unanchoredAliases: string[];
  readonly organizationMentions: number;
}

/** The statement's text with every placeholder that holds the organization written as `:org`, lower case, one line. */
function organizationNormalised(statement: RecordedStatement): string {
  let text = statement.numberedText;
  statement.values.forEach((value, index) => {
    if (value === ORGANIZATION) {
      const placeholder = `$${String(index + 1)}`;
      text = text.replace(
        new RegExp(`\\${placeholder}(?![0-9])(::bigint)?`, "g"),
        ":org",
      );
    }
  });
  return text.replace(/\s+/g, " ").toLowerCase();
}

function referencesIn(text: string): TableReference[] {
  const tables = TENANT_TABLES.join("|");
  const pattern = new RegExp(
    `\\b(?:from|join|update)\\s+(${tables})\\b(?:\\s+as)?(?:\\s+([a-z_][a-z0-9_]*))?`,
    "g",
  );
  return [...text.matchAll(pattern)].map((match) => {
    const [, table = "", next = ""] = match;
    return {
      table,
      alias: next === "" || SQL_WORDS_AFTER_A_TABLE.has(next) ? table : next,
    };
  });
}

function predicateCount(text: string, alias: string, table: string): number {
  const own = `${alias}\\.organization_id`;
  const qualified = [
    new RegExp(`\\b${own} = :org`, "g"),
    new RegExp(`:org = ${own}`, "g"),
    // Correlated to a sibling alias of the same statement, which is itself judged by this rule.
    new RegExp(`\\b${own} = (?!${alias}\\.)[a-z_]+\\.organization_id`, "g"),
    // Counted, and then the test asks that only the one deliberate foreign read uses it.
    new RegExp(`\\b${own} <> :org`, "g"),
  ];
  const unqualified =
    alias === table
      ? [
          new RegExp(`(?<![\\w.])organization_id = :org`, "g"),
          new RegExp(`${table}\\.organization_id = :org`, "g"),
        ]
      : [];
  return [...qualified, ...unqualified].reduce(
    (sum, pattern) => sum + (text.match(pattern)?.length ?? 0),
    0,
  );
}

/** Whether the alias is compared to the scope's organization itself, and not only to another alias. */
function isComparedToOrganization(
  text: string,
  alias: string,
  table: string,
): boolean {
  const own = `${alias}\\.organization_id`;
  const patterns = [
    new RegExp(`\\b${own} = :org`),
    new RegExp(`:org = ${own}`),
    new RegExp(`\\b${own} <> :org`),
  ];
  if (alias === table) {
    patterns.push(new RegExp(`(?<![\\w.])organization_id = :org`));
  }
  return patterns.some((pattern) => pattern.test(text));
}

/** The other aliases whose `organization_id` the alias is set equal to, in either order. */
function correlatedAliasesOf(text: string, alias: string): string[] {
  const written = [
    ...text.matchAll(
      new RegExp(
        `\\b${alias}\\.organization_id = ([a-z_]+)\\.organization_id`,
        "g",
      ),
    ),
    ...text.matchAll(
      new RegExp(
        `\\b([a-z_]+)\\.organization_id = ${alias}\\.organization_id`,
        "g",
      ),
    ),
  ];
  return written
    .map(([, other = ""]) => other)
    .filter((other) => other !== alias);
}

/** Whether the alias, or any alias reached through its correlations, is compared to the organization itself. */
function reachesOrganization(
  text: string,
  alias: string,
  tableOf: ReadonlyMap<string, string>,
): boolean {
  const visited = new Set<string>();
  const pending = [alias];
  while (pending.length > 0) {
    const current = pending.pop() ?? "";
    if (visited.has(current)) continue;
    visited.add(current);
    if (isComparedToOrganization(text, current, tableOf.get(current) ?? "")) {
      return true;
    }
    pending.push(...correlatedAliasesOf(text, current));
  }
  return false;
}

/** The aliases a statement reads with `<> :org`: another organization's rows, on purpose. */
function foreignReadsIn(statement: RecordedStatement): string[] {
  const text = organizationNormalised(statement);
  return [...text.matchAll(/\b([a-z_]+)\.organization_id <> :org/g)].map(
    ([, alias = ""]) => alias,
  );
}

function readingOf(statement: RecordedStatement): Reading {
  const text = organizationNormalised(statement);
  const references = referencesIn(text);
  const inserts = [
    ...text.matchAll(/insert into ([a-z_]+)(?: as [a-z_]+)? \(([^)]*)\)/g),
  ];
  const conflicts = [
    ...text.matchAll(/on conflict(?: \(([^)]*)\))? do (nothing|update)/g),
  ];
  const aliases = new Map<string, { refs: number; table: string }>();
  for (const { table, alias } of references) {
    const held = aliases.get(alias);
    aliases.set(alias, { refs: (held?.refs ?? 0) + 1, table });
  }
  const unscopedAliases = [...aliases.entries()]
    .filter(
      ([alias, { refs, table }]) => predicateCount(text, alias, table) < refs,
    )
    .map(([alias, { table }]) => `${table} ${alias}`);
  const tableOf = new Map(
    [...aliases.entries()].map(([alias, { table }]) => [alias, table]),
  );
  const unanchoredAliases = [...tableOf.entries()]
    .filter(([alias]) => !reachesOrganization(text, alias, tableOf))
    .map(([alias, table]) => `${table} ${alias}`);
  return {
    references,
    insertsWithoutOrganizationColumn: inserts
      .filter(([, , columns = ""]) => !columns.includes("organization_id"))
      .map(([, table = ""]) => table),
    insertCount: inserts.length,
    conflictsWithoutTarget: conflicts.filter(
      ([, target]) => target === undefined,
    ).length,
    conflictTargets: conflicts.flatMap(([, target]) =>
      target === undefined ? [] : [target.replace(/\s+/g, " ")],
    ),
    doUpdatesWithoutGuard: conflicts.filter(
      ([, target = "", action]) =>
        action === "update" &&
        !target.startsWith("organization_id") &&
        !/do update .*organization_id = excluded\.organization_id/.test(text),
    ).length,
    unscopedAliases,
    unanchoredAliases,
    organizationMentions: (text.match(/:org/g) ?? []).length,
  };
}

/** A statement of the given text whose first placeholder holds the organization, read as the rule reads the stores'. */
function aStatementReading(numberedText: string): Reading {
  return readingOf({
    text: numberedText,
    numberedText,
    values: [ORGANIZATION],
  });
}

const LIST_QUERIES: StaffKitchenQuery[] = [
  { segment: "sent", status: null, search: null, page: 1 },
  { segment: "sent", status: "new", search: "ana", page: 2, onlyChanged: true },
  { segment: "drafts", status: null, search: "x", page: 1 },
  { segment: "all", status: null, search: null, page: 1, onlyChanged: true },
] as StaffKitchenQuery[];

const AUDIT = prepareStaffAuditRecord({
  ...SESSION,
  entry: { action: "kitchen-seen", detail: {} },
  designId: DESIGN_ID,
  subjectAccountId: null,
} as never);
const NOTE_SESSION = SESSION as never;

const SUBMISSION = aDesignSubmission("c".repeat(21));
const JUDGED = judgeSubmission(SUBMISSION);

async function builtStatements(): Promise<
  readonly (readonly [string, RecordedStatement])[]
> {
  const named: [string, StatementListBuilder<RecordedStatement>][] = [
    [
      "contact: lookUp",
      (s) => [
        contactSubmissionByClientRequestIdStatement(s, {
          clientRequestId: "x".repeat(21),
          payloadDigest: "a".repeat(64),
        } as never),
      ],
    ],
    [
      "contact: sent reference",
      (s) => [
        latestSentReferenceStatement(s, {
          designId: DESIGN_ID,
          revision: "3",
        } as never),
      ],
    ],
    [
      "contact: mark notified",
      (s) => [markNotifiedStatement(s, "x".repeat(21))],
    ],
    [
      "contact: upsert",
      (s) => [
        upsertContactSubmissionStatement(s, {
          submission: SUBMISSION,
          snapshotJson: JUDGED.snapshotJson,
          reference: "LM-AAAAAAAA",
        }),
      ],
    ],
    ["staff: changed count", (s) => [staffChangedCountStatement(s)]],
    [
      "staff: one kitchen",
      (s) => [staffKitchenStatement(s, DESIGN_ID, "sent-or-owned")],
    ],
    ["staff: notes", (s) => [staffKitchenNotesStatement(s, DESIGN_ID)]],
    ...LIST_QUERIES.map(
      (query, index): [string, StatementListBuilder<RecordedStatement>] => [
        `staff: list ${String(index)}`,
        (s) => [staffKitchenListStatement(s, query, "sent-or-owned")],
      ],
    ),
    [
      "actions: add note",
      (s) => [
        addNoteStatement(s, {
          noteId: "n".repeat(21),
          designId: DESIGN_ID,
          text: "hello",
          session: NOTE_SESSION,
          visibility: "sent-or-owned",
        }),
      ],
    ],
    [
      "actions: save status",
      (s) => [
        saveStatusStatement(s, {
          designId: DESIGN_ID,
          status: "contacted" as never,
          expectedStored: INITIAL_REQUEST_STATUS as never,
          session: NOTE_SESSION,
          visibility: "sent-or-owned",
        }),
      ],
    ],
    [
      "actions: save status, none stored",
      (s) => [
        saveStatusStatement(s, {
          designId: DESIGN_ID,
          status: "contacted" as never,
          expectedStored: null,
          session: NOTE_SESSION,
          visibility: "sent-or-owned",
        }),
      ],
    ],
    [
      "actions: unhide",
      (s) => [unhideStatement(s, DESIGN_ID, "sent-or-owned")],
    ],
    [
      "actions: status facts",
      (s) => [
        statusFactsStatement(
          s,
          DESIGN_ID,
          sessionStatementInputOf(NOTE_SESSION),
          "sent-or-owned",
        ),
      ],
    ],
    ["audit: insert", (s) => [staffAuditInsertStatement(s, AUDIT)]],
    [
      "audit: page",
      (s) => [
        staffAuditPageStatement(
          s,
          {
            actorAccountId: "a".repeat(21),
            action: "kitchen-seen",
            occurredFrom: new Date(0),
            occurredBefore: new Date(1e12),
            page: 2,
          },
          "sent-or-owned",
        ),
      ],
    ],
    [
      "change: mark seen",
      (s) => [
        markSeenStatement(s, {
          designId: DESIGN_ID,
          displayedRevision: "2",
          audit: AUDIT,
          visibility: "sent-or-owned",
        }),
      ],
    ],
    ["change: claim", (s) => [claimDigestDayStatement(s, "2026-10-27")]],
    ["change: read-back", (s) => [claimedDayStatement(s, "2026-10-27")]],
    [
      "change: eligible",
      (s) => [
        listDigestEligibleStatement(s, {
          nowIso: NOW_ISO,
          windowMilliseconds: 1000,
          stoppingStatuses: ["done"],
        }),
      ],
    ],
    [
      "change: record",
      (s) => [
        recordDigestedStatement(s, {
          roundId: "2026-10-27",
          designIds: [DESIGN_ID],
          revisions: ["2"],
        }),
      ],
    ],
  ];
  const built: (readonly [string, RecordedStatement])[] = [];
  for (const [name, build] of named) {
    const [statement] = await statementsBuiltUnder(ORGANIZATION, build);
    if (statement === undefined) throw new Error(`${name} built nothing`);
    built.push([name, statement]);
  }
  return built;
}

describe("M18 W5 statement rule, over every statement the five stores build", () => {
  it("scopes every reference to a tenant table by the scope's organization, one conjunct for each reference", async () => {
    const built = await builtStatements();
    const unscoped = built
      .map(([name, statement]) => [name, readingOf(statement)] as const)
      .filter(([, reading]) => reading.unscopedAliases.length > 0)
      .map(
        ([name, reading]) => `${name}: ${reading.unscopedAliases.join(", ")}`,
      );

    expect(unscoped).toEqual([]);
  });

  it("ties every scoped alias to the organization itself: a chain of correlations from it ends at an `organization_id = :org` conjunct", async () => {
    const unanchored = (await builtStatements()).flatMap(([name, statement]) =>
      readingOf(statement).unanchoredAliases.map(
        (alias) => `${name}: ${alias}`,
      ),
    );

    expect(unanchored).toEqual([]);
  });

  it("is not vacuous: every statement names at least one tenant table or inserts into one", async () => {
    const namingNone = (await builtStatements())
      .filter(([, statement]) => {
        const reading = readingOf(statement);
        return reading.references.length + reading.insertCount === 0;
      })
      .map(([name]) => name);

    expect(namingNone).toEqual([]);
  });

  it("is not vacuous: every statement binds the organization at least once", async () => {
    const bindingNone = (await builtStatements())
      .filter(
        ([, statement]) => readingOf(statement).organizationMentions === 0,
      )
      .map(([name]) => name);

    expect(bindingNone).toEqual([]);
  });

  it("is not vacuous: the statements hold many references to tenant tables in all", async () => {
    const total = (await builtStatements()).reduce(
      (sum, [, statement]) => sum + readingOf(statement).references.length,
      0,
    );

    expect(total).toBeGreaterThanOrEqual(MINIMUM_TENANT_REFERENCES);
  });

  it("names organization_id in the column list of every insert, and binds the organization in the statement", async () => {
    for (const [name, statement] of await builtStatements()) {
      const reading = readingOf(statement);
      expect(reading.insertsWithoutOrganizationColumn, name).toEqual([]);
      if (reading.insertCount > 0) {
        expect(
          reading.organizationMentions,
          `${name} binds the organization`,
        ).toBeGreaterThanOrEqual(reading.insertCount);
      }
    }
  });

  it("reads another organization's rows with <> nowhere: the digest's count of foreign entries went with the old keys", async () => {
    const foreign: string[] = [];
    for (const [name, statement] of await builtStatements()) {
      foreign.push(
        ...foreignReadsIn(statement).map((alias) => `${name}:${alias}`),
      );
    }

    expect(foreign).toEqual([]);
  });

  it("never sends an on conflict without its target, and scopes every do update by the organization: in the target or by a guard", async () => {
    const targets: string[] = [];
    for (const [name, statement] of await builtStatements()) {
      const reading = readingOf(statement);
      expect(reading.conflictsWithoutTarget, `${name} is targetless`).toBe(0);
      expect(
        reading.doUpdatesWithoutGuard,
        `${name} has an unguarded do update`,
      ).toBe(0);
      targets.push(...reading.conflictTargets);
    }
    expect(targets.length).toBeGreaterThanOrEqual(MINIMUM_CONFLICT_TARGETS);
    for (const target of targets) expect(CONFLICT_TARGETS).toContain(target);
  });

  it("can fail: the same reading flags a statement with one conjunct taken out, and one with a targetless conflict", async () => {
    const claim = (await builtStatements()).find(
      ([name]) => name === "change: record",
    )?.[1];
    if (claim === undefined) throw new Error("no statement to mutate");
    const text = claim.numberedText;
    const withoutFirstPredicate = text.replace(
      /(where\s+r\.organization_id = )\$\d+(::bigint)?/,
      "$1r.organization_id",
    );
    const weakened: RecordedStatement = {
      ...claim,
      numberedText: withoutFirstPredicate,
    };
    const targetless: RecordedStatement = {
      ...claim,
      numberedText: text.replace(/on conflict \([^)]*\)/, "on conflict"),
    };

    expect(readingOf(claim).unscopedAliases).toEqual([]);
    expect(readingOf(weakened).unscopedAliases.length).toBeGreaterThan(0);
    expect(readingOf(targetless).conflictsWithoutTarget).toBe(1);
  });

  it("can fail: the same reading flags a foreign read, and a do update on a target without the organization and no guard", () => {
    const foreignRead = {
      text: "",
      numberedText:
        "select 1 from staff_change_digest_entries x where x.organization_id <> $1::bigint",
      values: [ORGANIZATION],
    };
    const unguarded =
      "insert into design_staff_seen (organization_id, design_id) select $1::bigint, 'a' on conflict (design_id) do update set seen_revision = 1";
    const composite = unguarded.replace(
      "on conflict (design_id)",
      "on conflict (organization_id, design_id)",
    );

    expect(foreignReadsIn(foreignRead)).toEqual(["x"]);
    expect(aStatementReading(unguarded).doUpdatesWithoutGuard).toBe(1);
    expect(aStatementReading(composite).doUpdatesWithoutGuard).toBe(0);
  });

  it("can fail: two aliases correlated only to each other pass the count of conjuncts and are flagged by the chain to the organization", () => {
    const circular = aStatementReading(
      "select 1 from designs x join accounts y on x.organization_id = y.organization_id" +
        " and y.organization_id = x.organization_id",
    );
    const anchored = aStatementReading(
      "select 1 from designs x join accounts y on x.organization_id = $1::bigint" +
        " and y.organization_id = x.organization_id",
    );

    expect(circular.unscopedAliases).toEqual([]);
    expect(circular.unanchoredAliases).toEqual(["designs x", "accounts y"]);
    expect(anchored.unanchoredAliases).toEqual([]);
  });
});
