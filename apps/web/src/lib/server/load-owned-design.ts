import "server-only";

import {
  InvalidDesignError,
  isDesignId,
  type Design,
} from "@lemnaria/configurator-domain";
import type { DesignRevision, OrganizationId } from "@lemnaria/persistence";
import { cookies } from "next/headers";

import { readRequestDesignAccess } from "./account/design-reader";
import { getRepository } from "./repository";

/** Why a design page shows the load-error page instead of a design. */
export type OwnedDesignRefusal = "unavailable" | "invalid";

export type OwnedDesignLoad =
  | {
      readonly kind: "found";
      readonly design: Design;
      readonly revision: DesignRevision;
    }
  | { readonly kind: "refused"; readonly reason: OwnedDesignRefusal };

/**
 * The one answer every `/[locale]/d/{id}…` page gives to "may this request see this design?" (ADR 0114 decision 5,
 * Amendment H2; ADR 0172 D9). Each page that opens a stored design calls this and renders its own screen for `found`,
 * so two routes cannot answer one request differently.
 *
 * The request may see a design its browser owns (the visitor cookie) or one its signed-in client account owns (the
 * session). A request with neither credential, a segment that is not a design id's shape (the domain's `isDesignId`;
 * this file states no shape of its own, 8L.13), a foreign credential (another browser's cookie, another account's
 * session) and an unknown id are one outcome, `"unavailable"`; the no-credential and malformed-id cases never reach the
 * repository (a malformed id is refused before the session is looked up). The request's organization is resolved before
 * any credential is read (ADR 0197 decision 6), by the page that calls this: a host that maps to nothing is the
 * framework's `404`, and the cookies are read here on purpose, which makes a page that calls this one per-request, whatever the segment.
 *
 * `loadOwned` performs parse, migrate and validate as one step for a matched row, so `found` is a fully-formed
 * `Design`, and a stored row the load seam refuses (an unknown body, say) is `"invalid"` for its owner alone. Any
 * other failure is a driver failure and is rethrown. The organization is the page's, resolved once from the request: a
 * design of another organization is an unknown id here.
 */
export async function loadOwnedDesign(
  organization: OrganizationId,
  id: string,
): Promise<OwnedDesignLoad> {
  const cookieJar = await cookies();
  if (!isDesignId(id)) return { kind: "refused", reason: "unavailable" };
  const { accessor } = await readRequestDesignAccess(organization, cookieJar);
  if (accessor === undefined) return { kind: "refused", reason: "unavailable" };

  try {
    const outcome = await getRepository(organization).loadOwned({
      id,
      accessor,
    });
    if (outcome.kind === "none")
      return { kind: "refused", reason: "unavailable" };
    return {
      kind: "found",
      design: outcome.design,
      revision: outcome.revision,
    };
  } catch (error) {
    if (error instanceof InvalidDesignError)
      return { kind: "refused", reason: "invalid" };
    throw error;
  }
}
