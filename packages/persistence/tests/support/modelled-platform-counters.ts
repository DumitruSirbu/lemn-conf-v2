import { NeonDbError } from "@neondatabase/serverless";

import { PLATFORM_WINDOW_CHECK_NAME } from "../../src/platform-rate-limit-statements.js";

/**
 * `platform_rate_limit_counters` as a model behind the mocked `neon`: it answers the three statements of
 * `NeonPlatformRateLimitStore` as the table and its checks would, so the contract runs against the store's own
 * statement text, values and reply reading. It is a model: that Postgres answers these statements this way is shown
 * only by the live suite, which runs on a database.
 *
 * Each statement is recognised by its full text, written out below and not read from the builders, so a statement that
 * drifts is an unrecognised one and the model throws, never a second fake that agrees with whatever it is sent.
 */

const UPSERT_HITS_TEXT =
  "insert into platform_rate_limit_counters as counter (bucket_key, window_start, window_end, hits) " +
  "select hit.bucket_key, hit.window_start, hit.window_end, 1 " +
  "from unnest(?::text[], ?::timestamptz[], ?::timestamptz[]) as hit (bucket_key, window_start, window_end) " +
  "order by hit.bucket_key, hit.window_start " +
  "on conflict (bucket_key, window_start) " +
  "do update set hits = counter.hits + 1, " +
  "window_end = case when counter.window_end = excluded.window_end then counter.window_end " +
  "else counter.window_start end " +
  "returning counter.bucket_key, counter.window_start, counter.hits";

const PRUNE_TEXT =
  "with expired as ( " +
  "select bucket_key, window_start from platform_rate_limit_counters " +
  "where window_end <= ?::timestamptz order by bucket_key, window_start for update " +
  "), removed as ( " +
  "delete from platform_rate_limit_counters as counter using expired " +
  "where counter.bucket_key = expired.bucket_key and counter.window_start = expired.window_start returning 1 " +
  ") select count(*)::int as removed from removed";

const TOTALS_TEXT =
  "select count(*)::int as buckets, (count(*) filter (where hits > ?))::int as above_figure, " +
  "coalesce(max(hits), 0)::int as largest_count " +
  "from platform_rate_limit_counters " +
  "where window_start = ?::timestamptz and window_end = ?::timestamptz";

const CHECK_VIOLATION = "23514";
const KEY_CHECK_NAME = "platform_rate_limit_counters_bucket_key_is_sha256";
const KEY_PATTERN = /^[0-9a-f]{64}$/;

/** One statement the store sent: its text with each interpolation as `?`, and the values in order. */
export interface ModelledCall {
  readonly text: string;
  readonly values: readonly unknown[];
}

interface StoredRow {
  readonly key: string;
  readonly startsAtMs: number;
  endsAtMs: number;
  hits: number;
}

type Reply = () => unknown;

/** The table, the statements it was sent, and the replies a test forces in front of the model's own. */
export const modelledCounters: {
  rows: Map<string, StoredRow>;
  calls: ModelledCall[];
  unexpectedUses: string[];
  forcedReplies: Reply[];
} = { rows: new Map(), calls: [], unexpectedUses: [], forcedReplies: [] };

export function resetModelledCounters(): void {
  modelledCounters.rows.clear();
  modelledCounters.calls.length = 0;
  modelledCounters.unexpectedUses.length = 0;
  modelledCounters.forcedReplies.length = 0;
}

/** The next statement fails with `error` before it runs, so nothing of it is stored. */
export function failNextStatementWith(error: unknown): void {
  // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a driver may reject with anything.
  modelledCounters.forcedReplies.push(() => Promise.reject(error));
}

/** The next statement runs, and its reply is lost: the database counted and the caller heard `error`. */
export function loseNextReplyWith(error: unknown): void {
  modelledCounters.forcedReplies.push(() => {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- a marker the model unwraps, never seen by the store.
    throw new LostReply(error);
  });
}

/** The next statement is answered with `rows` and never reaches the table. */
export function answerNextStatementWith(rows: unknown): void {
  modelledCounters.forcedReplies.push(() => Promise.resolve(rows));
}

class LostReply {
  constructor(readonly error: unknown) {}
}

