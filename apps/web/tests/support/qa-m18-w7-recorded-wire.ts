import { vi } from "vitest";

import { queriesOf } from "./scoped-executor-wire";
import type { WireQuery } from "./scoped-executor-wire";

/**
 * What a job sent through the global `fetch`, with each statement's bound values kept. `installJobWire` records the
 * statements' text only; the statement lists of M18 W7 C1.2 also need the values, because a store wired to the wrong
 * listed organization names `organization_id` in its text all the same.
 */
export interface RecordedRequest {
  /** Whether the request was one `sql.transaction` batch. A plain query is a statement sent with no scoped executor. */
  readonly isBatch: boolean;
  readonly queries: readonly WireQuery[];
}

export interface RecordedBatch extends RecordedRequest {
  /** The organization the batch's context statement set, as text. */
  readonly organization: string;
  /** The statements after the context, the guard and the echo: what the job itself sent. */
  readonly jobStatements: readonly WireQuery[];
}

const JOB_STATEMENTS_START = 3;

/**
 * Wraps the `fetch` that `installJobWire` stubbed, so every request it answers is also recorded. Call it after
 * `installJobWire`, in the test that installed it; the caller's `afterEach` unstubs globals.
 */
export function recordRequests(): RecordedRequest[] {
  const requests: RecordedRequest[] = [];
  const answering = globalThis.fetch;
  vi.stubGlobal("fetch", (input: unknown, init?: RequestInit) => {
    if (String(input) === SQL_ENDPOINT) requests.push(requestOf(init));
    return answering(input as Request | string, init);
  });
  return requests;
}

const SQL_ENDPOINT = "https://api.invalid/sql";

function requestOf(init: RequestInit | undefined): RecordedRequest {
  const { queries, isBatch } = queriesOf(init);
  return { isBatch, queries };
}

/** The recorded batches, each with the organization its context statement named. */
export function batchesOf(
  requests: readonly RecordedRequest[],
): RecordedBatch[] {
  return requests.map((request) => ({
    ...request,
    organization: String(request.queries[0]?.params[0]),
    jobStatements: request.queries.slice(JOB_STATEMENTS_START),
  }));
}
