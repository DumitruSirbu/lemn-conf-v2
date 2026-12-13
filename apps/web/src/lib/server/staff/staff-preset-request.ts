import "server-only";

import type { OrganizationId } from "@lemnaria/persistence";
import { NextResponse } from "next/server";

import {
  ACCOUNT_RESPONSE_HEADERS,
  answerOfJudgement,
} from "@/lib/server/account/account-responses";
import type { SignedInSession } from "@/lib/server/account/current-session";
import type { SessionCookieReader } from "@/lib/server/account/session-cookie";
import {
  judgeAccountSubject,
  type AccountKeyedPurpose,
} from "@/lib/server/rate-limit/judge-account-request";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";
import { PRESET_NOT_FOUND_STATUS } from "@/staff/staff-preset-wire";

/** The buckets of the staff preset handlers: each is one account's own. */
export type PurposeOfBucket = Extract<
  AccountKeyedPurpose,
  `staff-preset${string}`
>;

export interface StaffPresetRequest {
  readonly organization: OrganizationId;
  readonly cookies: SessionCookieReader;
  readonly headers: HeaderReader;
}

/** A request about one preset. */
export interface StaffPresetTargetRequest extends StaffPresetRequest {
  /** The URL segment as it arrived: its shape is judged by the handler. */
  readonly presetId: string;
}

/** One request counted in the account's own bucket, once, before the store is asked. A bucket that cannot be counted
 *  is `503` and serves nothing. */
export async function refusalOfBucket(
  organization: OrganizationId,
  purpose: PurposeOfBucket,
  session: SignedInSession,
  headers: HeaderReader,
): Promise<NextResponse | undefined> {
  return answerOfJudgement(
    await judgeAccountSubject({
      organization,
      purpose,
      headers,
      accountId: session.accountId,
    }),
  );
}

/** One body and one set of headers for every cause, so the answer says nothing of which it was. */
export function presetNotFoundResponse(): NextResponse {
  return NextResponse.json(
    { status: PRESET_NOT_FOUND_STATUS },
    { status: 404, headers: ACCOUNT_RESPONSE_HEADERS },
  );
}
