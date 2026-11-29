import "server-only";

import type { NextResponse } from "next/server";

import { StaffPresetStoreError } from "@lemnaria/persistence";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import {
  invalidRequestResponse,
  unauthenticatedResponse,
  unavailableResponse,
} from "@/lib/server/account/account-responses";

// Two catches, in this order: this one answers what the staff preset store says about itself, and an error that is
// not the store's is rethrown to the route's `answerUnavailableOnFailure`, which answers `503` and drops the cause.

/** Runs a store call and answers a `StaffPresetStoreError` as `answerOfStaffPresetStoreError` does. */
export async function answeringStaffPresetStoreErrors(
  event: AccountEvent,
  work: () => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    return await work();
  } catch (error) {
    return answerOfStaffPresetStoreError(event, error);
  }
}

/**
 * What a `StaffPresetStoreError` becomes, by its `failure` (the port's own table): no live session behind the call is
 * `401`, a request the store refused is `400`, and every other kind is `503` with no detail. An error that is not the
 * store's is rethrown.
 */
export function answerOfStaffPresetStoreError(
  event: AccountEvent,
  error: unknown,
): NextResponse {
  if (!(error instanceof StaffPresetStoreError)) throw error;
  if (error.failure === "not-recorded") {
    reportAccountEvent({ event, outcome: "refused" });
    return unauthenticatedResponse();
  }
  if (error.failure === "invalid-request") {
    reportAccountEvent({ event, outcome: "refused" });
    return invalidRequestResponse();
  }
  reportAccountEvent({ event, outcome: "unavailable" });
  return unavailableResponse();
}
