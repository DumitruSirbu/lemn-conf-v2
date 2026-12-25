import { neonConfig } from "@neondatabase/serverless";

/**
 * The installed Neon driver with only its network call replaced: the real `neon()` builds each request, numbers its
 * parameters and decodes the reply, so what is asserted is what a store really sends. Every request lands in one ordered
 * log, and a test pushes the calls that do not go through the driver (a directory stub) into the same log, so an order
 * across connections can be asserted. A request's headers carry the connection string, so the log keeps none of them; a
 * test that must see which string a request was sent over asks `connectionStringOfTheLastRequest`, and uses fake values.
 */

/** One request the driver sent: a lone statement, or the statements of one transaction in order. */
export interface SentRequest {
  readonly kind: "query" | "transaction";
  readonly statements: readonly SentStatement[];
}

export interface SentStatement {
  readonly text: string;
  readonly params: readonly unknown[];
}

/** What the log holds: a request, or a call a test stub recorded (`directory`). */
export type LogEntry = SentRequest | { readonly kind: "directory" };

export const TEXT_OID = 25;
export const BOOL_OID = 16;
export const INT8_OID = 20;

export type Field = readonly [name: string, dataTypeId: number];

/** One statement's reply: rows as the wire gives them, every value as text (a boolean as `t` or `f`). */
export interface ScriptedResult {
  readonly fields: readonly Field[];
  readonly rows: readonly (readonly (string | null)[])[];
}

export const NO_ROWS: ScriptedResult = { fields: [], rows: [] };

export type Responder = (request: SentRequest) => Response | Promise<Response>;

export const requestLog: LogEntry[] = [];

/** The driver's own requests in the log, in order: what a test stub recorded is left out. */
export function driverRequests(): SentRequest[] {
  return requestLog.filter(
    (entry): entry is SentRequest => entry.kind !== "directory",
  );
}
const script: Responder[] = [];
let lastConnectionString: string | undefined;
const originalFetchFunction: unknown = neonConfig.fetchFunction;

export function resetScriptedFetch(): void {
  requestLog.length = 0;
  requestSignals.length = 0;
  script.length = 0;
  lastConnectionString = undefined;
}

/** The connection string the driver put in the last request's header. */
export function connectionStringOfTheLastRequest(): string | undefined {
  return lastConnectionString;
}

/** What each request's `signal` was, in the order sent: `undefined` for a request the driver was given no signal for. */
export const requestSignals: (AbortSignal | undefined)[] = [];

/**
 * Replaces the driver's network call. A request that was given a signal is ended with the signal's reason when it aborts,
 * as a real `fetch` is, unless the test says its transport ignores the abort (`honoursAbort: false`): the transport then
 * answers when its responder does, and the caller's own deadline is what ends the wait.
 */
export function installScriptedFetch({
  honoursAbort = true,
}: { readonly honoursAbort?: boolean } = {}): void {
  neonConfig.fetchFunction = async (url: string, init: RequestInit) => {
    new Request(url, init);
    lastConnectionString = (init.headers as Record<string, string>)[
      "Neon-Connection-String"
    ];
    const request = requestOf(init.body as string);
    requestLog.push(request);
    requestSignals.push(init.signal ?? undefined);
    const responder = script.shift();
    if (responder === undefined) throw new Error("the test scripted no reply");
    const answer = Promise.resolve(responder(request));
    return honoursAbort && init.signal
      ? Promise.race([answer, abortedWith(init.signal)])
      : answer;
  };
}

function abortedWith(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    const rejectWithReason = (): void => {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a signal's reason may be anything.
      reject(signal.reason);
    };
    if (signal.aborted) {
      rejectWithReason();
      return;
    }
    signal.addEventListener("abort", rejectWithReason, {
      once: true,
    });
  });
}

export function restoreFetch(): void {
  neonConfig.fetchFunction = originalFetchFunction as typeof fetch;
}

/** Queues what the next requests are answered with, in order. */
export function answerWith(...next: Responder[]): void {
  script.push(...next);
}

/** A lone statement answered with rows. */
export function rowsReply(result: ScriptedResult): Responder {
  return () => json(resultJson(result));
}

/** A transaction answered with a result for each statement; the executor's context statement is answered for it. */
export function transactionReply(
  ...results: readonly ScriptedResult[]
): Responder {
  return () =>
    json({
      results: [
        resultJson({ fields: [["set_config", TEXT_OID]], rows: [["3"]] }),
        ...results.map(resultJson),
      ],
    });
}

/** What Postgres's own refusal looks like over HTTP: status 400 with the fields of the error. */
export function refusalReply(fields: Record<string, string>): Responder {
  return () => json({ severity: "ERROR", message: "refused", ...fields }, 400);
}

/** The proxy's answer to a query it could not route to a suspended compute. */
export function coldStartReply(): Responder {
  return () =>
    json(
      { message: "Couldn't connect to compute node", "neon:retryable": true },
      500,
    );
}

export function emptyBodyReply(): Responder {
  return () => new Response("", { status: 200 });
}

/** A request that is never answered: only an abort of its signal, if the transport honours one, ends it. */
export function neverAnswers(): Responder {
  return () => new Promise<Response>(() => undefined);
}

/** A request that is answered as `responder` answers, but only after `milliseconds` on the (possibly faked) clock. */
export function answersAfter(
  milliseconds: number,
  responder: Responder,
): Responder {
  return (request) =>
    new Promise<Response>((resolve) => {
      setTimeout(() => {
        resolve(responder(request));
      }, milliseconds);
    });
}

/** A request that is answered with a failure only after the caller has stopped waiting for it. */
export function failsLater(milliseconds: number, failure: unknown): Responder {
  return () =>
    new Promise<Response>((_resolve, reject) => {
      setTimeout(() => {
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a transport may fail with anything.
        reject(failure);
      }, milliseconds);
    });
}

/** A request that never reached an answer: the way `fetch` fails when the network does. */
export function networkFailure(): Responder {
  return () => {
    throw new TypeError("fetch failed");
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function resultJson({ fields, rows }: ScriptedResult): unknown {
  return {
    command: "SELECT",
    rowCount: rows.length,
    rows,
    fields: fields.map(([name, dataTypeID]) => ({ name, dataTypeID })),
  };
}

interface WireStatement {
  readonly query: string;
  readonly params: readonly unknown[];
}

function requestOf(body: string): SentRequest {
  const parsed = JSON.parse(body) as
    | WireStatement
    | { readonly queries: readonly WireStatement[] };
  if ("queries" in parsed) {
    return { kind: "transaction", statements: parsed.queries.map(statementOf) };
  }
  return { kind: "query", statements: [statementOf(parsed)] };
}

function statementOf({ query, params }: WireStatement): SentStatement {
  return { text: query.replace(/\s+/g, " ").trim(), params };
}
