// The intent and event statements as text, and `NeonPaymentIntentStore` over a driver that answers what each case
// scripts. What the statements do on Postgres is in the live files.
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

import {
  INTENT_STATUSES,
  PAYMENT_STATUSES,
  isAllowedIntentTransition,
} from "@lemnaria/configurator-domain";
import type { PaymentStatus } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  attachPaymentIdStatement,
  createIntentStatement,
  grantFromIntentStatement,
  intentStatement,
  moveIntentStatement,
  recordEventStatement,
  reverseGrantOfIntentStatement,
  settleTransitionStatement,
  settlementStandingStatement,
  settlementStatements,
} from "../src/payment-intent-statements.js";
import { PaymentIntentStoreError } from "../src/payment-intent-store.js";
import type { StatementListBuilder } from "../src/scoped-executor.js";
import { referencesWithoutAnOrganizationPredicate } from "./support/organization-predicate-census.js";
import { scopeProblemsIn } from "./support/qa-m18-w6a-scope-census.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import {
  ORDER_REF,
  ORGANIZATION,
  PAYMENT_ID,
  attachment,
  driverError,
  eventReporting,
  intentRequest,
  intentRow,
  readingReporting,
  storeAnswering,
  thrown,
} from "./support/scripted-payment-intents.js";
import type { Reply } from "./support/scripted-payment-intents.js";

const SOURCE_DIRECTORY = resolve(import.meta.dirname, "../src");
const GRANT_KEY = `grant:mock:${PAYMENT_ID}`;
const REVERSAL_KEY = `reversal:mock:${PAYMENT_ID}`;

async function builtBy(
  build: StatementListBuilder<RecordedStatement>,
): Promise<RecordedStatement[]> {
  return statementsBuiltUnder(ORGANIZATION, build);
}

/** The statement with its whitespace gathered, so a change of words fails and a change of layout does not. */
function textOf(statement: RecordedStatement | undefined): string {
  return (statement?.text ?? "").replace(/\s+/g, " ").trim();
}

const succeeded = () => readingReporting("succeeded");
const refunded = () => readingReporting("refunded");

const BUILDERS: Record<string, StatementListBuilder<RecordedStatement>> = {
  create: (scope) => [createIntentStatement(scope, intentRequest)],
  read: (scope) => [intentStatement(scope, ORDER_REF)],
  attach: (scope) => [attachPaymentIdStatement(scope, attachment)],
  move: (scope) => [
    moveIntentStatement(scope, { orderRef: ORDER_REF, to: "unknown" }),
  ],
  record: (scope) => [recordEventStatement(scope, eventReporting("succeeded"))],
  transition: (scope) => [settleTransitionStatement(scope, succeeded())],
  grant: (scope) => [grantFromIntentStatement(scope, succeeded())],
  reversal: (scope) => [reverseGrantOfIntentStatement(scope, refunded())],
  standing: (scope) => [settlementStandingStatement(scope, succeeded())],
};

async function statementOf(name: string): Promise<RecordedStatement> {
  const build = BUILDERS[name];
  if (build === undefined) throw new Error(`no builder named ${name}`);
  const [statement] = await builtBy(build);
  if (statement === undefined) throw new Error(`${name} built nothing`);
  return statement;
}

const OWN_ORDER = "organization_id = ?::bigint and order_ref = ?::text";
const INTENT_COLUMNS =
  "account_id, order_ref, provider, pack_id, credits, amount_minor::text as amount_minor, currency, status, " +
  "provider_payment_id";
const SAME_PAYMENT =
  "and provider = ?::text and provider_payment_id = ?::text " +
  "and amount_minor = ?::bigint and currency = ?::text ), ";

