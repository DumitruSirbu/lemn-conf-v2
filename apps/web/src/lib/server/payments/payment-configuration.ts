import "server-only";

import {
  ANY_COUNTRY,
  MOCK_PROVIDER,
  findCreditPackProblems,
  findRoutingTableProblems,
  type CreditPack,
  type CreditPackProblem,
  type PaymentRouting,
  type RoutingRow,
  type RoutingTableProblem,
} from "@lemnaria/configurator-domain";

/** What is sold and who takes the money for it. */
export interface PaymentOffer {
  readonly table: readonly RoutingRow[];
  readonly packs: readonly CreditPack[];
}

export const L5_ROUTING_TABLE: readonly RoutingRow[] = Object.freeze([
  Object.freeze({
    line: "consumer-credits",
    country: ANY_COUNTRY,
    provider: MOCK_PROVIDER,
  }),
]);

/** A pack id that starts so is a stand-in figure, never a price. */
export const PLACEHOLDER_PACK_ID_PREFIX = "placeholder-";

/** Research report 02's figures, in US cents; not prices (roadmap OD-7). */
export const PLACEHOLDER_CREDIT_PACKS: readonly CreditPack[] = Object.freeze([
  placeholderPack(10, 500),
  placeholderPack(30, 1_200),
  placeholderPack(75, 2_500),
]);

export const SHIPPED_PAYMENT_OFFER: PaymentOffer = Object.freeze({
  table: L5_ROUTING_TABLE,
  packs: PLACEHOLDER_CREDIT_PACKS,
});

/** A pack is named by its index: a configured id may be anything, so no problem carries it. */
export interface PaymentConfigurationProblem {
  readonly code:
    | RoutingTableProblem["code"]
    | CreditPackProblem["code"]
    | "PLACEHOLDER_PACKS_WITH_REAL_PROVIDER";
  readonly rowIndex?: number;
  readonly packIndex?: number;
}

export class InvalidPaymentConfigurationError extends Error {
  readonly problems: readonly PaymentConfigurationProblem[];

  constructor(problems: readonly PaymentConfigurationProblem[]) {
    super(
      `The payment configuration is invalid: ${problems.map(describeProblem).join("; ")}`,
    );
    this.name = "InvalidPaymentConfigurationError";
    this.problems = problems;
  }
}

/** Throws with every problem of the table, the packs and the placeholder rule. */
export function assertUsablePaymentOffer({
  table,
  adapters,
  packs,
}: PaymentRouting & PaymentOffer): void {
  const problems: readonly PaymentConfigurationProblem[] = [
    ...findPlaceholderProblems({ table, packs }),
    ...findRoutingTableProblems({ table, adapters }),
    ...findCreditPackProblems(packs).map(withoutPackId),
  ];
  if (problems.length > 0) throw new InvalidPaymentConfigurationError(problems);
}

function placeholderPack(credits: number, amountMinor: number): CreditPack {
  return Object.freeze({
    id: `${PLACEHOLDER_PACK_ID_PREFIX}${String(credits)}`,
    credits,
    money: Object.freeze({ amountMinor, currency: "USD" }),
  });
}

// A real provider must never charge placeholder figures (roadmap OD-7).
function findPlaceholderProblems({
  table,
  packs,
}: PaymentOffer): readonly PaymentConfigurationProblem[] {
  if (!entriesOf(packs).some(isPlaceholderPack)) return [];
  return entriesOf(table).flatMap((row, rowIndex) =>
    fieldOf(row, "provider") === MOCK_PROVIDER
      ? []
      : [{ code: "PLACEHOLDER_PACKS_WITH_REAL_PROVIDER", rowIndex }],
  );
}

function isPlaceholderPack(pack: unknown): boolean {
  const id = fieldOf(pack, "id");
  return typeof id === "string" && id.startsWith(PLACEHOLDER_PACK_ID_PREFIX);
}

// The three readers below never throw: what is not a list, or raises when read, reads as nothing here, and the domain
// checks report it.
function entriesOf(list: unknown): readonly unknown[] {
  // The copy is inside the guard: a length no array can have raises only here.
  const entries = readOrNothing(() =>
    Array.isArray(list)
      ? Array.from({ length: list.length }, (_, index) =>
          fieldOf(list, String(index)),
        )
      : [],
  );
  return entries ?? [];
}

function fieldOf(entry: unknown, field: string): unknown {
  return readOrNothing(() =>
    typeof entry === "object" && entry !== null
      ? (entry as Record<string, unknown>)[field]
      : undefined,
  );
}

// A getter or a proxy trap runs the value's own code, whose error must not leave this module.
function readOrNothing<Value>(read: () => Value): Value | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

function withoutPackId(
  problem: CreditPackProblem,
): PaymentConfigurationProblem {
  return "packIndex" in problem
    ? { code: problem.code, packIndex: problem.packIndex }
    : { code: problem.code };
}

function describeProblem({
  code,
  rowIndex,
  packIndex,
}: PaymentConfigurationProblem): string {
  if (rowIndex !== undefined) {
    return `${code} at routing row ${String(rowIndex)}`;
  }
  if (packIndex !== undefined) {
    return `${code} at credit pack ${String(packIndex)}`;
  }
  return code;
}
