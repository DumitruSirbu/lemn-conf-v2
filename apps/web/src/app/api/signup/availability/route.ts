import { NextResponse, type NextRequest } from "next/server";

import { POST as answerUnmatched } from "@/app/api/[...unmatched]/route";
import {
  parseJsonObject,
  readGuardedBody,
  textMemberOf,
} from "@/lib/server/account/account-request";
import {
  ACCOUNT_RESPONSE_HEADERS,
  answerOfJudgement,
  invalidRequestResponse,
} from "@/lib/server/account/account-responses";
import {
  judgeSignUpAvailability,
  type SignUpAvailabilityPorts,
  type SignUpHosts,
} from "@/lib/server/organization/signup-availability";
import { NO_POLICY } from "@/lib/server/rate-limit/limit-policy";
import { judgeBlockCeiling } from "@/lib/server/signup/signup-ceiling";
import { reportAvailabilityUnanswerable } from "@/lib/server/signup/signup-log";
import {
  getSignUpServices,
  readSignUpSurface,
} from "@/lib/server/signup/signup-services";
import { isSignUpHost } from "@/lib/server/signup/signup-surface";
import type { SignUpAvailability } from "@/signup/signup-availability-answer";

// Every other method answers as `api/[...unmatched]` does, so that naming this route changes nothing for a method it
// does not serve: a named route would otherwise answer `405`, and `OPTIONS` itself, on every host.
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

/** The ceiling this route counts under: 60 an hour for each network block (plan section 5). */
const AVAILABILITY_CEILING = "signup-availability-by-block";

/** The request member that carries the name being asked about: the form's own field. */
const SUBDOMAIN_MEMBER = "subdomain";

/**
 * Whether a name may be taken (plan section 5, availability). In order: the surface, which on any host but the sign-up
 * host, or with the surface off, answers exactly as `api/[...unmatched]` does and asks no store, directory or limiter;
 * then the cross-site check, the media type and the body to its bound, which count nothing; then the platform's ceiling
 * for this network block, which fails closed; and only then the judgement. Every answer is a code and never a text.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const surface = readSignUpSurface();
  if (surface.kind !== "on" || !isServedOnThisHost(request)) {
    return answerUnmatched();
  }
  const guarded = await readGuardedBody(request);
  if (guarded.kind === "refused") return guarded.response;
  const refusal = await refusalOfCeiling(request);
  if (refusal !== undefined) return refusal;
  return availabilityAnswerTo(guarded.text, surface.hosts);
}

/** The surface may be on in the environment while this request is for another host, which gets the unmatched answer. */
function isServedOnThisHost({ headers }: NextRequest): boolean {
  return isSignUpHost({ environment: process.env, headers });
}

/** The answer that stops a request past the ceiling, or nothing. A ceiling that cannot be judged stops it too:
 *  `judgeBlockCeiling` answers that as `unavailable` and never rejects. */
async function refusalOfCeiling({
  headers,
}: NextRequest): Promise<NextResponse | undefined> {
  return answerOfJudgement({
    decision: await judgeBlockCeiling(AVAILABILITY_CEILING, headers),
    policy: NO_POLICY,
  });
}

async function availabilityAnswerTo(
  text: string,
  hosts: SignUpHosts,
): Promise<Response> {
  const body = parseJsonObject(text);
  if (body === undefined) return invalidRequestResponse();
  const availability = await judgeSignUpAvailability(
    textMemberOf(body, SUBDOMAIN_MEMBER),
    hosts,
    portsOfTheServices(),
  );
  return availabilityResponse(availability);
}

/** Each port reads its service inside its own question, so a service that cannot be made is that question's failure
 *  and the answer is `unanswerable`, never `available`. */
function portsOfTheServices(): SignUpAvailabilityPorts {
  return {
    signUps: {
      isNameHeld: (slug) => getSignUpServices().signUps.isNameHeld(slug),
    },
    directory: {
      holdsSlugOrHost: (names) =>
        getSignUpServices().liveNames.holdsSlugOrHost(names),
    },
    onUnanswerable: (failures) => {
      failures.forEach(reportAvailabilityUnanswerable);
    },
  };
}

/** `200` with the code of the judgement; `503` for `unanswerable`, which the form shows as unanswerable. */
function availabilityResponse({ kind }: SignUpAvailability): NextResponse {
  return NextResponse.json(
    { status: kind },
    {
      status: kind === "unanswerable" ? 503 : 200,
      headers: ACCOUNT_RESPONSE_HEADERS,
    },
  );
}
