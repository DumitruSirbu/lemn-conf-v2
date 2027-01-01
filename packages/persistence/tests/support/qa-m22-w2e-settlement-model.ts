// Adversarial QA: a second, independent statement of what M22 §12.2 D11/D12 and §12.12/§12.13 say a payment does, and a
// runner that plays one script on a store and on this model. It imports no rule from the code under test: not
// `judgeSettlement`, not `isAllowedIntentTransition`. The two stores share both, so their agreeing proves neither.
import { grantKeyOf, reversalKeyOf } from "@lemnaria/configurator-domain";
import type {
  IntentStatus,
  Money,
  PaymentStatus,
} from "@lemnaria/configurator-domain";

import type { SettlementOutcome } from "../../src/payment-intent-store.js";
import { nameOf } from "./payment-intent-fixtures.js";
import type {
  PaymentHolder,
  PaymentIntentContractSubject,
} from "./payment-intent-fixtures.js";

export type Reference = "first" | "second" | "unheld";
export type PaymentIdSlot = "p0" | "p1";
export type KeySlot = "k0" | "k1" | "k2";
export type ProviderName = "mock" | "maib";
export type MoneyVariant = "asked" | "other-amount" | "other-currency";

export type Step =
  | {
      readonly do: "settle";
      readonly org: PaymentHolder;
      readonly ref: Reference;
      readonly status: PaymentStatus;
      readonly provider: ProviderName;
      readonly money: MoneyVariant;
      readonly paymentId: PaymentIdSlot;
      readonly key: KeySlot;
    }
  | {
      readonly do: "attach";
      readonly org: PaymentHolder;
      readonly ref: Reference;
      readonly paymentId: PaymentIdSlot;
    }
  | {
      readonly do: "move";
      readonly org: PaymentHolder;
      readonly ref: Reference;
      readonly to: "declined" | "unknown";
    }
  | {
      readonly do: "take-back";
      readonly org: PaymentHolder;
      readonly ref: Reference;
      readonly part: "all" | "part";
    };

interface Slot {
  readonly org: PaymentHolder;
  readonly ref: Reference;
  readonly credits: number;
  readonly money: Money;
}

// The rival holds an intent under the own organization's first reference, for other credits and other money.
const SLOTS: readonly Slot[] = [
  {
    org: "own",
    ref: "first",
    credits: 3,
    money: { amountMinor: 100, currency: "MDL" },
  },
  {
    org: "own",
    ref: "second",
    credits: 5,
    money: { amountMinor: 200, currency: "MDL" },
  },
  {
    org: "rival",
    ref: "first",
    credits: 7,
    money: { amountMinor: 300, currency: "EUR" },
  },
];

const PROVIDERS: readonly ProviderName[] = ["mock", "maib"];
const KEYS: readonly KeySlot[] = ["k0", "k1", "k2"];
const ORGANIZATIONS: readonly PaymentHolder[] = ["own", "rival"];
const OPEN_MOVES: Readonly<Record<IntentStatus, readonly IntentStatus[]>> = {
  pending: ["succeeded", "declined", "unknown", "refunded"],
  succeeded: ["refunded"],
  declined: [],
  unknown: [],
  refunded: [],
};

function moneyOf(
  slot: Slot | undefined,
  variant: MoneyVariant,
): { amountMinor: number; currency: string } {
  const asked = (slot ?? SLOTS[0])?.money ?? {
    amountMinor: 100,
    currency: "MDL",
  };
  if (variant === "other-amount") {
    return { ...asked, amountMinor: asked.amountMinor + 1 };
  }
  if (variant === "other-currency") return { ...asked, currency: "USD" };
  return { ...asked };
}

function slotOf(org: PaymentHolder, ref: Reference): Slot | undefined {
  return SLOTS.find((slot) => slot.org === org && slot.ref === ref);
}

// ---------------------------------------------------------------- the model

interface ModelIntent {
  readonly slot: Slot;
  status: IntentStatus;
  paymentId?: PaymentIdSlot;
}

interface ModelGrant {
  readonly org: PaymentHolder;
  readonly paymentId: PaymentIdSlot;
  readonly credits: number;
  reversed?: number;
}

class Model {
  readonly intents: ModelIntent[] = SLOTS.map((slot) => ({
    slot,
    status: "pending",
  }));
  readonly grants: ModelGrant[] = [];
  readonly events = new Map<string, PaymentHolder>();

  play(step: Step): string {
    const intent = this.intents.find(
      ({ slot }) => slot.org === step.org && slot.ref === step.ref,
    );
    switch (step.do) {
      case "settle":
        return this.settle(step, intent);
      case "attach":
        return this.attach(intent, step.paymentId);
      case "move":
        return this.move(intent, step.to);
      case "take-back":
        return this.takeBack(intent, step.part);
    }
  }

