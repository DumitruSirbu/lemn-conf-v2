import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonSessionStore } from "../src/neon-session-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { SessionStoreError } from "../src/session-store.js";
import type { SessionLookupRequest } from "../src/session-store.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import type { SentQuery } from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * `findLiveWithoutRetry` (ADR 0187 decision 3): `findLive`'s question, sent once, under the caller's deadline. The
 * driver is the recording one, under the scoped executor (a transaction of the context statement and the lookup);
 * `findLive` is the other half of every comparison, and is pinned here so that "the existing read is unchanged" is
 * something a test can fail.
 */
const ORGANIZATION = parseOrganizationId(3);
const TOKEN_HASH = "b".repeat(64);
const LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const REQUEST: SessionLookupRequest = {
  tokenHash: TOKEN_HASH,
  idleLifetimeSeconds: LIFETIMES,
};
const LIVE_ROW = {
  id: "a".repeat(21),
  email: "staff@example.test",
  role: "operator",
  is_email_verified: true,
  last_seen_ms: "1700000000000",
};
/** What Neon's driver raises when a reply has an empty body: the failure `findLive` repeats and this must not. */
const TRANSIENT_FAILURE = new SyntaxError("Unexpected end of JSON input");

/** The text with its whitespace collapsed and every parameter, `?` or `$n`, as `?`: the two spellings of one statement. */
function normalised(statement: SentQuery): string {
  return statement.text
    .replace(/\$\d+/g, "?")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function newStore(): NeonSessionStore {
  return new NeonSessionStore(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

/** The one round trip the call made: the context statement, then the lookup, and the options the driver was given. */
function theOnlyTransaction(): {
  readonly context: SentQuery;
  readonly lookup: SentQuery;
  readonly options: unknown;
} {
  const [only, ...others] = queryDriver.transactions;
  const [context, lookup, ...rest] = only?.statements ?? [];
  if (
    only === undefined ||
    others.length > 0 ||
    context === undefined ||
    lookup === undefined ||
    rest.length > 0
  ) {
    throw new Error(
      `expected one transaction of two statements, got ${String(queryDriver.transactions.length)}`,
    );
  }
  return { context, lookup, options: only.options };
}

function theOnlyStatement(): SentQuery {
  return theOnlyTransaction().lookup;
}

beforeEach(resetQueryDriver);
afterEach(() => {
  resetQueryDriver();
  vi.useRealTimers();
});

describe("findLiveWithoutRetry: what it sends", () => {
  it("sends one transaction, with the token hash, the lifetimes and the organization as parameters and no value in the text", async () => {
    answerQueryWith([]);

    await newStore().findLiveWithoutRetry(
      REQUEST,
      new AbortController().signal,
    );

    const { context, lookup } = theOnlyTransaction();
    expect(context.text).toContain("set_config('app.org_id'");
    expect(context.values).toEqual([ORGANIZATION]);
    expect(lookup.values).toEqual([
      TOKEN_HASH,
      JSON.stringify(LIFETIMES),
      ORGANIZATION,
      ORGANIZATION,
    ]);
    expect(lookup.text).not.toContain(TOKEN_HASH);
    expect(lookup.text).toContain("?::jsonb");
  });

  it("hands the caller's own signal to the driver's fetch, so a lapsed deadline reaches the request", async () => {
    answerQueryWith([]);
    const controller = new AbortController();

    await newStore().findLiveWithoutRetry(REQUEST, controller.signal);

    const { options } = theOnlyTransaction();
    expect(options).toEqual({ fetchOptions: { signal: controller.signal } });
    expect(
      (options as { fetchOptions: { signal: AbortSignal } }).fetchOptions
        .signal,
    ).toBe(controller.signal);
  });

  it("asks exactly what findLive asks, word for word, whole statement", async () => {
    answerQueryWith([]);
    await newStore().findLive(REQUEST);
    const findLiveText = normalised(theOnlyStatement());
    resetQueryDriver();
    answerQueryWith([]);

    await newStore().findLiveWithoutRetry(
      REQUEST,
      new AbortController().signal,
    );

    expect(normalised(theOnlyStatement())).toBe(findLiveText);
    expect(findLiveText).toContain(
      "interval '1 second') > now() and s.organization_id = ?::bigint and a.organization_id = ?::bigint",
    );
    expect(findLiveText).toContain("s.revoked_at is null");
    expect(findLiveText).toContain("s.absolute_expires_at > now()");
    expect(findLiveText).toContain("s.created_at >= a.password_changed_at");
  });
});

describe("findLiveWithoutRetry: what it answers", () => {
  it("answers a live session with the account as findLive does", async () => {
    answerQueryWith([LIVE_ROW]);

    const lookup = await newStore().findLiveWithoutRetry(
      REQUEST,
      new AbortController().signal,
    );

    expect(lookup).toEqual({
      kind: "live",
      account: {
        id: LIVE_ROW.id,
        email: LIVE_ROW.email,
        role: "operator",
        isEmailVerified: true,
      },
      lastSeenAt: new Date(1_700_000_000_000),
    });
  });

  it("answers none when no row is live", async () => {
    answerQueryWith([]);

    await expect(
      newStore().findLiveWithoutRetry(REQUEST, new AbortController().signal),
    ).resolves.toEqual({ kind: "none" });
  });

  it("refuses a malformed request before anything is sent", async () => {
    const failure = await rejectionOf(
      newStore().findLiveWithoutRetry(
        { ...REQUEST, tokenHash: "not-a-digest" },
        new AbortController().signal,
      ),
    );

    expect(failure).toBeInstanceOf(Error);
    expect(queryDriver.transactions).toHaveLength(0);
  });

  it("raises the store error, holding no driver error, for a row that is not a session", async () => {
    answerQueryWith([{ ...LIVE_ROW, role: "superuser" }]);

    const failure = await rejectionOf(
      newStore().findLiveWithoutRetry(REQUEST, new AbortController().signal),
    );

    expect(failure).toBeInstanceOf(SessionStoreError);
  });
});

describe("findLiveWithoutRetry: it never repeats, and findLive still does (A7a-2)", () => {
  it("sends once and raises on a transient failure", async () => {
    failQueryWith(TRANSIENT_FAILURE);

    const failure = await rejectionOf(
      newStore().findLiveWithoutRetry(REQUEST, new AbortController().signal),
    );

    expect(failure).toBeInstanceOf(SessionStoreError);
    expect(queryDriver.transactions).toHaveLength(1);
  });

  it("findLive repeats the very same failure, so the test above can fail", async () => {
    vi.useFakeTimers();
    failQueryWith(TRANSIENT_FAILURE);
    answerQueryWith([LIVE_ROW]);

    const pending = newStore().findLive(REQUEST);
    await vi.advanceTimersByTimeAsync(500);

    await expect(pending).resolves.toMatchObject({ kind: "live" });
    expect(queryDriver.transactions).toHaveLength(2);
  });
});

describe("findLive is unchanged (A7a-2)", () => {
  it("is still one statement under the context statement, sent with no options and no signal", async () => {
    answerQueryWith([]);

    await newStore().findLive(REQUEST);

    const sent = theOnlyStatement();
    expect(theOnlyTransaction().options).toBeUndefined();
    expect(sent.values).toEqual([
      TOKEN_HASH,
      JSON.stringify(LIFETIMES),
      ORGANIZATION,
      ORGANIZATION,
    ]);
    expect(normalised(sent)).toBe(
      "select a.id, a.email, a.role, (a.email_verified_at is not null) as is_email_verified, " +
        "(extract(epoch from s.last_seen_at) * 1000)::bigint::text as last_seen_ms " +
        "from account_sessions s join accounts a on a.id = s.account_id " +
        "where s.token_hash = ? and s.revoked_at is null and s.absolute_expires_at > now() " +
        "and s.created_at >= a.password_changed_at " +
        "and s.last_seen_at + ((?::jsonb ->> a.role)::double precision * interval '1 second') > now() " +
        "and s.organization_id = ?::bigint and a.organization_id = ?::bigint",
    );
  });
});

describe("findLiveWithoutRetry: the deadline", () => {
  it("sends nothing when the signal has already aborted, and rejects with its reason", async () => {
    const controller = new AbortController();
    const reason = new Error("deadline");
    controller.abort(reason);

    const failure = await rejectionOf(
      newStore().findLiveWithoutRetry(REQUEST, controller.signal),
    );

    expect(failure).toBe(reason);
    expect(queryDriver.transactions).toHaveLength(0);
  });

  it("never answers rows that arrive after the signal aborted: it rejects with the reason", async () => {
    const controller = new AbortController();
    const reason = new Error("deadline");
    queryDriver.replies.push(() => {
      controller.abort(reason);
      return Promise.resolve([LIVE_ROW]);
    });

    const failure = await rejectionOf(
      newStore().findLiveWithoutRetry(REQUEST, controller.signal),
    );

    expect(failure).toBe(reason);
  });

  it("rejects with the reason, not a store error, when the driver fails because the request was aborted", async () => {
    const controller = new AbortController();
    const reason = new Error("deadline");
    queryDriver.replies.push(() => {
      controller.abort(reason);
      return Promise.reject(
        new Error("Error connecting to database: AbortError"),
      );
    });

    const failure = await rejectionOf(
      newStore().findLiveWithoutRetry(REQUEST, controller.signal),
    );

    expect(failure).toBe(reason);
  });

  it("raises the store error, not the signal's, for a failure with no abort behind it", async () => {
    failQueryWith(new Error("the database refused"));

    const failure = await rejectionOf(
      newStore().findLiveWithoutRetry(REQUEST, new AbortController().signal),
    );

    expect(failure).toBeInstanceOf(SessionStoreError);
  });
});
