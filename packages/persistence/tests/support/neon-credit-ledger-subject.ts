import { neon } from "@neondatabase/serverless";

import { NeonCreditLedgerStore } from "../../src/neon-credit-ledger-store.js";
import { ScopedExecutor } from "../../src/scoped-executor.js";
import type {
  NeonStatement,
  TransactionMode,
} from "../../src/scoped-executor.js";
import type { CreditLedgerStoreContractSubject } from "./credit-ledger-contract.js";
import { newTestAccountId } from "./entitlement-test-rows.js";
import {
  ownerRowsOf,
  plantCreditBalance,
  plantCreditGrant,
  plantCreditReversal,
} from "./plant-credit-grant.js";
import type { TestOrganizationPair } from "./test-organizations.js";

const SWEEP_TIMEOUT_MS = 600_000;

/** One test database: the stores connect through `storeUrl`, and `ownerUrl` plants and reads what they are judged by. */
export interface CreditLedgerDatabase {
  readonly ownerUrl: string;
  readonly storeUrl: string;
  readonly organizations: TestOrganizationPair;
}

/** A transaction's send, which a test may count or fail. */
export type Send = (
  statements: NeonStatement[],
  mode: TransactionMode | undefined,
) => Promise<unknown>;

/** Organization `organization`'s executor, over a send `around` wraps; each call is its own HTTP transaction. */
export function executorOf(
  { storeUrl, organizations }: CreditLedgerDatabase,
  organization: keyof TestOrganizationPair,
  around: (send: Send) => Send = (send) => send,
): ScopedExecutor<NeonStatement> {
  const sql = neon(storeUrl);
  const send = around((statements, mode) =>
    Promise.resolve(sql.transaction(statements, mode)),
  );
  return new ScopedExecutor(organizations[organization], {
    sql: (strings, ...values) => sql(strings, ...values),
    transaction: send,
  });
}

export function storeOf(
  database: CreditLedgerDatabase,
  organization: keyof TestOrganizationPair = "a",
  around?: (send: Send) => Send,
): NeonCreditLedgerStore {
  return new NeonCreditLedgerStore(executorOf(database, organization, around));
}

/** The store contract's subject over Neon. `database` is read in each case, after the file's `beforeAll` made it. */
export function neonCreditLedgerSubject(
  database: () => CreditLedgerDatabase,
): CreditLedgerStoreContractSubject {
  const accountOf = (organization: "a" | "b", accountId: string) => ({
    organizationId: database().organizations[organization],
    accountId,
  });
  return {
    createStore: () => storeOf(database()),
    createRivalStore: () => storeOf(database(), "b"),
    newAccountId: newTestAccountId,
    plantGrant: (holder, { accountId, ...grant }) =>
      plantCreditGrant(database().ownerUrl, {
        ...accountOf(holder === "own" ? "a" : "b", accountId),
        ...grant,
      }),
    plantReversal: ({ accountId, ...reversal }) =>
      plantCreditReversal(database().ownerUrl, {
        ...accountOf("a", accountId),
        ...reversal,
      }),
    plantBalance: (accountId, balance) =>
      plantCreditBalance(database().ownerUrl, {
        ...accountOf("a", accountId),
        balance,
      }),
    hasBalanceRow: async (accountId) => {
      const rows = await ownerRowsOf(
        database().ownerUrl,
        accountOf("a", accountId),
      );
      return rows.balance !== undefined;
    },
    // One sequence of 200 operations: each is a round trip or more.
    propertyRuns: 1,
    propertyTimeoutMs: SWEEP_TIMEOUT_MS,
  };
}
