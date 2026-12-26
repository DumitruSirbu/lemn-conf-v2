import { DesignLoadError } from "@/app/d/[id]/design-load-error";
import { HydrateAndContact } from "@/app/d/[id]/contact/hydrate-and-contact";
import { isContactSendableFor } from "@/lib/server/contact/contact-availability";
import {
  CONTACT_PAGE_READ_DEADLINE_MS,
  readSentReference,
} from "@/lib/server/contact/sent-reference";
import { loadOwnedDesign } from "@/lib/server/load-owned-design";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import { redirectUpdateCandidateToEditor } from "@/lib/server/preset/redirect-update-candidate";
import { withActivePriceBook } from "@/lib/server/with-active-price-book";

/** The contact page of a stored design, opened only in the browser that owns it: every refusal is `loadOwnedDesign`'s
 *  (ADR 0114 decision 5), and a refused request reads nothing of the contact store. Rendered per request (the owned
 *  load reads a cookie), so the CSP nonce reaches its scripts. Only whether the server can take a request and the sent
 *  reference's answer are handed on, never a row. The form is closed for an organization with no address of its own
 *  and open while its settings cannot be read (`isContactSendableFor`). */
export default async function ContactPage({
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
  // Asked together: each has its own deadline, so the page waits for the longer of the two and not for their sum.
  const [sentReference, isSendable] = await Promise.all([
    readSentReference(
      organization,
      { designId: id, revision: load.revision },
      { deadlineMs: CONTACT_PAGE_READ_DEADLINE_MS },
    ),
    isContactSendableFor(process.env, organization),
  ]);
  return withActivePriceBook(
    <HydrateAndContact
      design={load.design}
      designId={id}
      revision={load.revision}
      isSendable={isSendable}
      sentReference={sentReference}
    />,
  );
}
