import { InvalidDesignError } from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";
import type { Metadata } from "next";

import { DesignLoadError } from "@/app/d/[id]/design-load-error";
import { SharedDesignView } from "@/app/s/[token]/shared-design-view";
import { reportDesignFailure } from "@/lib/server/design-failure-log";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import {
  getSentKitchenViewRepository,
  getShareLinkRepository,
} from "@/lib/server/repository";
import { isWellFormedShareToken } from "@/lib/server/share-token";
import { sha256Hex } from "@/lib/server/sha256-hex";
import { withActivePriceBook } from "@/lib/server/with-active-price-book";

/** Never indexed or followed, and the referrer is withheld from wherever a visitor clicks next: stricter than the
 *  site-wide default so a shared kitchen leaks not even the origin. `proxy.ts`'s `SHARE_VIEW_HEADERS` carries the
 *  response-header half. */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * The share view (ADR 0114 Amendment G5): a server component that reads no cookie and imports nothing from
 * `visitor.ts`, `write-token.ts` or `fetch-configuration-repository.ts`, so nothing here can authorise or probe a
 * write.
 *
 * A malformed token reads no design: once the organization is resolved, only a well-formed shape is hashed and looked
 * up. The hash is asked of the design's share link first and, when that names none, of the frozen copy sent to
 * the shop; both render the same read-only view. Every failure (malformed, unknown, revoked in either) renders the
 * same `DesignLoadError`, byte-identical to `/d/{id}`'s "not found", so none can be told apart from the response
 * alone. The malformed branch's early return skips the `await`s the others take, which changes Next's RSC chunk
 * numbering; accepted, because the token's shape is public. The identity that must hold is between unknown and
 * revoked tokens, each answered after both lookups.
 *
 * `InvalidDesignError` is a stored document failing migration on the way out, rendered as `reason="invalid"` as
 * `/d/{id}` does. Anything else is a driver failure, logged as `"share-read"` (a line with the organization and no id, since
 * `reportDesignFailure` takes no id) and rethrown, so the platform's 500 still happens and is diagnosable.
 */
export default async function SharedDesignPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  // First, so no token shape renders for a host whose organization is refused; and outside the guard below, because a
  // host that resolves to nothing is the framework's `notFound()`, not a `share-read` failure.
  const { id: organization } = await resolveRequestOrganization();
  if (!isWellFormedShareToken(token))
    return <DesignLoadError reason="not-found" />;

  let outcome: Awaited<ReturnType<typeof loadSharedOrSentKitchen>>;
  try {
    outcome = await loadSharedOrSentKitchen(organization, sha256Hex(token));
  } catch (error) {
    if (error instanceof InvalidDesignError)
      return <DesignLoadError reason="invalid" />;
    reportDesignFailure({
      organizationId: organization,
      operation: "share-read",
      error,
    });
    throw error;
  }
  if (outcome.kind === "none") return <DesignLoadError reason="not-found" />;
  // `key={token}`: the token is public, and keying by it makes each share view a fresh mount, never a re-hydrate of
  // a live instance. Without it, back/forward between two share views reused one `SharedDesignView` and called
  // `hydrate()` mid-render again: a real React warning ("cannot update a component while rendering a different one").
  // The price book is read outside the guard above: a failure of it is the price book's own line, never `share-read`.
  return withActivePriceBook(
    <SharedDesignView key={token} design={outcome.design} />,
  );
}

/** The design's own share link wins; the frozen copy is asked only when the hash names no share link. Both are read
 *  under the one organization of the request, so a token of another organization names nothing here (ADR 0002). */
async function loadSharedOrSentKitchen(
  organization: OrganizationId,
  tokenHash: string,
) {
  const shared =
    await getShareLinkRepository(organization).loadShared(tokenHash);
  if (shared.kind === "found") return shared;
  return getSentKitchenViewRepository(organization).load(tokenHash);
}
