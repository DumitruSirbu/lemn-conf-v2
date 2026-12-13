import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonConfigurationRepository } from "../src/neon-configuration-repository.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import {
  ScopedExecutorError,
  openScopedExecutor,
} from "../src/scoped-executor.js";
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
 * R2 (M18 W4a plan): every executor call of the configuration repository names the repeat policy it is safe under, as
 * the repository's own retry did before it moved under the executor. A-6: the claim sends one transaction and is not
 * repeated, while `mint`, `saveAuthorized` and the reads are. R3 as superseded: `mint` still asks READ COMMITTED, and
 * no other call asks any isolation level.
 */
const ORGANIZATION = parseOrganizationId(3);
const TOKEN = "a".repeat(64);
const VISITOR = "b".repeat(64);
const ACCOUNT = "A".repeat(21);
const ID = "design-under-test";
const BACKOFF_LONGER_THAN_EVERY_RETRY_MS = 10_000;
const READ_COMMITTED = { isolationLevel: "ReadCommitted" };

const STORED_ROW = {
  schema_version: CURRENT_SCHEMA_VERSION,
  document: KITCHEN_L_DESIGN,
  revision: "4",
  is_owned_by_account: true,
  is_sent: false,
};

function coldStartRefusal(): NeonDbError {
  return new NeonDbError(
    'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}',
  );
}