/** The database's own refusal of a check, as the driver raises it. */
export function checkViolation(constraint: string): NeonDbError {
  return Object.assign(
    new NeonDbError(
      `new row for relation "platform_rate_limit_counters" violates check constraint "${constraint}"`,
    ),
    { code: CHECK_VIOLATION, constraint },
  );
}

/** `@neondatabase/serverless` with `neon` replaced by the model. Only a lone tagged statement is modelled. */
export function withModelledPlatformCounters<Module extends object>(
  original: Module,
): Module {
  const refuse = (use: string) => (): never => {
    modelledCounters.unexpectedUses.push(use);
    throw new Error(
      `the platform store used ${use}, which sends no lone statement`,
    );
  };
  return {
    ...original,
    neon: () =>
      Object.assign(statementTag, {
        transaction: refuse("sql.transaction"),
        query: refuse("sql.query"),
      }),
  };
}

function statementTag(
  strings: TemplateStringsArray,
  ...values: unknown[]
): PromiseLike<unknown> {
  const call = {
    text: strings.join("?").replace(/\s+/g, " ").trim(),
    values,
  };
  return {
    then(onFulfilled, onRejected) {
      modelledCounters.calls.push(call);
      return answerOf(call).then(onFulfilled, onRejected);
    },
  };
}

async function answerOf(call: ModelledCall): Promise<unknown> {
  const forced = modelledCounters.forcedReplies.shift();
  if (forced === undefined) return Promise.resolve(runStatement(call));
  try {
    return await forced();
  } catch (lost) {
    if (!(lost instanceof LostReply)) throw lost;
    runStatement(call);
    throw lost.error;
  }
}

function runStatement({ text, values }: ModelledCall): unknown[] {
  switch (text) {
    case UPSERT_HITS_TEXT:
      return upsertHits(values as [string[], string[], string[]]);
    case PRUNE_TEXT:
      return prune(values as [string]);
    case TOTALS_TEXT:
      return totals(values as [number, string, string]);
    default:
      throw new Error(`the model does not know this statement: ${text}`);
  }
}

function identityOf(key: string, startsAtMs: number): string {
  return `${key}@${String(startsAtMs)}`;
}

/** All or nothing, as one statement is: a refused check leaves every row as it was. */
function upsertHits([keys, starts, ends]: [
  string[],
  string[],
  string[],
]): unknown[] {
  const requested = keys
    .map((key, index) => ({
      key,
      startsAtMs: new Date(starts[index] ?? "").getTime(),
      endsAtMs: new Date(ends[index] ?? "").getTime(),
    }))
    .sort(
      (left, right) =>
        left.key.localeCompare(right.key) || left.startsAtMs - right.startsAtMs,
    );
  for (const { key, startsAtMs, endsAtMs } of requested) {
    if (!KEY_PATTERN.test(key)) throw checkViolation(KEY_CHECK_NAME);
    const stored = modelledCounters.rows.get(identityOf(key, startsAtMs));
    if (stored !== undefined && stored.endsAtMs !== endsAtMs) {
      throw checkViolation(PLATFORM_WINDOW_CHECK_NAME);
    }
  }
  return requested.map(({ key, startsAtMs, endsAtMs }) => {
    const identity = identityOf(key, startsAtMs);
    const row = modelledCounters.rows.get(identity) ?? {
      key,
      startsAtMs,
      endsAtMs,
      hits: 0,
    };
    row.hits += 1;
    modelledCounters.rows.set(identity, row);
    return {
      bucket_key: key,
      window_start: new Date(startsAtMs),
      hits: row.hits,
    };
  });
}

function prune([now]: [string]): unknown[] {
  const nowMs = new Date(now).getTime();
  const expired = [...modelledCounters.rows].filter(
    ([, row]) => row.endsAtMs <= nowMs,
  );
  for (const [identity] of expired) modelledCounters.rows.delete(identity);
  return [{ removed: expired.length }];
}

function totals([figure, startsAt, endsAt]: [
  number,
  string,
  string,
]): unknown[] {
  const held = [...modelledCounters.rows.values()].filter(
    (row) =>
      row.startsAtMs === new Date(startsAt).getTime() &&
      row.endsAtMs === new Date(endsAt).getTime(),
  );
  return [
    {
      buckets: held.length,
      above_figure: held.filter((row) => row.hits > figure).length,
      largest_count: held.reduce(
        (largest, row) => Math.max(largest, row.hits),
        0,
      ),
    },
  ];
}
