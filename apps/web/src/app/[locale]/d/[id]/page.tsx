import { cookies } from "next/headers";

import { DesignLoadError } from "@/app/d/[id]/design-load-error";
import { HydrateAndConfigure } from "@/app/d/[id]/hydrate-and-configure";
import { cabinetTieringOf } from "@/lib/server/entitlement/cabinet-tiering";
import { cabinetLocksOf } from "@/lib/server/entitlement/page-cabinet-locks";
import { loadOwnedDesign } from "@/lib/server/load-owned-design";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import { presetUpdateCandidateOf } from "@/lib/server/preset/preset-update-candidate";
import { withActivePriceBook } from "@/lib/server/with-active-price-book";

/**
 * The load-by-link route, gated to the owning browser alone (ADR 0114 decision 5, Amendment H2). Every refusal comes
 * from `loadOwnedDesign`, the one function the review route answers through as well, so the two cannot differ.
 *
 *  Write access is deliberately **not** answered here. The write-token cookie is scoped
 *  `Path=/api/designs/{id}` (`write-token.ts`), so a browser does not send it to
 *  `/[locale]/d/{id}` at all —
 *  a `cookies()` read on this request would answer "no credential" for every visitor including the
 *  design's own author. `HydrateAndConfigure` asks the one route the cookie does reach.
 *
 *  The session cookie does reach this page, so the first frame is told whether the design may be a preset's working
 *  copy (`presetUpdateCandidate`); that is a hint, and `presetToUpdate` from the same route decides. It is also told
 *  which cabinet types the visitor may not add (`cabinetLocksOf`), a list the editor refuses against and the server's
 *  save decides again. */
export default async function DesignPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  const organization = await resolveRequestOrganization();
  const load = await loadOwnedDesign(organization.id, id);
  if (load.kind === "refused") return <DesignLoadError reason={load.reason} />;
  const presetUpdateCandidate = await presetUpdateCandidateOf({
    designId: id,
    organization: organization.id,
    cookies: await cookies(),
  });
  const cabinetLocks = await cabinetLocksOf({
    organization,
    readCookies: cookies,
    nowMs: Date.now(),
    tiering: cabinetTieringOf(load.design),
  });
  return withActivePriceBook(
    <HydrateAndConfigure
      design={load.design}
      designId={id}
      revision={load.revision}
      presetUpdateCandidate={presetUpdateCandidate}
      {...(cabinetLocks.length === 0 ? {} : { cabinetLocks })}
    />,
  );
}