function aRepository(): NeonConfigurationRepository {
  return new NeonConfigurationRepository(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

/** A repository whose driver fails once with a cold start and then answers the statement's rows with `rows`. */
function aRepositoryFailingOnceThenAnswering(rows: readonly unknown[]) {
  failQueryWith(coldStartRefusal());
  answerQueryWith(rows);
  return aRepository();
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

describe("mint's executor call", () => {
  const MINT = {
    design: KITCHEN_L_DESIGN,
    writeTokenHash: TOKEN,
    visitor: { kind: "fresh", visitorHash: VISITOR },
  } as const;

  it("asks READ COMMITTED on the transaction it sends, as it did before the executor", async () => {
    answerQueryWith([{ revision: "1" }]);

    await aRepository().mint(MINT);

    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.transactions[0]?.options).toEqual(READ_COMMITTED);
  });

  it("asks it again on the repeat, and repeats the very statements with the id it drew once", async () => {
    const repository = aRepositoryFailingOnceThenAnswering([{ revision: "1" }]);

    const outcome = await settled(() => repository.mint(MINT));

    const { transactions } = queryDriver;
    expect(outcome.kind).toBe("answered");
    expect(transactions).toHaveLength(2);
    expect(transactions.map(({ options }) => options)).toEqual([
      READ_COMMITTED,
      READ_COMMITTED,
    ]);
    expect(statementsOf(transactions[1])).toEqual(
      statementsOf(transactions[0]),
    );
    const [insert] = statementsOf(transactions[0]);
    expect(insert?.values).toContain(
      outcome.kind === "answered" ? outcome.value.id : undefined,
    );
  });
});

describe("what is repeated after a transient failure, and what is not", () => {
  const SAVE = {
    id: ID,
    design: KITCHEN_L_DESIGN,
    expectedRevision: "3",
    requestVisitor: { kind: "absent" },
  } as const;
  const SAVED = [{ is_authorised: true, revision: "4", owns_visitor: false }];

  /** Each call that is repeated, with the rows the repeat answers and what the call then answers. */
  const REPEATED_CALLS: readonly [
    string,
    (repository: NeonConfigurationRepository) => Promise<unknown>,
    readonly unknown[],
  ][] = [
    [
      "saveAuthorized by write token",
      (repository) =>
        repository.saveAuthorized({
          ...SAVE,
          credential: { kind: "write-token", hash: TOKEN },
        }),
      SAVED,
    ],
    [
      "saveAuthorized by account",
      (repository) =>
        repository.saveAuthorized({
          ...SAVE,
          credential: { kind: "account", accountId: ACCOUNT },
        }),
      SAVED,
    ],
    ["load", (repository) => repository.load(ID), [STORED_ROW]],
    [
      "loadOwned",
      (repository) =>
        repository.loadOwned({ id: ID, accessor: { visitorHash: VISITOR } }),
      [STORED_ROW],
    ],
    [
      "loadAuthorized",
      (repository) =>
        repository.loadAuthorized({
          id: ID,
          writeTokenHash: TOKEN,
          visitorHash: VISITOR,
        }),
      [STORED_ROW],
    ],
    [
      "loadEditable by write token",
      (repository) =>
        repository.loadEditable({
          id: ID,
          credential: { kind: "write-token", hash: TOKEN },
        }),
      [STORED_ROW],
    ],
    [
      "loadEditable by account",
      (repository) =>
        repository.loadEditable({
          id: ID,
          credential: { kind: "account", accountId: ACCOUNT },
        }),
      [STORED_ROW],
    ],
    [
      "resume",
      (repository) => repository.resume({ visitorHash: VISITOR }),
      [{ id: ID }],
    ],
    [
      "countClaimable",
      (repository) => repository.countClaimable(VISITOR),
      [{ claimable: 2 }],
    ],
  ];

  it.each(REPEATED_CALLS)(
    "%s is sent a second time after a cold start, and asks no isolation level",
    async (_name, call, rows) => {
      const repository = aRepositoryFailingOnceThenAnswering(rows);

      const outcome = await settled(() => call(repository));

      expect(outcome.kind).toBe("answered");
      expect(queryDriver.transactions).toHaveLength(2);
      expect(queryDriver.transactions.map(({ options }) => options)).toEqual([
        undefined,
        undefined,
      ]);
    },
  );

  it("sends the claim once, answers its failure, and never repeats it (A-6)", async () => {
    const repository = aRepositoryFailingOnceThenAnswering([{ id: ID }]);

    const outcome = await settled(() =>
      repository.claimVisitorDesigns({
        visitorHash: VISITOR,
        accountId: ACCOUNT,
      }),
    );

    expect(outcome.kind).toBe("rejected");
    expect(
      outcome.kind === "rejected" ? outcome.error : undefined,
    ).toBeInstanceOf(ScopedExecutorError);
    expect(queryDriver.transactions).toHaveLength(1);
    expect(queryDriver.transactions[0]?.options).toBeUndefined();
  });

  it("answers the ids the claim gave when nothing fails", async () => {
    answerQueryWith([{ id: "one" }, { id: "two" }]);

    const claimed = await aRepository().claimVisitorDesigns({
      visitorHash: VISITOR,
      accountId: ACCOUNT,
    });

    expect(claimed).toEqual(["one", "two"]);
    expect(queryDriver.transactions).toHaveLength(1);
  });

  it("repeats a save with the landed arm open only on the repeat (ADR 0145)", async () => {
    const repository = aRepositoryFailingOnceThenAnswering(SAVED);

    await settled(() =>
      repository.saveAuthorized({
        ...SAVE,
        credential: { kind: "write-token", hash: TOKEN },
      }),
    );

    const [first, repeat] = queryDriver.transactions.map(
      (transaction) => statementsOf(transaction)[0]?.values ?? [],
    );
    expect(first).toContain(false);
    expect(first).not.toContain(true);
    expect(repeat).toContain(true);
    expect(repeat).not.toContain(false);
  });

  it("raises an unrepeatable failure of a repeated call after one transaction, with the executor's error", async () => {
    failQueryWith(
      Object.assign(new NeonDbError("permission denied"), { code: "42501" }),
    );

    const failure = await rejectionOf(aRepository().load(ID));

    expect(failure).toBeInstanceOf(ScopedExecutorError);
    expect(queryDriver.transactions).toHaveLength(1);
  });
});