  private isHeldElsewhere(intent: ModelIntent, paymentId: PaymentIdSlot) {
    // Every intent of the world is of one provider, `mock`, so the global key is the payment id.
    return this.intents.some(
      (other) => other !== intent && other.paymentId === paymentId,
    );
  }

  private grantOf(org: PaymentHolder, paymentId: PaymentIdSlot) {
    return this.grants.find(
      (grant) => grant.org === org && grant.paymentId === paymentId,
    );
  }

  private settle(
    step: Extract<Step, { do: "settle" }>,
    intent: ModelIntent | undefined,
  ): string {
    const answer = this.judge(step, intent);
    if (answer === "payment-id-taken") return answer;
    const key = `${step.provider} ${step.key}`;
    if (!this.events.has(key)) this.events.set(key, step.org);
    return answer;
  }

  private judge(
    step: Extract<Step, { do: "settle" }>,
    intent: ModelIntent | undefined,
  ): string {
    if (intent === undefined) return "no-intent";
    if (step.provider !== "mock") return "provider-mismatch";
    if (intent.paymentId && intent.paymentId !== step.paymentId) {
      return "payment-id-mismatch";
    }
    const asked = intent.slot.money;
    const reported = moneyOf(intent.slot, step.money);
    if (
      reported.amountMinor !== asked.amountMinor ||
      reported.currency !== asked.currency
    ) {
      return "money-mismatch";
    }
    const grant = this.grantOf(step.org, step.paymentId);
    if (intent.status === step.status) {
      if (step.status === "pending") return "recorded";
      const isPartial =
        step.status === "refunded" &&
        grant?.reversed !== undefined &&
        grant.reversed < grant.credits;
      return isPartial ? "partial-reversal-held" : "already-settled";
    }
    if (!OPEN_MOVES[intent.status].includes(step.status)) {
      return "transition-refused";
    }
    if (this.isHeldElsewhere(intent, step.paymentId)) {
      return "payment-id-taken";
    }
    intent.status = step.status;
    intent.paymentId = step.paymentId;
    return this.ledgerEffect(step, intent, grant);
  }

  private ledgerEffect(
    step: Extract<Step, { do: "settle" }>,
    intent: ModelIntent,
    grant: ModelGrant | undefined,
  ): string {
    if (step.status === "succeeded") {
      this.grants.push({
        org: step.org,
        paymentId: step.paymentId,
        credits: intent.slot.credits,
      });
      return "granted";
    }
    if (step.status !== "refunded" || grant === undefined) return "recorded";
    if (grant.reversed === undefined) {
      grant.reversed = grant.credits;
      return "reversed";
    }
    return grant.reversed < grant.credits
      ? "partial-reversal-held"
      : "already-settled";
  }

  private attach(
    intent: ModelIntent | undefined,
    paymentId: PaymentIdSlot,
  ): string {
    if (intent === undefined) return "no-intent";
    if (intent.paymentId && intent.paymentId !== paymentId) {
      return "payment-id-mismatch";
    }
    if (this.isHeldElsewhere(intent, paymentId)) return "payment-id-taken";
    intent.paymentId = paymentId;
    return "attached";
  }

  private move(
    intent: ModelIntent | undefined,
    to: "declined" | "unknown",
  ): string {
    if (intent === undefined) return "no-intent";
    if (intent.status === to) return "already-settled";
    if (!OPEN_MOVES[intent.status].includes(to)) return "transition-refused";
    intent.status = to;
    return "moved";
  }

  private takeBack(
    intent: ModelIntent | undefined,
    part: "all" | "part",
  ): string {
    const grant =
      intent?.paymentId && this.grantOf(intent.slot.org, intent.paymentId);
    if (!grant || grant.reversed !== undefined) return "skipped";
    grant.reversed = part === "all" ? grant.credits : grant.credits - 1;
    return "appended";
  }

  observe(): Observation {
    return {
      intents: this.intents.map((intent) => ({
        status: intent.status,
        paymentId: intent.paymentId,
      })),
      ledgers: ORGANIZATIONS.map((org) => this.ledgerOf(org)),
      events: PROVIDERS.flatMap((provider) =>
        KEYS.map((key) => this.events.get(`${provider} ${key}`)),
      ),
    };
  }

  private ledgerOf(org: PaymentHolder) {
    const held = this.grants.filter((grant) => grant.org === org);
    const entries = held.flatMap((grant) => [
      `grant ${grant.paymentId} ${String(grant.credits)}`,
      ...(grant.reversed === undefined
        ? []
        : [`reversal ${grant.paymentId} ${String(grant.reversed)}`]),
    ]);
    const balance = held.reduce(
      (sum, grant) => sum + grant.credits - (grant.reversed ?? 0),
      0,
    );
    return { entries: entries.sort(), balance };
  }
}

