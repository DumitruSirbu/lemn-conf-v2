import {
  findLiveStatement,
  liveSessionPredicate,
} from "../../src/session-statements.js";
import type { SessionLookupRequest } from "../../src/session-store.js";
import { statementFrom } from "../../src/sql-fragment.js";
import { FAKE_ORGANIZATION_A } from "./fake-organizations.js";
import {
  recordedStatement,
  statementsBuiltUnder,
} from "./recording-scoped-executor.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";

/**
 * The statement `NeonSessionStore.findLive` sends for `request`, built by the store's own builder under an executor, as a
 * recording tag renders it. The staff stores repeat its liveness predicate word for word up to the terminator
 * `interval '1 second') > now()`, so their statements tests compare their copies with this one. The organization is
 * arbitrary: it is bound as a parameter and never part of the compared text.
 */
export async function findLiveReference(
  request: SessionLookupRequest,
): Promise<RecordedStatement> {
  const [statement] = await statementsBuiltUnder(
    FAKE_ORGANIZATION_A,
    (scope) => [findLiveStatement(scope, request)],
  );
  if (statement === undefined) throw new Error("no findLive statement built");
  return statement;
}

/**
 * The text of `liveSessionPredicate` as a recording tag renders it, collapsed and lower-cased as the statements tests
 * read a statement: the staff stores splice the fragment itself in, so each of their statements must contain this text
 * whole, organization clause included. The organization and the lifetimes are bound, never part of the text.
 */
export function liveSessionPredicateText(): string {
  const { text } = statementFrom(
    recordedStatement,
    liveSessionPredicate(FAKE_ORGANIZATION_A, "{}"),
  );
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}
