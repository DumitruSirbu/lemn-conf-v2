import "server-only";

import type {
  OrganizationId,
  SentKitchenViewRepository,
  SentMarkStore,
} from "@lemnaria/persistence";
import { createTranslator, type IntlError } from "next-intl";
import type { NextResponse } from "next/server";

import type {
  CatalogueAvailability,
  PriceBook,
} from "@lemnaria/configurator-domain";

import { resolveContent, type Content } from "@/i18n/content";
import { routing, type AppLocale } from "@/i18n/routing";
import { readActivePriceBook } from "@/lib/server/active-price-book";
import { getAccountStore } from "@/lib/server/account/account-store-instance";
import { ContactFailure } from "@/lib/server/contact/contact-failure";
import {
  contactMailPortsOf,
  type ContactMailPorts,
} from "@/lib/server/contact/contact-mail-ports";
import { getContactSubmissionStore } from "@/lib/server/contact/contact-submission-store-instance";
import type { ProfileFillStore } from "@/lib/server/contact/fill-profile-from-request";
import {
  makeContactJudge,
  type ContactJudge,
} from "@/lib/server/contact/judge-contact-request";
import {
  parseContactRequest,
  type ParsedRequest,
} from "@/lib/server/contact/parse-contact-request";
import { getSentMarkStore } from "@/lib/server/contact/sent-mark-store-instance";
import type { SubmitContactPorts } from "@/lib/server/contact/submit-contact";
import { readDigester } from "@/lib/server/digest/digest-secret";
import { loadOwnedDesign } from "@/lib/server/load-owned-design";
import type { UsableMailDisplayName } from "@/mail/usable-mail-display-name";
import {
  readMailIdentity,
  type MailIdentityOutcome,
} from "@/lib/server/organization/organization-mail-identity";
import { presentationOfOrganization } from "@/lib/server/organization/organization-presentation-of-request";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";
import { getSentKitchenViewRepository } from "@/lib/server/repository";
import {
  loadEffectiveMessages,
  loadMailMessages,
} from "@/lib/server/translations/effective-messages";

/**
 * The contact request's production ports, made for one request and held nowhere: nothing here is kept at module level,
 * so a request that cannot be given its ports leaves nothing for the next to inherit. These ports price: the book is
 * the one book of the request, the active version read once (`readActivePriceBook`), whose id is what the digest covers
 * and whose prices are what the snapshot is priced under. With no active version there is nothing to price under, and
 * the request is the one unavailable answer, never a sample book.
 *
 * A seam for tests: no module of `src` calls it, and the route uses `admitContactRequest`, which judges the request
 * before it reads anything of the organization. It judges the request against every language the platform serves.
 */
export async function makeContactProductionPorts(
  headers: HeaderReader,
): Promise<PricedContactPorts> {
  const { id } = await resolveRequestOrganization();
  const mail = contactMailPortsOf(id, await readMailIdentity(id), process.env);
  const ports = await withMailAndNotice(
    id,
    makeContactPortsWithoutBook(id, headers),
    mail,
  );
  return { ...ports, ...(await readTheRequestsBook()) };
}

/** The one book of the request, read once: no active version is the one unavailable answer, never a sample. */
async function readTheRequestsBook(): Promise<
  Pick<PricedContactPorts, "book" | "bookVersionId" | "availability">
> {
  const priceBook = await readActivePriceBook();
  if (priceBook.kind === "none") throw new ContactFailure("no-price-book");
  return {
    book: priceBook.book,
    bookVersionId: priceBook.versionId,
    availability: priceBook.availability,
  };
}

/** The ports of a request that names a design: the book of the request is in them. */
export type PricedContactPorts = SubmitContactPorts & {
  readonly book: PriceBook;
  readonly bookVersionId: string;
  readonly availability: CatalogueAvailability;
};

/**
 * Everything but the book, the notice's words and what the organization's mail identity decides (the sender and the
 * link's origin): for a request that prices nothing, and for the judgement that comes before any price is read. The
 * words are the published texts, which take a read of the translation store, and the identity takes a read of the
 * directory and the settings, so both are added only to a request the limiter has admitted (`withMailAndNotice`).
 */
