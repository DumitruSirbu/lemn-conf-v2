/** Grepped for in a platform log view, so it is one literal and not assembled. */
export const SIGNUP_LOG_LABEL = "[signup]";

/** The prune's one line: the night could not remove the sign-up table's expired rows. `removedAtLeast` is a count. */
export interface SignUpPruneFailedLine {
  readonly event: "signup-prune-failed";
  readonly removedAtLeast: number;
}

/**
 * Every line written about the platform's sign-up, a closed set so that nothing a visitor typed or the process derived
 * can be written: no address, slug, company name, token, host or error text, only an event and counts. Each new line is
 * a new member, which the writer must then be taught.
 */
export type SignUpLine = SignUpPruneFailedLine;

/**
 * Writes a sign-up line, field by field, so a value that a cast smuggled onto the object is never written. These lines
 * belong to no organization, so they have a writer of their own. A transport that throws is silent, as a diagnostic must
 * not replace what it reports.
 */
export function writeSignUpLine(line: SignUpLine): void {
  try {
    console.error(SIGNUP_LOG_LABEL, {
      event: line.event,
      removedAtLeast: line.removedAtLeast,
    });
  } catch {
    // Nothing is left to report a failed report with.
  }
}
