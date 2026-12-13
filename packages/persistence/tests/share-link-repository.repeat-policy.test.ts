import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import {
  ScopedExecutorError,
  openScopedExecutor,
} from "../src/scoped-executor.js";
import { NeonShareLinkRepository } from "../src/share-link-repository.js";
import type {
  ShareCredential,
  ShareLinkCredentials,
} from "../src/share-link-repository.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import type { SentTransaction } from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * R2 (M18 W4a plan): every executor call of the share-link repository names the repeat policy it is safe under, as the
 * repository's own retry did before it moved under the executor, and R3 as superseded: `issue` keeps its pre-M18
 * READ COMMITTED by asking for it on the transaction it sends, and no other call asks any isolation level.
 */
const ORGANIZATION = parseOrganizationId(3);
const TOKEN_HASH = "c".repeat(64);
const DESIGN_ID = "design-under-test";
const BACKOFF_LONGER_THAN_EVERY_RETRY_MS = 10_000;
const READ_COMMITTED = { isolationLevel: "ReadCommitted" };

const WRITE_TOKEN: ShareCredential = {
  kind: "write-token",
  writeTokenHash: "a".repeat(64),
  visitorHash: "b".repeat(64),
};
const ACCOUNT: ShareCredential = { kind: "account", accountId: "A".repeat(21) };

function coldStartRefusal(): NeonDbError {
  return new NeonDbError(
    'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}',
  );
}

function aRepository(): NeonShareLinkRepository {
  return new NeonShareLinkRepository(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

/** The statements a transaction carried after the executor's context statement. */
function statementsOf(transaction: SentTransaction | undefined) {
  return (transaction?.statements ?? []).slice(1);
}

/** Runs `call` to its end across the retry's wait, and answers how it ended. */
async function settled<Result>(call: () => Promise<Result>) {
  const pending = call().then(
    (value) => ({ kind: "answered" as const, value }),
    (error: unknown) => ({ kind: "rejected" as const, error }),
  );
  await vi.advanceTimersByTimeAsync(BACKOFF_LONGER_THAN_EVERY_RETRY_MS);
  return pending;
}

beforeEach(() => {
  resetQueryDriver();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  resetQueryDriver();
});

describe("issue's executor call", () => {
  it.each([
    ["write token", WRITE_TOKEN],
    ["account", ACCOUNT],
  ])(
    "asks READ COMMITTED on the one transaction it sends, by %s, as it did before the executor",
    async (_name, credential) => {
      answerQueryWith([{ token_hash: TOKEN_HASH }]);

      const outcome = await aRepository().issue({
        designId: DESIGN_ID,
        credential,
        tokenHash: TOKEN_HASH,
      });

      expect(outcome).toBe("issued");
      expect(queryDriver.transactions).toHaveLength(1);
      expect(queryDriver.transactions[0]?.options).toEqual(READ_COMMITTED);
      expect(statementsOf(queryDriver.transactions[0])).toHaveLength(4);
    },
  );

  it("asks it again on the repeat after a cold start, and repeats the very statements but for the repeat flag", async () => {
    failQueryWith(coldStartRefusal());
    answerQueryWith([{ token_hash: TOKEN_HASH }]);

    const outcome = await settled(() =>
      aRepository().issue({
        designId: DESIGN_ID,
        credential: WRITE_TOKEN,
        tokenHash: TOKEN_HASH,
      }),
    );

    const { transactions } = queryDriver;
    expect(outcome).toEqual({ kind: "answered", value: "issued" });
    expect(transactions.map(({ options }) => options)).toEqual([
      READ_COMMITTED,
      READ_COMMITTED,
    ]);
    const [first, repeat] = transactions.map(statementsOf);
    expect(repeat?.slice(0, 3)).toEqual(first?.slice(0, 3));
    expect(first?.[3]?.values).toContain(false);
    expect(first?.[3]?.values).not.toContain(true);
    expect(repeat?.[3]?.values).toContain(true);
    expect(repeat?.[3]?.values).not.toContain(false);
  });

  it("answers refused when its closing read finds no link", async () => {
    answerQueryWith([]);

    const outcome = await aRepository().issue({
      designId: DESIGN_ID,
      credential: ACCOUNT,
      tokenHash: TOKEN_HASH,
    });

    expect(outcome).toBe("refused");
  });
});

describe("what else is repeated after a transient failure", () => {
  const CREDENTIALS: ShareLinkCredentials = {
    designId: DESIGN_ID,
    credential: WRITE_TOKEN,
  };
  const SHARED_ROW = {
    schema_version: CURRENT_SCHEMA_VERSION,
    document: KITCHEN_L_DESIGN,
  };

  /** Each call that is repeated, with the rows the repeat answers and what the call then answers. */
  const REPEATED_CALLS: readonly [
    string,
    (repository: NeonShareLinkRepository) => Promise<unknown>,
    readonly unknown[],
    unknown,
  ][] = [
    [
      "revoke by write token",
      (repository) => repository.revoke(CREDENTIALS),
      [{ is_authorised: true }],
      "revoked",
    ],
    [
      "revoke by account",
      (repository) =>
        repository.revoke({ designId: DESIGN_ID, credential: ACCOUNT }),
      [{ is_authorised: true }],
      "revoked",
    ],
    [
      "status by write token",
      (repository) => repository.status(CREDENTIALS),
      [{ is_authorised: true, active: true }],
      { active: true },
    ],
    [
      "status by account",
      (repository) =>
        repository.status({ designId: DESIGN_ID, credential: ACCOUNT }),
      [{ is_authorised: true, active: false }],
      { active: false },
    ],
    [
      "loadShared",
      (repository) => repository.loadShared(TOKEN_HASH),
      [SHARED_ROW],
      { kind: "found", design: KITCHEN_L_DESIGN },
    ],
  ];

  it.each(REPEATED_CALLS)(
    "%s is sent a second time after a cold start, and asks no isolation level",
    async (_name, call, rows, answer) => {
      failQueryWith(coldStartRefusal());
      answerQueryWith(rows);

      const outcome = await settled(() => call(aRepository()));

      expect(outcome).toEqual({ kind: "answered", value: answer });
      expect(queryDriver.transactions).toHaveLength(2);
      expect(queryDriver.transactions.map(({ options }) => options)).toEqual([
        undefined,
        undefined,
      ]);
    },
  );

  it("raises an unrepeatable failure after one transaction, with the executor's error and no driver text", async () => {
    failQueryWith(
      Object.assign(new NeonDbError("permission denied for table x"), {
        code: "42501",
      }),
    );

    const failure = await rejectionOf(aRepository().loadShared(TOKEN_HASH));

    expect(failure).toBeInstanceOf(ScopedExecutorError);
    expect((failure as Error).message).not.toContain("permission denied");
    expect(queryDriver.transactions).toHaveLength(1);
  });
});
