import { judgeSubdomain } from "@lemnaria/configurator-domain";
import type { SubdomainRefusalCode } from "@lemnaria/configurator-domain";
import type { LiveNameDirectory } from "@lemnaria/persistence";

import type { SignUpAvailability } from "@/signup/signup-availability-answer";

// The sign-up form's availability answer over ports: pure, nothing is read from the environment or the network here.

/** Whether a live, unconsumed sign-up row holds the name; an expired row does not, by the store's clock. */
export interface SignUpNameStorePort {
  isNameHeld(slug: string): Promise<boolean>;
}

/**
 * The directory asks one question, the persistence type's own: is the slug held by any organization, or the host by any
 * organization's domain? It is a live read of the tables and never the 30 s snapshot, since the snapshot lags a name
 * that is being created. A name is in use by every organization, a suspended one included.
 */
export interface SignUpAvailabilityPorts {
  readonly directory: LiveNameDirectory;
  readonly signUps: SignUpNameStorePort;
  /**
   * Told, only when the answer is `unanswerable`, which questions failed and how. Handed in so that this module reads
   * and writes nothing; it is the caller's to log, and its throw or rejection changes nothing.
   */
  readonly onUnanswerable?: (failures: readonly QuestionFailure[]) => void;
}

/** The two questions the answer asks, in the order they are asked. */
export type AvailabilityQuestion = "sign-up-store" | "live-directory";

/** A question that gave no usable answer: it was late, or it threw (or answered what is no boolean). What was thrown is
 *  handed on as it is, for a caller that keeps a type name and nothing more. */
export type QuestionFailure =
  | { readonly question: AvailabilityQuestion; readonly kind: "late" }
  | {
      readonly question: AvailabilityQuestion;
      readonly kind: "thrown";
      readonly thrown: unknown;
    };

/**
 * How long each question may take before it is counted as failed. Neither store has a deadline of its own (the public
 * store passes no signal and the live directory repeats a transient failure), so a hung port would hold the visitor's
 * form open. Two questions, one after the other, bound the answer at twice this. PROVISIONAL: an engineer's figure; no
 * record rules on it.
 */
export const AVAILABILITY_QUESTION_DEADLINE_MS = 2000;

/** The two hosts the answer is judged against, as `readTenantApex` and `readPlatformSignupHost` read them. */
export interface SignUpHosts {
  readonly tenantApex: string;
  readonly platformSignupHost: string;
}

/**
 * Judged exactly as typed: `invalid` or `reserved` by the domain's rule or when the whole host is the sign-up host,
 * `taken` on any `true`, `unanswerable` when none said `true` and one failed or was late, otherwise `available`.
 * The store is asked first and the directory after it, so a name being created is never found in neither.
 */
export async function judgeSignUpAvailability(
  candidate: unknown,
  hosts: SignUpHosts,
  ports: SignUpAvailabilityPorts,
): Promise<SignUpAvailability> {
  const judgement = judgeSubdomain(candidate);
  if (!judgement.ok) return refusalAnswerOf(judgement.code);
  const { slug } = judgement;
  const host = `${slug}.${hosts.tenantApex}`;
  if (host === hosts.platformSignupHost) return { kind: "reserved" };

  const held = await settle(() => ports.signUps.isNameHeld(slug));
  const inDirectory = await settle(() =>
    ports.directory.holdsSlugOrHost({ slug, host }),
  );
  const answers = [held, inDirectory];
  if (answers.some(isTrue)) return { kind: "taken" };
  if (answers.every(isFalse)) return { kind: "available" };
  tellWhatFailed(ports, [
    failureOf("sign-up-store", held),
    failureOf("live-directory", inDirectory),
  ]);
  return { kind: "unanswerable" };
}

function failureOf(
  question: AvailabilityQuestion,
  answer: PromiseSettledResult<boolean>,
): QuestionFailure | undefined {
  if (answer.status === "rejected") {
    return answer.reason instanceof QuestionLateError
      ? { question, kind: "late" }
      : { question, kind: "thrown", thrown: answer.reason };
  }
  return typeof (answer.value as unknown) === "boolean"
    ? undefined
    : { question, kind: "thrown", thrown: new TypeError("Not a boolean.") };
}

/** A report that fails must not turn an answer that was reached into a failure. */
function tellWhatFailed(
  ports: SignUpAvailabilityPorts,
  failures: readonly (QuestionFailure | undefined)[],
): void {
  try {
    const told = failures.filter((failure) => failure !== undefined);
    const result: unknown = ports.onUnanswerable?.(told);
    if (result instanceof Promise) result.catch(() => undefined);
  } catch {
    // Nothing is left to report a failed report with.
  }
}

class QuestionLateError extends Error {
  constructor() {
    super("The availability question was not answered in time.");
    this.name = "QuestionLateError";
  }
}

/** Each domain code is mapped by name, so a code added there does not compile here until it is given an answer. */
function refusalAnswerOf(code: SubdomainRefusalCode): SignUpAvailability {
  switch (code) {
    case "reserved":
      return { kind: "reserved" };
    case "invalid":
      return { kind: "invalid" };
  }
}

/** Asks inside the try, so a port that throws before it returns a promise fails like one that rejects, and one that
 *  does not answer in time fails too. */
async function settle(
  question: () => Promise<boolean>,
): Promise<PromiseSettledResult<boolean>> {
  try {
    return { status: "fulfilled", value: await withinDeadline(question) };
  } catch (reason) {
    return { status: "rejected", reason };
  }
}

/** The question's own answer or failure if it comes in time, else a failure; the timer never outlives the question. */
async function withinDeadline<Answer>(
  question: () => Promise<Answer>,
): Promise<Answer> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new QuestionLateError());
    }, AVAILABILITY_QUESTION_DEADLINE_MS);
  });
  try {
    return await Promise.race([question(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

function isTrue(answer: PromiseSettledResult<boolean>): boolean {
  return answer.status === "fulfilled" && (answer.value as unknown) === true;
}

function isFalse(answer: PromiseSettledResult<boolean>): boolean {
  return answer.status === "fulfilled" && (answer.value as unknown) === false;
}
