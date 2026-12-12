import type { OrganizationId } from "../../src/organization-directory.js";
import type {
  ScopedExecutor,
  StatementScope,
} from "../../src/scoped-executor.js";
import { FAKE_ORGANIZATION_A } from "./fake-organizations.js";
import { newRecordingExecutor } from "./recording-scoped-executor.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";

/**
 * The scope `executor` hands a builder: its organization and its statement tag. A builder is given one only by an
 * executor, so a test that calls a builder outside any call (to read its text, or to carry its statements into a
 * transaction of its own) captures one here. The call sends the context statement and nothing else.
 */
export async function capturedScopeOf<Statement>(
  executor: ScopedExecutor<Statement>,
): Promise<StatementScope<Statement>> {
  let captured: StatementScope<Statement> | undefined;
  await executor.queryAll((scope) => {
    captured = scope;
    return [];
  });
  if (captured === undefined) throw new Error("the executor built nothing");
  return captured;
}

/** A scope that records its statements and sends nothing, bound to `organization` (organization A of the fakes by default). */
export function recordingScopeOf(
  organization: OrganizationId = FAKE_ORGANIZATION_A,
): Promise<StatementScope<RecordedStatement>> {
  return capturedScopeOf(newRecordingExecutor(organization).executor);
}
