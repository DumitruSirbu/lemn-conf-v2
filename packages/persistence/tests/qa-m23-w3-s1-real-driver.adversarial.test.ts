import { neonConfig } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonPlatformRateLimitStore } from "../src/neon-platform-rate-limit-store.js";
import {
  RateLimitStoreError,
  RateLimitWindowConflictError,
} from "../src/rate-limit-store.js";
import type { RateLimitBucket } from "../src/rate-limit-store.js";
import {
  ACCEPTED_VALUES,
  FAKE_HOST,
  FAKE_PASSWORD,
  FAKE_USER,
  REFUSED_VALUES,
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";
import { hourWindowContaining } from "./support/rate-limit-store-contract.js";

/**
 * Adversarial QA of M23 W3 S1 with nothing of the driver replaced but the socket: the real `neon` builds the request,
 * numbers the parameters, encodes the arrays, reads the reply's text into values and decodes a refusal's fields, so what
 * the model of the author's tests assumes about all of that is run here. Only Postgres can answer the statement itself,
 * so each reply is scripted; what is asserted is what the store sent and how it read what came back.
 */

const WINDOW = hourWindowContaining(Date.UTC(2005, 0, 1));
const FIRST_KEY = "1".repeat(64);
const SECOND_KEY = "2".repeat(64);
const BUCKETS: readonly RateLimitBucket[] = [
  { key: FIRST_KEY, window: WINDOW },
  { key: SECOND_KEY, window: WINDOW },
];
const TEXT = 25;
const TIMESTAMPTZ = 1184;
const INT4 = 23;
const LONGER_THAN_EVERY_BACKOFF_MS = 5_000;
const COLD_START_BODY = {
  message: "Couldn't connect to compute node",
  "neon:retryable": true,
};

interface SentRequest {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly query: string;
  readonly params: readonly unknown[];
  readonly rawBody: string;
}

const sent: SentRequest[] = [];
let replies: (() => Response | Promise<Response>)[] = [];
const originalFetchFunction: unknown = neonConfig.fetchFunction;

beforeEach(() => {
  sent.length = 0;
  replies = [];
  neonConfig.fetchFunction = async (url: string, init: RequestInit) => {
    new Request(url, init);
    const rawBody = init.body as string;
    const body = JSON.parse(rawBody) as { query: string; params: unknown[] };
    sent.push({
      url,
      headers: init.headers as Record<string, string>,
      query: body.query,
      params: body.params,
      rawBody,
    });
    const reply = replies.shift();
    if (reply === undefined) throw new Error("the test scripted no reply");
    return reply();
  };
});

afterEach(() => {
  vi.useRealTimers();
  neonConfig.fetchFunction = originalFetchFunction as typeof fetch;
  vi.unstubAllEnvs();
});

function script(...next: (() => Response | Promise<Response>)[]): void {
  replies.push(...next);
}

function json(body: unknown, status = 200): () => Response {
  return () => new Response(JSON.stringify(body), { status });
}

function hitsReply(
  rows: readonly (readonly [string, string, string])[],
): () => Response {
  return json({
    command: "INSERT",
    rowCount: rows.length,
    rowAsArray: true,
    fields: [
      { name: "bucket_key", dataTypeID: TEXT },
      { name: "window_start", dataTypeID: TIMESTAMPTZ },
      { name: "hits", dataTypeID: INT4 },
    ],
    rows,
  });
}

function removedReply(removed: string): () => Response {
  return json({
    command: "SELECT",
    rowCount: 1,
    rowAsArray: true,
    fields: [{ name: "removed", dataTypeID: INT4 }],
    rows: [[removed]],
  });
}

function refusal(fields: Record<string, string>): () => Response {
  return json({ severity: "ERROR", message: "refused", ...fields }, 400);
}

function emptyBody(): Response {
  return new Response("", { status: 200 });
}

function newStore(): NeonPlatformRateLimitStore {
  return new NeonPlatformRateLimitStore(WELL_FORMED_UNREACHABLE_VALUE);
}

async function rejectionOf(pending: Promise<unknown>): Promise<unknown> {
  try {
    await pending;
  } catch (error) {
    return error;
  }
  throw new Error("the call resolved");
}

async function settledAfterBackoffs<Result>(
  pending: Promise<Result>,
): Promise<{ readonly value: Result } | { readonly error: unknown }> {
  const outcome = pending.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await vi.advanceTimersByTimeAsync(LONGER_THAN_EVERY_BACKOFF_MS);
  return outcome;
}

describe("S1 what the real driver is sent for the three calls", () => {
  it("sends one request whose parameters are the request's three columns as array literals, in the order the request gave, and nothing else", async () => {
    script(
      hitsReply([
        [FIRST_KEY, "2005-01-01 00:00:00+00", "4"],
        [SECOND_KEY, "2005-01-01 00:00:00+00", "1"],
      ]),
    );

    const counts = await newStore().recordHits(BUCKETS);

    expect(counts).toEqual([4, 1]);
    expect(sent).toHaveLength(1);
    const [request] = sent;
    expect(request?.params).toEqual([
      `{"${FIRST_KEY}","${SECOND_KEY}"}`,
      `{"${WINDOW.startsAt.toISOString()}","${WINDOW.startsAt.toISOString()}"}`,
      `{"${WINDOW.endsAt.toISOString()}","${WINDOW.endsAt.toISOString()}"}`,
    ]);
    expect(request?.query).toContain(
      "unnest($1::text[], $2::timestamptz[], $3::timestamptz[])",
    );
    expect(request?.query).not.toContain("?");
    expect(request?.headers["Neon-Connection-String"]).toBe(
      WELL_FORMED_UNREACHABLE_VALUE,
    );
  });

  it("sends a prune with the instant as its only parameter and a read with the figure and both ends, and no organization anywhere in either", async () => {
    script(
      removedReply("0"),
      json({
        command: "SELECT",
        rowCount: 1,
        rowAsArray: true,
        fields: [
          { name: "buckets", dataTypeID: INT4 },
          { name: "above_figure", dataTypeID: INT4 },
          { name: "largest_count", dataTypeID: INT4 },
        ],
        rows: [["0", "0", "0"]],
      }),
    );

    await newStore().pruneExpired(WINDOW.endsAt);
    await newStore().totalsOfWindow(WINDOW, 7);

    expect(sent.map(({ params }) => params)).toEqual([
      [WINDOW.endsAt.toISOString()],
      // The wire carries every parameter as text; Postgres reads `hits > $1` against its integer column.
      ["7", WINDOW.startsAt.toISOString(), WINDOW.endsAt.toISOString()],
    ]);
    for (const request of sent) {
      expect(request.query).not.toMatch(/organization|org_id|set_config/i);
      expect(request.rawBody).not.toMatch(/organization/i);
    }
  });

  it("sends nothing of an extra organization property on a bucket or its window: the statement is built from key and window alone", async () => {
    script(hitsReply([[FIRST_KEY, "2005-01-01 00:00:00+00", "1"]]));
    const withOrganization = {
      key: FIRST_KEY,
      organizationId: 4242,
      organization_id: 4242,
      window: { ...WINDOW, organizationId: 4242 },
    } as RateLimitBucket;

    await newStore().recordHits([withOrganization]);

    expect(sent[0]?.rawBody).not.toMatch(/4242|organization/i);
    expect(sent[0]?.headers).not.toHaveProperty("organizationId");
  });
});

describe("S1 how the store reads what the real driver hands back", () => {
  it.each([
    ["UTC with no fraction", "2005-01-01 00:00:00+00"],
    ["a session zone two hours east", "2005-01-01 02:00:00+02"],
    ["a session zone five and a half hours west", "2004-12-31 18:30:00-05:30"],
  ])(
    "takes a window start written in %s as the same instant",
    async (_label, written) => {
      script(hitsReply([[FIRST_KEY, written, "3"]]));

      expect(
        await newStore().recordHits([{ key: FIRST_KEY, window: WINDOW }]),
      ).toEqual([3]);
    },
  );

  it("takes a window start with milliseconds as the instant the request stated", async () => {
    const startsAt = new Date(Date.UTC(2005, 0, 1, 0, 0, 0, 123));
    const window = {
      startsAt,
      endsAt: new Date(startsAt.getTime() + 3_600_000),
    };
    script(hitsReply([[FIRST_KEY, "2005-01-01 00:00:00.123+00", "2"]]));

    expect(await newStore().recordHits([{ key: FIRST_KEY, window }])).toEqual([
      2,
    ]);
  });

  it("refuses a reply whose window start is a different instant than the request's, never reading it as that bucket's count", async () => {
    script(hitsReply([[FIRST_KEY, "2005-01-01 01:00:00+00", "3"]]));

    expect(
      await rejectionOf(
        newStore().recordHits([{ key: FIRST_KEY, window: WINDOW }]),
      ),
    ).toBeInstanceOf(RateLimitStoreError);
  });

  it("reads the table's window check, decoded from an HTTP 400, as the conflict error after one request and no repeat", async () => {
    script(
      refusal({
        code: "23514",
        constraint: "platform_rate_limit_counters_window_is_not_empty",
      }),
    );

    const error = await rejectionOf(newStore().recordHits(BUCKETS));

    expect(error).toBeInstanceOf(RateLimitWindowConflictError);
    expect(sent).toHaveLength(1);
  });

  it.each([
    [
      "the key check",
      {
        code: "23514",
        constraint: "platform_rate_limit_counters_bucket_key_is_sha256",
      },
    ],
    ["a missing table", { code: "42P01" }],
    ["a missing grant", { code: "42501" }],
    [
      "the organizations' window check",
      { code: "23514", constraint: "rate_limit_counters_window_is_not_empty" },
    ],
  ])(
    "reads %s as no trustworthy answer, keeps the SQLSTATE and sends once",
    async (_label, fields) => {
      script(refusal(fields));

      const error = await rejectionOf(newStore().totalsOfWindow(WINDOW, 1));

      expect(error).toBeInstanceOf(RateLimitStoreError);
      expect(error).not.toBeInstanceOf(RateLimitWindowConflictError);
      expect((error as Error).cause).toEqual({
        name: "NeonDbError",
        code: fields.code,
      });
      expect(sent).toHaveLength(1);
    },
  );

  it("repeats a hit after the proxy's retryable 500 and counts the repeat's answer", async () => {
    vi.useFakeTimers();
    script(
      json(COLD_START_BODY, 500),
      hitsReply([[FIRST_KEY, "2005-01-01 00:00:00+00", "1"]]),
    );

    const result = await settledAfterBackoffs(
      newStore().recordHits([{ key: FIRST_KEY, window: WINDOW }]),
    );

    expect(result).toEqual({ value: [1] });
    expect(sent).toHaveLength(2);
  });

  it("sends a hit once after an empty 200 body and a prune three times, because the empty reply may follow a hit that landed", async () => {
    vi.useFakeTimers();
    script(emptyBody);
    const hit = await settledAfterBackoffs(newStore().recordHits(BUCKETS));
    const hitRequests = sent.length;
    script(emptyBody, emptyBody, emptyBody);

    const prune = await settledAfterBackoffs(
      newStore().pruneExpired(WINDOW.endsAt),
    );

    expect("error" in hit && hit.error).toBeInstanceOf(RateLimitStoreError);
    expect(hitRequests).toBe(1);
    expect("error" in prune && prune.error).toBeInstanceOf(RateLimitStoreError);
    expect(sent.length - hitRequests).toBe(3);
  });

  it.each([
    [
      "a non-JSON gateway body",
      () => new Response("<html>bad gateway</html>", { status: 502 }),
    ],
    [
      "a retryable-false 500",
      json({ message: "no", "neon:retryable": false }, 500),
    ],
    ["a 200 that is not a result", json({ unexpected: true })],
  ])(
    "answers %s with the typed error after one request, for a hit",
    async (_label, reply) => {
      script(reply);

      const error = await rejectionOf(newStore().recordHits(BUCKETS));

      expect(error).toBeInstanceOf(RateLimitStoreError);
      expect(sent).toHaveLength(1);
    },
  );

  it("keeps no host, user or password of a fetch failure that quotes them, and no key", async () => {
    script(() =>
      Promise.reject(
        new TypeError(
          `fetch failed for https://${FAKE_HOST}/sql as ${FAKE_USER}:${FAKE_PASSWORD}`,
          { cause: new Error(`${FAKE_PASSWORD} ${FIRST_KEY}`) },
        ),
      ),
    );

    const error = await rejectionOf(newStore().recordHits(BUCKETS));

    expect(error).toBeInstanceOf(RateLimitStoreError);
    expect(
      markersFoundOn(error, [
        FAKE_HOST,
        FAKE_USER,
        FAKE_PASSWORD,
        FIRST_KEY,
        SECOND_KEY,
      ]),
    ).toEqual([]);
  });
});

describe("S1 the connection, from the environment and from the caller", () => {
  it.each(ACCEPTED_VALUES)(
    "queries through a $label string read from DATABASE_URL, sending it only in the connection header",
    async ({ value }) => {
      vi.stubEnv("DATABASE_URL", value);
      script(removedReply("2"));

      expect(
        await new NeonPlatformRateLimitStore().pruneExpired(WINDOW.endsAt),
      ).toBe(2);

      expect(sent[0]?.headers["Neon-Connection-String"]).toBe(value);
      expect(sent[0]?.rawBody).not.toContain(FAKE_PASSWORD);
    },
  );

  it.each(REFUSED_VALUES)(
    "refuses a $label string read from DATABASE_URL as the typed error naming nothing of it, before any request",
    async ({ value }) => {
      vi.stubEnv("DATABASE_URL", value);

      const error = await rejectionOf(
        new NeonPlatformRateLimitStore().recordHits(BUCKETS),
      );

      expect(error).toBeInstanceOf(RateLimitStoreError);
      expect(
        markersFoundOn(error, [FAKE_HOST, FAKE_USER, FAKE_PASSWORD, FIRST_KEY]),
      ).toEqual([]);
      expect(sent).toEqual([]);
    },
  );

  const withPasswordBetween = (separator: string): string =>
    `postgresql://${FAKE_USER}:${FAKE_PASSWORD}${separator}tail@${FAKE_HOST}/lemn-fake-db?sslmode=require`;

  it.each([
    ["an interior line feed", "\n"],
    ["an interior carriage return", "\r"],
    ["an interior NUL", "\u0000"],
    ["a character above U+00FF", "Ā"],
  ])(
    "refuses a DATABASE_URL with %s as the typed error, before any request, quoting nothing of it",
    async (_label, separator) => {
      vi.stubEnv("DATABASE_URL", withPasswordBetween(separator));

      const error = await rejectionOf(
        new NeonPlatformRateLimitStore().totalsOfWindow(WINDOW, 1),
      );

      expect(error).toBeInstanceOf(RateLimitStoreError);
      expect(
        markersFoundOn(error, [FAKE_HOST, FAKE_USER, FAKE_PASSWORD]),
      ).toEqual([]);
      expect(sent).toEqual([]);
    },
  );

  it.each([
    ["a Latin-1 letter", "é"],
    ["a tab", "\t"],
    ["a trailing line feed", ""],
  ])(
    "queries through a DATABASE_URL with %s, which the opener accepts, and fails with nothing of it at the socket",
    async (_label, separator) => {
      const value = `${withPasswordBetween(separator)}${separator === "" ? "\n" : ""}`;
      vi.stubEnv("DATABASE_URL", value);
      script(() => Promise.reject(new TypeError("the socket was replaced")));

      const error = await rejectionOf(
        new NeonPlatformRateLimitStore().recordHits(BUCKETS),
      );

      expect(error).toBeInstanceOf(RateLimitStoreError);
      expect(
        markersFoundOn(error, [FAKE_HOST, FAKE_USER, FAKE_PASSWORD]),
      ).toEqual([]);
    },
  );

  it("is the typed error when DATABASE_URL is not in the environment at all, with no request and nothing but names in the cause", async () => {
    vi.stubEnv("DATABASE_URL", undefined);

    const error = await rejectionOf(
      new NeonPlatformRateLimitStore().recordHits(BUCKETS),
    );

    expect(error).toBeInstanceOf(RateLimitStoreError);
    expect((error as Error).cause).toEqual({ name: "Error" });
    expect(sent).toEqual([]);
  });

  it.each([[""], ["   "]])(
    "never falls back to DATABASE_URL for a connection string handed in as %j: that is refused, and no request is sent",
    async (handedIn) => {
      vi.stubEnv("DATABASE_URL", WELL_FORMED_UNREACHABLE_VALUE);

      const error = await rejectionOf(
        new NeonPlatformRateLimitStore(handedIn).recordHits(BUCKETS),
      );

      expect(error).toBeInstanceOf(RateLimitStoreError);
      expect(sent).toEqual([]);
    },
  );

  it("uses the string handed in and not the environment's when both are well formed", async () => {
    vi.stubEnv("DATABASE_URL", ACCEPTED_VALUES[0]?.value ?? "");
    script(removedReply("0"));

    await newStore().pruneExpired(WINDOW.endsAt);

    expect(sent[0]?.headers["Neon-Connection-String"]).toBe(
      WELL_FORMED_UNREACHABLE_VALUE,
    );
  });
});