function makeContactPortsWithoutBook(
  organization: OrganizationId,
  headers: HeaderReader,
): PortsBeforeTheIdentity {
  return {
    store: getContactSubmissionStore(organization),
    sentMarks: sentMarksOnFirstUse(organization),
    profiles: profilesOnFirstUse(organization),
    book: undefined,
    bookVersionId: undefined,
    availability: undefined,
    digester: readDigester(process.env),
    servedLocales: routing.locales,
    loadOwned: (designId) => loadOwnedDesign(organization, designId),
    makeJudge: (instant) =>
      makeContactJudge({
        organization,
        environment: process.env,
        headers,
        instant,
      }),
    now: () => new Date(),
    sentKitchenViews: sentKitchenViewsOnFirstUse(organization),
  };
}

/** The ports that need no read of the organization's identity or of the words: all a judgement needs. */
type PortsBeforeTheIdentity = Omit<
  SubmitContactPorts,
  | "noticeContent"
  | "noticeLocale"
  | "createSender"
  | "readPublicOrigin"
  | "mintsKitchenLink"
>;

/** A request judged before anything of the price store is read: refused by the every-request bucket, or given its ports. */
export type AdmittedContactRequest =
  | { readonly kind: "limited"; readonly answer: NextResponse }
  | { readonly kind: "ports"; readonly ports: SubmitContactPorts };

/**
 * ADR 0157 decision 1: every request is judged first. The every-request bucket is asked before the price store is read,
 * so a request the limiter refuses costs the store nothing and is answered as the limiter's, whatever state the store
 * is in. The judge the orchestration is handed is the one already asked: its every-request judgement is not asked (and
 * counted) a second time, while its other two are.
 *
 * A book is read only for a request that names a design. The callback form prices nothing and works with no book; a
 * text that does not parse is refused by the orchestration, which needs none.
 */
export async function admitContactRequest(
  headers: HeaderReader,
  text: string,
): Promise<AdmittedContactRequest> {
  const { id } = await resolveRequestOrganization();
  const ports = makeContactPortsWithoutBook(id, headers);
  const judge = ports.makeJudge(ports.now());
  const limited = await judge.everyRequest();
  if (limited !== undefined) return { kind: "limited", answer: limited };
  const admitted: ContactJudge = {
    ...judge,
    everyRequest: () => Promise.resolve(undefined),
  };
  const shape = parseContactRequest(text, routing.locales);
  const [presentedLocales, identity] = await Promise.all([
    servedLocalesOf(id, shape),
    identityOfAdmittedRequest(id, shape),
  ]);
  const servedLocales = localesJudgedAgainst(identity, presentedLocales);
  const mail = contactMailPortsOf(id, identity, process.env);
  const admittedPorts = {
    ...(await withMailAndNotice(id, ports, mail)),
    servedLocales,
    makeJudge: () => admitted,
  };
  if (!namesADesignInAServedLocale(shape, servedLocales)) {
    return { kind: "ports", ports: admittedPorts };
  }
  // The book alone: the ports are already made, with the notice's words loaded once (A3-3).
  return {
    kind: "ports",
    ports: { ...admittedPorts, ...(await readTheRequestsBook()) },
  };
}

/**
 * The organization's mail identity, read once, for a request the limiter has admitted and never before. A body that is
 * not well formed is refused by the orchestration before it makes a sender, so no identity is read for it and the one
 * stood in here is never used: a malformed text must not wait on the directory or the settings.
 */
function identityOfAdmittedRequest(
  organization: OrganizationId,
  shape: ParsedRequest,
): Promise<MailIdentityOutcome> {
  return shape.kind === "refused"
    ? Promise.resolve(NOT_ASKED)
    : readMailIdentity(organization);
}

const NOT_ASKED: MailIdentityOutcome = Object.freeze({
  kind: "unreadable",
  reason: "settings-unreadable",
});

/**
 * The languages the request's judgement accepts, from the one reading the notice is made from where there is one. The
 * presentation's reader waits 1,000 ms and the identity's 5,000, so an answer between the two would have the judgement
 * accept a language the notice's organization does not offer; a resolved identity therefore gives the languages itself.
 * An identity that is not resolved keeps what the presentation's reader answers: the organization's offered languages
 * when its settings were read in time (a refused name can have them), and the platform's when they were not.
 */
function localesJudgedAgainst(
  identity: MailIdentityOutcome,
  presentedLocales: readonly string[],
): readonly string[] {
  return identity.kind === "resolved"
    ? identity.identity.locales.locales
    : presentedLocales;
}

