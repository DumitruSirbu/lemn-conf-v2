import { LINE_BREAKING_CHARACTER } from "@/translations/text-characters";

// Client-safe on purpose: no `server-only` and no adapter import, so a browser form can ask the one display-name rule.

/** Where a shop mail goes: the deployment's own inbox, one organization's address, or nowhere. */
export type MailRecipient =
  | { readonly kind: "deployment" }
  | { readonly kind: "address"; readonly address: string }
  | { readonly kind: "none" };

/**
 * Who a mail says it is from. The deployment's is the bare sender account. An organization's is its display name on
 * that account, and its address as Reply-To when it has one plain mailbox; an absent `replyTo` writes no header.
 */
export type MailSenderIdentity =
  | { readonly kind: "deployment" }
  | {
      readonly kind: "organization";
      readonly displayName: string;
      readonly replyTo?: string;
    };

/** The recipient and the identity every mail has carried so far. */
export const DEPLOYMENT_MAIL_RECIPIENT = Object.freeze({
  kind: "deployment",
} as const);
export const DEPLOYMENT_MAIL_IDENTITY = Object.freeze({
  kind: "deployment",
} as const);

const FORMAT_CHARACTER = /\p{Cf}/u;

/**
 * Whether a name may stand as a From display name and as `{brand}` in a subject: not blank (the library writes a blank
 * name as the bare address, which reads as the deployment's), and no control, format, line-separator or
 * paragraph-separator character. The format class holds the bidi marks and the zero-width characters, which reorder or
 * hide the text around them. A name that fails is refused, never rewritten.
 */
export function isUsableMailDisplayName(name: string): boolean {
  return (
    name.trim() !== "" &&
    !LINE_BREAKING_CHARACTER.test(name) &&
    !FORMAT_CHARACTER.test(name)
  );
}