// ---------------------------------------------------------------- the store

export interface Observation {
  readonly intents: readonly {
    readonly status: IntentStatus | undefined;
    /** A `p0` or `p1` of the run, or the id itself where it is neither. */
    readonly paymentId: string | undefined;
  }[];
  readonly ledgers: readonly {
    readonly entries: readonly string[];
    readonly balance: number;
  }[];
  readonly events: readonly (PaymentHolder | undefined)[];
}

export interface Played {
  readonly answers: readonly string[];
  readonly observation: Observation;
}

export function playOnModel(steps: readonly Step[]): Played {
  const model = new Model();
  const answers = steps.map((step) => model.play(step));
  return { answers, observation: model.observe() };
}

/** The ids one run of a script writes: payment ids and event keys are global, so no two runs may share one. */
function idsOf(subject: PaymentIntentContractSubject) {
  const run = subject.newPaymentId();
  const refs: Record<Reference, string> = {
    first: subject.newOrderRef(),
    second: subject.newOrderRef(),
    unheld: subject.newOrderRef(),
  };
  return {
    accountId: subject.newAccountId(),
    refs,
    paymentIdOf: (slot: PaymentIdSlot) => `${run}_${slot}`,
    keyOf: (slot: KeySlot) => `${run}:${slot}`,
  };
}

type Ids = ReturnType<typeof idsOf>;

export async function playOnStore(
  subject: PaymentIntentContractSubject,
  steps: readonly Step[],
): Promise<Played> {
  const ids = idsOf(subject);
  const storeOf = (org: PaymentHolder) =>
    org === "own" ? subject.createStore() : subject.createRivalStore();
  for (const slot of SLOTS) {
    await storeOf(slot.org).createPendingIntent({
      accountId: ids.accountId,
      orderRef: ids.refs[slot.ref],
      provider: "mock",
      packId: "starter",
      credits: slot.credits,
      money: slot.money,
    });
  }

  const playOne = async (step: Step): Promise<string> => {
    const store = storeOf(step.org);
    const orderRef = ids.refs[step.ref];
    switch (step.do) {
      case "settle": {
        const outcome: SettlementOutcome = await store.settleProviderEvent({
          provider: step.provider,
          dedupeKey: ids.keyOf(step.key),
          providerPaymentId: ids.paymentIdOf(step.paymentId),
          orderRef,
          status: step.status,
          money: moneyOf(slotOf(step.org, step.ref), step.money),
        });
        return nameOf(outcome);
      }
      case "attach":
        return (
          await store.attachProviderPaymentId({
            orderRef,
            providerPaymentId: ids.paymentIdOf(step.paymentId),
          })
        ).kind;
      case "move":
        return (await store.transition({ orderRef, to: step.to })).kind;
      case "take-back":
        return takeBack(step);
    }
  };

  const takeBack = async (
    step: Extract<Step, { do: "take-back" }>,
  ): Promise<string> => {
    const intent = await storeOf(step.org).findIntent(ids.refs[step.ref]);
    const paymentId = intent?.providerPaymentId;
    if (paymentId === undefined) return "skipped";
    const ledger = subject.createLedger(step.org);
    const grantKey = grantKeyOf("mock", paymentId);
    const entries = await ledger.readLedger(ids.accountId);
    const grant = entries.find((entry) => entry.idempotencyKey === grantKey);
    const isTaken = entries.some(
      (entry) => entry.kind === "reversal" && entry.reversesKey === grantKey,
    );
    if (grant === undefined || isTaken) return "skipped";
    const outcome = await ledger.reverse({
      accountId: ids.accountId,
      idempotencyKey: reversalKeyOf("mock", paymentId),
      reversesKey: grantKey,
      credits: step.part === "all" ? grant.credits : grant.credits - 1,
    });
    return outcome.kind;
  };

  const answers: string[] = [];
  for (const step of steps) {
    answers.push(
      await playOne(step).catch(
        (failure: unknown) => `threw ${(failure as Error).name}`,
      ),
    );
  }
  return { answers, observation: await observe(subject, ids) };
}