/**
 * The languages the presentation's reader gives for the request's own judgement. A body that is not well formed is
 * refused by that judgement whatever the settings are, so the organization's settings are not read for it; a
 * well-formed one is judged against the organization's offered languages, and one whose settings cannot be read is
 * judged against the platform's. The refusal is the judgement's own for an unsupported language.
 */
async function servedLocalesOf(
  organization: OrganizationId,
  shape: ParsedRequest,
): Promise<readonly string[]> {
  if (shape.kind === "refused") return routing.locales;
  const { presentation } = await presentationOfOrganization(organization);
  return presentation.offeredLocales;
}

/** A request refused for its language names no design the book is read for. */
function namesADesignInAServedLocale(
  shape: ParsedRequest,
  servedLocales: readonly string[],
): boolean {
  return (
    shape.kind === "request" &&
    shape.request.target.kind === "design" &&
    servedLocales.includes(shape.request.locale)
  );
}

/**
 * The frozen copies' instance, asked for only when a link is minted and inside the promise: a connection that cannot
 * be opened is then the record's rejection and a notice without the link, never a request refused before it is stored.
 */
function sentKitchenViewsOnFirstUse(
  organization: OrganizationId,
): SentKitchenViewRepository {
  const instance = () =>
    Promise.resolve().then(() => getSentKitchenViewRepository(organization));
  return {
    record: (view) => instance().then((views) => views.record(view)),
    load: (tokenHash) => instance().then((views) => views.load(tokenHash)),
  };
}

/**
 * The sent mark's instance, asked for only when a design is marked and inside the promise: a connection that cannot be
 * opened is then the mark's rejection, which the caller writes as a line, and never a request refused before it is
 * stored.
 */
function sentMarksOnFirstUse(organization: OrganizationId): SentMarkStore {
  return {
    markSent: (designId) =>
      Promise.resolve()
        .then(() => getSentMarkStore(organization))
        .then((marks) => marks.markSent(designId)),
  };
}

/**
 * The account store's instance, asked for only when a stored request's profile is to be filled and inside the promise:
 * a connection that cannot be opened is then the fill's rejection, which the caller writes as a line, and never a
 * request refused before it is stored.
 */
function profilesOnFirstUse(organization: OrganizationId): ProfileFillStore {
  return {
    fillProfileBlanks: (blanks) =>
      Promise.resolve()
        .then(() => getAccountStore(organization))
        .then((accounts) => accounts.fillProfileBlanks(blanks)),
  };
}

async function withMailAndNotice(
  organization: OrganizationId,
  ports: PortsBeforeTheIdentity,
  mail: ContactMailPorts,
): Promise<SubmitContactPorts> {
  return {
    ...ports,
    ...mail.ports,
    noticeContent: await noticeContent(organization, {
      locale: mail.ports.noticeLocale,
      displayName: mail.displayName,
    }),
  };
}

/** What the notice's words are made of: the one language of the notice, and the organization's name when it has one. */
interface NoticeWordsSource {
  readonly locale: AppLocale;
  readonly displayName: UsableMailDisplayName | undefined;
}

/**
 * The shop's notice is written in the organization's own default language, whatever the customer's and never through
 * the request's locale; its words are the effective texts of the route's organization in that language, the published
 * texts over the files, and the files alone when the translation store cannot answer. The translator's own handler
 * writes a failed leaf to the console, outside the closed lists of lines, and answers the leaf's path as text; this one
 * throws instead, so a leaf that fails is the notice that cannot be built and the one unavailable answer, and nothing
 * is written of it.
 */
async function noticeContent(
  organization: OrganizationId,
  source: NoticeWordsSource,
): Promise<Content> {
  return resolveContent(
    createTranslator({
      locale: source.locale,
      messages: await noticeMessages(organization, source),
      onError: throwTheFailedLeaf,
    }),
  );
}

/**
 * The words with `{brand}` naming the organization, so no notice of another shop says "Lemnaria". With no name (the
 * identity could not be read, or its name was refused) no notice is sent, so the words are the unbranded ones: they are
 * built for the proof before the row is stored, and a refusing sender is given the message it drops.
 */
function noticeMessages(
  organization: OrganizationId,
  { locale, displayName }: NoticeWordsSource,
) {
  return displayName === undefined
    ? loadEffectiveMessages(organization, locale)
    : loadMailMessages(organization, locale, displayName);
}

function throwTheFailedLeaf(failure: IntlError): never {
  throw failure;
}
