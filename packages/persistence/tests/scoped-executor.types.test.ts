import { describe, expect, it } from "vitest";

import {
  loadOwnThumbnailStatement,
  storeThumbnailStatement,
} from "../src/design-thumbnail-statements.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import * as scopedExecutorModule from "../src/scoped-executor.js";
import type { StatementScope } from "../src/scoped-executor.js";
import {
  newRecordingExecutor,
  recordedStatement,
} from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * W3-2 (M18 plan section 7): a statement builder cannot be called with an organization other than its executor's. The
 * builder's organization is its scope's, and only an executor makes a scope. The three attempts below are compile-time
 * facts: `pnpm typecheck` includes this file, so an attempt that stopped being an error turns an unused
 * `@ts-expect-error` into the error that fails it. They sit in a function nothing calls, because at run time each would
 * be a call that was never meant to work.
 */
const EXECUTOR_ORGANIZATION = parseOrganizationId(3);
const ANOTHER_ORGANIZATION = parseOrganizationId(4);

const WRITE = {
  designId: "D".repeat(21),
  credential: { kind: "write-token", hash: "a".repeat(64) },
  revision: "1",
  imageHex: "00",
  imageType: "image/webp",
} as const;

type Scope = StatementScope<RecordedStatement>;

export function attemptsToNameAnotherOrganization(scope: Scope): void {
  const other = ANOTHER_ORGANIZATION;

  // @ts-expect-error a builder takes the executor's scope, not a bare tag and an id
  storeThumbnailStatement(recordedStatement, other, WRITE);

  // @ts-expect-error the input carries no organization: it is the scope's
  storeThumbnailStatement(scope, { ...WRITE, organizationId: other });

  // @ts-expect-error a scope is made by an executor: a literal with every public member is not one
  const forged: Scope = {
    organizationId: other,
    sql: recordedStatement,
    isRetry: false,
  };

  loadOwnThumbnailStatement(forged, { accountId: "A", designId: "D" });
}

describe("a statement builder's organization", () => {
  it("is the executor's, and a builder reads it from the scope the executor hands it", async () => {
    const { executor, transactions } = newRecordingExecutor(
      EXECUTOR_ORGANIZATION,
    );

    await executor.queryOne((scope) => storeThumbnailStatement(scope, WRITE));

    const [, statement] = transactions[0]?.statements ?? [];
    expect(statement?.values).toContain(EXECUTOR_ORGANIZATION);
    expect(statement?.values).not.toContain(ANOTHER_ORGANIZATION);
  });

  it("comes from a scope only the executor can construct: the module exports the class as a type, not a value", () => {
    expect(Object.keys(scopedExecutorModule)).not.toContain("StatementScope");
  });
});
