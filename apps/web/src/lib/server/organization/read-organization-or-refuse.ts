import "server-only";

import type { OrganizationId, OrganizationKind } from "@lemnaria/persistence";
import { unstable_rethrow } from "next/navigation";
import type { NextResponse } from "next/server";

import {
  OrganizationSuspendedError,
  resolveRequestOrganization,
} from "@/lib/server/organization/request-organization";

/** The organization of the request a route serves, with the kind the directory holds for it, or the answer for a
 *  request whose organization cannot be told. */
export type OrganizationOrRefusal =
  | {
      readonly kind: "organization";
      readonly organization: OrganizationId;
      readonly organizationKind: OrganizationKind;
      /** The slug of the same resolution, for the one route that names a file by it, so that nothing resolves twice. */
      readonly slug: string;
    }
  | { readonly kind: "refused"; readonly response: NextResponse };

/** What a route says of a request whose organization cannot be told: how it writes the failure down, and what it
 *  answers. */
export interface OrganizationRefusal {
  readonly report: (failure: unknown) => void;
  readonly unavailable: () => NextResponse;
}

/**
 * What a route reads before it judges any limit. The framework's own answer for a host that resolves to nothing (`404`)
 * is let through; a suspended organization is answered by the route's own `503` with no failure line, because nothing
 * failed; anything else that stops the resolver (a misconfigured host source, a directory that cannot be asked) is
 * reported and answered by the same `503`. Nothing is counted for such a request. The route chooses what `report`
 * writes, so a route that must keep a thrown value out of its log writes none of it.
 */
export async function readOrganizationOrRefuse({
  report,
  unavailable,
}: OrganizationRefusal): Promise<OrganizationOrRefusal> {
  try {
    const { id, kind, slug } = await resolveRequestOrganization();
    return {
      kind: "organization",
      organization: id,
      organizationKind: kind,
      slug,
    };
  } catch (failure) {
    unstable_rethrow(failure);
    if (!(failure instanceof OrganizationSuspendedError)) report(failure);
    return { kind: "refused", response: unavailable() };
  }
}
