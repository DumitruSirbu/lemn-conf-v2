import "server-only";

import { ContactSubmissionStoreError } from "@lemnaria/persistence";

import type { ContactUnavailableCause } from "@/lib/server/contact/contact-log";

/**
 * A step of the request failed for a reason of ours that has a name on the closed list of causes. It carries that
 * cause and nothing else: no message that holds a value, no cause chain, nothing a thrown value said.
 */
export class ContactFailure extends Error {
  readonly unavailableCause: ContactUnavailableCause;

  constructor(cause: ContactUnavailableCause) {
    super(`A contact request step failed: ${cause}`);
    this.name = "ContactFailure";
    this.unavailableCause = cause;
  }
}

/**
 * Which cause on the closed list a thrown value became; its message, name and cause are never read. It never throws:
 * `instanceof` asks the value for its prototype, and a value that refuses (a proxy whose trap throws) must still become
 * the cause that says nothing is known of it, so the answer the caller is writing is not replaced by its own failure.
 */
export function causeOf(thrown: unknown): ContactUnavailableCause {
  try {
    if (thrown instanceof ContactFailure) return thrown.unavailableCause;
    if (thrown instanceof ContactSubmissionStoreError) {
      return "submission-store-failed";
    }
  } catch {
    return "unexpected";
  }
  return "unexpected";
}
