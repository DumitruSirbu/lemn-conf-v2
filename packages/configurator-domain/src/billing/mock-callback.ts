import {
  isPaymentStatus,
  isValidMoney,
  ProviderEventRejectedError,
  type PaymentReading,
  type ProviderEvent,
  type ProviderEventVerifier,
  type RawProviderEvent,
} from "./payment-gateway.js";

// The mock's signed callback: what its hosted page posts and what its verifier accepts.

export const MOCK_PROVIDER = "mock";
export const MOCK_SIGNATURE_HEADER = "x-mock-signature";

export type Signer = (body: string) => string;

export function signCallback(
  sign: Signer,
  payment: PaymentReading,
): RawProviderEvent {
  const body = JSON.stringify({
    providerPaymentId: payment.providerPaymentId,
    orderRef: payment.orderRef,
    status: payment.status,
    amountMinor: payment.money.amountMinor,
    currency: payment.money.currency,
  });
  return { body, headers: { [MOCK_SIGNATURE_HEADER]: sign(body) } };
}

export function createMockVerifier(sign: Signer): ProviderEventVerifier {
  return {
    verify(raw) {
      const signature = readHeader(raw.headers, MOCK_SIGNATURE_HEADER);
      // Plain comparison: the mock is refused in production, where a real adapter owns a timing-safe check.
      if (signature === undefined || signature !== sign(raw.body)) {
        throw new ProviderEventRejectedError("missing or wrong signature");
      }
      return readEvent(raw.body);
    },
  };
}

function readHeader(
  headers: Readonly<Record<string, string>>,
  name: string,
): string | undefined {
  const matching = Object.keys(headers).find(
    (key) => key.toLowerCase() === name,
  );
  return matching === undefined ? undefined : headers[matching];
}

function readEvent(body: string): ProviderEvent {
  const { providerPaymentId, orderRef, status, amountMinor, currency } =
    parseJsonObject(body);
  const money = { amountMinor, currency };
  if (!isNonEmptyString(providerPaymentId) || !isNonEmptyString(orderRef))
    throw unreadable();
  if (!isPaymentStatus(status) || !isValidMoney(money)) throw unreadable();
  return {
    provider: MOCK_PROVIDER,
    dedupeKey: `${providerPaymentId}:${status}`,
    providerPaymentId,
    orderRef,
    status,
    money,
  };
}

// An empty id would collapse every dedupe key to ":<status>" and make unrelated payments look like repeats.
function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function parseJsonObject(body: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw unreadable();
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    throw unreadable();
  return parsed as Record<string, unknown>;
}

function unreadable(): ProviderEventRejectedError {
  return new ProviderEventRejectedError("unreadable body");
}
