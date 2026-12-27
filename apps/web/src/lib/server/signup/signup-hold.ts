import "server-only";

import { SignUpStoreError } from "@lemnaria/persistence";
import type {
  HoldNameOutcome,
  NewSignUp,
  PublicSignUpStore,
} from "@lemnaria/persistence";

import { writeSignUpLine } from "@/lib/server/signup/signup-log";
import { isSqlState } from "@/lib/server/signup/sql-state";
import { getSignUpServices } from "@/lib/server/signup/signup-services";

// The hold of the name (plan D17): one send, bounded in time, and the rule that says which failures mean "the row may
// have been stored".

/** `held` is the name held (or counted as held after a lost reply); `taken` is a live row that already holds it. */
export type HoldResult = "held" | "taken";

/**
 * How long the one send of the hold may take before its reply counts as lost. PROVISIONAL, an engineer's figure with no
 * record behind it (D6's settlement figure, 5,000 ms): the store has no deadline and passes no signal, so a reply that
 * never comes would hold the visitor's request open until the platform ends it, with the name held and no mail sent. It
 * must outlast the store's own repeats after a cold start (waits of 500 and 1,500 ms and three sends).
 */
export const SIGN_UP_HOLD_DEADLINE_MS = 5_000;

/** A failure of the hold that is not a lost reply, carrying what failed so that the caller can say where it stopped. */
export class HoldFailedError extends Error {
  constructor(readonly failure: unknown) {
    super("The sign-up hold failed.");
    this.name = "HoldFailedError";
  }
}

/**
 * Holds the name, once. A reply that never arrives or is empty may have been stored, and a second send of a stored row
 * answers `already-held` for the visitor's own name, so it is not repeated: the name counts as held, the mail is sent
 * and one line says so. A dead link costs the visitor one more try; a name held for a day with no mail would cost them
 * the name. A refusal by the database, a store that cannot be made, or anything that says nothing ran, is thrown as a
 * `HoldFailedError`.
 */
export async function holdTheName(row: NewSignUp): Promise<HoldResult> {
  try {
    const store = getSignUpServices().signUps;
    return (await holdWithinDeadline(store, row)) === "held" ? "held" : "taken";
  } catch (failure) {
    if (!isLostHoldReply(failure)) throw new HoldFailedError(failure);
    writeSignUpLine({ event: "hold-reply-lost" });
    return "held";
  }
}

/** The hold's own outcome if it comes in time, else a failure that reads as a lost reply; the timer never outlives it. */
async function holdWithinDeadline(
  store: PublicSignUpStore,
  row: NewSignUp,
): Promise<HoldNameOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new HoldReplyLateError());
    }, SIGN_UP_HOLD_DEADLINE_MS);
  });
  try {
    return await Promise.race([store.holdName(row), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

class HoldReplyLateError extends Error {
  constructor() {
    super("The hold was not answered in time.");
    this.name = "HoldReplyLateError";
  }
}

/**
 * What the store keeps of a failure is a type name and, when the driver gave one, a code. A database that refused the
 * batch rolled it back and gives a SQLSTATE, so that is not a lost reply, except for the states that say the connection or the
 * statement's outcome is unknown (class 08, 40003, 57P01, 57P02, 57P03), which are one. A reply that was empty, of the wrong shape,
 * cut off or never answered carries no SQLSTATE: the store's own error holds no cause, or the driver's connection or
 * reply error does. A failure that names a defect of ours or a missing setting ran nothing and is not one either.
 * A reply that did not come within `SIGN_UP_HOLD_DEADLINE_MS` is one too. Every driver error with no code reads as lost,
 * a refused connection, a proxy's 5xx and an exhausted cold-start refusal included, though those ran nothing: they cannot
 * be told apart from a dropped reply by what the store keeps (a flag from persistence would), and the bias of D17 is to
 * count the name as held.
 */
function isLostHoldReply(failure: unknown): boolean {
  if (failure instanceof HoldReplyLateError) return true;
  if (!(failure instanceof SignUpStoreError)) return false;
  const { cause } = failure;
  if (cause === undefined) return true;
  const { name, code } = reducedFieldsOf(cause);
  if (isSqlState(code)) return isSqlStateOfAnUnknownOutcome(code);
  return typeof name === "string" && NAMES_OF_A_LOST_REPLY.includes(name);
}

/** SQLSTATEs that say the connection broke or the statement was cut short, so whether the row was stored is unknown. */
const SQLSTATES_OF_AN_UNKNOWN_OUTCOME: readonly string[] = [
  "40003", // statement completion unknown
  "57P01", // admin shutdown
  "57P02", // crash shutdown
  "57P03", // cannot connect now
];

/** Class 08 is every connection exception; each of the other states is a refusal that rolled the batch back. */
const CONNECTION_EXCEPTION_CLASS = "08";

function isSqlStateOfAnUnknownOutcome(sqlState: string): boolean {
  return (
    sqlState.startsWith(CONNECTION_EXCEPTION_CLASS) ||
    SQLSTATES_OF_AN_UNKNOWN_OUTCOME.includes(sqlState)
  );
}

/** The driver's errors for a connection or a reply that failed in flight. */
const NAMES_OF_A_LOST_REPLY: readonly string[] = [
  "NeonDbError",
  "SyntaxError",
  "TypeError",
  "AbortError",
  "TimeoutError",
];

function reducedFieldsOf(cause: unknown): { name?: unknown; code?: unknown } {
  return typeof cause === "object" && cause !== null ? cause : {};
}
