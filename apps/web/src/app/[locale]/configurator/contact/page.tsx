import { connection } from "next/server";

import { CallbackContactScreen } from "@/contact/contact-screen";
import {
  isContactSendable,
  isContactSendableFor,
} from "@/lib/server/contact/contact-availability";
import {
  requireOrganizationOrOutage,
  resolveRequestOrganizationOrOutage,
} from "@/lib/server/organization/require-organization-or-outage";

/**
 * The callback form, with no design (frame 2F's way on; Q12 (i)). It asks nothing of the customer's browser and loads
 * nothing, so it is rendered per request on purpose: `connection()` keeps it out of the prerender manifest, so the
 * CSP's nonce reaches its scripts and the server's environment is read when the page is asked for and not when it was
 * built (8L criterion 9). Only whether the server can take a request is handed on, as a boolean (criterion 7). It shows
 * words and no organization's data, yet it must end for a host that names no organization or a suspended one, so it asks
 * first. The form is closed for an organization with no address of its own (`isContactSendableFor`); when the directory
 * cannot say which organization it is (the one outage a page may render through) only the server's own state decides.
 */
export default async function CallbackContactPage() {
  await connection();
  await requireOrganizationOrOutage();
  const organization = await resolveRequestOrganizationOrOutage();
  const isSendable =
    organization === undefined
      ? isContactSendable(process.env)
      : await isContactSendableFor(process.env, organization.id);
  return <CallbackContactScreen isSendable={isSendable} />;
}
