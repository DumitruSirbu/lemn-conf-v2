import { isDesignId } from "@lemnaria/configurator-domain";
import { type NextRequest, type NextResponse } from "next/server";

import { designNotFoundResponse } from "@/lib/server/design-errors";
import { readDesignRouteOrganization } from "@/lib/server/design-route-organization";
import { readPriceNotice } from "@/lib/server/price-notice";
import {
  editCredentialOf,
  priceNoticeResponse,
} from "@/lib/server/price-notice-request";
import { refusalOfReadLimitUnlessExempt } from "@/lib/server/rate-limit/limits-unless-exempt";

// Pinned, not defaulted: the Postgres driver cannot run on Edge. Dynamic, since the answer is the cookie's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * What the owner of a saved kitchen is told on opening it: whether its price changed since they last looked, what they
 * must replace before a price shows, and which accessories were removed (see ADR 0178 A-11).
 * Authorised exactly like a save, the cross-site refusal first and on both credentials, and read by `loadEditable`
 * before a marker is touched. Every refusal for want of that authority is `designNotFoundResponse`, byte for byte.
 *
 * The order: the read limiter (before the credential or any lookup, and failing open; an exempt session is not
 * judged, see ADR 0187), the id's shape, the credential, then the design and the judgement. The one write is the first
 * open's marker, at most one row for a design's whole life.
 */
export async function GET(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  const { id } = await params;
  const requested = await readDesignRouteOrganization("load");
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  const limited = await refusalOfReadLimitUnlessExempt(organization, request);
  if (limited) return limited;
  if (!isDesignId(id)) return designNotFoundResponse(id);
  const credential = await editCredentialOf(organization, request, id);
  if (credential === undefined) return designNotFoundResponse(id);
  return priceNoticeResponse(
    await readPriceNotice({ organization, id, credential }),
    { organization, id },
  );
}
