// **Which group of the panel's „Grup" filter each namespace of the catalogue belongs to**, and which keys make one
// e-mail row. The group labels are the panel's own copy (a later wave's catalogue leaves); here they are ids.
//
// Typed against `ro.json`'s namespaces less the sign-up one, which only the sign-up host serves and the panel never lists,
// so a namespace added to the catalogue without a group fails the compiler, and `groupOfNamespace` throws naming it for
// the cases the compiler cannot see.
import ro from "@/messages/ro.json";

import type { SIGN_UP_NAMESPACE } from "./text-admission";

export const GROUP_IDS = [
  "configurator",
  "price",
  "catalog",
  "review",
  "account",
  "mail",
  "errors",
  "staff",
] as const;

export type GroupId = (typeof GROUP_IDS)[number];

type Namespace = Exclude<keyof typeof ro, typeof SIGN_UP_NAMESPACE>;

const GROUP_OF_NAMESPACE = {
  brand: "configurator",
  meta: "configurator",
  configure: "configurator",
  presetSave: "configurator",
  presetUpdate: "configurator",
  presetChooser: "configurator",
  room: "configurator",
  panel: "configurator",
  globalSettings: "configurator",
  share: "configurator",

  price: "price",
  priceBreakdown: "price",
  customerPriceNotice: "price",
  replacementSheet: "price",

  catalog: "catalog",
  priceBook: "catalog",
  finish: "catalog",
  band: "catalog",

  review: "review",
  reviewScreen: "review",
  contact: "review",
  submissionResult: "review",
  sentKitchenNote: "review",

  accountForm: "account",
  accountShell: "account",
  accountForgot: "account",
  accountRegister: "account",
  accountCheckInbox: "account",
  accountLogin: "account",
  accountVerify: "account",
  accountReset: "account",
  accountNotFound: "account",
  accountForbidden: "account",
  accountControl: "account",
  logoutEverywhere: "account",
  sessionExpiredSheet: "account",
  visitorAccountCard: "account",
  claimDialog: "account",
  accountKitchens: "account",
  accountProfile: "account",
  accountPassword: "account",
  accountEmailChange: "account",
  accountRevertEmail: "account",
  accountExport: "account",
  accountCredits: "account",
  accountTestPayment: "account",
  privacyNotice: "account",

  accountMail: "mail",
  leadNotice: "mail",

  rejection: "errors",
  designLoadError: "errors",
  webglUnavailable: "errors",
  accountFieldErrors: "errors",

  staffShell: "staff",
  staffKitchens: "staff",
  staffKitchen: "staff",
  staffNotes: "staff",
  staffActions: "staff",
  staffAudit: "staff",
  staffAuditDetail: "staff",
  priceDashboard: "staff",
  staffPresets: "staff",
  staffChanges: "staff",
  staffTranslations: "staff",
} as const satisfies Record<Namespace, GroupId>;

/** The group of a namespace. Throws, naming it, for one the table does not know. */
export function groupOfNamespace(namespace: string): GroupId {
  if (!Object.hasOwn(GROUP_OF_NAMESPACE, namespace)) {
    throw new Error(
      `catalogue namespace "${namespace}" has no translation group`,
    );
  }
  return GROUP_OF_NAMESPACE[namespace as Namespace];
}

/** The group of a dotted key: its first segment's. */
export function groupOfKey(key: string): GroupId {
  return groupOfNamespace(key.split(".")[0] ?? "");
}

/** The namespaces the table covers, for a test that sets it against the catalogue. */
export const GROUPED_NAMESPACES: readonly string[] =
  Object.keys(GROUP_OF_NAMESPACE);

/** The nine account e-mails, `accountMail.<mail>`: each is an object of fields (`subject`, `intro`, `action?`, `note`)
 *  and is **one row** with a preview. The namespace's two plain leaves (`noReply`, `linkFallback`) stay ordinary rows. */
export const ACCOUNT_MAIL_FAMILIES: readonly string[] = Object.entries(
  ro.accountMail,
)
  .filter(([, value]) => typeof value === "object")
  .map(([name]) => `accountMail.${name}`);

/** The row a key belongs to: its e-mail's, or itself. */
export function rowIdOfKey(key: string): string {
  const family = ACCOUNT_MAIL_FAMILIES.find((candidate) =>
    key.startsWith(`${candidate}.`),
  );
  return family ?? key;
}

/** Whether a row is an e-mail's, opened in the side panel with a preview. */
export function isAccountMailRow(rowId: string): boolean {
  return ACCOUNT_MAIL_FAMILIES.includes(rowId);
}
