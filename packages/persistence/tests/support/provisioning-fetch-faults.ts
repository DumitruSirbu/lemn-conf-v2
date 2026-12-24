import { neonConfig } from "@neondatabase/serverless";

import type { FailureKind } from "./provisioning-contract.js";

/**
 * Faults for the provisioning role's own requests, made at the driver's network call so that the real driver, the real
 * executor and the real store all run. Only a request that carries a transaction, on the connection string handed to
 * `installProvisioningFaults`, is touched; every other request (the owner's, the application role's, the role's own
 * reads) passes through. Nothing here logs or compares a request's headers except to match the connection, and nothing
 * keeps one: the header holds the connection string.
 *
 * What a fault does to the next such transaction:
 * - `failAtStatement(index, kind)` replaces statement `index` of the batch (the executor's context statement is not
 *   counted) with one that raises, so the statements before it have run and must roll back; `network` fails before the
 *   request is sent, so nothing reaches the database.
 * - `dropNextReply()` lets the request commit, and answers the caller with an empty body, the reply the retry policy
 *   would repeat. A request that a failure replaced does not use it up.
 * - `holdBatchesUntil(count)` makes each transaction wait until `count` of them have arrived, then lets them go together.
 */

const CONNECTION_HEADER = "Neon-Connection-String";
const CONTEXT_STATEMENTS = 1;

interface WireStatement {
  readonly query: string;
  readonly params: readonly unknown[];
}

interface WireTransaction {
  readonly queries: readonly WireStatement[];
}

const RAISING_STATEMENTS: Readonly<
  Record<Exclude<FailureKind, "network">, WireStatement>
> = {
  "guard-abort": { query: "select power(0, -1)", params: [] },
  "unique-violation": {
    query:
      "do $$ begin raise exception 'planted' using errcode = '23505'; end $$",
    params: [],
  },
};

/** One transaction the provisioning connection sent: the organization its context statement names and its length. */
export interface SentBatch {
  readonly organizationId: number;
  readonly statementCount: number;
}

interface Barrier {
  /** Counts one arrival and waits until the expected number has come. */
  arrive(): Promise<void>;
}

export interface ProvisioningFaults {
  failAtStatement(index: number, kind: FailureKind): void;
  dropNextReply(kind?: LostReply): void;
  holdBatchesUntil(count: number): void;
  /** Every transaction the provisioning connection sent, attempts that failed before the network included. */
  readonly sentBatches: readonly SentBatch[];
  /** How many replies were dropped after the request committed. */
  droppedReplies(): number;
  restore(): void;
}

export type LostReply = "empty-reply" | "cold-start-refusal";

interface PlannedFailure {
  readonly index: number;
  readonly kind: FailureKind;
}

export function installProvisioningFaults(
  provisioningUrl: string,
): ProvisioningFaults {
  const original: unknown = neonConfig.fetchFunction;
  const sentBatches: SentBatch[] = [];
  let failure: PlannedFailure | undefined;
  let lostReply: LostReply | undefined;
  let barrier: Barrier | undefined;
  let droppedReplyCount = 0;

  neonConfig.fetchFunction = async (url: string, init: RequestInit) => {
    const transaction = transactionOn(provisioningUrl, init);
    if (transaction === undefined) return fetch(url, init);
    sentBatches.push(describeBatch(transaction));
    await barrier?.arrive();
    const planned = failure;
    failure = undefined;
    if (planned?.kind === "network") throw new TypeError("fetch failed");
    if (planned !== undefined) {
      return fetch(url, withStatementReplaced(init, transaction, planned));
    }
    const response = await fetch(url, init);
    return lostReply === undefined
      ? response
      : await dropped(response, takeLostReply());
  };

  function takeLostReply(): LostReply {
    const kind = lostReply ?? "empty-reply";
    lostReply = undefined;
    droppedReplyCount += 1;
    return kind;
  }

  return {
    failAtStatement: (index, kind) => {
      failure = { index, kind };
    },
    dropNextReply: (kind = "empty-reply") => {
      lostReply = kind;
    },
    holdBatchesUntil: (count) => {
      barrier = newBarrier(count, () => {
        barrier = undefined;
      });
    },
    sentBatches,
    droppedReplies: () => droppedReplyCount,
    restore: () => {
      neonConfig.fetchFunction = original as typeof fetch;
    },
  };
}

function transactionOn(
  provisioningUrl: string,
  init: RequestInit,
): WireTransaction | undefined {
  const headers = init.headers as Record<string, string> | undefined;
  if (headers?.[CONNECTION_HEADER] !== provisioningUrl) return undefined;
  const body = JSON.parse(init.body as string) as Partial<WireTransaction>;
  return body.queries === undefined ? undefined : { queries: body.queries };
}

function describeBatch({ queries }: WireTransaction): SentBatch {
  return {
    organizationId: Number(queries[0]?.params[0]),
    statementCount: queries.length - CONTEXT_STATEMENTS,
  };
}

function withStatementReplaced(
  init: RequestInit,
  { queries }: WireTransaction,
  { index, kind }: PlannedFailure,
): RequestInit {
  if (kind === "network") throw new Error("a network failure replaces nothing");
  const position = index + CONTEXT_STATEMENTS;
  if (position >= queries.length) {
    throw new RangeError("the batch has no statement at that position");
  }
  const replaced = queries.map((statement, at) =>
    at === position ? RAISING_STATEMENTS[kind] : statement,
  );
  return { ...init, body: JSON.stringify({ queries: replaced }) };
}

/** The request has committed: its reply is read and thrown away, and the caller is given a reply that says nothing. */
async function dropped(response: Response, kind: LostReply): Promise<Response> {
  await response.text();
  return kind === "empty-reply"
    ? new Response("", { status: 200 })
    : new Response(
        JSON.stringify({
          message: "Couldn't connect to compute node",
          "neon:retryable": true,
        }),
        { status: 500 },
      );
}

/** One-shot: once `expected` transactions have come and gone together, a later one is held no more. */
function newBarrier(expected: number, onReleased: () => void): Barrier {
  let arrived = 0;
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    arrive(): Promise<void> {
      arrived += 1;
      if (arrived >= expected) {
        onReleased();
        release();
      }
      return released;
    },
  };
}
