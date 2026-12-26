import "server-only";

import { randomBytes } from "node:crypto";

import { createTranslator, hasLocale, type IntlError } from "next-intl";

import { resolveAccountMailCopy, type AccountMailCopy } from "@/i18n/content";
import { routing, type AppLocale } from "@/i18n/routing";
import { escapeHtml } from "@/lib/server/mail/lead-notification-html";
import type { PublicOrigin } from "@/lib/server/public-origin";
import type { DeployedMessages } from "@/lib/server/translations/effective-messages";

export type AccountMailKind =
  | "confirm-email"
  | "already-registered"
  | "reset-password"
  | "password-changed"
  | "email-change"
  | "email-change-address-in-use"
  | "email-change-requested"
  | "email-changed"
  | "email-change-reverted";

/**
 * A link under the site's public origin, with the single-use token after `#`. The origin is a `PublicOrigin`, which
 * only `readPublicOrigin` and the organization identity's canonical-host reading make: the link's origin never
 * comes from the request.
 */
export interface AccountMailTokenLink {
  readonly origin: PublicOrigin;
  readonly token: string;
}

/** A link under the site's public origin to a page that takes no token. */
export interface AccountMailPlainLink {
  readonly origin: PublicOrigin;
}

export type AccountMailRequest =
  | {
      readonly kind:
        | "confirm-email"
        | "reset-password"
        | "email-change"
        | "email-changed";
      readonly locale: string;
      readonly link: AccountMailTokenLink;
    }
  | {
      readonly kind: "already-registered" | "email-change-address-in-use";
      readonly locale: string;
      readonly link: AccountMailPlainLink;
    }
  | {
      readonly kind: "email-change-requested";
      readonly locale: string;
      readonly link: AccountMailPlainLink;
      /** The address that was typed, as the mail names it. Never in the subject. */
      readonly requestedAddress: string;
    }
  | {
      readonly kind: "password-changed" | "email-change-reverted";
      readonly locale: string;
    };

