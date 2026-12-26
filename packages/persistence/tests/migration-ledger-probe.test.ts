import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { FIRST_SEEDLESS_VERSION } from "./support/ledger-forget-floor.js";
import {
  ORGANIZATION_DEFAULT_DROP_FILE_NAME,
  assertLedgerIsComplete,
  assertNoSharedPresetPosition,
  assertRoleBypassesRowSecurity,
  ledgerLevelFindings,
  ledgerStatementFor,
  organizationDefaultFindings,
  prepareSeedReapplyOn,
  presetIndexStatements,
  repairActionFor,
  restoreDefaultStatements,
  seedReapplyStatements,
} from "./support/seed-reapply.js";
import type {
  LedgerChange,
  OrganizationColumnRow,
  ReapplySql,
  ReapplyStatement,
} from "./support/seed-reapply.js";
import { M18_TENANT_TABLES } from "./support/m18-tables.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";

// Offline on purpose, and it must stay so: the helper's atomicity is shown against a recording driver, never against a
// database (ADR 0151's standing rule; the M18 W9 plan, W9-0b.4 and .5). It imports `seed-reapply.ts`, which opens no
// connection, and never `migration-ledger-probe.ts`, which does; `live-suite-census.test.ts` would otherwise count it as
// a live file.

const TESTS_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const THIS_FILE_NAME = basename(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------------------------
// A recording driver
// ---------------------------------------------------------------------------------------------

type Row = Record<string, unknown>;

type DriverEvent =
  | {
      readonly kind: "statement";
      readonly text: string;
      readonly params: readonly unknown[];
    }
  | { readonly kind: "transaction"; readonly statements: ReapplyStatement[] };

interface RecordingDriver {
  readonly events: DriverEvent[];
  readonly sql: ReapplySql;
}

/** `readReplies` answer the statements awaited on their own, in the order they are awaited. Nothing is sent anywhere. */
function recordingDriver(readReplies: readonly Row[][]): RecordingDriver {
  const events: DriverEvent[] = [];
  const replies = [...readReplies];
  const answerNext = (): Promise<Row[]> =>
    Promise.resolve(replies.shift() ?? []);

  const tag = (strings: TemplateStringsArray, ...values: unknown[]) => {
    events.push({ kind: "statement", text: strings.join("?"), params: values });
    return answerNext();
  };
  const sql = Object.assign(tag, {
    query: (text: string, params: readonly unknown[] = []) => {
      events.push({ kind: "statement", text, params });
      return answerNext();
    },
    transaction: (
      build: (transaction: {
        query: (text: string, params?: readonly unknown[]) => ReapplyStatement;
      }) => ReapplyStatement[],
    ) => {
      const statements = build({
        query: (text, params = []) => ({ text, params }),
      });
      events.push({ kind: "transaction", statements });
      return Promise.resolve([]);
    },
  });
  return { events, sql: sql as unknown as ReapplySql };
}

const BYPASSING_OWNER: Row[] = [
  { role_name: "owner", bypasses_row_security: true },
];
const COMPLETE_LEDGER: Row[] = readMigrationFiles().map((file) => ({
  version: file.version,
  file_name: file.fileName,
}));
const NO_SHARED_POSITION: Row[] = [];
const PRECONDITIONS_HOLD = [
  BYPASSING_OWNER,
  COMPLETE_LEDGER,
  NO_SHARED_POSITION,
];

function isRead(text: string): boolean {
  return text.trim().toLowerCase().startsWith("select");
}

// ---------------------------------------------------------------------------------------------
// The check: what a recording must look like for the helper to have no strand window
// ---------------------------------------------------------------------------------------------

const FORGET_VERSIONS = readMigrationFiles()
  .map((migration) => migration.version)
  .slice(1);
const LAST_VERSION = Math.max(...FORGET_VERSIONS);

/** Every version from the file that drops the defaults up to the last file: the shortest forget the runner can heal. */
const VERSIONS_FROM_THE_DEFAULT_DROP = readMigrationFiles()
  .filter((file) => file.fileName >= ORGANIZATION_DEFAULT_DROP_FILE_NAME)
  .map((file) => file.version);

/** Hand-written, not built from `seed-reapply.ts`'s constants: the statements the break-glass runbook's after-`0055`
 *  form emits for each of the 27 tables. */
function expectedRestoreText(table: string): string {
  return `alter table public.${table} alter column organization_id set default 2`;
}

/** `0031`'s statement as the file spells it. Hand-written here and compared with the file below. */
const EXPECTED_PRESET_INDEX_TEXT =
  "create unique index if not exists presets_sort_position_unique\n" +
  "  on presets (sort_position) where sort_position is not null";
const PRESET_INDEX_VERSION = 31;

function expectedIndexStatements(change: LedgerChange): ReapplyStatement[] {
  const reRuns0031 =
    change.kind === "drop-ledger" ||
    change.versions.some((version) => version <= PRESET_INDEX_VERSION);
  return reRuns0031 ? [{ text: EXPECTED_PRESET_INDEX_TEXT, params: [] }] : [];
}

function expectedLedgerStatement(change: LedgerChange): ReapplyStatement {
  return change.kind === "drop-ledger"
    ? { text: "drop table if exists schema_migrations", params: [] }
    : {
        text: "delete from schema_migrations where version = any($1::integer[])",
        params: [change.versions],
      };
}

/**
 * Findings against a recording of the helper: empty means every write is in **one** transaction call, that call holds
 * the 27 restores, `0031`'s index when it re-runs and the ledger change and nothing else, and the three reads came first. A second call, a bare write, a
 * write before a read or a short list each leave a state a crash can strand.
 */
function strandWindowFindings(
  events: readonly DriverEvent[],
  change: LedgerChange,
): string[] {
  const findings: string[] = [];
  const transactions = events.flatMap((event) =>
    event.kind === "transaction" ? [event] : [],
  );
  const statements = events.flatMap((event) =>
    event.kind === "statement" ? [event] : [],
  );

  if (transactions.length !== 1) {
    findings.push(
      `expected exactly one transaction call, saw ${String(transactions.length)}`,
    );
  }
  for (const write of statements.filter((event) => !isRead(event.text))) {
    findings.push(`a write outside the transaction: ${write.text}`);
  }
  if (statements.filter((event) => isRead(event.text)).length !== 3) {
    findings.push("expected exactly the three precondition reads");
  }
  const firstTransactionAt = events.findIndex(
    (event) => event.kind === "transaction",
  );
  const readsAfterTheWrite = events
    .slice(firstTransactionAt + 1)
    .filter((event) => event.kind === "statement" && isRead(event.text));
  if (firstTransactionAt !== -1 && readsAfterTheWrite.length > 0) {
    findings.push("a precondition read comes after the write");
  }
  const [onlyTransaction] = transactions;
  if (transactions.length === 1 && onlyTransaction !== undefined) {
    findings.push(...transactionContentFindings(onlyTransaction, change));
  }
  return findings;
}

function transactionContentFindings(
  transaction: { readonly statements: readonly ReapplyStatement[] },
  change: LedgerChange,
): string[] {
  const expected: ReapplyStatement[] = [
    ...M18_TENANT_TABLES.map((table) => ({
      text: expectedRestoreText(table),
      params: [],
    })),
    ...expectedIndexStatements(change),
    expectedLedgerStatement(change),
  ];
  const sameStatements =
    JSON.stringify(transaction.statements) === JSON.stringify(expected);
  return sameStatements
    ? []
    : [
        `the transaction holds ${String(transaction.statements.length)} statements, not the 27 restores, 0031's index when it re-runs, and the ledger change`,
      ];
}

// ---------------------------------------------------------------------------------------------
// The helper, and sabotaged copies of it
// ---------------------------------------------------------------------------------------------

const CHANGES: readonly (readonly [string, LedgerChange])[] = [
  ["dropping the ledger", { kind: "drop-ledger" }],
  [
    "forgetting every version after the first",
    { kind: "forget", versions: FORGET_VERSIONS },
  ],
  [
    "forgetting from 0004",
    { kind: "forget", versions: FORGET_VERSIONS.slice(2) },
  ],
  [
    "forgetting only from the file that drops the defaults",
    { kind: "forget", versions: VERSIONS_FROM_THE_DEFAULT_DROP },
  ],
];

type Reapply = (sql: ReapplySql, change: LedgerChange) => Promise<void>;

async function readPreconditions(sql: ReapplySql): Promise<void> {
  await assertRoleBypassesRowSecurity(sql);
  await assertLedgerIsComplete(sql);
  await assertNoSharedPresetPosition(sql);
}

/** What the restore half of a correct transaction holds: the 27 restores and, when `0031` re-runs, its index. */
function restoresAndIndex(change: LedgerChange): ReapplyStatement[] {
  return [...restoreDefaultStatements(), ...presetIndexStatements(change)];
}

function sendAsOneTransaction(
  sql: ReapplySql,
  statements: readonly ReapplyStatement[],
): Promise<unknown> {
  return sql.transaction((transaction) =>
    statements.map(({ text, params }) => transaction.query(text, [...params])),
  );
}

/** The helper written the way D5 rejected: restore and ledger change as two transaction calls. */
const restoreThenForgetInTwoCalls: Reapply = async (sql, change) => {
  await readPreconditions(sql);
  await sendAsOneTransaction(sql, restoresAndIndex(change));
  await sendAsOneTransaction(sql, [ledgerStatementFor(change)]);
};

/** Restore in a transaction, ledger change on its own: a crash between them leaves defaults 2 and a complete ledger. */
const restoreThenBareLedgerChange: Reapply = async (sql, change) => {
  await readPreconditions(sql);
  await sendAsOneTransaction(sql, restoresAndIndex(change));
  const { text, params } = ledgerStatementFor(change);
  await sql.query(text, [...params]);
};

/** Ledger change first, on its own: a crash after it leaves defaults null and a short ledger, stranded at 0009. */
const bareLedgerChangeThenRestore: Reapply = async (sql, change) => {
  await readPreconditions(sql);
  const { text, params } = ledgerStatementFor(change);
  await sql.query(text, [...params]);
  await sendAsOneTransaction(sql, restoresAndIndex(change));
};

/** One call, but the write goes out before the preconditions are read. */
const writeBeforeThePreconditions: Reapply = async (sql, change) => {
  await sendAsOneTransaction(sql, seedReapplyStatements(change));
  await readPreconditions(sql);
};

/** One call that forgets a table's restore: a table whose default stays null while the ledger is short. */
const oneCallMissingATable: Reapply = async (sql, change) => {
  await readPreconditions(sql);
  await sendAsOneTransaction(sql, [
    ...restoreDefaultStatements().slice(1),
    ...presetIndexStatements(change),
    ledgerStatementFor(change),
  ]);
};

/** One call without `0031`'s index: shared positions then fail the heal at 0031 and strand the ledger. */
const oneCallWithoutThePresetIndex: Reapply = async (sql, change) => {
  await readPreconditions(sql);
  await sendAsOneTransaction(sql, [
    ...restoreDefaultStatements(),
    ledgerStatementFor(change),
  ]);
};

/** The index created on its own, after the transaction: the window it exists to close stays open until then. */
const presetIndexAfterTheTransaction: Reapply = async (sql, change) => {
  await readPreconditions(sql);
  await sendAsOneTransaction(sql, [
    ...restoreDefaultStatements(),
    ledgerStatementFor(change),
  ]);
  for (const { text } of presetIndexStatements(change)) await sql.query(text);
};

const SABOTAGED_COPIES: readonly (readonly [string, Reapply, string])[] = [
  [
    "restore and ledger change as two transaction calls",
    restoreThenForgetInTwoCalls,
    "expected exactly one transaction call, saw 2",
  ],
  [
    "the ledger change sent on its own after the restore",
    restoreThenBareLedgerChange,
    "a write outside the transaction: ",
  ],
  [
    "the ledger change sent on its own before the restore",
    bareLedgerChangeThenRestore,
    "a write outside the transaction: ",
  ],
  [
    "the write sent before the preconditions are read",
    writeBeforeThePreconditions,
    "a precondition read comes after the write",
  ],
  [
    "one call that leaves a table out",
    oneCallMissingATable,
    "the transaction holds 28 statements, ",
  ],
  [
    "one call without 0031's index",
    oneCallWithoutThePresetIndex,
    "the transaction holds 28 statements, ",
  ],
  [
    "0031's index sent on its own after the transaction",
    presetIndexAfterTheTransaction,
    "a write outside the transaction: create unique index",
  ],
];

async function recordingOf(
  reapply: Reapply,
  change: LedgerChange,
): Promise<DriverEvent[]> {
  const driver = recordingDriver(PRECONDITIONS_HOLD);
  await reapply(driver.sql, change);
  return driver.events;
}

describe("the seed-reapply helper sends one transaction after its three reads (W9-0b.4)", () => {
  it.each(CHANGES)(
    "sends the 27 restores, the index when 0031 re-runs and the ledger change as one call, %s",
    async (_name, change) => {
      const events = await recordingOf(prepareSeedReapplyOn, change);

      expect(strandWindowFindings(events, change)).toEqual([]);
      expect(events.map((event) => event.kind)).toEqual([
        "statement",
        "statement",
        "statement",
        "transaction",
      ]);
    },
  );

  it("reads the bypass, then the ledger, then the preset positions, and writes only afterwards", async () => {
    const events = await recordingOf(prepareSeedReapplyOn, {
      kind: "drop-ledger",
    });

    const reads = events.flatMap((event) =>
      event.kind === "statement" ? [event.text] : [],
    );
    expect(reads[0]).toContain("rolbypassrls");
    expect(reads[1]).toContain("schema_migrations");
    expect(reads[2]).toContain("sort_position");
  });

  it.each(SABOTAGED_COPIES)(
    "the check turns red for a copy of the helper with %s",
    async (_name, sabotaged, expectedFinding) => {
      const change: LedgerChange = {
        kind: "forget",
        versions: FORGET_VERSIONS,
      };

      const findings = strandWindowFindings(
        await recordingOf(sabotaged, change),
        change,
      );

      expect(
        findings.some((finding) => finding.startsWith(expectedFinding)),
      ).toBe(true);
    },
  );
});

describe("a precondition that fails sends no write", () => {
  it("refuses a role that neither bypasses row security nor is a superuser, and reads nothing further", async () => {
    const driver = recordingDriver([
      [{ role_name: "app_designs", bypasses_row_security: false }],
    ]);

    await expect(
      prepareSeedReapplyOn(driver.sql, { kind: "drop-ledger" }),
    ).rejects.toThrow(
      /app_designs neither bypasses row security nor is a superuser/,
    );

    expect(driver.events).toHaveLength(1);
  });

  it("refuses an empty role read as a role that does not bypass", async () => {
    const driver = recordingDriver([[]]);

    await expect(
      prepareSeedReapplyOn(driver.sql, { kind: "drop-ledger" }),
    ).rejects.toThrow(/neither bypasses row security/);

    expect(driver.events.every((event) => event.kind === "statement")).toBe(
      true,
    );
  });

  it("refuses two presets that share a sort position, naming it, and writes nothing", async () => {
    const driver = recordingDriver([
      BYPASSING_OWNER,
      COMPLETE_LEDGER,
      [{ sort_position: 3 }, { sort_position: 7 }],
    ]);

    await expect(
      prepareSeedReapplyOn(driver.sql, { kind: "drop-ledger" }),
    ).rejects.toThrow(/share the sort_position\(s\) 3, 7/);

    expect(driver.events.map((event) => event.kind)).toEqual([
      "statement",
      "statement",
      "statement",
    ]);
  });

  it.each([
    [
      "the last file unrecorded, as after a timed-out run",
      COMPLETE_LEDGER.slice(0, -1),
    ],
    ["a hole at 0040", COMPLETE_LEDGER.filter((row) => row["version"] !== 40)],
    [
      "a row ahead of the files",
      [
        ...COMPLETE_LEDGER,
        { version: LAST_VERSION + 1, file_name: "9999_ahead.sql" },
      ],
    ],
    ["an empty ledger", []],
  ])(
    "refuses a ledger that is not complete, %s, and writes nothing",
    async (_name, ledger) => {
      const driver = recordingDriver([BYPASSING_OWNER, ledger]);

      await expect(
        prepareSeedReapplyOn(driver.sql, {
          kind: "forget",
          versions: FORGET_VERSIONS,
        }),
      ).rejects.toThrow(/migration ledger is not complete/);

      expect(driver.events.map((event) => event.kind)).toEqual([
        "statement",
        "statement",
      ]);
    },
  );

  it.each([
    ["version 2 alone", [2]],
    ["version 36 alone, with later versions left recorded", [36]],
    [
      "the last version alone, which leaves the file that drops the defaults recorded",
      [LAST_VERSION],
    ],
    [
      "a hole in the middle",
      FORGET_VERSIONS.filter((version) => version !== 40),
    ],
    ["a suffix that stops before the last file", FORGET_VERSIONS.slice(0, -1)],
    ["nothing", []],
  ])(
    "refuses a forget that the next run could not heal: %s",
    async (_name, versions) => {
      const driver = recordingDriver(PRECONDITIONS_HOLD);

      await expect(
        prepareSeedReapplyOn(driver.sql, { kind: "forget", versions }),
      ).rejects.toThrow(
        new RegExp(
          `must be every version from some version up to ${String(LAST_VERSION)}`,
        ),
      );

      expect(driver.events).toEqual([]);
    },
  );

  it("accepts a forget that begins exactly at the file that drops the defaults", () => {
    const dropFile = readMigrationFiles().find(
      (file) => file.fileName === ORGANIZATION_DEFAULT_DROP_FILE_NAME,
    );

    expect(dropFile?.version).toBe(Math.min(...VERSIONS_FROM_THE_DEFAULT_DROP));
    expect(VERSIONS_FROM_THE_DEFAULT_DROP.at(-1)).toBe(LAST_VERSION);
    expect(
      ledgerStatementFor({
        kind: "forget",
        versions: VERSIONS_FROM_THE_DEFAULT_DROP,
      }).params,
    ).toEqual([VERSIONS_FROM_THE_DEFAULT_DROP]);
  });
});

describe("the 27 restores", () => {
  it("name every M18 tenant table once, in M18_TENANT_TABLES' order, with the break-glass form's statement", () => {
    expect(
      restoreDefaultStatements().map((statement) => statement.text),
    ).toEqual(M18_TENANT_TABLES.map(expectedRestoreText));
    expect(M18_TENANT_TABLES).toHaveLength(27);
  });

  it("never name organization_domains, a platform table that has no default", () => {
    const text = restoreDefaultStatements()
      .map((statement) => statement.text)
      .join("\n");

    expect(text).not.toContain("organization_domains");
  });
});

describe("0031's index inside the transaction", () => {
  const forgetFrom = (version: number): LedgerChange => ({
    kind: "forget",
    versions: FORGET_VERSIONS.filter((candidate) => candidate >= version),
  });

  it("is the statement 0031 spells, byte for byte", () => {
    const file = readMigrationFiles().find(
      (migration) => migration.version === PRESET_INDEX_VERSION,
    );

    expect(file?.fileName).toBe("0031_add_preset_sort_position.sql");
    expect(file?.sql).toContain(`${EXPECTED_PRESET_INDEX_TEXT};`);
    expect(presetIndexStatements({ kind: "drop-ledger" })).toEqual([
      { text: EXPECTED_PRESET_INDEX_TEXT, params: [] },
    ]);
  });

  it.each([
    ["dropping the ledger", { kind: "drop-ledger" } as LedgerChange, 1],
    ["forgetting from 0002", forgetFrom(2), 1],
    ["forgetting from 0031", forgetFrom(PRESET_INDEX_VERSION), 1],
    ["forgetting from 0032", forgetFrom(PRESET_INDEX_VERSION + 1), 0],
    ["forgetting from 0036", forgetFrom(36), 0],
  ])("is sent when %s re-runs 0031, and only then", (_name, change, count) => {
    expect(presetIndexStatements(change)).toHaveLength(count);
  });

  it("sits after the restores and before the ledger change, in the one transaction", () => {
    const texts = seedReapplyStatements(forgetFrom(2)).map(
      (statement) => statement.text,
    );

    expect(texts).toHaveLength(29);
    expect(texts[27]).toBe(EXPECTED_PRESET_INDEX_TEXT);
    expect(texts[28]).toContain("delete from schema_migrations");
  });
});

describe("repairActionFor: what a finally may do to a ledger it finds", () => {
  const files = readMigrationFiles();
  const ledgerOf = (rows: typeof files) =>
    rows.map((file) => ({ version: file.version, file_name: file.fileName }));

  it("does nothing for a complete ledger", () => {
    expect(repairActionFor(ledgerOf(files), FIRST_SEEDLESS_VERSION)).toBe(
      "nothing",
    );
  });

  it.each([
    ["through the last seed file", FIRST_SEEDLESS_VERSION - 1],
    ["through 0054", files.length - 1],
  ])(
    "runs the runner, forgetting nothing, for a clean prefix %s",
    (_name, through) => {
      expect(
        repairActionFor(
          ledgerOf(files.slice(0, through)),
          FIRST_SEEDLESS_VERSION,
        ),
      ).toBe("run-the-runner");
    },
  );

  it.each([
    ["a prefix that stops inside the seed files", ledgerOf(files.slice(0, 8))],
    ["an empty ledger", []],
    [
      "a hole at 0040, as a concurrent runner leaves one",
      ledgerOf(files.filter((file) => file.version !== 40)),
    ],
    [
      "a hole at the first seedless version with later rows recorded",
      ledgerOf(files.filter((file) => file.version !== FIRST_SEEDLESS_VERSION)),
    ],
    [
      "a row ahead of the files",
      [
        ...ledgerOf(files),
        { version: files.length + 1, file_name: "9999.sql" },
      ],
    ],
    [
      "a renamed file",
      ledgerOf(files.slice(0, 40)).map((row) =>
        row.version === 40 ? { ...row, file_name: "0040_renamed.sql" } : row,
      ),
    ],
  ])("refuses %s", (_name, ledger) => {
    expect(repairActionFor(ledger, FIRST_SEEDLESS_VERSION)).toBe("refuse");
  });
});

// ---------------------------------------------------------------------------------------------
// The two comparators the live arms end with
// ---------------------------------------------------------------------------------------------

const CLEAN_COLUMNS: OrganizationColumnRow[] = [
  ...TENANT_TABLES.map((table_name) => ({ table_name, has_default: false })),
  { table_name: "organization_domains", has_default: false },
];

describe("organizationDefaultFindings", () => {
  it("finds nothing when the 28 tenant tables carry the column and none has a default", () => {
    expect(organizationDefaultFindings(CLEAN_COLUMNS)).toEqual([]);
  });

  it("reports a tenant table that still has a default", () => {
    const rows = CLEAN_COLUMNS.map((row) =>
      row.table_name === "csp_reports" ? { ...row, has_default: true } : row,
    );

    expect(organizationDefaultFindings(rows)).toEqual([
      "csp_reports: organization_id still has a default",
    ]);
  });

  it("reports a tenant table the catalogue lacks, so a wrong schema reads as 28 missing rather than 28 clean", () => {
    expect(organizationDefaultFindings([])).toHaveLength(28);
    expect(
      organizationDefaultFindings(
        CLEAN_COLUMNS.filter((row) => row.table_name !== "designs"),
      ),
    ).toEqual(["designs: no organization_id column in the catalogue"]);
  });

  it("reports a table with the column that is neither a tenant nor a platform table", () => {
    expect(
      organizationDefaultFindings([
        ...CLEAN_COLUMNS,
        { table_name: "twenty_ninth", has_default: false },
      ]),
    ).toEqual([
      "twenty_ninth: organization_id on a table that is not a tenant table",
    ]);
  });
});

describe("ledgerLevelFindings", () => {
  const completeLedger = readMigrationFiles().map((file) => ({
    version: file.version,
    file_name: file.fileName,
  }));

  it("finds nothing for a ledger that records every file on disk", () => {
    expect(ledgerLevelFindings(completeLedger)).toEqual([]);
  });

  it("reports each file the ledger lacks", () => {
    const lastFileName = readMigrationFiles().at(-1)?.fileName;

    expect(ledgerLevelFindings(completeLedger.slice(0, -1))).toEqual([
      `${lastFileName ?? "no file"}: not recorded in the ledger`,
    ]);
    expect(ledgerLevelFindings([])).toHaveLength(completeLedger.length);
  });

  it("reports a recorded version that has no file", () => {
    expect(
      ledgerLevelFindings([
        ...completeLedger,
        { version: LAST_VERSION + 1, file_name: "9999_synthesised.sql" },
      ]),
    ).toEqual(["9999_synthesised.sql: recorded, but no such file on disk"]);
  });
});

// ---------------------------------------------------------------------------------------------
// W9-0b.5: every reapply goes through the helper
// ---------------------------------------------------------------------------------------------

const GUARDED_CALLEES = [
  "forgetAppliedMigrations",
  "dropMigrationLedger",
  "prepareSeedReapply",
  "prepareSeedReapplyOn",
] as const;

/**
 * The call sites of the ledger-touching helpers, by file, written out by hand. Counts are exact on purpose: a new
 * `forgetAppliedMigrations(…, [2])` in a file already listed must turn this red as surely as one in a new file.
 *
 * `prepareSeedReapply` is the only way to re-run a seed file: the bootstrap arm and both configuration-repository files.
 * The raw `forgetAppliedMigrations` callers forget from 0036 only (gap, concurrent and truncated arms), where nothing seeds a tenant table. `dropMigrationLedger` no longer exists: dropping the ledger is
 * `prepareSeedReapply`'s `drop-ledger` change, and the name stays watched so a function re-added under it is counted.
 */
const EXPECTED_CALL_SITES: Readonly<
  Record<string, Readonly<Record<string, number>>>
> = {
  "migrate.test.ts": { forgetAppliedMigrations: 3, prepareSeedReapply: 1 },
  "neon-configuration-repository.adversarial.test.ts": {
    prepareSeedReapply: 2,
  },
  "neon-configuration-repository.revision-migration.test.ts": {
    prepareSeedReapply: 1,
  },
  "support/migration-ledger-probe.ts": { prepareSeedReapplyOn: 1 },
};

/**
 * The exports of `seed-reapply.ts` that carry a ledger statement or the restores. A site could send them itself, with
 * no guarded callee and no ledger SQL of its own, so every reference outside the defining module is counted too (an
 * import is not a reference). `migrate.test.ts` sends `seedReapplyStatements` in the atomicity arm, followed by a
 * forced error; `migration-ledger-probe.ts` holds the forget's text for `forgetAppliedMigrations`.
 */
const GUARDED_REFERENCES = [
  "DROP_LEDGER_SQL",
  "FORGET_VERSIONS_SQL",
  "ledgerStatementFor",
  "restoreDefaultStatements",
  "seedReapplyStatements",
] as const;
const DEFINING_MODULE_NAME = "support/seed-reapply.ts";
const EXPECTED_REFERENCES: Readonly<
  Record<string, Readonly<Record<string, number>>>
> = {
  "migrate.test.ts": { seedReapplyStatements: 1 },
  "support/migration-ledger-probe.ts": { FORGET_VERSIONS_SQL: 1 },
};

/** The only modules that write the ledger as SQL text: `migrate.test.ts` holds the append-only rule's sample statements. */
const EXPECTED_LEDGER_WRITERS = [
  "migrate.test.ts",
  "support/migration-ledger-probe.ts",
  "support/seed-reapply.ts",
];

const LEDGER_WRITE =
  /\b(?:delete\s+from|drop\s+table(?:\s+if\s+exists)?|truncate(?:\s+table)?|update)\s+(?:only\s+)?(?:"?public"?\s*\.\s*)?"?schema_migrations\b/i;

interface ParsedTestFile {
  readonly name: string;
  readonly source: ts.SourceFile;
}

function parsedTestFiles(): ParsedTestFile[] {
  return readdirSync(TESTS_DIRECTORY, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".ts"))
    .map((path) => path.split("\\").join("/"))
    .filter((name) => name !== THIS_FILE_NAME)
    .sort()
    .map((name) => ({
      name,
      source: ts.createSourceFile(
        name,
        readFileSync(join(TESTS_DIRECTORY, name), "utf8"),
        ts.ScriptTarget.Latest,
        true,
      ),
    }));
}

