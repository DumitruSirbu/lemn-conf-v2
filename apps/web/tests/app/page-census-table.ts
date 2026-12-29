// Every `page.tsx` of the app and what a freshly provisioned organization shows there (see the M20 W3 plan, section 5).
// Plain data with no import, so a Playwright spec can read it too. Every state in a row's `states` must be drawn. The
// audit log is the first row: the live pass reads it before any page writes to it.

/** Where a state was read from: the file under `apps/web/src`, the line at the time of writing, and text that file must
 *  still hold. */
export interface SourceCitation {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

export type NamedState =
  | {
      readonly by: "test-id";
      readonly testId: string;
      readonly source: SourceCitation;
    }
  /** The words of a catalogue key, rich tags aside, in the page's own language. */
  | {
      readonly by: "message";
      readonly messageKey: string;
      readonly source: SourceCitation;
    }
  /** The framework's own not-found page, which no file of this app draws. */
  | { readonly by: "framework-404"; readonly source: SourceCitation };

export type PageAudience =
  | "staff-new-administrator"
  | "staff-after-sent-kitchen"
  | "visitor"
  | "account-anonymous"
  | "client"
  | "not-found-by-design";

export interface VisitedPage {
  /** The page file, relative to `apps/web/src/app`. */
  readonly page: string;
  readonly audience: PageAudience;
  readonly precondition: string;
  readonly status: 200 | 404;
  readonly states: readonly NamedState[];
  /** Test ids that must not be drawn beside the states. */
  readonly absent?: readonly string[];
  /** The visit needs something the flow may not give; without it the row is reported untested, with this reason. */
  readonly onlyIf?: string;
}

export interface ExcludedPage {
  readonly page: string;
  readonly audience: "excluded";
  readonly reason: string;
}

export type CensusRow = VisitedPage | ExcludedPage;

function testId(id: string, file: string, line: number): NamedState {
  return {
    by: "test-id",
    testId: id,
    source: { file, line, text: `data-testid="${id}"` },
  };
}

function message(
  messageKey: string,
  file: string,
  line: number,
  text: string,
): NamedState {
  return { by: "message", messageKey, source: { file, line, text } };
}

function staffPage(
  path: string,
  precondition: string,
  state: NamedState,
  absent?: readonly string[],
): VisitedPage {
  return {
    page: `[locale]/staff/${path}/page.tsx`,
    audience: "staff-new-administrator",
    precondition,
    status: 200,
    states: [state],
    ...(absent === undefined ? {} : { absent }),
  };
}

const NEW_ADMINISTRATOR = "signed in as the new administrator, own host";

const STAFF_NEW_ADMINISTRATOR: readonly VisitedPage[] = [
  staffPage(
    "audit",
    `${NEW_ADMINISTRATOR}; visited first`,
    testId("staff-audit-empty", "staff/staff-audit-states.tsx", 45),
    ["staff-audit-row", "staff-audit-no-results"],
  ),
  // S3b adds the getting-started panel to this row's states.
  staffPage(
    "kitchens",
    `${NEW_ADMINISTRATOR}; no kitchen sent`,
    testId("staff-kitchens-empty", "staff/staff-kitchens-states.tsx", 156),
  ),
  staffPage(
    "presets",
    `${NEW_ADMINISTRATOR}; no preset`,
    testId("staff-presets-empty", "staff/staff-presets-screen.tsx", 280),
  ),
  staffPage(
    "translations",
    `${NEW_ADMINISTRATOR}; translation version 1, empty`,
    testId("translation-row", "staff/translations/text-row.tsx", 66),
    ["translations-skeleton", "translations-empty"],
  ),
  staffPage(
    "catalog/cabinets",
    `${NEW_ADMINISTRATOR}; price book version 1 from the template`,
    testId("cabinet-list", "price-dashboard/cabinet-list.tsx", 127),
    ["cabinet-list-empty", "cabinet-price-unreadable"],
  ),
  staffPage(
    "catalog/cabinets/[ruleId]",
    "ruleId is the template's first cabinet rule",
    testId("cabinet-detail", "price-dashboard/cabinet-detail.tsx", 98),
  ),
  staffPage(
    "catalog/materials",
    NEW_ADMINISTRATOR,
    testId("material-list", "price-dashboard/material-list.tsx", 103),
  ),
  staffPage(
    "catalog/materials/[tierId]",
    "tierId is the template's first material tier",
    testId("material-edit", "price-dashboard/material-edit.tsx", 129),
  ),
  staffPage(
    "catalog/hardware",
    NEW_ADMINISTRATOR,
    testId("hardware-list", "price-dashboard/hardware-list.tsx", 102),
  ),
  staffPage(
    "catalog/hardware/new",
    NEW_ADMINISTRATOR,
    testId("hardware-create", "price-dashboard/hardware-create.tsx", 71),
  ),
  staffPage(
    "catalog/hardware/[tierId]",
    "tierId is the template's first hardware tier",
    testId("hardware-edit", "price-dashboard/hardware-edit.tsx", 127),
  ),
  staffPage(
    "catalog/accessories",
    NEW_ADMINISTRATOR,
    testId("accessory-list", "price-dashboard/accessory-list.tsx", 109),
  ),
  staffPage(
    "catalog/accessories/new",
    NEW_ADMINISTRATOR,
    testId("accessory-create", "price-dashboard/accessory-create.tsx", 99),
  ),
  staffPage(
    "catalog/accessories/[accessoryId]",
    "accessoryId is the template's first accessory",
    testId("accessory-edit", "price-dashboard/accessory-edit.tsx", 135),
  ),
  staffPage(
    "catalog/defaults",
    `${NEW_ADMINISTRATOR}; no saved default`,
    testId("kitchen-defaults", "price-dashboard/kitchen-defaults-page.tsx", 71),
  ),
  staffPage(
    "catalog/publish",
    `${NEW_ADMINISTRATOR}; empty draft`,
    testId("publish-empty", "price-dashboard/publish-page.tsx", 334),
  ),
  // The pending tab also lists the latest versions, so the history tab is told apart by what it does not draw.
  staffPage(
    "catalog/publish/history",
    `${NEW_ADMINISTRATOR}; one version`,
    testId("version-history", "price-dashboard/version-history.tsx", 49),
    ["publish-empty"],
  ),
  staffPage(
    "catalog/publish/[versionId]",
    "versionId is version 1's id, from the history page",
    testId("version-detail", "price-dashboard/version-detail.tsx", 118),
  ),
];

const SENT_KITCHEN = "signed in as staff, after a visitor sent a kitchen";

const STAFF_AFTER_SENT_KITCHEN: readonly VisitedPage[] = [
  {
    page: "[locale]/staff/kitchens/[id]/page.tsx",
    audience: "staff-after-sent-kitchen",
    precondition: SENT_KITCHEN,
    status: 200,
    states: [
      testId("staff-kitchen-access-log", "staff/staff-kitchen-page.tsx", 331),
    ],
  },
  {
    page: "[locale]/staff/kitchens/[id]/3d/page.tsx",
    audience: "staff-after-sent-kitchen",
    precondition: SENT_KITCHEN,
    status: 200,
    states: [
      testId(
        "scene-hint",
        "app/configurator/configure/configure-screen.tsx",
        352,
      ),
    ],
  },
];

function visitorPage(
  path: string,
  precondition: string,
  state: NamedState,
  absent?: readonly string[],
): VisitedPage {
  return {
    page: `[locale]/${path}/page.tsx`,
    audience: "visitor",
    precondition,
    status: 200,
    states: [state],
    ...(absent === undefined ? {} : { absent }),
  };
}

const VISITOR: readonly CensusRow[] = [
  visitorPage(
    "configurator/room",
    "Step 1; no preset is offered, which shows only after Continue: no preset list then follows",
    testId("room-continue", "room/room-screen.tsx", 464),
    ["room-presets"],
  ),
  visitorPage(
    "configurator/contact",
    "the organization can take a request (mail identity configured)",
    testId("contact-cta", "contact/contact-form.tsx", 538),
  ),
  visitorPage(
    "d/[id]",
    "the visitor's own kitchen, priced from version 1",
    testId(
      "bottom-bar-back",
      "app/configurator/configure/configure-screen.tsx",
      394,
    ),
  ),
  visitorPage(
    "d/[id]/review",
    "the visitor's own kitchen, priced from version 1",
    testId("review-bottom", "app/d/[id]/review/review-screen.tsx", 265),
    ["review-unavailable-back"],
  ),
  visitorPage(
    "d/[id]/contact",
    "the visitor's own kitchen; the organization can take a request",
    testId("contact-cta", "contact/contact-form.tsx", 538),
  ),
  visitorPage(
    "d/[id]/done",
    "the visitor's own kitchen, sent",
    testId("done-heading", "done/done-screen.tsx", 160),
  ),
  {
    page: "[locale]/s/[token]/page.tsx",
    audience: "visitor",
    precondition: "a share or sent-kitchen token of this organization",
    status: 200,
    states: [
      testId(
        "scene-hint",
        "app/configurator/configure/configure-screen.tsx",
        352,
      ),
    ],
    onlyIf: "the visitor's flow mints a token",
  },
  visitorPage(
    "privacy-notice",
    "the placeholder notice",
    message(
      "privacyNotice.title",
      "account/privacy-notice-stub.tsx",
      22,
      "{copy.title}",
    ),
  ),
];

function accountPage(
  path: string,
  audience: "account-anonymous" | "client",
  state: NamedState,
): VisitedPage {
  return {
    page: `[locale]/account/${path}/page.tsx`,
    audience,
    precondition:
      audience === "client"
        ? "signed in as a client of the new organization, with no kitchen"
        : "no session, no token",
    status: 200,
    states: [state],
  };
}

const TITLE = "title={copy.title}";
const INVALID_LINK_TITLE = "title={copy.linkInvalidTitle}";

const ACCOUNT: readonly VisitedPage[] = [
  accountPage(
    "login",
    "account-anonymous",
    message("accountLogin.title", "account/login-form.tsx", 98, TITLE),
  ),
  accountPage(
    "register",
    "account-anonymous",
    message(
      "accountRegister.title",
      "account/register-form.tsx",
      124,
      "title={copy.title} lead={copy.body}",
    ),
  ),
  accountPage(
    "forgot-password",
    "account-anonymous",
    message(
      "accountForgot.title",
      "account/forgot-password-form.tsx",
      107,
      "title={copy.title} lead={copy.body}",
    ),
  ),
  accountPage(
    "reset-password",
    "account-anonymous",
    message(
      "accountReset.linkInvalidTitle",
      "account/reset-password-form.tsx",
      131,
      INVALID_LINK_TITLE,
    ),
  ),
  accountPage(
    "verify-email",
    "account-anonymous",
    message(
      "accountVerify.invalidLink",
      "account/verify-email-form.tsx",
      158,
      "copy.invalidLink(",
    ),
  ),
  accountPage(
    "revert-email",
    "account-anonymous",
    message(
      "accountRevertEmail.linkInvalidTitle",
      "account/profile/revert-email-form.tsx",
      132,
      INVALID_LINK_TITLE,
    ),
  ),
  accountPage(
    "kitchens",
    "client",
    message(
      "accountKitchens.emptyTitle",
      "account/kitchens/kitchens-screen.tsx",
      287,
      "{copy.emptyTitle}",
    ),
  ),
  accountPage(
    "profile",
    "client",
    message(
      "accountProfile.nameLabel",
      "account/profile/profile-form.tsx",
      167,
      "label={copy.nameLabel}",
    ),
  ),
  accountPage(
    "password",
    "client",
    message(
      "accountPassword.currentPasswordLabel",
      "account/profile/change-password-form.tsx",
      246,
      "label={copy.currentPasswordLabel}",
    ),
  ),
  accountPage(
    "export",
    "client",
    message(
      "accountExport.lead",
      "account/profile/export-screen.tsx",
      112,
      "lead={copy.lead}",
    ),
  ),
];

const ACCOUNT_NOT_FOUND = message(
  "accountNotFound.title",
  "account/account-not-found.tsx",
  33,
  "title={copy.title}",
);

function notFoundPage(
  path: string,
  precondition: string,
  state: NamedState,
): VisitedPage {
  return {
    page: `[locale]/${path}/page.tsx`,
    audience: "not-found-by-design",
    precondition,
    status: 404,
    states: [state],
  };
}

const NOT_FOUND: readonly VisitedPage[] = [
  notFoundPage(
    "account/confirm-email",
    "the e-mail change is off",
    ACCOUNT_NOT_FOUND,
  ),
  notFoundPage("[...unmatched]", "an address no page answers", {
    by: "framework-404",
    source: {
      file: "app/[locale]/[...unmatched]/page.tsx",
      line: 11,
      text: "notFound()",
    },
  }),
  notFoundPage(
    "account/[[...unmatched]]",
    "an account address no page answers",
    ACCOUNT_NOT_FOUND,
  ),
];

const PLATFORM_HOST_REASON =
  "answered on the platform host only, covered by M23";
const HARNESS_REASON = "an internal harness page";

const EXCLUDED: readonly ExcludedPage[] = [
  {
    page: "(platform)/[locale]/signup/page.tsx",
    audience: "excluded",
    reason: PLATFORM_HOST_REASON,
  },
  {
    page: "(platform)/[locale]/signup/verify/page.tsx",
    audience: "excluded",
    reason: PLATFORM_HOST_REASON,
  },
  {
    page: "internal/mirror-shot/page.tsx",
    audience: "excluded",
    reason: HARNESS_REASON,
  },
  {
    page: "internal/scene-shot/page.tsx",
    audience: "excluded",
    reason: HARNESS_REASON,
  },
];

export const PAGE_CENSUS: readonly CensusRow[] = [
  ...STAFF_NEW_ADMINISTRATOR,
  ...VISITOR,
  ...STAFF_AFTER_SENT_KITCHEN,
  ...ACCOUNT,
  ...NOT_FOUND,
  ...EXCLUDED,
];

export function isVisited(row: CensusRow): row is VisitedPage {
  return row.audience !== "excluded";
}
