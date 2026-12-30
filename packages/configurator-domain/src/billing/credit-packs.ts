import { isValidCreditAmount } from "./credit-rules.js";
import {
  readEntriesOnce,
  readFieldsOnce,
  type DeclaredFields,
} from "./declared-reading.js";
import { isValidMoney, type Money } from "./payment-gateway.js";

// Packs are configuration, not code (ADR 0200 d5): this judges a configured list and holds no figures.

/** 1 to 40 of `a` to `z`, `0` to `9` and `-`. */
const PACK_ID_PATTERN = /^[a-z0-9-]{1,40}$/;

const PACK_FIELDS = ["id", "credits", "money"] as const;

export interface CreditPack {
  readonly id: string;
  readonly credits: number;
  readonly money: Money;
}

export type CreditPackProblemCode =
  | "INVALID_ID"
  | "DUPLICATE_ID"
  | "INVALID_CREDITS"
  | "INVALID_MONEY";

/** `packId` is the id as configured, whatever it is; `packIndex` names the pack when the id cannot. */
export type CreditPackProblem =
  | { readonly code: "NO_PACKS" }
  | {
      readonly code: CreditPackProblemCode;
      readonly packId: unknown;
      readonly packIndex: number;
    };

type DeclaredPack = DeclaredFields<keyof CreditPack>;

/** Every problem of every pack; a repeated id is reported on the later pack. An empty list is `NO_PACKS`. */
export function findCreditPackProblems(
  packs: readonly CreditPack[],
): readonly CreditPackProblem[] {
  if (packs.length === 0) return [{ code: "NO_PACKS" }];
  const declared = declaredPacks(packs);
  return declared.flatMap((pack, packIndex) => {
    const codes = problemsOfPack(pack, declared.slice(0, packIndex));
    return codes.map((code) => ({ code, packId: pack.id, packIndex }));
  });
}

function declaredPacks(packs: readonly unknown[]): readonly DeclaredPack[] {
  return readEntriesOnce(packs).map((pack) =>
    readFieldsOnce(pack, PACK_FIELDS),
  );
}

function problemsOfPack(
  { id, credits, money }: DeclaredPack,
  earlierPacks: readonly DeclaredPack[],
): readonly CreditPackProblemCode[] {
  const problems: CreditPackProblemCode[] = [];
  if (!isValidPackId(id)) problems.push("INVALID_ID");
  else if (earlierPacks.some((earlier) => earlier.id === id))
    problems.push("DUPLICATE_ID");
  if (!isValidCreditAmount(credits)) problems.push("INVALID_CREDITS");
  if (!isReadableValidMoney(money)) problems.push("INVALID_MONEY");
  return problems;
}

function isValidPackId(id: unknown): boolean {
  return typeof id === "string" && PACK_ID_PATTERN.test(id);
}

// `isValidMoney` reads the amount and currency bare, so a getter or a revoked proxy raises through it.
function isReadableValidMoney(money: unknown): boolean {
  try {
    return isValidMoney(money);
  } catch {
    return false;
  }
}
