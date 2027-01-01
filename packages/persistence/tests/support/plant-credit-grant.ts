// The test-only writer of the credit ledger and its balances: no ledger store writes a grant. It is handed the owner's
// connection string and does not import `live-test-database.ts`, so an application-role file can use it. Every write
// names a test organization and sets its context in the same transaction; organizations 1 and 2 are refused.
import { Client, neon } from "@neondatabase/serverless";

import { organizationContextStatement } from "./entitlement-test-rows.js";
import { assertPlantableOrganization } from "./plantable-organization.js";

const WAIT_POLL_MS = 100;
const WAIT_DEADLINE_MS = 30_000;

export interface PlantedAccount {
  readonly organizationId: number;
  readonly accountId: string;
}

export interface PlantedEntry extends PlantedAccount {
  readonly idempotencyKey: string;
  readonly credits: number;
}

export interface PlantedReversalEntry extends PlantedEntry {
  readonly reversesKey: string;
}

/** An entry as the owner reads it, whatever organization's context the store under test is in. */
export interface OwnerLedgerEntry {
  readonly idempotencyKey: string;
  readonly kind: string;
  readonly credits: number;
  readonly effectRef: string | null;
}

export interface OwnerAccountRows {
  /** `undefined` for an account with no balance row. */
  readonly balance: number | undefined;
  readonly entries: readonly OwnerLedgerEntry[];
}

/** One statement a plant or a lock holder sends. */
export interface Write {
  readonly text: string;
  readonly values: unknown[];
}

interface EntryColumns {
  readonly kind: "grant" | "spend" | "reversal";
  readonly reversesKey?: string;
}

function entryInsert(
  { organizationId, accountId, idempotencyKey, credits }: PlantedEntry,
  { kind, reversesKey }: EntryColumns,
): Write {
  return {
    text: `insert into credit_ledger_entries
             (organization_id, account_id, idempotency_key, kind, credits, reverses_key)
           values ($1::bigint, $2, $3, $4, $5::int, $6)`,
    values: [
      organizationId,
      accountId,
      idempotencyKey,
      kind,
      credits,
      reversesKey ?? null,
    ],
  };
}

/** Arithmetic in the database, so plants that race each other or a spend lose nothing. */
function balanceMove(
  { organizationId, accountId }: PlantedAccount,
  delta: number,
): Write {
  return {
    text: `insert into credit_balances as held (organization_id, account_id, balance)
           values ($1::bigint, $2, $3::bigint)
           on conflict (organization_id, account_id)
           do update set balance = held.balance + excluded.balance, updated_at = now()`,
    values: [organizationId, accountId, String(delta)],
  };
}

/** A grant entry and the balance it adds to, as one settlement writes them. */
export function grantWrites(grant: PlantedEntry): Write[] {
  return [
    entryInsert(grant, { kind: "grant" }),
    balanceMove(grant, grant.credits),
  ];
}

function spendWrites(spend: PlantedEntry): Write[] {
  return [
    entryInsert(spend, { kind: "spend" }),
    balanceMove(spend, -spend.credits),
  ];
}

function reversalWrites(reversal: PlantedReversalEntry): Write[] {
  const { reversesKey } = reversal;
  return [
    entryInsert(reversal, { kind: "reversal", reversesKey }),
    balanceMove(reversal, -reversal.credits),
  ];
}

async function writeAsOwner(
  ownerUrl: string,
  { organizationId }: PlantedAccount,
  writes: readonly Write[],
): Promise<void> {
  assertPlantableOrganization(organizationId);
  await neon(ownerUrl).transaction((transaction) => [
    organizationContextStatement(transaction, organizationId),
    ...writes.map(({ text, values }) => transaction.query(text, values)),
  ]);
}

export function plantCreditGrant(
  ownerUrl: string,
  grant: PlantedEntry,
): Promise<void> {
  return writeAsOwner(ownerUrl, grant, grantWrites(grant));
}

export function plantCreditReversal(
  ownerUrl: string,
  reversal: PlantedReversalEntry,
): Promise<void> {
  return writeAsOwner(ownerUrl, reversal, reversalWrites(reversal));
}

/** Overwrites the account's balance row, to a figure no sequence of entries could reach if the test wants one. */
export function plantCreditBalance(
  ownerUrl: string,
  planted: PlantedAccount & { readonly balance: number },
): Promise<void> {
  const { organizationId, accountId, balance } = planted;
  return writeAsOwner(ownerUrl, planted, [
    {
      text: `insert into credit_balances (organization_id, account_id, balance)
             values ($1::bigint, $2, $3::bigint)
             on conflict (organization_id, account_id) do update set balance = excluded.balance, updated_at = now()`,
      values: [organizationId, accountId, String(balance)],
    },
  ]);
}

