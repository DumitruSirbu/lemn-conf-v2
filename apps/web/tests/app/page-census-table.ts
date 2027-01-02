// Every `page.tsx` of the app and what a freshly provisioned organization shows there (see the M20 W3 plan, section 5).
// Plain data with no import, so a Playwright spec can read it too. Every state in a row's `states` must be drawn on
// arrival; `laterVisits` and `afterSteps` say what is drawn instead on a repeat visit and after a press. The audit log is
// the first row: the live pass reads it before any page writes to it.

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
  /** An element marked `data-section`, where the source gives it no test id. */
  | {
      readonly by: "data-section";
      readonly section: string;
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

export interface DrawnView {
  readonly states: readonly NamedState[];
  /** Test ids that must not be drawn beside the states. */
  readonly absent?: readonly string[];
}

/** A room to open the page with and a control to press, and what is drawn after the press. */
export interface ViewAfterSteps extends DrawnView {
  /** The page's query, which fills the room's fields: over empty fields a press only marks them. */
  readonly query: string;
  /** A test id. */
  readonly press: string;
  readonly note: string;
}

export interface VisitedPage extends DrawnView {
  /** The page file, relative to `apps/web/src/app`. */
  readonly page: string;
  readonly audience: PageAudience;
  readonly precondition: string;
  readonly status: 200 | 404;
  /** Set where `states` holds for the first visit of the run alone: what every later visit draws. */
  readonly laterVisits?: DrawnView;
  readonly afterSteps?: ViewAfterSteps;
  /** The console error this visit causes by design, which the zero-console-error rule leaves out. */
  readonly consoleExclusion?: string;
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

function section(name: string, file: string, line: number): NamedState {
  return {
    by: "data-section",
    section: name,
    source: { file, line, text: `data-section="${name}"` },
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
  // Each read of the log writes `audit-viewed`, so it is empty for the organization's first read only: one of the
  // live pass's locale and viewport visits, not each of them.
  {
    ...staffPage(
      "audit",
      `${NEW_ADMINISTRATOR}; visited first`,
      testId("staff-audit-empty", "staff/staff-audit-states.tsx", 45),
      ["staff-audit-row", "staff-audit-no-results"],
    ),
    laterVisits: {
      states: [testId("staff-audit-row", "staff/staff-audit-rows.tsx", 249)],
      absent: ["staff-audit-empty", "staff-audit-no-results"],
    },
  },
  {
    ...staffPage(
      "kitchens",
      `${NEW_ADMINISTRATOR}; no kitchen sent`,
      testId("staff-kitchens-empty", "staff/staff-kitchens-states.tsx", 156),
    ),
    states: [
      testId("staff-kitchens-empty", "staff/staff-kitchens-states.tsx", 156),
      testId("getting-started-panel", "staff/getting-started-panel.tsx", 40),
    ],
  },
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
  states: readonly NamedState[],
  absent?: readonly string[],
): VisitedPage {
  return {
    page: `[locale]/${path}/page.tsx`,
    audience: "visitor",
    precondition,
    status: 200,
    states,
    ...(absent === undefined ? {} : { absent }),
  };
}

/** Step 1 offers no preset, which shows only after Continue: the kitchen is composed with no list in between. */
const ROOM_AFTER_CONTINUE: ViewAfterSteps = {
  query: "shape=L&wallA=3.6&wallB=2.4&height=2.5&direction=left",
  press: "room-continue",
  note: "the composing screen is drawn only until the new design opens at /d/[id]",
  states: [
    message(
      "room.compose.noPresetNotice",
      "room/generation-steps.tsx",
      330,
      'return "room.compose.noPresetNotice"',
    ),
  ],
  absent: ["room-presets"],
};

const VISITOR: readonly CensusRow[] = [
  {
    ...visitorPage("configurator/room", "Step 1, as it opens", [
      testId("room-continue", "room/room-screen.tsx", 464),
    ]),
    afterSteps: ROOM_AFTER_CONTINUE,
  },
  visitorPage(
    "configurator/contact",
    "the organization can take a request (mail identity configured)",
    [testId("contact-cta", "contact/contact-form.tsx", 538)],
  ),
  // A page with no price draws no price row, and an empty kitchen's row holds a prompt where the figure would be.
  visitorPage(
    "d/[id]",
    "the visitor's own kitchen, priced from version 1",
    [
      testId(
        "price-row",
        "app/configurator/configure/configure-screen.tsx",
        371,
      ),
      testId("price-bar-total", "price/price-bar.tsx", 85),
    ],
    ["price-bar-empty"],
  ),
  // A review with no price draws the same bottom region, so the figure is what says the page is priced.
  visitorPage(
    "d/[id]/review",
    "the visitor's own kitchen, priced from version 1",
    [
      testId("review-bottom", "app/d/[id]/review/review-screen.tsx", 265),
      section("figure", "app/d/[id]/review/review-screen.tsx", 299),
    ],
    ["review-unavailable-back"],
  ),
  visitorPage(
    "d/[id]/contact",
    "the visitor's own kitchen, priced from version 1; the organization can take a request",
    [
      testId("contact-cta", "contact/contact-form.tsx", 538),
      section("figure", "contact/contact-design-card.tsx", 23),
    ],
  ),
  visitorPage("d/[id]/done", "the visitor's own kitchen, sent", [
    testId("done-heading", "done/done-screen.tsx", 160),
  ]),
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
  visitorPage("privacy-notice", "the placeholder notice", [
    message(
      "privacyNotice.title",
      "account/privacy-notice-stub.tsx",
      22,
      "{copy.title}",
    ),
  ]),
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

const FAILED_LOAD_EXCLUSION =
  "the browser logs the failed 404 load as a console error";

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
    consoleExclusion: FAILED_LOAD_EXCLUSION,
  };
}

const NOT_FOUND: readonly VisitedPage[] = [
  notFoundPage(
    "account/confirm-email",
    "the e-mail change is off",
    ACCOUNT_NOT_FOUND,
  ),
  notFoundPage(
    "account/credits",
    "a manufacturer has no payment page",
    ACCOUNT_NOT_FOUND,
  ),
  notFoundPage(
    "account/test-payment",
    "a manufacturer has no payment page",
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
