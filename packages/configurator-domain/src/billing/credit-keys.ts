// The server composes every ledger key, so a client's text is only ever the end of a spend's key and cannot occupy
// a grant's (ADR 0200 d4).
import { isValidIdempotencyKey } from "./credit-rules.js";

export const SPEND_PURPOSES = Object.freeze(["mint", "copy", "pass"] as const);

export type SpendPurpose = (typeof SPEND_PURPOSES)[number];

const GRANT_PREFIX = "grant:";
const REVERSAL_PREFIX = "reversal:";

// The provider columns' shape. It holds no `:`, so a provider and a payment id cannot be split a second way.
const PROVIDER_NAME_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;

/** The parts are left out of the message: a spend's suffix is a client's text. */
export class InvalidCreditKeyError extends Error {
  constructor() {
    super(
      "A credit key needs a well-formed provider name or a known purpose, a non-empty last part of ASCII " +
        "letters, digits, ':', '_' and '-', and a length the ledger can store",
    );
    this.name = "InvalidCreditKeyError";
  }
}

export function grantKeyOf(
  provider: string,
  providerPaymentId: string,
): string {
  requireProviderName(provider);
  return composeKey(`${GRANT_PREFIX}${provider}:`, providerPaymentId);
}

export function reversalKeyOf(
  provider: string,
  providerPaymentId: string,
): string {
  requireProviderName(provider);
  return composeKey(`${REVERSAL_PREFIX}${provider}:`, providerPaymentId);
}

export function spendKeyOf(
  purpose: SpendPurpose,
  clientSuffix: string,
): string {
  requireSpendPurpose(purpose);
  return composeKey(`spend:${purpose}:`, clientSuffix);
}

/** Whether a key lies where a grant's or a reversal's is composed. A spend may take no such key. */
export function isGrantOrReversalKey(key: string): boolean {
  return key.startsWith(GRANT_PREFIX) || key.startsWith(REVERSAL_PREFIX);
}

// `test` reads `undefined` and `null` as their names, which match the pattern, so the type is checked first.
function requireProviderName(provider: unknown): void {
  if (typeof provider === "string" && PROVIDER_NAME_PATTERN.test(provider)) {
    return;
  }
  throw new InvalidCreditKeyError();
}

function requireSpendPurpose(purpose: unknown): void {
  if (SPEND_PURPOSES.some((known) => known === purpose)) return;
  throw new InvalidCreditKeyError();
}

// The last part is judged alone first: an empty or `undefined` one would still compose a valid key, shared by
// every caller that sent nothing.
function composeKey(prefix: string, lastPart: string): string {
  if (!isValidIdempotencyKey(lastPart)) throw new InvalidCreditKeyError();
  const key = `${prefix}${lastPart}`;
  if (!isValidIdempotencyKey(key)) throw new InvalidCreditKeyError();
  return key;
}
