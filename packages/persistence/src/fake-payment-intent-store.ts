import {
  grantKeyOf,
  isAllowedIntentTransition,
  reversalKeyOf,
} from "@lemnaria/configurator-domain";
import type { ProviderEvent } from "@lemnaria/configurator-domain";

import { FakeBillingTables } from "./fake-billing-tables.js";
import type { FakeIntentKey } from "./fake-billing-tables.js";
import type { OrganizationId } from "./organization-directory.js";
import {
  answerForHeldIntent,
  answerForUnattached,
  answerForUnmoved,
  answerForUnsentEvent,
  copyOfEvent,
  copyOfRequest,
  isProviderPaymentId,
  isSendableText,
  judgeSettlement,
  PaymentIntentStoreError,
  requireIntentRequest,
  requireUnledgeredMove,
} from "./payment-intent-store.js";
import type {
  AttachOutcome,
  CreateIntentOutcome,
  IntentMove,
  MoveOutcome,
  PaymentAttachment,
  PaymentIntentRequest,
  PaymentIntentStore,
  SettlementOutcome,
  SettlementReading,
  StoredPaymentIntent,
} from "./payment-intent-store.js";

type LedgerEffect = "appended" | "nothing" | "out-of-range";

/**
 * In-memory `PaymentIntentStore` for one organization, over the tables the fake ledger store shares. Each method writes
 * what the statements would, or nothing. It is atomic only because no write awaits in the middle, so it proves nothing
 * about concurrency.
 */
export class FakePaymentIntentStore implements PaymentIntentStore {
  readonly organizationId: OrganizationId;
  private readonly tables: FakeBillingTables;

  /** Pass another store's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    tables: FakeBillingTables = new FakeBillingTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- a rejected promise for a refusal, as the Neon store gives.
  async createPendingIntent(
    request: PaymentIntentRequest,
  ): Promise<CreateIntentOutcome> {
    const wanted = copyOfRequest(request);
    requireIntentRequest(wanted);
    const held = this.tables.intentOf(this.keyOf(wanted.orderRef));
    if (held) return answerForHeldIntent(held, wanted);
    this.save({ ...wanted, status: "pending" });
    return { kind: "created" };
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see createPendingIntent.
  async attachProviderPaymentId(
    attachment: PaymentAttachment,
  ): Promise<AttachOutcome> {
    const { orderRef, providerPaymentId } = attachment;
    if (!isProviderPaymentId(providerPaymentId)) {
      return { kind: "invalid-payment-id" };
    }
    if (!isSendableText(orderRef)) return { kind: "no-intent" };
    const intent = this.tables.intentOf(this.keyOf(orderRef));
    if (intent === undefined) return { kind: "no-intent" };
    const mismatch = answerForUnattached(intent, attachment);
    if (mismatch) return mismatch;
    const attached = { ...intent, providerPaymentId };
    if (this.isPaymentIdTaken(attached)) return { kind: "payment-id-taken" };
    this.save(attached);
    return { kind: "attached" };
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see createPendingIntent.
  async findIntent(orderRef: string): Promise<StoredPaymentIntent | undefined> {
    if (!isSendableText(orderRef)) return undefined;
    return this.tables.intentOf(this.keyOf(orderRef));
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see createPendingIntent.
  async transition(move: IntentMove): Promise<MoveOutcome> {
    requireUnledgeredMove(move);
    if (!isSendableText(move.orderRef)) return { kind: "no-intent" };
    const intent = this.tables.intentOf(this.keyOf(move.orderRef));
    if (intent && isAllowedIntentTransition(intent.status, move.to)) {
      this.save({ ...intent, status: move.to });
      return { kind: "moved" };
    }
    const unmoved = answerForUnmoved(intent, move);
    if (unmoved) return unmoved;
    throw new PaymentIntentStoreError("move a payment intent");
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see createPendingIntent.
  async settleProviderEvent(event: ProviderEvent): Promise<SettlementOutcome> {
    const received = copyOfEvent(event);
    const unsent = answerForUnsentEvent(received);
    if (unsent) return unsent;
    const held = this.tables.intentOf(this.keyOf(received.orderRef));
    const moved = held && movedBy(held, received);
    if (moved && this.isPaymentIdTaken(moved)) {
      return { kind: "payment-id-taken" };
    }
    const effect = this.applyToLedger(moved ?? held, received);
    if (effect === "out-of-range") {
      return { kind: "refused", code: "BALANCE_OUT_OF_RANGE" };
    }
    this.tables.recordEvent(this.organizationId, received);
    if (moved) this.save(moved);
    return this.judged(received, {
      hasMoved: moved !== undefined,
      hasAppended: effect === "appended",
    });
  }

  private judged(
    reading: SettlementReading,
    effects: { hasMoved: boolean; hasAppended: boolean },
  ): SettlementOutcome {
    const intent = this.tables.intentOf(this.keyOf(reading.orderRef));
    const kind = judgeSettlement(reading, {
      ...effects,
      ...(intent && { intent, ...this.ledgerOf(intent, reading) }),
    });
    if (kind === undefined) {
      throw new PaymentIntentStoreError("settle a provider event");
    }
    return { kind };
  }

  private ledgerOf(
    { accountId }: StoredPaymentIntent,
    { provider, providerPaymentId }: SettlementReading,
  ) {
    const grantKey = grantKeyOf(provider, providerPaymentId);
    const entries = this.tables.entriesOf(this.accountOf(accountId));
    const grant = entries.find(
      (entry) => entry.kind === "grant" && entry.idempotencyKey === grantKey,
    );
    const reversal = entries.find(
      (entry) => entry.kind === "reversal" && entry.reversesKey === grantKey,
    );
    return {
      ...(grant && { grantedCredits: grant.credits }),
      ...(reversal && { reversedCredits: reversal.credits }),
    };
  }

  /** The grant of a succeeded intent, or the whole reversal of a refunded one, if the ledger holds neither yet. */
  private applyToLedger(
    intent: StoredPaymentIntent | undefined,
    reading: SettlementReading,
  ): LedgerEffect {
    if (intent === undefined || !isPaymentOf(intent, reading)) return "nothing";
    if (intent.status !== reading.status) return "nothing";
    if (reading.status === "succeeded") return this.grant(intent, reading);
    if (reading.status === "refunded") return this.takeBack(intent, reading);
    return "nothing";
  }

