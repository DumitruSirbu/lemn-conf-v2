import {
  isDesignId,
  isPresetThumbnailType,
} from "@lemnaria/configurator-domain";
import { NextResponse, type NextRequest } from "next/server";

import { reportPresetReadFailureOnce } from "@/lib/server/design-failure-log";
import { readPresetRouteOrganization } from "@/lib/server/design-route-organization";
import { getPresetRepository } from "@/lib/server/preset/preset-repository-instance";
import { presetImageResponse } from "@/lib/server/preset/preset-image-response";
import { refusalOfPresetReadLimit } from "@/lib/server/rate-limit/judge-read-request";
import { readUnavailableResponse } from "@/lib/server/rate-limit/rate-limited-response";

// Talks to Postgres with the application role and decides per request what to count; never prerendered.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const NOT_FOUND_STATUS = 404;

/**
 * Short, and not `immutable`: nothing here can recall a copy of a hidden or deleted preset's image, so the minute is
 * how long one may stay. No `stale-while-revalidate`, which would double it (ADR 0186; ADR 0112 Amendment A decision 5).
 */
const IMAGE_CACHE_CONTROL = "public, max-age=60";

/**
 * One published preset's stored image, with the type it was stored as and nothing else the caller can influence. A
 * malformed id, an unknown id, a hidden preset and a store that gave no answer all answer the same `404`, byte for byte.
 * A malformed id costs no query and reaches no limiter. The reads limiter is asked before the lookup, fails open, and
 * judges staff as it does a client (ADR 0187). The image is never decoded, and never a `data:` URL.
 */
export async function GET(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  const { id } = await params;
  if (!isDesignId(id)) return notFoundResponse();
  const requested = await readPresetRouteOrganization(
    "preset-image",
    readUnavailableResponse,
  );
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  const limited = await refusalOfPresetReadLimit(organization, request.headers);
  if (limited) return limited;

  try {
    const lookup =
      await getPresetRepository(organization).loadPublishedImage(id);
    // A stored type outside the closed list, however it got there, is never sent as another `Content-Type`.
    if (lookup.kind === "none" || !isPresetThumbnailType(lookup.type)) {
      return notFoundResponse();
    }
    return presetImageResponse(lookup.bytes, lookup.type, IMAGE_CACHE_CONTROL);
  } catch (error) {
    reportPresetReadFailureOnce({
      organizationId: organization,
      operation: "preset-image",
      error,
    });
    return notFoundResponse();
  }
}

/** One body and one set of headers for every cause, so the answer says nothing of which it was; never kept. */
function notFoundResponse(): NextResponse {
  return NextResponse.json(
    { error: "Preset image not found." },
    { status: NOT_FOUND_STATUS, headers: { "Cache-Control": "no-store" } },
  );
}