const PINNED: Record<string, string> = {
  create:
    "insert into payment_intents (organization_id, account_id, order_ref, provider, pack_id, credits, amount_minor, " +
    "currency, status) values (?::bigint, ?::text, ?::text, ?::text, ?::text, ?::int, ?::bigint, ?::text, " +
    "'pending') on conflict do nothing returning order_ref",
  read: `select ${INTENT_COLUMNS} from payment_intents where ${OWN_ORDER}`,
  attach:
    "update payment_intents set provider_payment_id = ?::text, " +
    "updated_at = case when provider_payment_id is null then now() else updated_at end " +
    `where ${OWN_ORDER} and (provider_payment_id is null or provider_payment_id = ?::text) returning order_ref`,
  move:
    "update payment_intents set status = ?::text, updated_at = now() " +
    `where ${OWN_ORDER} and status = any(?::text[]) returning order_ref`,
  record:
    "insert into provider_events (organization_id, provider, dedupe_key, event_status) " +
    "values (?::bigint, ?::text, ?::text, ?::text) on conflict do nothing",
  transition:
    "update payment_intents set status = ?::text, " +
    "provider_payment_id = coalesce(provider_payment_id, ?::text), updated_at = now() " +
    `where ${OWN_ORDER} and status = any(?::text[]) and provider = ?::text ` +
    "and amount_minor = ?::bigint and currency = ?::text " +
    "and (provider_payment_id is null or provider_payment_id = ?::text) returning order_ref",
  grant:
    "with granting as ( select account_id, credits from payment_intents " +
    `where ${OWN_ORDER} and status = 'succeeded' ${SAME_PAYMENT}` +
    "appended as ( insert into credit_ledger_entries (organization_id, account_id, idempotency_key, kind, credits) " +
    "select ?::bigint, account_id, ?::text, 'grant', credits from granting " +
    "on conflict do nothing returning account_id, credits ), " +
    "moved as ( insert into credit_balances (organization_id, account_id, balance) " +
    "select ?::bigint, account_id, credits from appended on conflict (organization_id, account_id) " +
    "do update set balance = credit_balances.balance + excluded.balance, updated_at = now() " +
    "where credit_balances.organization_id = excluded.organization_id returning 1 ) " +
    "select 1 as appended from appended",
  reversal:
    "with refunding as ( select account_id from payment_intents " +
    `where ${OWN_ORDER} and status = 'refunded' ${SAME_PAYMENT}` +
    "held as ( select account_id from credit_balances " +
    "where organization_id = ?::bigint and account_id = (select account_id from refunding) for update ), " +
    "appended as ( insert into credit_ledger_entries " +
    "(organization_id, account_id, idempotency_key, kind, credits, reverses_key) " +
    "select ?::bigint, entry.account_id, ?::text, 'reversal', entry.credits, entry.idempotency_key " +
    "from held join credit_ledger_entries as entry " +
    "on entry.organization_id = ?::bigint and entry.account_id = held.account_id " +
    "where entry.idempotency_key = ?::text and entry.kind = 'grant' " +
    "on conflict do nothing returning account_id, credits ), " +
    "moved as ( update credit_balances set balance = balance - appended.credits, updated_at = now() " +
    "from appended where organization_id = ?::bigint and credit_balances.account_id = appended.account_id " +
    "returning 1 ) select 1 as appended from appended",
  standing:
    "select intent.account_id, intent.order_ref, intent.provider, intent.pack_id, intent.credits, " +
    "intent.amount_minor::text as amount_minor, intent.currency, intent.status, intent.provider_payment_id, " +
    "(select entry.credits from credit_ledger_entries as entry " +
    "where entry.organization_id = ?::bigint and entry.account_id = intent.account_id " +
    "and entry.idempotency_key = ?::text and entry.kind = 'grant') as granted_credits, " +
    "(select taken.credits from credit_ledger_entries as taken " +
    "where taken.organization_id = ?::bigint and taken.account_id = intent.account_id " +
    "and taken.reverses_key = ?::text and taken.kind = 'reversal') as reversed_credits " +
    "from payment_intents as intent " +
    "where intent.organization_id = ?::bigint and intent.order_ref = ?::text",
};

