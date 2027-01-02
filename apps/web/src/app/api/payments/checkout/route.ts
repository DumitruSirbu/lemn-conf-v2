import { type NextRequest } from "next/server";

import { POST as answerUnmatched } from "@/app/api/[...unmatched]/route";
import {
  answerUnavailableOnFailure,
  readGuardedBody,
} from "@/lib/server/account/account-request";
import { sessionThatMayEditOwnKitchens } from "@/lib/server/account/own-kitchen-session";
import {
  admitPaymentRoute,
  type AdmittedPayments,
} from "@/lib/server/payments/payment-surface";
import { startPackCheckout } from "@/lib/server/payments/start-pack-checkout";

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

const EVENT = "payment-checkout";

/**
 * Starts a checkout for a credit pack (M22 plan D21). The payment gate comes before the body guard, unlike the account
 * routes: an address that is off would otherwise answer `403` or `415` and so show that it exists. A checkout needs
 * the session that may edit its own designs, which only a client with a confirmed e-mail holds.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const admission = await admitPaymentRoute();
  if (admission.kind === "absent") return answerUnmatched();
  if (admission.kind === "unavailable") return admission.response;
  const body = await readGuardedBody(request);
  if (body.kind === "refused") return body.response;
  return checkoutOfSession(admission, { request, bodyText: body.text });
}

function checkoutOfSession(
  { organization, payments }: AdmittedPayments,
  { request, bodyText }: { request: NextRequest; bodyText: string },
): Promise<Response> {
  return answerUnavailableOnFailure(
    { organization, event: EVENT },
    async () => {
      const own = await sessionThatMayEditOwnKitchens({
        organization,
        cookies: request.cookies,
        event: EVENT,
      });
      if (own.kind === "refused") return own.response;
      return startPackCheckout({
        organization,
        payments,
        accountId: own.session.accountId,
        bodyText,
        headers: request.headers,
      });
    },
  );
}
