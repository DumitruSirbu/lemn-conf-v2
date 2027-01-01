import "server-only";

import {
  PAYMENT_STATUSES,
  type IntentStatus,
  type PaymentStatus,
  type ProviderEvent,
  type ProviderEventVerifier,
  type RawProviderEvent,
} from "@lemnaria/configurator-domain";
import type {
  OrganizationId,
  PaymentIntentStore,
  SettlementOutcome,
} from "@lemnaria/persistence";

import type { PaymentsOn } from "@/lib/server/payments/payment-gateway-instance";
import { getPaymentIntentStore } from "@/lib/server/payments/payment-intent-store-instance";
import {
  reportProviderEventAlert,
  reportProviderEventWarning,
  reportRejectedEvent,
  reportUnverifiableEvent,
  type ProviderEventReport,
  type ProviderSubject,
  type SettlementOutcomeName,
} from "@/lib/server/payments/payment-log";

// What a provider's callback does once its body is read (M22 plan D25, D26): verify, then settle, then say what the
// provider should do with the event. Nothing is asked of a store before the signature holds.

export interface ConfiguredProvider {
  readonly name: string;
  readonly verifier: ProviderEventVerifier;
}

export interface ProviderCallback {
  /** A consumer organization the payment gate admitted. */
  readonly organization: OrganizationId;
  readonly provider: ConfiguredProvider;
  readonly raw: RawProviderEvent;
}

/** `200`: judged, and a repeat would be judged alike. `401`: not the provider's. `503`: send it again. */
export type CallbackStatus = 200 | 401 | 503;

interface OutcomeRule {
  readonly status: Extract<CallbackStatus, 200 | 503>;
  /** The event statuses this outcome is expected for, so no line is written. */
  readonly quietFor: readonly PaymentStatus[];
}

type Severity = "none" | "warning" | "alert";

const REJECTION_ERROR_NAME = "ProviderEventRejectedError";

const JUDGED: OutcomeRule = { status: 200, quietFor: [] };
const ROLLED_BACK: OutcomeRule = { status: 503, quietFor: [] };
const JUDGED_QUIETLY_FOR_A_REFUND: OutcomeRule = {
  status: 200,
  quietFor: ["refunded", "pending", "declined"],
};

// Keyed by every name, so that a new outcome does not compile until it is given a rule.
const OUTCOME_RULES: Readonly<Record<SettlementOutcomeName, OutcomeRule>> = {
  granted: { status: 200, quietFor: ["succeeded", "pending", "declined"] },
  reversed: JUDGED_QUIETLY_FOR_A_REFUND,
  recorded: JUDGED_QUIETLY_FOR_A_REFUND,
  "already-settled": { status: 200, quietFor: PAYMENT_STATUSES },
  "no-intent": JUDGED,
  "provider-mismatch": JUDGED,
  "payment-id-mismatch": JUDGED,
  "money-mismatch": JUDGED,
  "transition-refused": JUDGED,
  "partial-reversal-held": JUDGED,
  "invalid-event": JUDGED,
  "payment-id-taken": ROLLED_BACK,
  BALANCE_OUT_OF_RANGE: ROLLED_BACK,
};

export function configuredProviderOf({ mock }: PaymentsOn): ConfiguredProvider {
  return { name: mock.gateway.provider, verifier: mock.verifier };
}

export async function handleProviderEvent({
  organization,
  provider,
  raw,
}: ProviderCallback): Promise<CallbackStatus> {
  const subject = { organizationId: organization, provider: provider.name };
  let event: ProviderEvent;
  try {
    event = provider.verifier.verify(raw);
  } catch (failure) {
    return answerForUnverified(subject, failure);
  }
  return settleVerifiedEvent(organization, { subject, event });
}

/** A callback that is not the provider's: no store is asked, and the organization's one line is written. */
export function rejectCallback(subject: ProviderSubject): CallbackStatus {
  reportRejectedEvent(subject);
  return 401;
}

function answerForUnverified(
  subject: ProviderSubject,
  failure: unknown,
): CallbackStatus {
  if (isRejection(failure)) return rejectCallback(subject);
  reportUnverifiableEvent(subject);
  return 503;
}

// By name, not by class: the verifier held for the process may come from another load of the domain package than this
// module's, and a rejection must not then become a failure the provider is asked to repeat.
function isRejection(failure: unknown): boolean {
  return failure instanceof Error && failure.name === REJECTION_ERROR_NAME;
}

async function settleVerifiedEvent(
  organization: OrganizationId,
  { subject, event }: { subject: ProviderSubject; event: ProviderEvent },
): Promise<CallbackStatus> {
  const facts = {
    ...subject,
    eventStatus: event.status,
    orderRef: event.orderRef,
  };
  try {
    const store = getPaymentIntentStore(organization);
    const outcome = nameOf(await store.settleProviderEvent(event));
    await reportOutcome(store, { ...facts, outcome });
    return OUTCOME_RULES[outcome].status;
  } catch {
    reportProviderEventAlert({ ...facts, outcome: "settlement-failed" });
    return 503;
  }
}

function nameOf(outcome: SettlementOutcome): SettlementOutcomeName {
  return outcome.kind === "refused" ? outcome.code : outcome.kind;
}

type JudgedReport = ProviderEventReport & {
  readonly outcome: SettlementOutcomeName;
};

async function reportOutcome(
  store: PaymentIntentStore,
  report: JudgedReport,
): Promise<void> {
  const severity = severityOf(report);
  if (severity === "none") return;
  if (isRefusedSuccess(report)) {
    await reportRefusedSuccess(store, report);
  } else if (severity === "alert") {
    reportProviderEventAlert(report);
  } else {
    reportProviderEventWarning(report);
  }
}

// Money that moved and did not end as it should is an alert (M22 plan §12.14), and so is an event nothing recorded.
function severityOf({ outcome, eventStatus }: JudgedReport): Severity {
  const { status, quietFor } = OUTCOME_RULES[outcome];
  if (quietFor.includes(eventStatus)) return "none";
  const hasMovedMoney =
    eventStatus === "succeeded" || eventStatus === "refunded";
  return hasMovedMoney || status === 503 ? "alert" : "warning";
}

function isRefusedSuccess({ outcome, eventStatus }: JudgedReport): boolean {
  return eventStatus === "succeeded" && outcome === "transition-refused";
}

// A success delivered again after its refund is old news; any other refusal is a payment nothing was granted for.
async function reportRefusedSuccess(
  store: PaymentIntentStore,
  report: JudgedReport,
): Promise<void> {
  const intentStatus = await readIntentStatus(store, report.orderRef);
  if (intentStatus === undefined) {
    reportProviderEventAlert(report);
    return;
  }
  const write =
    intentStatus === "refunded"
      ? reportProviderEventWarning
      : reportProviderEventAlert;
  write({ ...report, intentStatus });
}

/** Nothing when it cannot be read: the refusal is reported either way. */
async function readIntentStatus(
  store: PaymentIntentStore,
  orderRef: string,
): Promise<IntentStatus | undefined> {
  try {
    return (await store.findIntent(orderRef))?.status;
  } catch {
    return undefined;
  }
}
