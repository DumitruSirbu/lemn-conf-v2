import { DesignLoadError } from "@/app/d/[id]/design-load-error";
import { HydrateAndReview } from "@/app/d/[id]/review/hydrate-and-review";
import { loadOwnedDesign } from "@/lib/server/load-owned-design";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import { redirectUpdateCandidateToEditor } from "@/lib/server/preset/redirect-update-candidate";
import { withActivePriceBook } from "@/lib/server/with-active-price-book";

/** The review of a stored design. Opens only in the browser that owns the design: every refusal is
 *  `loadOwnedDesign`'s, the same function `/[locale]/d/{id}` answers through (ADR 0114 decision 5). */
export default async function ReviewPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const organization = await resolveRequestOrganization();
  const load = await loadOwnedDesign(organization.id, id);
  if (load.kind === "refused") return <DesignLoadError reason={load.reason} />;
  await redirectUpdateCandidateToEditor({
    locale,
    designId: id,
    organization: organization.id,
  });
  return withActivePriceBook(
    <HydrateAndReview
      design={load.design}
      designId={id}
      revision={load.revision}
      organizationName={organization.displayName}
    />,
  );
}