/** What a message is made of, apart from its key and recipient. */
export interface AccountMailContent {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

/** A link whose origin is not a bare origin, or whose token is not a URL-safe token of the generator's length. Holds
 *  neither value. */
export class AccountMailLinkError extends Error {
  constructor() {
    super("The account mail's link is not a bare origin with a URL-safe token");
    this.name = "AccountMailLinkError";
  }
}

/** A token hash that is not a SHA-256 hex string. Holds no value: it could be a secret's digest. */
export class AccountMailKeyError extends Error {
  constructor() {
    super("The account mail's token hash is not a SHA-256 hex string");
    this.name = "AccountMailKeyError";
  }
}

export const ACCOUNT_MAIL_KEY_PREFIX = "account-mail/";

/** Exactly what the token generator emits: `randomBytes(32).toString("base64url")` is `ceil(256 / 6) = 43` characters,
 *  no padding. The database stores only the token's SHA-256 hex, which is what `accountMailKey` is given. */
const URL_SAFE_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const KEY_HASH_PREFIX_LENGTH = 16;
const RANDOM_KEY_BYTES = 16;

const PAGE_BY_KIND = {
  "confirm-email": "verify-email",
  "reset-password": "reset-password",
  "already-registered": "login",
  "email-change": "confirm-email",
  "email-change-address-in-use": "login",
  "email-change-requested": "forgot-password",
  "email-changed": "revert-email",
} as const;

/**
 * Pure: no I/O, so the caller loads the words. `messages` is the catalogue of `accountMailLocaleOf(request.locale)`
 * (the published texts over the files, with `brand` naming the organization, as `loadMailMessages` gives them): the
 * port stays what ADR 0154 made it, and a store that cannot answer is the caller's fallback to the files, never this
 * function's.
 *
 * The message is in the account's language (the default one when that is not served), as text and as an HTML
 * alternative made from the same parts. The only secret it can carry is the token, once, after `#` in the link: never
 * in the subject, and never in a place a server or a `Referer` would see.
 * @throws AccountMailLinkError for a link that is not a bare origin with a URL-safe token.
 */
export function buildAccountMail(
  request: AccountMailRequest,
  messages: DeployedMessages,
): AccountMailContent {
  const locale = accountMailLocaleOf(request.locale);
  const copy = copyIn(locale, messages);
  const parts = partsOf(request, copy, locale);
  return {
    subject: parts.subject,
    text: textOf(parts, copy),
    html: htmlOf(parts, copy, locale),
  };
}

/**
 * The idempotency key: the kind and the first half of the token row's hash (which names no address and cannot
 * produce the token), or a random value when the mail has no token row (`tokenHash` absent). A hash that is given and
 * malformed is a caller's defect and never falls back to a random value, which would hide it and defeat the retry key.
 * @throws AccountMailKeyError for a `tokenHash` that is not SHA-256 hex.
 */
export function accountMailKey(
  kind: AccountMailKind,
  tokenHash?: string,
): string {
  return `${ACCOUNT_MAIL_KEY_PREFIX}${kind}/${keySuffixOf(tokenHash)}`;
}

function keySuffixOf(tokenHash: string | undefined): string {
  if (tokenHash === undefined) {
    return randomBytes(RANDOM_KEY_BYTES).toString("hex");
  }
  if (!SHA256_HEX.test(tokenHash)) throw new AccountMailKeyError();
  return tokenHash.slice(0, KEY_HASH_PREFIX_LENGTH);
}

/** What a mail says, apart from its footer: the account mails and the sign-up mail are laid out from these parts. */
export interface MailParts {
  readonly subject: string;
  readonly intro: string;
  readonly note: string;
  readonly action?: { readonly label: string; readonly url: string };
}

function partsOf(
  request: AccountMailRequest,
  copy: AccountMailCopy,
  locale: AppLocale,
): MailParts {
  switch (request.kind) {
    case "confirm-email":
      return withAction(copy.confirmEmail, request, locale);
    case "reset-password":
      return withAction(copy.resetPassword, request, locale);
    case "already-registered":
      return withAction(copy.alreadyRegistered, request, locale);
    case "password-changed":
      return copy.passwordChanged;
    case "email-change":
      return withAction(copy.emailChange, request, locale);
    case "email-change-address-in-use":
      return withAction(copy.emailChangeAddressInUse, request, locale);
    case "email-change-requested":
      return withAction(
        copy.emailChangeRequested(request.requestedAddress),
        request,
        locale,
      );
    case "email-changed":
      return withAction(copy.emailChanged, request, locale);
    case "email-change-reverted":
      return copy.emailChangeReverted;
  }
}

function withAction(
  copy: AccountMailCopy["confirmEmail"],
  request: Extract<AccountMailRequest, { link: unknown }>,
  locale: AppLocale,
): MailParts {
  const { subject, intro, note, action } = copy;
  const url = linkOf(request, locale);
  return { subject, intro, note, action: { label: action, url } };
}

function linkOf(
  request: Extract<AccountMailRequest, { link: unknown }>,
  locale: AppLocale,
): string {
  const { origin } = request.link;
  if (!isBareOrigin(origin)) throw new AccountMailLinkError();
  const page = `${origin}/${locale}/account/${PAGE_BY_KIND[request.kind]}`;
  if (!("token" in request.link)) return page;
  return withTokenFragment(page, request.link.token);
}

/**
 * The page's address with the token after `#t=`, the form the token pages read; a fragment is never sent to a server.
 * @throws AccountMailLinkError for a token that is not URL-safe and of the generator's length.
 */
export function withTokenFragment(page: string, token: string): string {
  if (!URL_SAFE_TOKEN.test(token)) throw new AccountMailLinkError();
  return `${page}#t=${token}`;
}

function isBareOrigin(origin: string): boolean {
  try {
    return new URL(origin).origin === origin;
  } catch {
    return false;
  }
}

/** The two sentences every layout carries besides its parts. */
export type MailFooterCopy = Pick<AccountMailCopy, "noReply" | "linkFallback">;

export function textOf(parts: MailParts, copy: MailFooterCopy): string {
  const { intro, note, action } = parts;
  const actionLines =
    action === undefined ? [] : [`${action.label}:`, action.url, ""];
  return [intro, "", ...actionLines, note, "", copy.noReply].join("\n");
}

const PAPER = "#faf8f4";
const INK = "#1c1814";
const ACCENT = "#7c5c3d";
const ON_ACCENT = "#ffffff";
const FONT = "Helvetica, Arial, sans-serif";

export function htmlOf(
  parts: MailParts,
  copy: MailFooterCopy,
  locale: AppLocale,
): string {
  const body = [
    paragraph(parts.intro),
    ...actionMarkup(parts, copy),
    paragraph(parts.note),
    paragraph(copy.noReply),
  ].join("");
  return (
    `<!DOCTYPE html><html lang="${locale}"><head>` +
    `<meta charset="utf-8"><meta name="color-scheme" content="light">` +
    `<title>${escapeHtml(parts.subject)}</title></head>` +
    `<body style="margin:0;padding:24px;background:${PAPER};color:${INK};font-family:${FONT}">` +
    `<div style="max-width:560px;margin:0 auto">${body}</div></body></html>`
  );
}

function actionMarkup(parts: MailParts, copy: MailFooterCopy): string[] {
  const { action } = parts;
  if (action === undefined) return [];
  const url = escapeHtml(action.url);
  const buttonStyle = `display:inline-block;padding:12px 20px;background:${ACCENT};color:${ON_ACCENT};text-decoration:none`;
  return [
    `<p><a href="${url}" style="${buttonStyle}">${escapeHtml(action.label)}</a></p>`,
    `<p>${escapeHtml(copy.linkFallback)}<br>${url}</p>`,
  ];
}

function paragraph(text: string): string {
  return `<p>${escapeHtml(text)}</p>`;
}

/** The language a mail to `locale` is written in: the account's when it is served, the default one otherwise. */
export function accountMailLocaleOf(locale: string): AppLocale {
  return hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
}

function copyIn(
  locale: AppLocale,
  messages: DeployedMessages,
): AccountMailCopy {
  return resolveAccountMailCopy(
    createTranslator({ locale, messages, onError: throwTheFailedLeaf }),
  );
}

function throwTheFailedLeaf(failure: IntlError): never {
  throw failure;
}
