// Adversarial QA of M22 W2-E with no database: the shared counterexamples on the fake, the fake against a model of the
// plan, the Neon store's naming of failures and reading of rows over a scripted driver, and the code's shapes against
// the columns' checks.
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { FakeBillingTables } from "../src/fake-billing-tables.js";
import { FakeCreditLedgerStore } from "../src/fake-credit-ledger-store.js";
import { FakePaymentIntentStore } from "../src/fake-payment-intent-store.js";
import { generateAccountId } from "../src/generate-account-id.js";
import {
  PaymentIntentStoreError,
  isSettleableEvent,
  requireIntentRequest,
} from "../src/payment-intent-store.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import type {
  PaymentHolder,
  PaymentIntentContractSubject,
} from "./support/payment-intent-fixtures.js";
import {
  describeMatrix,
  describeSequences,
  describeSettlementCounterexamples,
  STEP,
} from "./support/qa-m22-w2e-settlement-cases.js";
import { playOnModel } from "./support/qa-m22-w2e-settlement-model.js";
import {
  ORDER_REF,
  PAYMENT_ID,
  attachment,
  driverError,
  eventReporting,
  intentRequest,
  intentRow,
  storeAnswering,
  thrown,
} from "./support/scripted-payment-intents.js";

const SEED = 20270101;
const ORGANIZATION_OF: Record<PaymentHolder, typeof FAKE_ORGANIZATION_A> = {
  own: FAKE_ORGANIZATION_A,
  rival: FAKE_ORGANIZATION_B,
};

function fakeSubject(): PaymentIntentContractSubject {
  const tables = new FakeBillingTables();
  return {
    createStore: () => new FakePaymentIntentStore(FAKE_ORGANIZATION_A, tables),
    createRivalStore: () =>
      new FakePaymentIntentStore(FAKE_ORGANIZATION_B, tables),
    createLedger: (holder) =>
      new FakeCreditLedgerStore(ORGANIZATION_OF[holder], tables),
    newAccountId: generateAccountId,
    newOrderRef: generateAccountId,
    newPaymentId: () => `pay_${generateAccountId()}`,
    plantBalance: (accountId, balance) => {
      tables.plantBalance(
        { organizationId: FAKE_ORGANIZATION_A, accountId },
        balance,
      );
      return Promise.resolve();
    },
    eventHolderOf: (event) => {
      const organizationId = tables.eventHolderOf(event);
      return Promise.resolve(
        (["own", "rival"] as const).find(
          (side) => ORGANIZATION_OF[side] === organizationId,
        ),
      );
    },
  };
}

describe("FakePaymentIntentStore, counterexamples", () => {
  const subject = fakeSubject();

  describeSettlementCounterexamples(subject);
  describeMatrix(subject);
  describeSequences(subject, { numRuns: 3_000, seed: SEED, maxSteps: 14 });
});

describe("the sequences above are not vacuous", () => {
  it("reach every outcome a settlement can name from a well-formed event", () => {
    const seen = new Set(
      fc
        .sample(fc.array(STEP, { minLength: 1, maxLength: 14 }), {
          numRuns: 3_000,
          seed: SEED,
        })
        .flatMap((steps) => {
          const { answers } = playOnModel(steps);
          return answers.filter((_, index) => steps[index]?.do === "settle");
        }),
    );

    expect([...seen].sort()).toEqual([
      "already-settled",
      "granted",
      "money-mismatch",
      "no-intent",
      "partial-reversal-held",
      "payment-id-mismatch",
      "payment-id-taken",
      "provider-mismatch",
      "recorded",
      "reversed",
      "transition-refused",
    ]);
  });
});

// ---------------------------------------------------------------- the names of failures

const PAYMENT_ID_KEY = "payment_intents_provider_payment_id_is_unique";
const BALANCE_CHECK = "credit_balances_balance_is_safe";

describe("the Neon store names a failure by its own constraint only", () => {
  it.each([
    ["the event's key", driverError("23505", "provider_events_pkey")],
    ["the ledger's key", driverError("23505", "credit_ledger_entries_pkey")],
    [
      "the second-reversal index",
      driverError("23505", "credit_ledger_entries_one_reversal_per_grant"),
    ],
    [
      "the payment id's shape check",
      driverError("23514", "payment_intents_provider_payment_id_shape"),
    ],
    [
      "the payment id's key under another code",
      driverError("23514", PAYMENT_ID_KEY),
    ],
    ["no constraint at all", driverError("23505")],
    ["row security", driverError("42501")],
  ])("is a store error for %s on a settlement", async (_label, failure) => {
    const { store } = storeAnswering(thrown(failure));

    const settling = store.settleProviderEvent(eventReporting("succeeded"));

    await expect(settling).rejects.toBeInstanceOf(PaymentIntentStoreError);
  });

  it.each([
    ["the balance check", driverError("23514", BALANCE_CHECK)],
    ["another unique key", driverError("23505", "payment_intents_pkey")],
  ])("is a store error for %s on an attach", async (_label, failure) => {
    const { store } = storeAnswering(thrown(failure));

    await expect(
      store.attachProviderPaymentId(attachment),
    ).rejects.toBeInstanceOf(PaymentIntentStoreError);
  });

  it.each(["create", "move", "read"] as const)(
    "answers no outcome for the payment id's key on a %s",
    async (method) => {
      const { store } = storeAnswering(
        thrown(driverError("23505", PAYMENT_ID_KEY)),
      );
      const calls = {
        create: () => store.createPendingIntent(intentRequest),
        move: () => store.transition({ orderRef: ORDER_REF, to: "unknown" }),
        read: () => store.findIntent(ORDER_REF),
      };

      await expect(calls[method]()).rejects.toBeInstanceOf(
        PaymentIntentStoreError,
      );
    },
  );

  it("keeps no payment id, account or order reference on a store error", async () => {
    const { store } = storeAnswering(thrown(driverError("42501")));

    const error = await store
      .settleProviderEvent(eventReporting("succeeded"))
      .catch((failure: unknown) => failure);

    const shown = JSON.stringify(error, ["message", "cause", "name", "code"]);
    expect(shown).not.toContain(PAYMENT_ID);
    expect(shown).not.toContain(ORDER_REF);
  });
});