function visit(node: ts.Node, onNode: (node: ts.Node) => void): void {
  onNode(node);
  ts.forEachChild(node, (child) => {
    visit(child, onNode);
  });
}

function calleeName(call: ts.CallExpression): string | undefined {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return undefined;
}

function callCounts(file: ParsedTestFile): Record<string, number> {
  const counts: Record<string, number> = {};
  visit(file.source, (node) => {
    const name = ts.isCallExpression(node) ? calleeName(node) : undefined;
    if (
      name !== undefined &&
      (GUARDED_CALLEES as readonly string[]).includes(name)
    ) {
      counts[name] = (counts[name] ?? 0) + 1;
    }
  });
  return counts;
}

function sqlTextOf(node: ts.Node): string | undefined {
  if (
    ts.isStringLiteralLike(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddle(node) ||
    ts.isTemplateTail(node)
  ) {
    return node.text;
  }
  return undefined;
}

function referenceCounts(file: ParsedTestFile): Record<string, number> {
  const counts: Record<string, number> = {};
  visit(file.source, (node) => {
    const isReference =
      ts.isIdentifier(node) &&
      !ts.isImportSpecifier(node.parent) &&
      (GUARDED_REFERENCES as readonly string[]).includes(node.text);
    if (isReference) counts[node.text] = (counts[node.text] ?? 0) + 1;
  });
  return counts;
}

function writesTheLedgerAsText(file: ParsedTestFile): boolean {
  let writes = false;
  visit(file.source, (node) => {
    const text = sqlTextOf(node);
    if (text !== undefined && LEDGER_WRITE.test(text)) writes = true;
  });
  return writes;
}

describe("every reapply of the ledger goes through the helper (W9-0b.5)", () => {
  const files = parsedTestFiles();

  it("reads the whole test tree, so an empty scan cannot pass", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.map((file) => file.name)).toEqual(
      expect.arrayContaining(Object.keys(EXPECTED_CALL_SITES)),
    );
  });

  it("finds the callers of the ledger helpers at exactly the hand-written sites, counted", () => {
    const found = Object.fromEntries(
      files
        .map((file) => [file.name, callCounts(file)] as const)
        .filter(([, counts]) => Object.keys(counts).length > 0),
    );

    expect(found).toEqual(EXPECTED_CALL_SITES);
  });

  it("finds the references to the ledger statements and restores at exactly the hand-written sites, counted", () => {
    const found = Object.fromEntries(
      files
        .filter((file) => file.name !== DEFINING_MODULE_NAME)
        .map((file) => [file.name, referenceCounts(file)] as const)
        .filter(([, counts]) => Object.keys(counts).length > 0),
    );

    expect(found).toEqual(EXPECTED_REFERENCES);
  });

  it("finds no module writing the ledger as SQL text beyond the hand-written ones", () => {
    expect(
      files.filter(writesTheLedgerAsText).map((file) => file.name),
    ).toEqual(EXPECTED_LEDGER_WRITERS);
  });

  it("is live: a call to a ledger helper in a synthetic file is counted", () => {
    const synthetic: ParsedTestFile = {
      name: "synthetic.test.ts",
      source: ts.createSourceFile(
        "synthetic.test.ts",
        'import { FORGET_VERSIONS_SQL } from "./seed-reapply.js";\n' +
          "await forgetAppliedMigrations(url, [2]);\n" +
          "await neon(url).query(FORGET_VERSIONS_SQL, [[2]]);\n" +
          "await sql`delete from schema_migrations`;\n" +
          "// dropMigrationLedger(url)\n",
        ts.ScriptTarget.Latest,
        true,
      ),
    };

    expect(callCounts(synthetic)).toEqual({ forgetAppliedMigrations: 1 });
    expect(referenceCounts(synthetic)).toEqual({ FORGET_VERSIONS_SQL: 1 });
    expect(writesTheLedgerAsText(synthetic)).toBe(true);
  });
});
