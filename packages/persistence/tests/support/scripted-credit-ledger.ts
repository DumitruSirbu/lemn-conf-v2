// `NeonCreditLedgerStore` over a driver that answers what a case scripts, with the requests and rows the offline ledger
// files share.
import {
  grantKeyOf,
  reversalKeyOf,
  spendKeyOf,
} from "@lemnaria/configurator-domain";
import { NeonDbError } from "@neondatabase/serverless";

import { NeonCreditLedgerStore } from "../../src/neon-credit-ledger-store.js";
import type { Row } from "../../src/neon-row-guards.js";
import { parseOrganizationId } from "../../src/organization-directory.js";
import {
  asNeonExecutor,
  newRecordingExecutor,
} from "./recording-scoped-executor.js";

export const ORGANIZATION = parseOrganizationId(73_162);
export const ACCOUNT_ID = "A".repeat(21);
export const GRANT = grantKeyOf("mock", "pay_1");
export const REVERSAL = reversalKeyOf("mock", "pay_1");
export const SPEND = spendKeyOf("mint", "attempt-1");
export const CREDITS = 3;

export const spendRequest = {
  accountId: ACCOUNT_ID,
  idempotencyKey: SPEND,
  credits: CREDITS,
};
export const reversalRequest = {
  accountId: ACCOUNT_ID,
  idempotencyKey: REVERSAL,
  credits: CREDITS,
  reversesKey: GRANT,
};

/** Rows to answer with, or a value for the driver to throw. */
export type Reply =
  | { readonly rows: readonly Row[] }
  | { readonly thrown: unknown };

export const rows = (...replied: Row[]): Reply => ({ rows: replied });
export const thrown = (failure: unknown): Reply => ({ thrown: failure });

/** A store whose sends are answered in turn; a send past the script is itself a driver failure, and counted. */
export function storeAnswering(...replies: readonly Reply[]) {
  const pending = [...replies];
  const { executor, transactions } = newRecordingExecutor(ORGANIZATION, () => {
    const reply =
      pending.shift() ?? thrown(new Error("a send nobody scripted"));
    if ("thrown" in reply) throw reply.thrown;
    return [[], reply.rows];
  });
  const store = new NeonCreditLedgerStore(asNeonExecutor(executor));
  return { store, transactions, pending };
}

export const NO_ENTRY = {
  idempotency_key: null,
  kind: null,
  credits: null,
  reverses_key: null,
  effect_ref: null,
};

export function answered(outcome: string, balance: string | null = "0"): Reply {
  return rows({ ...NO_ENTRY, outcome, balance });
}

export function entryRow(
  idempotencyKey: string,
  kind: string,
  credits: number,
  reversesKey: string | null = null,
): Row {
  return {
    idempotency_key: idempotencyKey,
    kind,
    credits,
    reverses_key: reversesKey,
    effect_ref: null,
  };
}

export const GRANT_ROW = entryRow(GRANT, "grant", 5);
export const SPEND_ROW = entryRow(SPEND, "spend", CREDITS);
export const REVERSAL_ROW = entryRow(REVERSAL, "reversal", CREDITS, GRANT);
/** Another reversal of the grant, under a key no request here sends. */
export const STRAY_ROW = entryRow(
  reversalKeyOf("mock", "dispute_1"),
  "reversal",
  1,
  GRANT,
);

export function driverError(code: string, constraint?: string): NeonDbError {
  const error = new NeonDbError("S3cret driver text");
  error.code = code;
  if (constraint !== undefined) error.constraint = constraint;
  return error;
}
