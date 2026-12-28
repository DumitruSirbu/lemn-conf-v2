import { DesignLoadError } from "@/app/d/[id]/design-load-error";
import { HydrateAndDone } from "@/app/d/[id]/done/hydrate-and-done";
import { readSentReference } from "@/lib/server/contact/sent-reference";
import { loadOwnedDesign } from "@/lib/server/load-owned-design";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import { withPriceDisplay } from "@/lib/server/with-active-price-book";
import { redirectUpdateCandidateToEditor } from "@/lib/server/preset/redirect-update-candidate";

/** The confirmation of a design's sent request. Opens only in the browser that owns the design: every refusal is
 * `loadOwnedDesign`'s, the function the editor, the review and the contact page answer through (ADR 0114 decision 5,
 * ADR 0148 A1), and a refused request reads nothing of the contact store. Rendered per request, which the owned load's
 * cookie read makes it, so the CSP's nonce reaches its scripts and the store is asked when the page is. Only the
 * reference string or a kind is handed on, never a row. It holds no figure, so it is handed no price book, only whether
 * the customer is shown a price: its prose must not speak of one for a customer who is shown none. */
export default async function DonePage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const { id: organization } = await resolveRequestOrganization();
  const load = await loadOwnedDesign(organization, id);
  if (load.kind === "refused") return <DesignLoadError reason={load.reason} />;
  await redirectUpdateCandidateToEditor({
    locale,
    designId: id,
    organization,
  });
  const sentReference = await readSentReference(organization, {
    designId: id,
    revision: load.revision,
  });
  return withPriceDisplay(
    <HydrateAndDone
      design={load.design}
      designId={id}
      revision={load.revision}
      sentReference={sentReference}
    />,
  );
}
