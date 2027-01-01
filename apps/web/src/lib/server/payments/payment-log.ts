import "server-only";

import type {
  IntentStatus,
  PaymentStatus,
} from "@lemnaria/configurator-domain";
import type { SettlementOutcome } from "@lemnaria/persistence";

import {
  claimFirstLine,
  UNRESOLVED_ORGANIZATION,
  type LineOrganization,
} from "@/lib/server/organization/log-organization";

// The payment lines (M22 plan D26). A line is built from named members only, so none can hold a payment id, money, an
// account, a body, a signature or an error's message: there is no member to carry one.

/** What a settlement came to, a refusal named by its code. */
export type SettlementOutcomeName =
  | Exclude<SettlementOutcome["kind"], "refused">
  | Extract<SettlementOutcome, { kind: "refused" }>["code"];

export interface ProviderSubject extends LineOrganization {
  readonly provider: string;
}

export interface ProviderEventReport extends ProviderSubject {
  readonly eventStatus: PaymentStatus;
  readonly outcome: SettlementOutcomeName | "settlement-failed";
  readonly orderRef: string;
  readonly intentStatus?: IntentStatus;
}

export interface UnavailablePaymentsReport extends LineOrganization {
  readonly failure: unknown;
}

const LINE_LABEL = "[payments]";
const OTHER_VALUE = "other";

/** The shape of a reference the platform draws; any other text a caller signed is left out. */
const ORDER_REF_SHAPE = /^[A-Za-z0-9_-]{21}$/;
const ERROR_NAME_SHAPE = /^[A-Za-z]{1,64}$/;

/** The lines a caller could repeat at will are written once for the life of the process. */
const writtenFirstLines = new Set<string>();

/** Every member a payment line may hold. */
interface PaymentLine
  extends LineOrganization,
    Partial<Omit<ProviderEventReport, "organizationId">> {
  readonly event: string;
  readonly error?: string;
}

export function reportProviderEventAlert(report: ProviderEventReport): void {
  writeAlert(providerEventLine("payment-event-alert", report));
}

export function reportProviderEventWarning(report: ProviderEventReport): void {
  writeWarning(providerEventLine("payment-event-warning", report));
}

export function reportRejectedEvent(subject: ProviderSubject): void {
  const { organizationId, provider } = subject;
  if (!claimFirstLine(writtenFirstLines, organizationId, "rejected")) return;
  writeWarning({ organizationId, event: "payment-event-rejected", provider });
}

/** A signature that could not be judged at all, which anyone may send: once, though it is an alert. */
export function reportUnverifiableEvent(subject: ProviderSubject): void {
  const { organizationId, provider } = subject;
  if (!claimFirstLine(writtenFirstLines, organizationId, "unverifiable"))
    return;
  writeAlert({ organizationId, event: "payment-event-unverifiable", provider });
}

export function reportUnavailablePayments({
  organizationId,
  failure,
}: UnavailablePaymentsReport): void {
  const error = errorNameOf(failure);
  if (!claimFirstLine(writtenFirstLines, organizationId, error)) return;
  writeAlert({ organizationId, event: "payments-unavailable", error });
}

/** Once for each cause, so that a later, different one is not silent. */
export function reportUnresolvedPaymentOrganization(failure: unknown): void {
  const organizationId = UNRESOLVED_ORGANIZATION;
  const error = errorNameOf(failure);
  const key = `unresolved:${error}`;
  if (!claimFirstLine(writtenFirstLines, organizationId, key)) return;
  const event = "payments-organization-unresolved";
  writeAlert({ organizationId, event, error });
}

function providerEventLine(
  event: string,
  {
    organizationId,
    provider,
    eventStatus,
    outcome,
    intentStatus,
    orderRef,
  }: ProviderEventReport,
): PaymentLine {
  return {
    organizationId,
    event,
    provider,
    eventStatus,
    outcome,
    ...(intentStatus === undefined ? {} : { intentStatus }),
    ...(ORDER_REF_SHAPE.test(orderRef) ? { orderRef } : {}),
  };
}

function errorNameOf(failure: unknown): string {
  return failure instanceof Error && ERROR_NAME_SHAPE.test(failure.name)
    ? failure.name
    : OTHER_VALUE;
}

// A line that cannot be written must not change the answer it is about.
function writeAlert(line: PaymentLine): void {
  try {
    console.error(LINE_LABEL, line);
  } catch {
    // Nothing to fall back to.
  }
}

function writeWarning(line: PaymentLine): void {
  try {
    console.warn(LINE_LABEL, line);
  } catch {
    // Nothing to fall back to.
  }
}