async function observe(
  subject: PaymentIntentContractSubject,
  ids: Ids,
): Promise<Observation> {
  const slotNames = new Map(
    (["p0", "p1"] as const).map((slot) => [ids.paymentIdOf(slot), slot]),
  );
  const named = (paymentId: string) => slotNames.get(paymentId) ?? paymentId;

  const intents = await Promise.all(
    SLOTS.map(async (slot) => {
      const store =
        slot.org === "own" ? subject.createStore() : subject.createRivalStore();
      const intent = await store.findIntent(ids.refs[slot.ref]);
      const paymentId = intent?.providerPaymentId;
      return {
        status: intent?.status,
        paymentId: paymentId === undefined ? undefined : named(paymentId),
      };
    }),
  );
  const ledgers = await Promise.all(
    ORGANIZATIONS.map(async (org) => {
      const ledger = subject.createLedger(org);
      const entries = await ledger.readLedger(ids.accountId);
      const described = entries.map((entry) => {
        const paymentId = entry.idempotencyKey.split(":").slice(2).join(":");
        return `${entry.kind} ${named(paymentId)} ${String(entry.credits)}`;
      });
      return {
        entries: described.sort(),
        balance: await ledger.readBalance(ids.accountId),
      };
    }),
  );
  const events = await Promise.all(
    PROVIDERS.flatMap((provider) =>
      KEYS.map((key) =>
        subject.eventHolderOf({ provider, dedupeKey: ids.keyOf(key) }),
      ),
    ),
  );
  return { intents, ledgers, events };
}

// ---------------------------------------------------------------- the matrix

const settleFirst = (
  status: PaymentStatus,
  paymentId: PaymentIdSlot,
  key: KeySlot = "k1",
): Step => ({
  do: "settle",
  org: "own",
  ref: "first",
  status,
  provider: "mock",
  money: "asked",
  paymentId,
  key,
});

const own = { org: "own", ref: "first" } as const;
const attach = (paymentId: PaymentIdSlot): Step => ({
  do: "attach",
  ...own,
  paymentId,
});
const move = (to: "declined" | "unknown"): Step => ({
  do: "move",
  ...own,
  to,
});
const takeBack = (part: "all" | "part"): Step => ({
  do: "take-back",
  ...own,
  part,
});

/** Every state the first intent can be brought to through the public API. The judged event reports `p0`. */
export const STATES: Readonly<Record<string, readonly Step[]>> = {
  "pending, no id": [],
  "pending, its id": [attach("p0")],
  "pending, another id": [attach("p1")],
  "pending, id held by a sibling": [
    { do: "attach", org: "own", ref: "second", paymentId: "p0" },
  ],
  "pending, id held by the rival": [
    { do: "attach", org: "rival", ref: "first", paymentId: "p0" },
  ],
  "declined by move, no id": [move("declined")],
  "declined by move, id held by a sibling": [
    move("declined"),
    { do: "attach", org: "own", ref: "second", paymentId: "p0" },
  ],
  "declined, its id": [settleFirst("declined", "p0")],
  "declined, another id": [settleFirst("declined", "p1")],
  "unknown, no id": [move("unknown")],
  "unknown, its id": [move("unknown"), attach("p0")],
  "unknown, another id": [move("unknown"), attach("p1")],
  "succeeded, its id": [settleFirst("succeeded", "p0")],
  "succeeded, another id": [settleFirst("succeeded", "p1")],
  "succeeded, partly taken back": [
    settleFirst("succeeded", "p0"),
    takeBack("part"),
  ],
  "succeeded, wholly taken back": [
    settleFirst("succeeded", "p0"),
    takeBack("all"),
  ],
  "refunded before success, its id": [settleFirst("refunded", "p0")],
  "refunded before success, another id": [settleFirst("refunded", "p1")],
  "refunded after success": [
    settleFirst("succeeded", "p0"),
    settleFirst("refunded", "p0", "k2"),
  ],
  "refunded after success, another id": [
    settleFirst("succeeded", "p1"),
    settleFirst("refunded", "p1", "k2"),
  ],
  "refunded over a partial reversal": [
    settleFirst("succeeded", "p0"),
    takeBack("part"),
    settleFirst("refunded", "p0", "k2"),
  ],
};

export interface Cell {
  readonly name: string;
  readonly steps: readonly Step[];
}

/** Each state, then one reading delivered twice, over every status, money and provider. */
export function matrixCells(): Cell[] {
  const statuses = ["pending", "succeeded", "declined", "refunded"] as const;
  const monies = ["asked", "other-amount", "other-currency"] as const;
  return Object.entries(STATES).flatMap(([state, setup]) =>
    statuses.flatMap((status) =>
      monies.flatMap((money) =>
        PROVIDERS.map((provider) => {
          const judged: Step = {
            do: "settle",
            org: "own",
            ref: "first",
            status,
            provider,
            money,
            paymentId: "p0",
            key: "k0",
          };
          return {
            name: `${state} <- ${status}, ${money}, ${provider}`,
            steps: [...setup, judged, judged],
          };
        }),
      ),
    ),
  );
}