// ---------------------------------------------------------------- rows read back

const DECIMAL_OF_A_SAFE_INTEGER = /^[1-9][0-9]*$/;

async function readOf(change: Record<string, unknown>) {
  const { store } = storeAnswering([[intentRow(change)]]);
  return store.findIntent(ORDER_REF).catch((failure: unknown) => failure);
}

describe("an intent row read back", () => {
  it("is the exact amount for any text the column can give, and a store error for any other", async () => {
    const texts = fc.oneof(
      fc.bigInt({ min: -(2n ** 63n), max: 2n ** 63n - 1n }).map(String),
      fc.maxSafeInteger().map(String),
      fc.string(),
      fc.constantFrom(
        "0",
        "-0",
        "01",
        "+1",
        "1.0",
        " 1",
        "1 ",
        "1e3",
        "0x10",
        "9007199254740991",
        "9007199254740992",
        "9007199254740993",
      ),
    );

    await fc.assert(
      fc.asyncProperty(texts, async (text) => {
        const read = await readOf({ amount_minor: text });

        const isAmount =
          DECIMAL_OF_A_SAFE_INTEGER.test(text) &&
          BigInt(text) <= BigInt(Number.MAX_SAFE_INTEGER);
        if (isAmount) {
          expect(read).toMatchObject({
            money: { amountMinor: Number(text) },
          });
        } else {
          expect(read).toBeInstanceOf(PaymentIntentStoreError);
        }
      }),
      { numRuns: 2_000, seed: SEED },
    );
  });

  it.each([
    ["a numeric amount", { amount_minor: 9_900 }],
    ["no credits", { credits: 0 }],
    ["credits past the bound", { credits: 1_000_001 }],
    ["credits as text", { credits: "5" }],
    ["a lower-case currency", { currency: "mdl" }],
    ["an empty payment id", { provider_payment_id: "" }],
    ["an empty account", { account_id: "" }],
    ["a null status", { status: null }],
  ])("is a store error for %s", async (_label, change) => {
    expect(await readOf(change)).toBeInstanceOf(PaymentIntentStoreError);
  });
});

// ---------------------------------------------------------------- the code's shapes and the columns'

const MIGRATIONS = resolve(import.meta.dirname, "../src/migrations");

/** The pattern of a named column check, as the migration writes it. */
function columnShape(constraint: string): RegExp {
  const sql = readdirSync(MIGRATIONS)
    .filter((file) => /^006[4-7]_.*\.sql$/.test(file))
    .map((file) => readFileSync(resolve(MIGRATIONS, file), "utf8"))
    .join("\n");
  const found = new RegExp(
    `constraint ${constraint}\\s+check \\([a-z_]+ ~ '([^']+)'\\)`,
  ).exec(sql);
  if (found?.[1] === undefined) throw new Error(`no check ${constraint}`);
  return new RegExp(found[1]);
}

const near = (maxLength: number) =>
  fc.oneof(
    fc.string({
      unit: fc.constantFrom(
        "a",
        "Z",
        "0",
        ":",
        "_",
        "-",
        "!",
        "~",
        " ",
        ".",
        "\n",
        "\u0000",
        "é",
      ),
      maxLength: 6,
    }),
    fc.string({ unit: "grapheme", maxLength: 6 }),
    fc
      .tuple(
        fc.constantFrom("a", "0", "-", "A", ":", "!"),
        fc.integer({ min: maxLength - 2, max: maxLength + 2 }),
      )
      .map(([unit, length]) => unit.repeat(length)),
  );

function isAccepted(request: typeof intentRequest): boolean {
  try {
    requireIntentRequest(request);
    return true;
  } catch {
    return false;
  }
}

describe("what the code accepts is what the column accepts", () => {
  it.each([
    ["orderRef", "payment_intents_order_ref_shape", 21],
    ["provider", "payment_intents_provider_shape", 40],
    ["packId", "payment_intents_pack_id_shape", 40],
    ["accountId", "payment_intents_account_id_shape", 21],
  ] as const)("for a new intent's %s", (field, constraint, maxLength) => {
    const shape = columnShape(constraint);

    fc.assert(
      fc.property(near(maxLength), (value) => {
        expect(isAccepted({ ...intentRequest, [field]: value })).toBe(
          shape.test(value),
        );
      }),
      { numRuns: 3_000, seed: SEED },
    );
  });

  it.each([
    ["dedupeKey", "provider_events_dedupe_key_shape", 255],
    ["providerPaymentId", "payment_intents_provider_payment_id_shape", 150],
    ["provider", "provider_events_provider_shape", 40],
  ] as const)("for an event's %s", (field, constraint, maxLength) => {
    const shape = columnShape(constraint);

    fc.assert(
      fc.property(near(maxLength), (value) => {
        const event = { ...eventReporting("succeeded"), [field]: value };

        expect(isSettleableEvent(event)).toBe(shape.test(value));
      }),
      { numRuns: 3_000, seed: SEED },
    );
  });
});