  private grant(
    intent: StoredPaymentIntent,
    reading: SettlementReading,
  ): LedgerEffect {
    if (this.ledgerOf(intent, reading).grantedCredits !== undefined) {
      return "nothing";
    }
    const { provider, providerPaymentId } = reading;
    return this.tables.append(this.accountOf(intent.accountId), {
      kind: "grant",
      idempotencyKey: grantKeyOf(provider, providerPaymentId),
      credits: intent.credits,
    }).kind;
  }

  private takeBack(
    intent: StoredPaymentIntent,
    reading: SettlementReading,
  ): LedgerEffect {
    const { grantedCredits, reversedCredits } = this.ledgerOf(intent, reading);
    if (grantedCredits === undefined || reversedCredits !== undefined) {
      return "nothing";
    }
    const { provider, providerPaymentId } = reading;
    return this.tables.append(this.accountOf(intent.accountId), {
      kind: "reversal",
      idempotencyKey: reversalKeyOf(provider, providerPaymentId),
      credits: grantedCredits,
      reversesKey: grantKeyOf(provider, providerPaymentId),
    }).kind;
  }

  private isPaymentIdTaken(intent: StoredPaymentIntent): boolean {
    return this.tables.isPaymentIdHeldElsewhere(
      this.keyOf(intent.orderRef),
      intent,
    );
  }

  private save(intent: StoredPaymentIntent): void {
    this.tables.saveIntent(this.keyOf(intent.orderRef), intent);
  }

  private keyOf(orderRef: string): FakeIntentKey {
    return { organizationId: this.organizationId, orderRef };
  }

  private accountOf(accountId: string) {
    return { organizationId: this.organizationId, accountId };
  }
}

function isSameProviderAndMoney(
  intent: StoredPaymentIntent,
  { provider, money }: SettlementReading,
): boolean {
  return (
    intent.provider === provider &&
    intent.money.amountMinor === money.amountMinor &&
    intent.money.currency === money.currency
  );
}

function isPaymentOf(
  intent: StoredPaymentIntent,
  reading: SettlementReading,
): boolean {
  return (
    isSameProviderAndMoney(intent, reading) &&
    intent.providerPaymentId === reading.providerPaymentId
  );
}

/** The intent as the transition would leave it, or `undefined` where it changes no row. */
function movedBy(
  intent: StoredPaymentIntent,
  reading: SettlementReading,
): StoredPaymentIntent | undefined {
  const { status, providerPaymentId } = reading;
  const isMoved =
    isAllowedIntentTransition(intent.status, status) &&
    isSameProviderAndMoney(intent, reading) &&
    (intent.providerPaymentId ?? providerPaymentId) === providerPaymentId;
  return isMoved ? { ...intent, status, providerPaymentId } : undefined;
}
