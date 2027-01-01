import { type NextRequest } from "next/server";

import { POST as answerUnmatched } from "@/app/api/[...unmatched]/route";
import {
  answerUnavailableOnFailure,
  readGuardedBody,
} from "@/lib/server/account/account-request";
import { invalidRequestResponse } from "@/lib/server/account/account-responses";
import { sessionThatMayEditOwnKitchens } from "@/lib/server/account/own-kitchen-session";
import {
  COMPLETION_EVENT,
  completeMockPayment,
  completionAskedBy,
  type CompletionAsked,
} from "@/lib/server/payments/complete-mock-payment";
import {
  admitPaymentRoute,
  type AdmittedPayments,
} from "@/lib/server/payments/payment-surface";

// Every other method answers as `api/[...unmatched]` does: a named route would otherwise answer `405`, and show that
// it exists.
export {
  DELETE,
  GET,
  OPTIONS,
  PATCH,
  PUT,
} from "@/app/api/[...unmatched]/route";

// Talks to Postgres through the persistence package's driver; must not run on the Edge runtime.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Completes or declines a checkout of the mock provider (M22 plan D27), for the account that started it. The payment
 * gate comes before the body guard, as on the checkout, and the result is judged before anything is read for it.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const admission = await admitPaymentRoute();
  if (admission.kind === "absent") return answerUnmatched();
  if (admission.kind === "unavailable") return admission.response;
  const body = await readGuardedBody(request);
  if (body.kind === "refused") return body.response;
  const asked = completionAskedBy(body.text);
  if (asked === undefined) return invalidRequestResponse();
  return completionOfSession(admission, { request, asked });
}

function completionOfSession(
  { organization, payments }: AdmittedPayments,
  { request, asked }: { request: NextRequest; asked: CompletionAsked },
): Promise<Response> {
  return answerUnavailableOnFailure(
    { organization, event: COMPLETION_EVENT },
    async () => {
      const own = await sessionThatMayEditOwnKitchens({
        organization,
        cookies: request.cookies,
        event: COMPLETION_EVENT,
      });
      if (own.kind === "refused") return own.response;
      return completeMockPayment({
        organization,
        payments,
        accountId: own.session.accountId,
        asked,
      });
    },
  );
}
