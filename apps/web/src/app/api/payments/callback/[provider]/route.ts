import { type NextRequest } from "next/server";

import { POST as answerUnmatched } from "@/app/api/[...unmatched]/route";
import {
  configuredProviderOf,
  handleProviderEvent,
} from "@/lib/server/payments/handle-provider-event";
import {
  admitPaymentRoute,
  emptyPaymentAnswer,
} from "@/lib/server/payments/payment-surface";
import { readUtf8BodyWithLimit } from "@/lib/server/read-body-with-limit";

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

  const body = await readUtf8BodyWithLimit(request.body, MAX_CALLBACK_BYTES);
  if (!body.ok) {
    return emptyPaymentAnswer(body.failure === "too-large" ? 413 : 400);
  }
  const status = await handleProviderEvent({
    organization: admission.organization,
    provider,
    // The signature covers the body as received, so it is passed on unparsed.
    raw: { body: body.value, headers: Object.fromEntries(request.headers) },
  });
  return emptyPaymentAnswer(status);
}