describe("the intent and event statements, pinned in full", () => {
  it.each(Object.keys(PINNED))("%s", async (name) => {
    const statement = await statementOf(name);

    expect(textOf(statement)).toBe(PINNED[name]);
  });

  it.each(Object.keys(PINNED))(
    "%s names the executor's organization on every tenant table",
    async (name) => {
      const statement = await statementOf(name);

      expect(referencesWithoutAnOrganizationPredicate(statement.text)).toEqual(
        [],
      );
      expect(scopeProblemsIn(statement, ORGANIZATION)).toEqual([]);
    },
  );

  it("binds the grant's key from the event and no credit count or account", async () => {
    const statement = await statementOf("grant");

    const { orderRef, money } = succeeded();
    const intentFields = [
      orderRef,
      "mock",
      PAYMENT_ID,
      money.amountMinor,
      "MDL",
    ];
    expect(statement.values).toEqual([
      ORGANIZATION,
      ...intentFields,
      ORGANIZATION,
      GRANT_KEY,
      ORGANIZATION,
    ]);
  });

  it("binds the reversal under the reversal key of the same payment", async () => {
    const statement = await statementOf("reversal");

    expect(statement.values).toContain(REVERSAL_KEY);
    expect(statement.values).toContain(GRANT_KEY);
    expect(statement.values).not.toContain(intentRequest.accountId);
    expect(statement.values).not.toContain(intentRequest.credits);
  });

  it.each(PAYMENT_STATUSES)(
    "moves to %s only from a status that may move there",
    async (to) => {
      const [statement] = await builtBy((scope) => [
        settleTransitionStatement(scope, readingReporting(to)),
      ]);

      const sources = statement?.values.find((value) => Array.isArray(value));
      expect(sources).toEqual(
        INTENT_STATUSES.filter((from) => isAllowedIntentTransition(from, to)),
      );
    },
  );

  it.each(INTENT_STATUSES)(
    "moves by status alone to %s only from a status that may move there",
    async (to) => {
      const [statement] = await builtBy((scope) => [
        moveIntentStatement(scope, { orderRef: ORDER_REF, to }),
      ]);

      const sources = statement?.values.find((value) => Array.isArray(value));
      expect(sources).toEqual(
        INTENT_STATUSES.filter((from) => isAllowedIntentTransition(from, to)),
      );
    },
  );

  it.each([
    ["succeeded", ["transition", "grant", "standing"]],
    ["refunded", ["transition", "reversal", "standing"]],
    ["declined", ["transition", "standing"]],
    ["pending", ["transition", "standing"]],
  ] as const)(
    "settles a %s reading with these statements, in this order",
    async (status: PaymentStatus, names: readonly string[]) => {
      const statements = await builtBy((scope) =>
        settlementStatements(scope, readingReporting(status)),
      );

      expect(statements.map(textOf)).toEqual(names.map((name) => PINNED[name]));
    },
  );

  it.each([
    ["the transition", settleTransitionStatement],
    ["the grant", grantFromIntentStatement],
    ["the reversal", reverseGrantOfIntentStatement],
    ["the standing read", settlementStandingStatement],
  ])("%s refuses a malformed reading itself", async (_label, builder) => {
    const reading = { ...succeeded(), providerPaymentId: "pay 1" };

    await expect(
      builtBy((scope) => [builder(scope, reading)]),
    ).rejects.toThrow();
  });
});

describe("the only writer of a grant (W2-17)", () => {
  it("accepts no credit count and no account, which the type check holds", () => {
    const reading = succeeded();
    // Never called: the directives below are what fails, at type check, if the builder takes either field.
    const typeOnly = () =>
      builtBy((scope) => [
        // @ts-expect-error a grant's credits are the intent's
        grantFromIntentStatement(scope, { ...reading, credits: 1 }),
        // @ts-expect-error a grant's account is the intent's
        grantFromIntentStatement(scope, { ...reading, accountId: "a" }),
      ]);

    expect(typeOnly).toBeTypeOf("function");
  });

  it("takes nothing of a credit count or account a caller slips past the type", async () => {
    const slipped = {
      ...succeeded(),
      credits: 999_999,
      accountId: "z".repeat(21),
    };

    const [statement] = await builtBy((scope) => [
      grantFromIntentStatement(scope, slipped),
    ]);

    expect(statement?.values).not.toContain(999_999);
    expect(statement?.values).not.toContain("z".repeat(21));
  });

  it("is the one insert of a 'grant' in the package's source, and every ledger insert names its kind", () => {
    const inserts = filesUnderSource().flatMap((file) =>
      ledgerInsertsIn(
        readFileSync(resolve(SOURCE_DIRECTORY, file), "utf8"),
      ).map((insert) => `${file}: ${kindsIn(insert).join(",")}`),
    );

    expect(inserts.sort()).toEqual([
      "credit-ledger-statements.ts: reversal",
      "credit-ledger-statements.ts: spend",
      "payment-intent-statements.ts: grant",
      "payment-intent-statements.ts: reversal",
    ]);
  });
});

function filesUnderSource(): string[] {
  return readdirSync(SOURCE_DIRECTORY, {
    recursive: true,
    encoding: "utf8",
  }).filter((file) => file.endsWith(".ts"));
}

