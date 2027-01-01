// What the live ledger cases share: the keys, the requests, the planted accounts and the ways a send is watched or
// failed. Every account belongs to one of the file's own test organizations.
import {
  grantKeyOf,
  reversalKeyOf,
  spendKeyOf,
} from "@lemnaria/configurator-domain";

import type {
  CreditReversalOutcome,
  CreditSpendOutcome,
} from "../../src/credit-ledger-store.js";
import { newTestAccountId } from "./entitlement-test-rows.js";
import type {
  CreditLedgerDatabase,
  Send,
} from "./neon-credit-ledger-subject.js";
import { ownerRowsOf, plantCreditGrant } from "./plant-credit-grant.js";
import type { PlantedAccount } from "./plant-credit-grant.js";

export const GRANT = grantKeyOf("mock", "pay_1");
export const SPEND = spendKeyOf("mint", "attempt-1");
export const OTHER_SPEND = spendKeyOf("copy", "attempt-2");
export const REVERSAL = reversalKeyOf("mock", "pay_1");

export const CASE_TIMEOUT_MS = 90_000;
export const RACE_TIMEOUT_MS = 300_000;

export type Outcome = CreditSpendOutcome | CreditReversalOutcome;

export function nameOf(outcome: Outcome): string {
  return outcome.kind === "refused" ? outcome.code : outcome.kind;
}

/** Counts the sends, so a case can tell a call that read again from one answered by its first statement. */
export function counting(counter: { sends: number }) {
  return (send: Send): Send =>
    (statements, mode) => {
      counter.sends += 1;
      return send(statements, mode);
    };
}

/** The first send reaches the database and commits; the caller then gets `failure` in place of its reply. */
export function failingAfterTheFirstCommit(
  counter: { sends: number },
  failure: Error,
) {
  return (send: Send): Send =>
    async (statements, mode) => {
      counter.sends += 1;
      const reply = await send(statements, mode);
      if (counter.sends === 1) throw failure;
      return reply;
    };
}

/** A spend of 1 under `SPEND`, unless `change` says otherwise. */
export function spendOf(
  { accountId }: PlantedAccount,
  change: { idempotencyKey?: string; credits?: number; effectRef?: string },
) {
  return { accountId, idempotencyKey: SPEND, credits: 1, ...change };
}

/** The reversal of `GRANT` for `credits`. */
export function reversalOf({ accountId }: PlantedAccount, credits: number) {
  return { accountId, idempotencyKey: REVERSAL, credits, reversesKey: GRANT };
}

/** Accounts of organization `a`, planted and read as the owner. */
export function creditAccountsOf(database: () => CreditLedgerDatabase) {
  const newAccount = (): PlantedAccount => ({
    organizationId: database().organizations.a,
    accountId: newTestAccountId(),
  });

  async function grantTo(
    account: PlantedAccount,
    {
      credits,
      idempotencyKey = GRANT,
    }: { credits: number; idempotencyKey?: string },
  ): Promise<PlantedAccount> {
    await plantCreditGrant(database().ownerUrl, {
      ...account,
      idempotencyKey,
      credits,
    });
    return account;
  }

  return {
    newAccount,
    grantTo,
    /** A new account holding one grant of `credits` under `GRANT`. */
    granted: (credits: number) => grantTo(newAccount(), { credits }),
    rowsOf: (account: PlantedAccount) =>
      ownerRowsOf(database().ownerUrl, account),
  };
}
