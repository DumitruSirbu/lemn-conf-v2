import { neonConfig } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { NeonSessionStore } from "../src/neon-session-store.js";
import { SessionStoreError } from "../src/session-store.js";
import type { SessionLookupRequest } from "../src/session-store.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import { rejectionOf } from "./support/rejection-of.js";

/**
 * `findLiveWithoutRetry` against the **installed** Neon driver, with only its network call replaced (`neonConfig.fetchFunction`).
 * The recording-driver tests hand the store a `sql.query` that the test itself supplies; this file asks the question they
 * cannot: does the real `neon()` function have `query`, and does a signal passed as `fetchOptions` reach the request?
 */
const TOKEN_HASH = "b".repeat(64);
const REQUEST: SessionLookupRequest = {
  tokenHash: TOKEN_HASH,
  idleLifetimeSeconds: { client: 1, operator: 2, administrator: 3 },
};
const TEXT_OID = 25;
const BOOL_OID = 16;

interface SentRequest {
  readonly url: string;
  readonly init: RequestInit;
}

const sent: SentRequest[] = [];
const originalFetchFunction: unknown = neonConfig.fetchFunction;

function useFetch(answer: (request: SentRequest) => Promise<Response>): void {
  neonConfig.fetchFunction = (url: string, init: RequestInit) => {
    const request = { url, init };
    sent.push(request);
    return answer(request);
  };
}

function neonReply(rows: readonly (readonly unknown[])[]): Response {
  const fields = [
    ["id", TEXT_OID],
    ["email", TEXT_OID],
    ["role", TEXT_OID],
    ["is_email_verified", BOOL_OID],
    ["last_seen_ms", TEXT_OID],
  ].map(([name, dataTypeID]) => ({ name, dataTypeID }));
  return new Response(
    JSON.stringify({ command: "SELECT", rowCount: rows.length, rows, fields }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

/** A fetch that never answers and rejects the way `fetch` does when its signal aborts. */
function hangUntilAborted({ init }: SentRequest): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => {
      const reason: unknown = init.signal?.reason;
      reject(reason instanceof Error ? reason : new Error("aborted"));
    });
  });
}

function sentBody(request: SentRequest | undefined): {
  query: string;
  params: unknown[];
} {
  const body = request?.init.body;
  if (typeof body !== "string")
    throw new Error("the request carried no text body");
  return JSON.parse(body) as { query: string; params: unknown[] };
}

function newStore(): NeonSessionStore {
  return new NeonSessionStore(WELL_FORMED_UNREACHABLE_VALUE);
}

beforeEach(() => {
  sent.length = 0;
});
afterEach(() => {
  neonConfig.fetchFunction = originalFetchFunction as typeof fetch;
});

describe("findLiveWithoutRetry through the installed driver", () => {
  it("sends the statement and both parameters in one request, with a signal on it", async () => {
    useFetch(() => Promise.resolve(neonReply([])));

    await expect(
      newStore().findLiveWithoutRetry(REQUEST, new AbortController().signal),
    ).resolves.toEqual({ kind: "none" });

    expect(sent).toHaveLength(1);
    const body = sentBody(sent[0]);
    expect(body.params).toEqual([
      TOKEN_HASH,
      JSON.stringify(REQUEST.idleLifetimeSeconds),
    ]);
    expect(body.query).toContain("account_sessions");
    expect(sent[0]?.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("reads a live row the driver returned", async () => {
    useFetch(() =>
      Promise.resolve(
        neonReply([
          ["a".repeat(21), "op@example.test", "operator", "t", "1700000000000"],
        ]),
      ),
    );

    const lookup = await newStore().findLiveWithoutRetry(
      REQUEST,
      new AbortController().signal,
    );

    expect(lookup).toMatchObject({
      kind: "live",
      account: { role: "operator", isEmailVerified: true },
    });
  });

  it("the signal on the request is the caller's: aborting it aborts the request in flight, and the call rejects with the reason", async () => {
    useFetch(hangUntilAborted);
    const controller = new AbortController();
    const reason = new Error("deadline");

    const pending = rejectionOf(
      newStore().findLiveWithoutRetry(REQUEST, controller.signal),
    );
    await new Promise((resume) => setTimeout(resume, 20));
    expect(sent[0]?.init.signal?.aborted).toBe(false);
    controller.abort(reason);

    expect(await pending).toBe(reason);
    expect(sent[0]?.init.signal?.aborted).toBe(true);
  });

  it("sends nothing for a signal that was aborted before the call", async () => {
    useFetch(() => Promise.resolve(neonReply([])));
    const controller = new AbortController();
    controller.abort(new Error("deadline"));

    await rejectionOf(
      newStore().findLiveWithoutRetry(REQUEST, controller.signal),
    );

    expect(sent).toHaveLength(0);
  });

  it("sends once when the reply is lost: the empty body findLive repeats is thrown here", async () => {
    useFetch(() => Promise.resolve(new Response("", { status: 200 })));

    const failure = await rejectionOf(
      newStore().findLiveWithoutRetry(REQUEST, new AbortController().signal),
    );

    expect(failure).toBeInstanceOf(SessionStoreError);
    expect(sent).toHaveLength(1);
  });

  it("findLive sends the same statement and parameters, so the comparison can fail", async () => {
    useFetch(() => Promise.resolve(neonReply([])));
    await newStore().findLive(REQUEST);
    const findLiveBody = sentBody(sent[0]);
    sent.length = 0;
    await newStore().findLiveWithoutRetry(
      REQUEST,
      new AbortController().signal,
    );
    const onceBody = sentBody(sent[0]);

    const squash = (text: string) => text.replace(/\s+/g, " ").trim();
    expect(squash(onceBody.query)).toBe(squash(findLiveBody.query));
    expect(onceBody.params).toEqual(findLiveBody.params);
    expect(sent).toHaveLength(1);
  });
});
