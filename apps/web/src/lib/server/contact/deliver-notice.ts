import "server-only";

import { CURRENT_SCHEMA_VERSION } from "@lemnaria/configurator-domain";
import type {
  ContactSubmissionStore,
  ContactSubmissionToRecord,
  OrganizationId,
  SentKitchenViewRepository,
} from "@lemnaria/persistence";
import type { NextResponse } from "next/server";

import type { Content } from "@/i18n/content";
import type { AppLocale } from "@/i18n/routing";
import { ContactFailure, causeOf } from "@/lib/server/contact/contact-failure";
import {
  reportContactMarkFailed,
  reportContactNoticeNotSent,
} from "@/lib/server/contact/contact-log";
import {
  CONTACT_NOTICE_NOT_SENT_CODE,
  CONTACT_NOTICE_NOT_SENT_RETRY_CODE,
  noticeNotSentAnswer,
  noticeNotSentRetryAnswer,
  sentAnswer,
} from "@/lib/server/contact/contact-responses";
import { mintSentKitchenLink } from "@/lib/server/contact/sent-kitchen-link";
import {
  composeLeadNotice,
  type LeadNoticeInput,
  type NoticeKitchenLink,
} from "@/lib/server/mail/lead-notification";
import {
  isRetryableMailFailure,
  isSendableMailMessage,
  type MailMessage,
  type MailOutcome,
  type MailSender,
} from "@/lib/server/mail/mail-sender";
import type { PublicOriginOutcome } from "@/lib/server/public-origin";

/** A reference's own shape that the generator can in principle draw, one chance in 2^40, so a message built with
 *  it is never sent: the one that is sent is built again with the stored reference. */
const PLACEHOLDER_REFERENCE = "LM-00000000";

/** A host that never resolves, and a link of the kitchen link's own shape under it, for the proof alone: a sent
 *  notice's link is only ever the one `mintSentKitchenLink` answered. */
const PLACEHOLDER_ORIGIN = "https://example.invalid";
const PLACEHOLDER_PUBLIC_ORIGIN: PublicOriginOutcome = Object.freeze({
  status: "configured",
  origin: PLACEHOLDER_ORIGIN,
});

/** The placeholder link in the notice's own language: a link in another is refused by the notice's allow check. */
function placeholderKitchenLink(locale: AppLocale): NoticeKitchenLink {
  return {
    kind: "link",
    url: `${PLACEHOLDER_ORIGIN}/${locale}/s/000000000000`,
  };
}

const NO_KITCHEN_LINK: NoticeKitchenLink = Object.freeze({
  kind: "unavailable",
});

/** Where the notice's view-only link comes from: the public origin, read again for each attempt, and the table its
 *  frozen copies are recorded in. */
export interface KitchenLinkSources {
  readonly readPublicOrigin: () => PublicOriginOutcome;
  readonly sentKitchenViews: SentKitchenViewRepository;
  /**
   * `false` when nobody can receive the notice (the organization has no recipient): no link is minted and no copy of
   * the customer's kitchen is stored for a message that is refused unsent, at every retry. Absent means a link is
   * minted, as it always was.
   */
  readonly mintsKitchenLink?: boolean | undefined;
}

/** What a stored request needs to be passed on: its reference, what was stored, the sender, the notice's language. */
export interface Delivery {
  /** The organization the request is stored for, which every line written for it names. */
  readonly organization: OrganizationId;
  readonly reference: string;
  readonly submission: ContactSubmissionToRecord;
  readonly sender: MailSender;
  readonly noticeContent: Content;
  /** The language `noticeContent` is resolved in, and the one the notice and its link are written in. */
  readonly noticeLocale: AppLocale;
  readonly store: Pick<ContactSubmissionStore, "markNotified">;
  readonly kitchenLinks: KitchenLinkSources;
}

/** The words of the notice and the one language they are in. */
export interface NoticeWords {
  readonly content: Content;
  readonly locale: AppLocale;
}

/**
 * Proves the notice can be made, and may be sent, before the request is stored, with a kitchen link and without one,
 * as either may be sent: a request whose notice cannot be built, or that no sender would take, is refused and stores
 * nothing. The messages are dropped, and never sent: their reference and link are placeholders, and the one sent is
 * built again with the stored reference.
 */
