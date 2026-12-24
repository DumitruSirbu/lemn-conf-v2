/**
 * What a test that stands at the global `fetch` sees of a scoped executor: each call is one batch, the context
 * statement (`set_config('app.org_id', …)`) first and the builder's statements after it, answered as `{ results }`.
 * A store that has not been converted sends one plain query instead, answered as a bare result. The context statement
 * is answered here and never counted as a query of the store under test.
 */
export interface WireQuery {
  readonly query: string;
  readonly params: readonly unknown[];
}

export interface WireResult {
  readonly fields: readonly {
    readonly name: string;
    readonly dataTypeID: number;
  }[];
  readonly rows: readonly (readonly string[])[];
  readonly command: "SELECT";
  readonly rowCount: number;
  readonly rowAsArray: true;
}

const CONTEXT_STATEMENT = "set_config('app.org_id'";
const TEXT_TYPE_ID = 25;

/** The queries one request carries, and whether they arrived as a batch. */
export function queriesOf(init: RequestInit | undefined): {
  readonly queries: readonly WireQuery[];
  readonly isBatch: boolean;
} {
  const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as
    | WireQuery
    | { readonly queries: readonly WireQuery[] };
  return "queries" in body
    ? { queries: body.queries, isBatch: true }
    : { queries: [body], isBatch: false };
}

export function isContextQuery({ query }: WireQuery): boolean {
  return query.includes(CONTEXT_STATEMENT);
}

/** The answer to the context statement: the id it set, as one text row. */
export function contextResult({ params }: WireQuery): WireResult {
  return {
    fields: [{ name: "set_config", dataTypeID: TEXT_TYPE_ID }],
    rows: [[String(params[0])]],
    command: "SELECT",
    rowCount: 1,
    rowAsArray: true,
  };
}

/** The reply to a request: a batch answers every query in `results`, a plain query answers its one result bare. */
export function replyTo(
  isBatch: boolean,
  results: readonly WireResult[],
): Response {
  return Response.json(isBatch ? { results } : results[0]);
}
