import "server-only";

import type { OrganizationId } from "@lemnaria/persistence";
import type { NextResponse } from "next/server";

import { readCurrentSessionOrThrow } from "@/lib/server/account/current-session";
import { isCapabilityHeld } from "@/lib/server/account/require-capability";
import type { SessionCookieReader } from "@/lib/server/account/session-cookie";
import {
  reportDesignFailure,
  reportDesignRefusal,
  type DesignRefusal,
} from "@/lib/server/design-failure-log";
import {
  SIGN_IN_REQUIRED_CODE,
  SIGN_IN_REQUIRED_STATUS,
  VERIFIED_CLIENT_ACCOUNT_REQUIRED_CODE,
  VERIFIED_CLIENT_ACCOUNT_REQUIRED_STATUS,
  signInRequiredResponse,
  verifiedClientAccountRequiredResponse,
} from "@/lib/server/entitlement/entitlement-responses";
import {
  spendConsumerNewKitchen,
  type SpendOwner,
} from "@/lib/server/entitlement/request-entitlements";
import {
  DAILY_ALLOWANCE_REACHED_CODE,
  LIMIT_REACHED_STATUS,
  MINT_UNAVAILABLE_STATUS,
  dailyAllowanceReachedResponse,
  mintUnavailableResponse,
} from "@/lib/server/rate-limit/rate-limited-response";

const SIGN_IN_REQUIRED: DesignRefusal = {
  code: SIGN_IN_REQUIRED_CODE,
  status: SIGN_IN_REQUIRED_STATUS,
};
const VERIFIED_CLIENT_ACCOUNT_REQUIRED: DesignRefusal = {
  code: VERIFIED_CLIENT_ACCOUNT_REQUIRED_CODE,
  status: VERIFIED_CLIENT_ACCOUNT_REQUIRED_STATUS,
};
const DAILY_ALLOWANCE_REACHED: DesignRefusal = {
  code: DAILY_ALLOWANCE_REACHED_CODE,
  status: LIMIT_REACHED_STATUS,
};
/** Log-only: the allowance figure is configured wrongly, so no consumer mint can be judged. */
const ALLOWANCE_FIGURE_MISCONFIGURED: DesignRefusal = {
  code: "ALLOWANCE_FIGURE_MISCONFIGURED",
  status: MINT_UNAVAILABLE_STATUS,
};

/** What a consumer organization's mint knows of its caller once the allowance is judged: an answer to give, or the one
 *  account the allowance was spent for and the design is stored under. */
export type ConsumerMintJudgement =
  | { readonly kind: "refused"; readonly response: NextResponse }
  | { readonly kind: "client"; readonly accountId: string };

/**
 * A consumer organization's mint (ADR 0197 decision 3): a signed-in client with a confirmed address, and one unit of
 * the day's allowance spent per new kitchen, before anything is resolved or written. The account is read from the
 * session once, and that one read is the account the allowance is spent for and the design is stored under. A store that
 * fails, or a figure that cannot be read, answers `503` and mints nothing.
 */
export async function judgeConsumerMint(
  organization: OrganizationId,
  cookies: SessionCookieReader,
): Promise<ConsumerMintJudgement> {
  try {
    return await judgementOf(organization, cookies);
  } catch (failure) {
    reportDesignFailure({
      organizationId: organization,
      operation: "mint",
      error: failure,
    });
    return { kind: "refused", response: mintUnavailableResponse() };
  }
}

async function judgementOf(
  organization: OrganizationId,
  cookies: SessionCookieReader,
): Promise<ConsumerMintJudgement> {
  const spend = await spendConsumerNewKitchen<NextResponse>({
    organization,
    nowMs: Date.now(),
    ownerOfSpend: () => ownerOfMint(organization, cookies),
  });
  switch (spend.kind) {
    case "spent":
      return { kind: "client", accountId: spend.accountId };
    case "stopped":
      return { kind: "refused", response: spend.stop };
    case "refused":
      return refusedWith(
        organization,
        DAILY_ALLOWANCE_REACHED,
        dailyAllowanceReachedResponse(spend.retryAfterSeconds),
      );
    case "misconfigured":
      return refusedWith(
        organization,
        ALLOWANCE_FIGURE_MISCONFIGURED,
        mintUnavailableResponse(),
      );
  }
}

async function ownerOfMint(
  organization: OrganizationId,
  cookies: SessionCookieReader,
): Promise<SpendOwner<NextResponse>> {
  const session = await readCurrentSessionOrThrow(organization, cookies);
  if (session.kind !== "signed-in") {
    return stoppedBy(organization, SIGN_IN_REQUIRED, signInRequiredResponse());
  }
  if (!isCapabilityHeld(session, "design.edit.own")) {
    return stoppedBy(
      organization,
      VERIFIED_CLIENT_ACCOUNT_REQUIRED,
      verifiedClientAccountRequiredResponse(),
    );
  }
  return { kind: "account", accountId: session.accountId };
}

function stoppedBy(
  organization: OrganizationId,
  refusal: DesignRefusal,
  response: NextResponse,
): SpendOwner<NextResponse> {
  reportRefusal(organization, refusal);
  return { kind: "stopped", stop: response };
}

function refusedWith(
  organization: OrganizationId,
  refusal: DesignRefusal,
  response: NextResponse,
): ConsumerMintJudgement {
  reportRefusal(organization, refusal);
  return { kind: "refused", response };
}

function reportRefusal(
  organization: OrganizationId,
  refusal: DesignRefusal,
): void {
  reportDesignRefusal({
    organizationId: organization,
    operation: "mint",
    refusal,
  });
}
