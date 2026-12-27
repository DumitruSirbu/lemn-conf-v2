import { type NextRequest, type NextResponse } from "next/server";

import {
  answerUnavailableOnFailure,
  readGuardedBody,
} from "@/lib/server/account/account-request";
import { exportOwnAccount } from "@/lib/server/account/export-account";
import { sessionThatMayManageOwnAccount } from "@/lib/server/account/own-account-session";
import { readRouteOrganization } from "@/lib/server/account/route-organization";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookies'.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The signed-in account downloads its own data (M8B Lot 2, E10). A `POST`, not a `GET`: a cross-site top-level `GET`
 * carries a `Lax` cookie and would spend the bucket, and the JSON media type this route requires cannot be sent by a
 * cross-site form. The client sends `{}`; the body is read for its bound and is otherwise ignored. Steps 1 to 4 of the
 * common order are the route's; `exportOwnAccount` measures the size, counts the account's daily bucket, then reads.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const body = await readGuardedBody(request);
  if (body.kind === "refused") return body.response;
  const requested = await readRouteOrganization("export");
  if (requested.kind === "refused") return requested.response;
  const { organization, slug } = requested;
  return answerUnavailableOnFailure(
    { organization, event: "export" },
    async () => {
      const own = await sessionThatMayManageOwnAccount({
        organization,
        cookies: request.cookies,
        event: "export",
      });
      if (own.kind === "refused") return own.response;
      return exportOwnAccount({
        organization,
        organizationSlug: slug,
        session: own.session,
        request,
      });
    },
  );
}
