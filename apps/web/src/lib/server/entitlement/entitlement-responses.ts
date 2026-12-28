import "server-only";

import { NextResponse } from "next/server";

import type { DesignRefusal } from "@/lib/server/design-failure-log";
import { limitedAnswerHeaders } from "@/lib/server/rate-limit/page-limit-page";

export const SIGN_IN_REQUIRED_CODE = "SIGN_IN_REQUIRED";
export const SIGN_IN_REQUIRED_STATUS = 401;
export const VERIFIED_CLIENT_ACCOUNT_REQUIRED_CODE =
  "VERIFIED_CLIENT_ACCOUNT_REQUIRED";
export const VERIFIED_CLIENT_ACCOUNT_REQUIRED_STATUS = 403;

export const PREMIUM_CABINET_LOCKED_CODE = "PREMIUM_CABINET_LOCKED";
export const PREMIUM_CABINET_LOCKED_STATUS = 422;

/** Log-only: the allowance figure is configured wrongly, so nothing that needs it can be judged. The answer is the
 *  route's own `503`; this names why, for the mint and the save alike. */
export const ALLOWANCE_FIGURE_MISCONFIGURED_STATUS = 503;
export const ALLOWANCE_FIGURE_MISCONFIGURED: DesignRefusal = {
  code: "ALLOWANCE_FIGURE_MISCONFIGURED",
  status: ALLOWANCE_FIGURE_MISCONFIGURED_STATUS,
};

const PREMIUM_CABINET_LOCKED_SENTENCE =
  "This design adds a cabinet type that is not available to this account.";
const SIGN_IN_REQUIRED_SENTENCE = "Sign in to make a new design.";
const VERIFIED_CLIENT_ACCOUNT_REQUIRED_SENTENCE =
  "A confirmed client account is needed to make a new design.";

/** `401`: the request carries no live session. It describes the caller's own session and no one else's. */
export function signInRequiredResponse(): NextResponse {
  return NextResponse.json(
    { error: SIGN_IN_REQUIRED_SENTENCE, code: SIGN_IN_REQUIRED_CODE },
    { status: SIGN_IN_REQUIRED_STATUS, headers: limitedAnswerHeaders() },
  );
}

/** `403`: a live session whose account may not make a design of its own: an unconfirmed address, or staff. */
export function verifiedClientAccountRequiredResponse(): NextResponse {
  return NextResponse.json(
    {
      error: VERIFIED_CLIENT_ACCOUNT_REQUIRED_SENTENCE,
      code: VERIFIED_CLIENT_ACCOUNT_REQUIRED_CODE,
    },
    {
      status: VERIFIED_CLIENT_ACCOUNT_REQUIRED_STATUS,
      headers: limitedAnswerHeaders(),
    },
  );
}

/** `422`: a save adds a cabinet type the saver may not use. It names no type, so it says nothing of the catalogue. */
export function premiumCabinetLockedResponse(): NextResponse {
  return NextResponse.json(
    {
      error: PREMIUM_CABINET_LOCKED_SENTENCE,
      code: PREMIUM_CABINET_LOCKED_CODE,
    },
    {
      status: PREMIUM_CABINET_LOCKED_STATUS,
      headers: limitedAnswerHeaders(),
    },
  );
}
