import { type NextRequest } from "next/server";

import { POST as answerUnmatched } from "@/app/api/[...unmatched]/route";
import {
  configuredProviderOf,
  handleProviderEvent,
  rejectCallback,
} from "@/lib/server/payments/handle-provider-event";
import {
  admitPaymentRoute,
  emptyPaymentAnswer,
} from "@/lib/server/payments/payment-surface";
import {
  readSignedBody,
  type SignedBodyOutcome,
} from "@/lib/server/payments/read-signed-body";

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

const MAX_CALLBACK_BYTES = 16 * 1024;

interface CallbackContext {
  readonly params: Promise<{ provider: string }>;
}

/**
 * A payment provider's callback (M22 plan D25). The signature is the authority, so there is no session, cross-site,
 * media-type or rate check: a verified event is never refused for who sent it or how often.
 */
export async function POST(
  request: NextRequest,
  { params }: CallbackContext,
): Promise<Response> {
  const admission = await admitPaymentRoute();
  if (admission.kind === "absent") return answerUnmatched();
  if (admission.kind === "unavailable") return admission.response;
  const provider = configuredProviderOf(admission.payments);
  if ((await params).provider !== provider.name) return answerUnmatched();

  const body = await readSignedBody(request.body, MAX_CALLBACK_BYTES);
  if (!body.ok) {
    const { organization } = admission;
    return emptyPaymentAnswer(
      statusOfUnread(body.failure, {
        organizationId: organization,
        provider: provider.name,
      }),
    );
  }
  const status = await handleProviderEvent({
    organization: admission.organization,
    provider,
    // The signature covers the body as received, so it is passed on unparsed.
    raw: { body: body.text, headers: Object.fromEntries(request.headers) },
  });
  return emptyPaymentAnswer(status);
}

// Bytes no text can say were signed by nobody, so they are answered as a wrong signature is.
function statusOfUnread(
  failure: Extract<SignedBodyOutcome, { ok: false }>["failure"],
  subject: Parameters<typeof rejectCallback>[0],
): number {
  if (failure === "not-exact-text") return rejectCallback(subject);
  return failure === "too-large" ? 413 : 400;
}
