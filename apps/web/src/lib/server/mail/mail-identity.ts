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

/** A recipient that has a mailbox: the only kind an adapter or a fake is built for. */
export type DeliverableMailRecipient = Exclude<
  MailRecipient,
  { readonly kind: "none" }
>;

/** What a shop mail needs besides its message: whom it goes to, and who it says it is from. */
export interface ShopMailAddressing<
  Recipient extends MailRecipient = MailRecipient,
> {
  readonly recipient: Recipient;
  readonly identity: MailSenderIdentity;
}

/** The recipient and the identity every mail has carried so far. */
const DEPLOYMENT_MAIL_RECIPIENT = Object.freeze({
  kind: "deployment",
} as const);
export const DEPLOYMENT_MAIL_IDENTITY = Object.freeze({
  kind: "deployment",
} as const);
export const DEPLOYMENT_SHOP_ADDRESSING = Object.freeze({
  recipient: DEPLOYMENT_MAIL_RECIPIENT,
  identity: DEPLOYMENT_MAIL_IDENTITY,
});