export async function ownerRowsOf(
  ownerUrl: string,
  { organizationId, accountId }: PlantedAccount,
): Promise<OwnerAccountRows> {
  const sql = neon(ownerUrl);
  const where = "where organization_id = $1::bigint and account_id = $2";
  const values = [organizationId, accountId];
  const [balances, entries] = await sql.transaction((transaction) => [
    transaction.query(
      `select balance::text as balance from credit_balances ${where}`,
      values,
    ),
    transaction.query(
      `select idempotency_key as "idempotencyKey", kind, credits, effect_ref as "effectRef"
       from credit_ledger_entries ${where} order by idempotency_key`,
      values,
    ),
  ]);
  const [row] = balances as { balance: string }[];
  return {
    balance: row === undefined ? undefined : Number(row.balance),
    entries: entries as OwnerLedgerEntry[],
  };
}

/** What another writer commits while a call waits for the account's balance row. */
export type CommittedBehindTheLock =
  | { readonly kind: "grant" | "spend"; readonly entry: PlantedEntry }
  | { readonly kind: "reversal"; readonly entry: PlantedReversalEntry };

function writesBehindTheLock(committed: CommittedBehindTheLock): Write[] {
  switch (committed.kind) {
    case "grant":
      return grantWrites(committed.entry);
    case "spend":
      return spendWrites(committed.entry);
    case "reversal":
      return reversalWrites(committed.entry);
  }
}

/** The row a holder locks, and what it writes before the call starts and once the call is waiting for it. */
export interface HeldWrites {
  readonly organizationId: number;
  /** A `select pg_backend_pid() as pid … for update` of one row of the organization's. */
  readonly lock: Write;
  readonly before: readonly Write[];
  readonly after: readonly Write[];
}

/**
 * Locks the row in an open transaction, starts `call` once `before` is written, and commits only after the database
 * shows the call waiting on this transaction and `after` is written.
 */
export async function sentWhileHolding<Outcome>(
  ownerUrl: string,
  { organizationId, lock, before, after }: HeldWrites,
  call: () => Promise<Outcome>,
): Promise<Outcome> {
  assertPlantableOrganization(organizationId);
  const holder = new Client(ownerUrl);
  await holder.connect();
  try {
    const pid = await openTransactionHolding(holder, organizationId, lock);
    await writeOn(holder, before);
    const answer = call();
    // Observed by the await below; this keeps an early failure from being reported as unhandled meanwhile.
    answer.catch(() => undefined);
    await untilBlockedBy(ownerUrl, pid);
    await writeOn(holder, after);
    await holder.query("commit");
    return await answer;
  } finally {
    // Ends any transaction still open, so a failed case leaves no lock behind.
    await holder.end();
  }
}

async function writeOn(
  holder: Client,
  writes: readonly Write[],
): Promise<void> {
  for (const { text, values } of writes) {
    await holder.query(text, values);
  }
}

function heldBalanceOf(account: PlantedAccount) {
  return {
    organizationId: account.organizationId,
    lock: balanceLock(account),
  };
}

/**
 * `committed` is written while the row is held and before `call` starts. So the call's statement took its snapshot
 * before the write was committed and reads the balance after it, on every run.
 */
export function sentBehindTheLock<Outcome>(
  ownerUrl: string,
  committed: CommittedBehindTheLock,
  call: () => Promise<Outcome>,
): Promise<Outcome> {
  const before = writesBehindTheLock(committed);
  const held = heldBalanceOf(committed.entry);
  return sentWhileHolding(ownerUrl, { ...held, before, after: [] }, call);
}

/**
 * `committed` is written only once `call` is waiting for the row. A call that had already inserted under the same key
 * would hold what this write needs, and the database would end one of the two as a deadlock.
 */
export function writtenWhileWaiting<Outcome>(
  ownerUrl: string,
  committed: CommittedBehindTheLock,
  call: () => Promise<Outcome>,
): Promise<Outcome> {
  const after = writesBehindTheLock(committed);
  const held = heldBalanceOf(committed.entry);
  return sentWhileHolding(ownerUrl, { ...held, before: [], after }, call);
}

async function openTransactionHolding(
  holder: Client,
  organizationId: number,
  { text, values }: Write,
): Promise<number> {
  await holder.query("begin");
  await holder.query("select set_config('app.org_id', $1, true)", [
    String(organizationId),
  ]);
  const locked = await holder.query(text, values);
  const [row] = locked.rows as { pid: number }[];
  if (row === undefined) throw new Error("there is no row to hold");
  return row.pid;
}

function balanceLock({ organizationId, accountId }: PlantedAccount): Write {
  return {
    text: `select pg_backend_pid() as pid from credit_balances
           where organization_id = $1::bigint and account_id = $2 for update`,
    values: [organizationId, accountId],
  };
}

async function untilBlockedBy(ownerUrl: string, pid: number): Promise<void> {
  const sql = neon(ownerUrl);
  const deadline = Date.now() + WAIT_DEADLINE_MS;
  while (Date.now() < deadline) {
    const [row] = (await sql.query(
      "select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))",
      [pid],
    )) as { n: number }[];
    if ((row?.n ?? 0) > 0) return;
    await new Promise((resume) => setTimeout(resume, WAIT_POLL_MS));
  }
  throw new Error("no call came to wait for the held balance row");
}
