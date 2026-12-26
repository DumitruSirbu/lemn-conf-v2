import { describe, expect, it } from "vitest";

import {
  PLATFORM_WINDOW_CHECK_NAME,
  prunePlatformExpiredStatement,
  totalsOfPlatformWindowStatement,
  upsertPlatformHitsStatement,
} from "../src/platform-rate-limit-statements.js";
import {
  pruneExpiredStatement,
  totalsOfWindowStatement,
  upsertHitsStatement,
} from "../src/rate-limit-statements.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

const KEY = "a".repeat(64);
const START = "2026-10-08T21:00:00.000Z";
const END = "2026-10-09T21:00:00.000Z";

const UPSERT = upsertPlatformHitsStatement(recordedStatement, {
  keys: [KEY],
  starts: [START],
  ends: [END],
});
const PRUNE = prunePlatformExpiredStatement(recordedStatement, END);
const TOTALS = totalsOfPlatformWindowStatement(recordedStatement, {
  startsAt: START,
  endsAt: END,
  figure: 5,
});

const STATEMENTS: readonly [string, RecordedStatement][] = [
  ["the upsert", UPSERT],
  ["the prune", PRUNE],
  ["the totals read", TOTALS],
];

/** The statement with its whitespace gathered, so a change of words fails and a change of layout does not. */
function normalised({ text }: RecordedStatement): string {
  return text.replace(/\s+/g, " ").trim();
}

/** What may never be in a statement on the platform's table: another table, an organization, a context. */
function namesAnythingButThePlatformTable(text: string): string[] {
  const forbidden: [string, RegExp][] = [
    ["the organizations' counter table", /\brate_limit_counters\b/],
    ["an organization", /organization/i],
    ["the row-security context", /app\.org_id|set_config/],
    ["the designs table", /\bdesigns\b/],
  ];
  return forbidden
    .filter(([, pattern]) => pattern.test(text))
    .map(([name]) => name);
}

describe.each(STATEMENTS)(
  "%s on the platform's counter",
  (_label, statement) => {
    it("names platform_rate_limit_counters and no organization, context or other table", () => {
      const text = normalised(statement);

      expect(text).toMatch(/\bplatform_rate_limit_counters\b/);
      expect(namesAnythingButThePlatformTable(text)).toEqual([]);
    });

    it("carries no organization among its values", () => {
      expect(
        statement.values.map((value) => JSON.stringify(value)).join(" "),
      ).not.toMatch(/organization/i);
    });
  },
);

describe("the statements' own checks, proved on the organizations' statements", () => {
  it("fails on the organizations' upsert, prune and totals read, which name their table and organization", () => {
    const organizationScope = {
      organizationId: 3,
      sql: recordedStatement,
      isRetry: false,
    } as never;
    const organizations: RecordedStatement[] = [
      upsertHitsStatement(organizationScope, {
        keys: [KEY],
        starts: [START],
        ends: [END],
      }),
      pruneExpiredStatement(organizationScope, END),
      totalsOfWindowStatement(organizationScope, {
        startsAt: START,
        endsAt: END,
        figure: 5,
      }),
    ];

    for (const statement of organizations) {
      expect(namesAnythingButThePlatformTable(normalised(statement))).toEqual([
        "the organizations' counter table",
        "an organization",
      ]);
    }
  });
});

describe("the upsert", () => {
  const upsert = normalised(UPSERT);

  it("takes its rows in key order, then start, and keeps the primary key's conflict target", () => {
    expect(upsert).toContain(
      "order by hit.bucket_key, hit.window_start on conflict (bucket_key, window_start)",
    );
  });

  it("states that a different end ends the row's window, so the table's own check fails the whole statement", () => {
    expect(upsert).toContain(
      "window_end = case when counter.window_end = excluded.window_end then counter.window_end else counter.window_start end",
    );
  });

  it("counts by one and keeps the end column in its insert", () => {
    expect(upsert).toContain("(bucket_key, window_start, window_end, hits)");
    expect(upsert).toContain("hits = counter.hits + 1");
  });

  it("has no guard after the update: every conflicting row is counted, whoever wrote it", () => {
    expect(upsert).not.toMatch(/do update set .* where /);
    expect(upsert).toMatch(
      /end returning counter\.bucket_key, counter\.window_start, counter\.hits$/,
    );
  });

  it("sends the three columns as its only values, in the order the unnest reads them", () => {
    expect(UPSERT.values).toEqual([[KEY], [START], [END]]);
  });
});

describe("the prune", () => {
  const prune = normalised(PRUNE);

  it("locks the expired rows by key, then start, as a hit does, and waits for none that is locked away", () => {
    expect(prune).toContain("order by bucket_key, window_start for update");
    expect(prune).not.toMatch(/skip locked|nowait/);
  });

  it("expires a window from its end on, by the instant given", () => {
    expect(prune).toContain("where window_end <= ?::timestamptz");
    expect(PRUNE.values).toEqual([END]);
  });

  it("deletes exactly the rows it locked, by key and start", () => {
    expect(prune).toContain(
      "using expired where counter.bucket_key = expired.bucket_key and counter.window_start = expired.window_start returning 1",
    );
  });
});

describe("the totals read", () => {
  const totals = TOTALS;

  it("chooses the rows of exactly one window, by its start and its end", () => {
    expect(normalised(totals)).toContain(
      "where window_start = ?::timestamptz and window_end = ?::timestamptz",
    );
    expect(totals.values).toEqual([5, START, END]);
  });
});

describe("the constraint the store reads as a window conflict", () => {
  it("is the one migration 0058 gives the check on window_end, spelled as the plan fixes it", () => {
    expect(PLATFORM_WINDOW_CHECK_NAME).toBe(
      "platform_rate_limit_counters_window_is_not_empty",
    );
  });
});
