import type { AppLocale } from "@/i18n/routing";
import {
  buildAccountMail,
  type AccountMailContent,
  type AccountMailKind,
  type AccountMailRequest,
} from "@/lib/server/mail/account-mail-messages";
import type { UsableMailDisplayName } from "@/mail/usable-mail-display-name";
import type { PublicOrigin } from "@/lib/server/public-origin";
import { ACCOUNT_MAIL_FAMILIES } from "@/translations/catalogue-groups";
import {
  admitText,
  type AdmissionRefusal,
} from "@/translations/text-admission";
import { mergeTexts } from "@/translations/text-overlay";

import {
  withOrganizationBrand,
  type DeployedMessages,
} from "./effective-messages";
import {
  deployedCatalogueOf,
  deployedTextOf,
  isEditableKey,
} from "./translation-deployed";
import { readSnapshot, type SnapshotStore } from "./translation-snapshot";
import { documentsAfterPublish } from "./translation-state";

// **The account e-mail preview**: an e-mail through the real `buildAccountMail`, with the
// texts after the draft laid over the published ones and the person's unsaved field values over those, and sample values
// for what the mail would fill in.
//
// It never mints a token, queues or sends. The link carries a fixed dummy token that has the shape of a real one, so the
// preview is what a person would read and opens nothing. Every unsaved value is admitted first, against the deployed
// text of its field, exactly as a save would; the merge is built from a fresh documents object, never into the
// memoised catalogue the customer path serves.

/** The e-mail's fields the panel edits. */
export const MAIL_PREVIEW_FIELDS = [
  "subject",
  "intro",
  "action",
  "note",
] as const;
export type MailPreviewField = (typeof MAIL_PREVIEW_FIELDS)[number];

/** The token a preview's link carries: 43 URL-safe characters like a generated one, valid for nothing. */
export const PREVIEW_TOKEN = "preview_".repeat(5) + "abc";

/** What the mail names as the address a person asked to change to. */
const SAMPLE_REQUESTED_ADDRESS = "person@example.com";

const KIND_OF_FAMILY = {
  confirmEmail: "confirm-email",
  alreadyRegistered: "already-registered",
  resetPassword: "reset-password",
  passwordChanged: "password-changed",
  emailChange: "email-change",
  emailChangeAddressInUse: "email-change-address-in-use",
  emailChanged: "email-changed",
  emailChangeReverted: "email-change-reverted",
  emailChangeRequested: "email-change-requested",
} as const satisfies Record<string, AccountMailKind>;

export type MailFamilyName = keyof typeof KIND_OF_FAMILY;

export function isMailFamilyName(value: unknown): value is MailFamilyName {
  return (
    typeof value === "string" &&
    Object.hasOwn(KIND_OF_FAMILY, value) &&
    ACCOUNT_MAIL_FAMILIES.includes(`accountMail.${value}`)
  );
}

export function isMailPreviewField(value: unknown): value is MailPreviewField {
  return MAIL_PREVIEW_FIELDS.some((field) => field === value);
}

export interface MailPreviewRequest {
  readonly mail: MailFamilyName;
  readonly locale: AppLocale;
  /** The values typed and not yet saved, by field; a field absent here shows the text after the draft. */
  readonly fields: Readonly<Partial<Record<MailPreviewField, string>>>;
  readonly origin: PublicOrigin;
  /** The name the mail calls the shop by: `{brand}` of the words, as the mail a customer is sent has it (D13). */
  readonly displayName: UsableMailDisplayName;
}

export type MailPreviewResult =
  | { readonly kind: "previewed"; readonly content: AccountMailContent }
  | {
      readonly kind: "refused";
      readonly code: AdmissionRefusal | "unknown-field";
    };

export async function previewAccountMail(
  store: SnapshotStore,
  request: MailPreviewRequest,
): Promise<MailPreviewResult> {
  const admitted = admittedFields(request);
  if (admitted.kind === "refused") return admitted;
  const snapshot = await readSnapshot(store);
  const documents = documentsAfterPublish(snapshot.published, snapshot.draft);
  const texts = {
    ...documents.texts,
    [request.locale]: {
      ...(documents.texts[request.locale] as Record<string, unknown>),
      ...Object.fromEntries(admitted.entries),
    },
  };
  const { messages } = mergeTexts(
    deployedCatalogueOf(request.locale),
    texts,
    request.locale,
  );
  return {
    kind: "previewed",
    content: buildAccountMail(
      mailRequestOf(request),
      withOrganizationBrand({
        messages: messages as DeployedMessages,
        fileBrand: deployedCatalogueOf(request.locale).brand,
        displayName: request.displayName,
      }),
    ),
  };
}

type AdmittedFields =
  | {
      readonly kind: "admitted";
      readonly entries: readonly (readonly [
        string,
        { text: string; base: string },
      ])[];
    }
  | {
      readonly kind: "refused";
      readonly code: AdmissionRefusal | "unknown-field";
    };

/** Each typed value, admitted as a save would, and stored as a text written over the file's own. */
function admittedFields(request: MailPreviewRequest): AdmittedFields {
  const entries: (readonly [string, { text: string; base: string }])[] = [];
  for (const field of MAIL_PREVIEW_FIELDS) {
    const text = request.fields[field];
    if (text === undefined) continue;
    const key = `accountMail.${request.mail}.${field}`;
    const base = deployedTextOf(request.locale, key);
    if (!isEditableKey(key) || base === null) {
      return { kind: "refused", code: "unknown-field" };
    }
    const admission = admitText({
      locale: request.locale,
      key,
      text,
      baseText: base,
    });
    if (!admission.ok) return { kind: "refused", code: admission.code };
    entries.push([key, { text, base }]);
  }
  return { kind: "admitted", entries };
}

/** The request the mail module is given: the kind, the language, the dummy token, and the sample address where it names one. */
function mailRequestOf(request: MailPreviewRequest): AccountMailRequest {
  const kind = KIND_OF_FAMILY[request.mail];
  const { locale, origin } = request;
  switch (kind) {
    case "confirm-email":
    case "reset-password":
    case "email-change":
    case "email-changed":
      return { kind, locale, link: { origin, token: PREVIEW_TOKEN } };
    case "already-registered":
    case "email-change-address-in-use":
      return { kind, locale, link: { origin } };
    case "email-change-requested":
      return {
        kind,
        locale,
        link: { origin },
        requestedAddress: SAMPLE_REQUESTED_ADDRESS,
      };
    case "password-changed":
    case "email-change-reverted":
      return { kind, locale };
  }
}