export function proveTheNoticeIsBuildable(
  submission: ContactSubmissionToRecord,
  notice: NoticeWords,
): void {
  for (const kitchenLink of [
    placeholderKitchenLink(notice.locale),
    NO_KITCHEN_LINK,
  ]) {
    const message = noticeFor({
      reference: PLACEHOLDER_REFERENCE,
      submission,
      content: notice.content,
      locale: notice.locale,
      kitchenLink,
      publicOrigin: PLACEHOLDER_PUBLIC_ORIGIN,
    });
    if (!isSendableMailMessage(message)) {
      throw new ContactFailure("notice-unbuildable");
    }
  }
}

function noticeFor(input: LeadNoticeInput): MailMessage {
  try {
    return composeLeadNotice(input);
  } catch {
    throw new ContactFailure("notice-unbuildable");
  }
}

/** A held reference, and the organization it is stored for. */
export interface StoredReference {
  readonly organization: OrganizationId;
  readonly reference: string;
}

/**
 * Everything from the moment a reference is held. A throw here is the answer a retry may follow, with its line and the
 * reference, and never "cannot be taken": the row exists.
 */
export async function inTheRegionOfAReference(
  stored: StoredReference,
  run: () => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    return await run();
  } catch (thrown) {
    return notPassedOnBecauseOfOurs(stored, thrown);
  }
}

/**
 * Passes a stored request on: a fresh kitchen link, the notice with its stored reference, the send, and the mark. A
 * link that cannot be had leaves the notice without one and changes no answer. The mail's failure is one of two
 * outward answers by the mail's own rule of which a retry may follow; a mark that fails after an accepted send is still
 * a success, with its line.
 */
export async function deliverNotice(delivery: Delivery): Promise<NextResponse> {
  const {
    organization,
    reference,
    submission,
    sender,
    noticeContent,
    noticeLocale,
  } = delivery;
  const { kitchenLinks } = delivery;
  const publicOrigin = kitchenLinks.readPublicOrigin();
  const kitchenLink = await kitchenLinkFor(delivery, publicOrigin);
  const outcome = await sender.send(
    noticeFor({
      reference,
      submission,
      content: noticeContent,
      locale: noticeLocale,
      kitchenLink,
      publicOrigin,
    }),
  );
  if (!outcome.ok) {
    return notPassedOnByTheMail({ organization, reference }, outcome);
  }
  return markedAsSent(delivery);
}

/** A callback has no kitchen, so nothing is minted for it. A design's link is the mint's own answer, handed on as it
 *  came, so no other string can stand for it; the notice holds it only under the origin it was minted under. The
 *  snapshot was made from a design read at the current schema. */
function kitchenLinkFor(
  { organization, submission, kitchenLinks, noticeLocale }: Delivery,
  origin: PublicOriginOutcome,
): Promise<NoticeKitchenLink> {
  const { clientRequestId, target, snapshot } = submission;
  if (kitchenLinks.mintsKitchenLink === false) {
    return Promise.resolve(NO_KITCHEN_LINK);
  }
  if (target.kind === "intent" || snapshot === undefined) {
    return Promise.resolve(NO_KITCHEN_LINK);
  }
  return mintSentKitchenLink(
    {
      clientRequestId,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      document: snapshot.document,
    },
    {
      organization,
      origin,
      locale: noticeLocale,
      repository: kitchenLinks.sentKitchenViews,
    },
  );
}

/** The notice was accepted, so whatever the mark does the request is a success: a mark that fails is a line. */
async function markedAsSent({
  organization,
  reference,
  submission,
  store,
}: Delivery): Promise<NextResponse> {
  try {
    await store.markNotified(submission.clientRequestId);
  } catch {
    reportContactMarkFailed({ organizationId: organization, reference });
  }
  return sentAnswer(reference);
}

function notPassedOnByTheMail(
  { organization, reference }: StoredReference,
  outcome: Extract<MailOutcome, { ok: false }>,
): NextResponse {
  const mayRetry = isRetryableMailFailure(outcome.kind);
  reportContactNoticeNotSent({
    organizationId: organization,
    code: mayRetry
      ? CONTACT_NOTICE_NOT_SENT_RETRY_CODE
      : CONTACT_NOTICE_NOT_SENT_CODE,
    failure: {
      kind: "mail",
      failureKind: outcome.kind,
      providerStatus: outcome.status,
    },
    reference,
  });
  return mayRetry ? noticeNotSentRetryAnswer() : noticeNotSentAnswer();
}

function notPassedOnBecauseOfOurs(
  { organization, reference }: StoredReference,
  thrown: unknown,
): NextResponse {
  reportContactNoticeNotSent({
    organizationId: organization,
    code: CONTACT_NOTICE_NOT_SENT_RETRY_CODE,
    failure: { kind: "cause", cause: causeOf(thrown) },
    reference,
  });
  return noticeNotSentRetryAnswer();
}
