import { type NextRequest, type NextResponse } from "next/server";

import {
  answerUnavailableOnFailure,
  readGuardedBody,
} from "@/lib/server/account/account-request";
import { answerOfJudgement } from "@/lib/server/account/account-responses";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import { signIn } from "@/lib/server/account/sign-in";
import { judgeAccountBlock } from "@/lib/server/rate-limit/judge-account-request";

// Pinned, not defaulted: the Postgres driver and `node:crypto` cannot run on Edge.
export const runtime = "nodejs";

/**
 * Signing in (M8B plan, flow 3). The route holds steps 1 to 4 of the common order: the cross-site check, the media type
 * and the bounded body come first and count nothing; then the network's limit, before the challenge is asked, any byte
 * is parsed or any password is hashed. The rest, from the challenge to the session, is `signIn`'s. A success sets the
 * session cookie on its own response; every failure to sign in is the one `401`.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const body = await readGuardedBody(request);
  if (body.kind === "refused") return body.response;
  const requested = await readRouteOrganization("login");
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  const blocked = answerOfJudgement(
    await judgeAccountBlock({
      organization,
      purpose: "login",
      headers: request.headers,
    }),
  );
  if (blocked !== undefined) return blocked;
  return answerUnavailableOnFailure({ organization, event: "login" }, () =>
    signIn({
      organization,
      bodyText: body.text,
      headers: request.headers,
      presentedCookies: request.cookies,
    }),
  );
}