/** Each insert into the ledger, from its first word to the end of its template, with or without a conflict clause. */
function ledgerInsertsIn(source: string): string[] {
  return (
    source.match(/insert\s+into\s+(?:public\.)?credit_ledger_entries[^`]*/gi) ??
    []
  );
}

/** The kinds the insert writes as literals: its `select` list or `values`, not a `where` that compares them. */
function kindsIn(insert: string): string[] {
  const [written = ""] = insert.split(/\bwhere\b/i);
  return [...written.matchAll(/'(grant|spend|reversal)'/g)].map(
    (match) => match[1] ?? "",
  );
}

describe("NeonPaymentIntentStore over a scripted driver", () => {
  const moved = [{ order_ref: ORDER_REF }];
  const appended = [{ appended: 1 }];
  const standing = (change: Record<string, unknown> = {}) => [
    intentRow({
      status: "succeeded",
      provider_payment_id: PAYMENT_ID,
      granted_credits: 5,
      reversed_credits: null,
      ...change,
    }),
  ];
  const settle = (
    replies: readonly Reply[],
    status: PaymentStatus = "succeeded",
  ) => {
    const scripted = storeAnswering(...replies);
    return {
      ...scripted,
      outcome: scripted.store.settleProviderEvent(eventReporting(status)),
    };
  };

  it("settles in one transaction under ReadCommitted: the event, the move, the grant and the read", async () => {
    const { outcome, transactions } = settle([
      [[], moved, appended, standing()],
    ]);

    await expect(outcome).resolves.toEqual({ kind: "granted" });
    expect(transactions).toHaveLength(1);
    const [transaction] = transactions;
    expect(transaction?.mode).toEqual({ isolationLevel: "ReadCommitted" });
    expect(transaction?.statements.slice(1).map(textOf)).toEqual(
      ["record", "transition", "grant", "standing"].map((name) => PINNED[name]),
    );
  });

  it("answers reversed for an appended reversal", async () => {
    const read = standing({ status: "refunded", reversed_credits: 5 });

    const { outcome } = settle([[[], moved, appended, read]], "refunded");

    await expect(outcome).resolves.toEqual({ kind: "reversed" });
  });

  it("answers no intent from a read with no row", async () => {
    const { outcome } = settle([[[], [], [], []]]);

    await expect(outcome).resolves.toEqual({ kind: "no-intent" });
  });

  it.each([
    [
      "a succeeded intent with no grant",
      "succeeded",
      [[], [], [], standing({ granted_credits: null })],
    ],
    [
      "a pending intent a success did not move",
      "succeeded",
      [[], [], [], standing({ status: "pending", granted_credits: null })],
    ],
    [
      "a refunded intent whose grant was not reversed",
      "refunded",
      [[], moved, [], standing({ status: "refunded" })],
    ],
  ] as const)(
    "throws rather than answer %s as handled",
    async (_label, status, replies) => {
      const { outcome } = settle([[...replies]], status);

      await expect(outcome).rejects.toBeInstanceOf(PaymentIntentStoreError);
    },
  );

  it.each([
    ["two rows moved", [[], [...moved, ...moved], appended, standing()]],
    ["two rows appended", [[], moved, [...appended, ...appended], standing()]],
    ["two intents", [[], moved, appended, [...standing(), ...standing()]]],
    ["an unknown status", [[], [], [], standing({ status: "paid" })]],
    [
      "an amount that is no int8",
      [[], [], [], standing({ amount_minor: "1e3" })],
    ],
    [
      "a granted count that is no amount",
      [[], [], [], standing({ granted_credits: "5" })],
    ],
    [
      "a missing payment id column",
      [[], [], [], standing({ provider_payment_id: undefined })],
    ],
    ["too few results", [[], moved]],
  ])("throws for a reply of %s", async (_label, replies) => {
    const { outcome } = settle([replies]);

    await expect(outcome).rejects.toBeInstanceOf(PaymentIntentStoreError);
  });

  it.each([
    [
      "the payment id's global key",
      driverError("23505", "payment_intents_provider_payment_id_is_unique"),
      { kind: "payment-id-taken" },
    ],
    [
      "the balance's range check",
      driverError("23514", "credit_balances_balance_is_safe"),
      { kind: "refused", code: "BALANCE_OUT_OF_RANGE" },
    ],
  ])("names a rollback by %s", async (_label, failure, expected) => {
    const { outcome } = settle([thrown(failure)]);

    await expect(outcome).resolves.toEqual(expected);
  });

  it.each([
    ["another unique key", driverError("23505", "payment_intents_pkey")],
    ["another check", driverError("23514", "credit_balances_account_id_shape")],
    [
      "the range check's name under another code",
      driverError("23505", "credit_balances_balance_is_safe"),
    ],
    ["a missing grant", driverError("42501")],
  ])(
    "throws a store error without the driver's text for %s",
    async (_label, failure) => {
      const { outcome } = settle([thrown(failure)]);

      const error = await outcome.catch((raised: unknown) => raised);

      expect(error).toBeInstanceOf(PaymentIntentStoreError);
      expect(
        JSON.stringify(error, ["message", "cause", "name", "code"]),
      ).not.toContain("S3cret");
    },
  );

  it("sends a committed settlement again after a lost reply, and answers already settled (W2-19)", async () => {
    const lost = new SyntaxError("Unexpected end of JSON input");

    const { outcome, transactions } = settle([
      thrown(lost),
      [[], [], [], standing()],
    ]);

    await expect(outcome).resolves.toEqual({ kind: "already-settled" });
    expect(transactions).toHaveLength(2);
    expect(transactions[1]?.statements.map(textOf)).toEqual(
      transactions[0]?.statements.map(textOf),
    );
  });

  it("sends nothing for a malformed event", async () => {
    const { store, transactions } = storeAnswering();

    const outcome = await store.settleProviderEvent({
      ...eventReporting("succeeded"),
      providerPaymentId: "p".repeat(151),
    });

    expect(outcome).toEqual({ kind: "invalid-event" });
    expect(transactions).toEqual([]);
  });

  it.each(["a\u0000b", "a\uD800b"])(
    "sends nothing for the unsendable order reference %j",
    async (orderRef) => {
      const { store, transactions } = storeAnswering();

      const answers = [
        await store.findIntent(orderRef),
        await store.attachProviderPaymentId({ ...attachment, orderRef }),
        await store.transition({ orderRef, to: "unknown" }),
        await store.settleProviderEvent({
          ...eventReporting("succeeded"),
          orderRef,
        }),
      ];

      const unknown = { kind: "no-intent" };
      expect(answers).toEqual([undefined, unknown, unknown, unknown]);
      expect(transactions).toEqual([]);
    },
  );

  it("settles the event it was given, whatever the caller changes while a retry waits", async () => {
    const event = eventReporting("succeeded");
    const money = { ...event.money };
    const given = { ...event, money };
    const { store, transactions } = storeAnswering(
      thrown(new SyntaxError("Unexpected end of JSON input")),
      [[], [], [], standing()],
    );

    const outcome = store.settleProviderEvent(given);
    money.amountMinor = 1;
    given.providerPaymentId = "other";

    await expect(outcome).resolves.toEqual({ kind: "already-settled" });
    expect(transactions[1]?.statements.map(({ values }) => values)).toEqual(
      transactions[0]?.statements.map(({ values }) => values),
    );
  });

  it("sends nothing for a move a settlement alone may make", async () => {
    const { store, transactions } = storeAnswering();

    await expect(
      store.transition({ orderRef: ORDER_REF, to: "succeeded" as "declined" }),
    ).rejects.toThrow(/Refusing to move/);
    expect(transactions).toEqual([]);
  });

  it("maps a taken payment id on attach, and refuses a malformed one before sending", async () => {
    const taken = driverError(
      "23505",
      "payment_intents_provider_payment_id_is_unique",
    );
    const { store, transactions } = storeAnswering(thrown(taken));

    await expect(store.attachProviderPaymentId(attachment)).resolves.toEqual({
      kind: "payment-id-taken",
    });
    await expect(
      store.attachProviderPaymentId({ ...attachment, providerPaymentId: "" }),
    ).resolves.toEqual({ kind: "invalid-payment-id" });
    expect(transactions).toHaveLength(1);
  });

  it.each([
    ["a create that wrote nothing and reads no intent", "create"],
    ["an attach that wrote nothing over an intent with no id", "attach"],
    ["a move that wrote nothing over an intent that may move", "move"],
  ])("throws for %s", async (_label, method) => {
    const read = method === "create" ? [] : [intentRow()];
    const { store } = storeAnswering([[], read]);

    const call =
      method === "create"
        ? store.createPendingIntent(intentRequest)
        : method === "attach"
          ? store.attachProviderPaymentId(attachment)
          : store.transition({ orderRef: ORDER_REF, to: "declined" });

    await expect(call).rejects.toBeInstanceOf(PaymentIntentStoreError);
  });
});
