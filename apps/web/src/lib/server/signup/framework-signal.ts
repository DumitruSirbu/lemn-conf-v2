import "server-only";

import { unstable_rethrow } from "next/navigation";

/**
 * `unstable_rethrow` throws the framework's own signal (a redirect, a not-found, a dynamic-rendering bail-out), found on
 * the failure or on its causes. It also throws when the failure is hostile: a cause getter that throws, a cause that
 * loops, a proxy that traps. Only a throw that is the failure or one of its causes is the framework's, so anything else
 * ends in the caller's logged `503`.
 */
export function rethrowFrameworkSignal(failure: unknown): void {
  try {
    unstable_rethrow(failure);
  } catch (thrown) {
    if (isFailureOrItsCause(failure, thrown)) throw thrown;
  }
}

const MOST_CAUSES_READ = 16;

function isFailureOrItsCause(failure: unknown, candidate: unknown): boolean {
  try {
    let link = failure;
    for (let depth = 0; depth < MOST_CAUSES_READ; depth += 1) {
      if (link === candidate) return true;
      if (!(link instanceof Error) || !("cause" in link)) return false;
      link = link.cause;
    }
  } catch {
    return false;
  }
  return false;
}
