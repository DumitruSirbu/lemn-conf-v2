import type { OrganizationId } from "@lemnaria/persistence";

import { LONGEST_DAY_SECONDS } from "@/lib/server/rate-limit/chisinau-day";
import {
  CLIENT_NETWORK_SOURCE_VARIABLE,
  type NetworkEnvironment,
} from "@/lib/server/rate-limit/network-source";

/** A window is data: the Chișinău calendar day, or whole minutes on the UTC clock (sixty being the hour). Nothing
 *  else about a policy changes when a window does, but its name, which carries it. */
export type WindowRule =
  | { readonly kind: "chisinau-day" }
  | { readonly kind: "utc-minutes"; readonly minutes: number };

const SECONDS_PER_MINUTE = 60;

/** The most seconds a refusal can tell a caller to wait: the whole window, which is when its count starts again. */
export function longestWaitSecondsOf(window: WindowRule): number {
  return window.kind === "chisinau-day"
    ? LONGEST_DAY_SECONDS
    : window.minutes * SECONDS_PER_MINUTE;
}

/** A name carries its window, so a window of another length is a new name and two windows never state different ends
 *  for one key and start. The names are made here from the policies below and none from a request; that the set is
 *  closed is held at run time by `isOwnPolicy`, since the type is the text a name is made of. */
export type PolicyName = string;

export interface LimitPolicy {
  readonly name: PolicyName;
  /** The most hits one bucket may count in its window; a hit that brings the count above it is refused. */
  readonly figure: number;
  readonly window: WindowRule;
  /** Absent: an organization's policy is not a platform ceiling, whatever else it shares with one. */
  readonly scope?: undefined;
}

const CHISINAU_DAY: WindowRule = Object.freeze({ kind: "chisinau-day" });

function utcMinutes(minutes: number): WindowRule {
  return Object.freeze({ kind: "utc-minutes", minutes });
}

function policyOf(
  stem: string,
  { figure, window }: Pick<LimitPolicy, "figure" | "window">,
): LimitPolicy {
  return Object.freeze({
    name: `${stem}-per-${labelOf(window)}`,
    figure,
    window,
  });
}

function labelOf(window: WindowRule): string {
  return window.kind === "chisinau-day"
    ? "chisinau-day"
    : `${String(window.minutes)}-utc-minutes`;
}

/** Twenty designs a calendar day in Chișinău, for each network block (the owner's figure). */
export const MINT_DAILY_FIGURE = 20;

/**
 * Three times the designs one whole e2e run makes, rounded up to the next hundred, so that a misplaced flag means a
 * bounded figure and not no limit: 877 designs measured over a whole run, three times is 2,631, the next hundred is
 * 2,700. The e2e teardown fails when an invocation mints more than half of it, so the suite may grow by half before a
 * person must raise it.
 */
export const E2E_MINT_DAILY_FIGURE = 2700;

/**
 * PROVISIONAL, with the figure below and the window: ADR 0019's 600 a network and 300 a browser's design in the clock
 * hour, until the owner answers Q37 (the measured pace reaches 300 in under six minutes of steady dragging; his
 * options keep them, raise them, or move to ten-minute windows). His answer changes these constants and no code.
 */
const SAVE_WINDOW_MINUTES = 60;
export const SAVES_PER_BLOCK_FIGURE = 600;
export const SAVES_PER_CREDENTIAL_FIGURE = 300;

/** PROVISIONAL until the owner answers Q36, which asks how often a network may create or revoke a share link: 60 an
 *  hour for the two together is the recommendation, and no record gives a number. */
const SHARE_WRITE_WINDOW_MINUTES = 60;
export const SHARE_WRITES_PER_BLOCK_FIGURE = 60;

/** The owner's answer: 600 an hour for each network, for pages and for the API's two reads. */
const READ_WINDOW_MINUTES = 60;
export const READS_PER_BLOCK_FIGURE = 600;

/**
 * PROVISIONAL, the engineer's figure and not the owner's (see ADR 0156): 1,200 an hour for each
 * network block, over the preset listing and every preset image together. A room's Step 1 reads the listing once and an
 * image for each card it shows, up to `PRESET_LIST_LIMIT` and again for each time a card is opened, so the presets would
 * spend the 600 of `READS_PER_BLOCK_FIGURE` that pages and the design reads share, and a shared carrier network would be
 * refused pages for looking at kitchens. Its own bucket keeps the two apart. The owner's answer changes this constant
 * and no code.
 */
export const PRESET_READS_PER_BLOCK_FIGURE = 1200;

/**
 * PROVISIONAL, the engineer's figure and not the owner's: 3,600 an hour for each network block, for the menu counter's
 * poll. One tab asks once a minute, so 3,600 is six times what ten staff tabs behind one network need. The poll has its
 * own bucket so a timer cannot spend the 600 of `READS_PER_BLOCK_FIGURE` that pages and the design reads share. The
 * owner's answer changes this constant and no code.
 */
export const STAFF_CHANGED_COUNT_PER_BLOCK_FIGURE = 3600;

/**
 * PROVISIONAL until the owner answers Q47: 100 browser reports of a policy violation an hour for each network block
 * (ADR 0161 decision 2). One page with a broken add-on sends a few; 100 is enough to learn that something is wrong and
 * small enough that a flood costs little. While no network source is named the one shared bucket holds all visitors'
 * reports together. The owner's answer changes this constant and no code.
 */
export const CSP_REPORT_WINDOW_MINUTES = 60;
export const CSP_REPORTS_PER_BLOCK_FIGURE = 100;

/**
 * 100 presets saved in a Chișinău calendar day, counted once over every caller (see ADR 0167 Amendment B item 8):
 * only an administrator's session may save, but a flood of valid saves, from a stolen session say, would fill the
 * shared Blob quota, hidden rows included, since the nightly export copies every row. The owner authors a library, a
 * few kitchens a day; a figure of this size bounds a flood and leaves the work room. 100 saves in a day lock authoring
 * out until the next Chișinău midnight, which is the intended failure. The owner's answer changes this constant and
 * no code.
 */
export const PRESET_CREATIONS_PER_DAY_FIGURE = 100;

/**
 * Three times what one whole e2e run makes of each, rounded up to the next hundred, by the same rule as the mint's: 395
 * saves and 146 share writes at the last count of a whole run. A bucket lasts one invocation, which may run the whole
 * suite, and the teardown fails above half of a figure.
 */
export const E2E_SAVES_PER_BLOCK_FIGURE = 1200;
export const E2E_SHARE_WRITES_PER_BLOCK_FIGURE = 500;

/**
 * A contact request's limits. The figures of a new request are ADR 0019 d5's row for the contact form: 3 an hour and 10
 * a day for a network, 2 an hour for a browser and 3 a day for an address. The contact form's day is the UTC day, so
 * the Chișinău day's totals stay the mint's alone.
 */
const CONTACT_HOUR_MINUTES = 60;
const CONTACT_DAY_MINUTES = 1440;
export const CONTACT_NEW_PER_BLOCK_HOUR_FIGURE = 3;
export const CONTACT_NEW_PER_BLOCK_DAY_FIGURE = 10;
export const CONTACT_NEW_PER_VISITOR_HOUR_FIGURE = 2;
export const CONTACT_NEW_PER_ADDRESS_DAY_FIGURE = 3;

/**
 * PROVISIONAL until the owner answers, which no record does: how many contact requests of any kind a network
 * may send in an hour (30), and how often one stored request may be tried again in an hour (10, at least the six a
 * retry's criterion needs). The owner's answer changes these two constants and no code.
 */
export const CONTACT_EVERY_PER_BLOCK_HOUR_FIGURE = 30;
export const CONTACT_TRIES_PER_REQUEST_HOUR_FIGURE = 10;

/**
 * PROVISIONAL, with the two figures above: the least time a form must have been open, in milliseconds, before a
 * request is taken. Short enough that an autofilled form sent by a real tap passes. What the client says it took is
 * what is compared, so it stops a careless sender only; the buckets are the bound.
 */
export const CONTACT_LEAST_FORM_TIME_MS = 2000;

/**
 * PROVISIONAL, every figure below (M8B plan section 5, "Limiter policies"; ADR 0172 decision 5): the owner's answer
 * changes these constants and no code. A row with two windows is two policies, since a name carries its window. A
 * network block's rows bound the hashing cost and the solved challenges a network can spend; an address's rows bound
 * the attempts at one account and the mail one inbox receives (the shared Gmail quota); an account's rows bound its
 * own claims. None has an e2e twin: no test makes them often enough.
 */
const ACCOUNT_QUARTER_HOUR_MINUTES = 15;
const ACCOUNT_HOUR_MINUTES = 60;
const ACCOUNT_DAY_MINUTES = 1440;
export const ACCOUNT_REGISTER_PER_BLOCK_HOUR_FIGURE = 5;
export const ACCOUNT_REGISTER_PER_BLOCK_DAY_FIGURE = 20;
export const ACCOUNT_LOGIN_PER_BLOCK_HOUR_FIGURE = 30;
export const ACCOUNT_LOGIN_PER_ADDRESS_QUARTER_HOUR_FIGURE = 10;
/** The ceiling on one address's attempts in a day, set at 100 and not lower: a hard cap that counts every attempt, a
 *  stranger's too, locks the owner out of their own account for the day (NIST SP 800-63B-4 puts the ceiling on
 *  consecutive failures at 100). The quarter-hour figure is what slows a guesser; this one only bounds a day. */
export const ACCOUNT_LOGIN_PER_ADDRESS_DAY_FIGURE = 100;
export const ACCOUNT_RESET_REQUEST_PER_BLOCK_HOUR_FIGURE = 10;
export const ACCOUNT_TOKEN_COMPLETE_PER_BLOCK_HOUR_FIGURE = 20;
export const ACCOUNT_REGISTER_MAIL_PER_ADDRESS_DAY_FIGURE = 5;
export const ACCOUNT_RESET_MAIL_PER_ADDRESS_DAY_FIGURE = 5;
export const ACCOUNT_LOGIN_RESEND_PER_ADDRESS_DAY_FIGURE = 5;
export const ACCOUNT_CLAIM_PER_ACCOUNT_HOUR_FIGURE = 10;
/** How often a signed-in account may have its current password checked: the guess budget of a stolen session. */
export const ACCOUNT_PASSWORD_CHECK_PER_ACCOUNT_HOUR_FIGURE = 10;
export const ACCOUNT_PASSWORD_CHECK_PER_ACCOUNT_DAY_FIGURE = 30;
export const ACCOUNT_PROFILE_PER_ACCOUNT_HOUR_FIGURE = 30;
/** The mail an address is sent for an e-mail change, counted by the address asked for whoever asks (it bounds one
 *  inbox, and the shared Gmail quota), and the mail one account may ask for. The day is the UTC day. */
export const ACCOUNT_EMAIL_CHANGE_MAIL_PER_ADDRESS_DAY_FIGURE = 5;
export const ACCOUNT_EMAIL_CHANGE_PER_ACCOUNT_DAY_FIGURE = 5;
/** How often an account may download its data: the file is the whole account, built per request. */
export const ACCOUNT_EXPORT_PER_ACCOUNT_DAY_FIGURE = 5;
/**
 * PROVISIONAL: how many pages of the staff kitchens list one staff account may be served in an hour. The list returns
 * clients' e-mail, name and phone in bulk, so this bucket caps harvesting even when the general read limiter is down.
 * Unlike every other read it **fails closed**: a count above the figure, or a count that cannot be made, serves no
 * page. 300 is about one page every 12 seconds for the whole hour. The owner's answer changes this constant and no
 * code; see ADR 0173.
 */
export const STAFF_KITCHENS_LIST_PER_ACCOUNT_HOUR_FIGURE = 300;
/**
 * PROVISIONAL: how many kitchens one staff account may open in an hour, counted apart from the list's pages. Each
 * opening reads one client's whole kitchen, its notes and its profile, so it is capped on its own and, like the list,
 * **fails closed**. 600 is one a 6 seconds for the whole hour, far above reading kitchens by hand. The owner's answer
 * changes this constant and no code; see ADR 0173.
 */
export const STAFF_KITCHEN_OPEN_PER_ACCOUNT_HOUR_FIGURE = 600;
/**
 * PROVISIONAL: how many pages of the audit log one administrator may be served in an hour. A page names staff and
 * clients by e-mail, so the bucket caps harvesting even when the general read limiter is down, and, like the kitchens
 * list, **fails closed**: a count above the figure, or one that cannot be made, serves no page. The plan names no
 * figure of its own for the audit page (P-L3-11), so it equals the list's 300, about one page every 12 seconds for the
 * whole hour. The owner's answer changes this constant and no code; see ADR 0173.
 */
export const STAFF_AUDIT_PAGE_PER_ACCOUNT_HOUR_FIGURE = 300;
/**
 * PROVISIONAL: how many counts of the saved designs one administrator may run in an hour: an item-usage question, a
 * draft change that deletes a row the book states, and a publish that deletes one each spend one. A count of up to 50
 * items walks every stored design once (`neon-kitchen-usage-reader.ts`), so the bucket **fails closed**; 120 is a fixed
 * UTC hour's allowance, which a burst may spend at once. The owner's answer changes this constant and no code; see
 * ADR 0178.
 */
export const STAFF_PRICE_USAGE_PER_ACCOUNT_HOUR_FIGURE = 120;
/**
 * PROVISIONAL: how many times one administrator may load the staff presets list in an hour (T-2, M13 P-16): about one
 * load every 12 seconds. The bucket guards a stolen session or a runaway script, **fails closed**, and is not lifted by
 * `rate-limit.exempt` (ADR 0187 decision 5). The owner's answer changes this constant and no code.
 */
export const STAFF_PRESETS_LIST_PER_ACCOUNT_HOUR_FIGURE = 300;
/**
 * PROVISIONAL: how many preset images one administrator may load in an hour (T-2, M13 P-16): a grid of 200 presets 30
 * times. It **fails closed** and is not lifted by `rate-limit.exempt` (ADR 0187 decision 5). The owner's answer changes
 * this constant and no code.
 */
export const STAFF_PRESET_IMAGE_PER_ACCOUNT_HOUR_FIGURE = 6000;
/**
 * PROVISIONAL: how many hides and shows one administrator may make in an hour (T-2, M13 P-16). It **fails closed** and
 * is not lifted by `rate-limit.exempt` (ADR 0187 decision 5). The owner's answer changes this constant and no code.
 */
export const STAFF_PRESET_VISIBILITY_PER_ACCOUNT_HOUR_FIGURE = 300;
/**
 * PROVISIONAL: how many moves one administrator may make in an hour (T-2, M13 P-16), room for a drag session. It
 * **fails closed** and is not lifted by `rate-limit.exempt` (ADR 0187 decision 5). The owner's answer changes this
 * constant and no code.
 */
export const STAFF_PRESET_MOVE_PER_ACCOUNT_HOUR_FIGURE = 600;
/**
 * PROVISIONAL: how many preset updates one administrator may make in an hour (T-2, M13 P-16). It **fails closed** and is
 * not lifted by `rate-limit.exempt` (ADR 0187 decision 5). The owner's answer changes this constant and no code.
 */
export const STAFF_PRESET_UPDATE_PER_ACCOUNT_HOUR_FIGURE = 120;
/**
 * PROVISIONAL: how many working copies one administrator may start in an hour (T-2, M13 P-16): each is a design row
 * and a binding that nothing deletes. It **fails closed** and is not lifted by `rate-limit.exempt` (ADR 0187 decision
 * 5). The route asks no customer mint limit. The owner's answer changes this constant and no code.
 */
export const STAFF_PRESET_WORKING_COPY_PER_ACCOUNT_HOUR_FIGURE = 120;
/**
 * PROVISIONAL: how many presets one administrator may delete in an hour (T-2, M13 P-16): a delete cannot be undone by
 * the application. It **fails closed** and is not lifted by `rate-limit.exempt` (ADR 0187 decision 5). The owner's
 * answer changes this constant and no code.
 */
export const STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE = 10;
/**
 * PROVISIONAL: how many presets one administrator may delete in a UTC day (M13 S1): the hour's window is a fixed clock
 * hour, so a stolen session could otherwise empty the library in two. It **fails closed** and is not lifted by
 * `rate-limit.exempt` (ADR 0187 decision 5). The owner's answer changes this constant and no code.
 */
export const STAFF_PRESET_DELETE_PER_ACCOUNT_DAY_FIGURE = 30;
/**
 * PROVISIONAL: how many presets one administrator may make from customers' kitchens in an hour (T-2, M13 P-16), beside
 * the kept creation cap that bounds every preset row. Each save reads a customer's kitchen. It **fails closed** and is
 * not lifted by `rate-limit.exempt` (ADR 0187 decision 5). The owner's answer changes this constant and no code.
 */
export const STAFF_PRESET_FROM_KITCHEN_PER_ACCOUNT_HOUR_FIGURE = 60;
/**
 * The translations panel's reads in an hour: the page's data, a side-panel read and the
 * versions list. It **fails closed** and is not lifted by `rate-limit.exempt` (ADR 0187 decision 5). The owner's answer
 * changes this constant and no code.
 */
export const STAFF_TRANSLATIONS_READ_PER_ACCOUNT_HOUR_FIGURE = 300;
/** Every save, reset, keep and confirm to the translations draft in an hour; an inline blur save counts. */
export const STAFF_TRANSLATION_DRAFT_PER_ACCOUNT_HOUR_FIGURE = 300;
/** „Publică", per administrator per hour: each one stores a complete version, so the figure is small. */
export const STAFF_TRANSLATION_PUBLISH_PER_ACCOUNT_HOUR_FIGURE = 10;
/** „Restaurează în modificări", per administrator per hour. */
export const STAFF_TRANSLATION_RESTORE_PER_ACCOUNT_HOUR_FIGURE = 10;
/** The account e-mail preview, per administrator per hour. */
export const STAFF_TRANSLATION_PREVIEW_PER_ACCOUNT_HOUR_FIGURE = 120;
/** How many kitchens an account may copy in a UTC day, on top of the mint's own per-network bucket (a copy is a mint,
 *  ADR 0147's intent). */
export const DESIGN_DUPLICATE_PER_ACCOUNT_DAY_FIGURE = 20;
/** How many checkouts for credits an account may start in the clock hour (M22 plan D30). */
export const PAYMENT_CHECKOUT_PER_ACCOUNT_HOUR_FIGURE = 10;

/**
 * Three times what one whole e2e run sends of each of the three buckets the suite's one shared block counts, rounded up
 * to the next hundred, by the same rule as the mint's: 10 requests of any kind and 3 new ones, counted in the hour and
 * in the day, at the last count of a whole run, so 30 and 9 and 9 become 100 each. The teardown fails above half of a
 * figure.
 */
export const E2E_CONTACT_EVERY_PER_BLOCK_HOUR_FIGURE = 100;
export const E2E_CONTACT_NEW_PER_BLOCK_HOUR_FIGURE = 100;
export const E2E_CONTACT_NEW_PER_BLOCK_DAY_FIGURE = 100;

export const MINT_POLICY = policyOf("design-mint", {
  figure: MINT_DAILY_FIGURE,
  window: CHISINAU_DAY,
});

export const E2E_MINT_POLICY = policyOf("design-mint-e2e", {
  figure: E2E_MINT_DAILY_FIGURE,
  window: CHISINAU_DAY,
});

export const SAVE_BY_BLOCK_POLICY = policyOf("design-save-by-block", {
  figure: SAVES_PER_BLOCK_FIGURE,
  window: utcMinutes(SAVE_WINDOW_MINUTES),
});

export const E2E_SAVE_BY_BLOCK_POLICY = policyOf("design-save-by-block-e2e", {
  figure: E2E_SAVES_PER_BLOCK_FIGURE,
  window: utcMinutes(SAVE_WINDOW_MINUTES),
});

export const SAVE_BY_CREDENTIAL_POLICY = policyOf("design-save-by-credential", {
  figure: SAVES_PER_CREDENTIAL_FIGURE,
  window: utcMinutes(SAVE_WINDOW_MINUTES),
});

export const PRESET_CREATION_POLICY = policyOf("preset-creation-global", {
  figure: PRESET_CREATIONS_PER_DAY_FIGURE,
  window: CHISINAU_DAY,
});

export const SHARE_WRITE_POLICY = policyOf("share-write-by-block", {
  figure: SHARE_WRITES_PER_BLOCK_FIGURE,
  window: utcMinutes(SHARE_WRITE_WINDOW_MINUTES),
});

export const E2E_SHARE_WRITE_POLICY = policyOf("share-write-by-block-e2e", {
  figure: E2E_SHARE_WRITES_PER_BLOCK_FIGURE,
  window: utcMinutes(SHARE_WRITE_WINDOW_MINUTES),
});

export const READ_POLICY = policyOf("read-by-block", {
  figure: READS_PER_BLOCK_FIGURE,
  window: utcMinutes(READ_WINDOW_MINUTES),
});

export const PRESET_READ_POLICY = policyOf("preset-read-by-block", {
  figure: PRESET_READS_PER_BLOCK_FIGURE,
  window: utcMinutes(READ_WINDOW_MINUTES),
});

export const STAFF_CHANGED_COUNT_POLICY = policyOf(
  "staff-changed-count-by-block",
  {
    figure: STAFF_CHANGED_COUNT_PER_BLOCK_FIGURE,
    window: utcMinutes(READ_WINDOW_MINUTES),
  },
);

export const CSP_REPORT_POLICY = policyOf("csp-report-by-block", {
  figure: CSP_REPORTS_PER_BLOCK_FIGURE,
  window: utcMinutes(CSP_REPORT_WINDOW_MINUTES),
});

export const CONTACT_EVERY_BY_BLOCK_POLICY = policyOf(
  "contact-every-request-by-block",
  {
    figure: CONTACT_EVERY_PER_BLOCK_HOUR_FIGURE,
    window: utcMinutes(CONTACT_HOUR_MINUTES),
  },
);

export const E2E_CONTACT_EVERY_BY_BLOCK_POLICY = policyOf(
  "contact-every-request-by-block-e2e",
  {
    figure: E2E_CONTACT_EVERY_PER_BLOCK_HOUR_FIGURE,
    window: utcMinutes(CONTACT_HOUR_MINUTES),
  },
);

export const CONTACT_NEW_BY_BLOCK_HOUR_POLICY = policyOf(
  "contact-new-request-by-block",
  {
    figure: CONTACT_NEW_PER_BLOCK_HOUR_FIGURE,
    window: utcMinutes(CONTACT_HOUR_MINUTES),
  },
);

export const E2E_CONTACT_NEW_BY_BLOCK_HOUR_POLICY = policyOf(
  "contact-new-request-by-block-e2e",
  {
    figure: E2E_CONTACT_NEW_PER_BLOCK_HOUR_FIGURE,
    window: utcMinutes(CONTACT_HOUR_MINUTES),
  },
);

export const CONTACT_NEW_BY_BLOCK_DAY_POLICY = policyOf(
  "contact-new-request-by-block",
  {
    figure: CONTACT_NEW_PER_BLOCK_DAY_FIGURE,
    window: utcMinutes(CONTACT_DAY_MINUTES),
  },
);

export const E2E_CONTACT_NEW_BY_BLOCK_DAY_POLICY = policyOf(
  "contact-new-request-by-block-e2e",
  {
    figure: E2E_CONTACT_NEW_PER_BLOCK_DAY_FIGURE,
    window: utcMinutes(CONTACT_DAY_MINUTES),
  },
);

export const CONTACT_NEW_BY_VISITOR_POLICY = policyOf(
  "contact-new-request-by-visitor",
  {
    figure: CONTACT_NEW_PER_VISITOR_HOUR_FIGURE,
    window: utcMinutes(CONTACT_HOUR_MINUTES),
  },
);

export const CONTACT_NEW_BY_ADDRESS_POLICY = policyOf(
  "contact-new-request-by-address",
  {
    figure: CONTACT_NEW_PER_ADDRESS_DAY_FIGURE,
    window: utcMinutes(CONTACT_DAY_MINUTES),
  },
);

export const CONTACT_TRIES_BY_REQUEST_POLICY = policyOf(
  "contact-tries-by-request",
  {
    figure: CONTACT_TRIES_PER_REQUEST_HOUR_FIGURE,
    window: utcMinutes(CONTACT_HOUR_MINUTES),
  },
);

export const ACCOUNT_REGISTER_BY_BLOCK_HOUR_POLICY = policyOf(
  "account-register-by-block",
  {
    figure: ACCOUNT_REGISTER_PER_BLOCK_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const ACCOUNT_REGISTER_BY_BLOCK_DAY_POLICY = policyOf(
  "account-register-by-block",
  {
    figure: ACCOUNT_REGISTER_PER_BLOCK_DAY_FIGURE,
    window: utcMinutes(ACCOUNT_DAY_MINUTES),
  },
);

export const ACCOUNT_LOGIN_BY_BLOCK_POLICY = policyOf(
  "account-login-by-block",
  {
    figure: ACCOUNT_LOGIN_PER_BLOCK_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const ACCOUNT_LOGIN_BY_ADDRESS_QUARTER_HOUR_POLICY = policyOf(
  "account-login-by-address",
  {
    figure: ACCOUNT_LOGIN_PER_ADDRESS_QUARTER_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_QUARTER_HOUR_MINUTES),
  },
);

export const ACCOUNT_LOGIN_BY_ADDRESS_DAY_POLICY = policyOf(
  "account-login-by-address",
  {
    figure: ACCOUNT_LOGIN_PER_ADDRESS_DAY_FIGURE,
    window: utcMinutes(ACCOUNT_DAY_MINUTES),
  },
);

export const ACCOUNT_RESET_REQUEST_BY_BLOCK_POLICY = policyOf(
  "account-reset-request-by-block",
  {
    figure: ACCOUNT_RESET_REQUEST_PER_BLOCK_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const ACCOUNT_TOKEN_COMPLETE_BY_BLOCK_POLICY = policyOf(
  "account-token-complete-by-block",
  {
    figure: ACCOUNT_TOKEN_COMPLETE_PER_BLOCK_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

/** The confirmation and already-registered mail of registration. Apart from the reset bucket and the login resend's,
 *  so that traffic to register an address cannot use up that address's reset budget. */
export const ACCOUNT_REGISTER_MAIL_BY_ADDRESS_POLICY = policyOf(
  "account-register-mail-by-address",
  {
    figure: ACCOUNT_REGISTER_MAIL_PER_ADDRESS_DAY_FIGURE,
    window: utcMinutes(ACCOUNT_DAY_MINUTES),
  },
);

/** The reset link. The "password changed" notice counts no bucket (ADR 0172 Amendment B, item 2). Registration traffic
 *  never counts here. */
export const ACCOUNT_RESET_MAIL_BY_ADDRESS_POLICY = policyOf(
  "account-reset-mail-by-address",
  {
    figure: ACCOUNT_RESET_MAIL_PER_ADDRESS_DAY_FIGURE,
    window: utcMinutes(ACCOUNT_DAY_MINUTES),
  },
);

/** A login's silent resend of the confirmation link, counted only inside the job that runs after the response and
 *  never answered from. Apart from the registration bucket, so that signing in to an unconfirmed address cannot use up
 *  that address's registration budget (ADR 0172 Amendment A, item 2). */
export const ACCOUNT_LOGIN_RESEND_BY_ADDRESS_POLICY = policyOf(
  "account-login-resend-by-address",
  {
    figure: ACCOUNT_LOGIN_RESEND_PER_ADDRESS_DAY_FIGURE,
    window: utcMinutes(ACCOUNT_DAY_MINUTES),
  },
);

export const ACCOUNT_CLAIM_BY_ACCOUNT_POLICY = policyOf(
  "account-claim-by-account",
  {
    figure: ACCOUNT_CLAIM_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

/** Counted before the current password is verified, whether it is right or wrong. The day is the UTC day. */
export const ACCOUNT_PASSWORD_CHECK_BY_ACCOUNT_HOUR_POLICY = policyOf(
  "account-password-check-by-account",
  {
    figure: ACCOUNT_PASSWORD_CHECK_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const ACCOUNT_PASSWORD_CHECK_BY_ACCOUNT_DAY_POLICY = policyOf(
  "account-password-check-by-account",
  {
    figure: ACCOUNT_PASSWORD_CHECK_PER_ACCOUNT_DAY_FIGURE,
    window: utcMinutes(ACCOUNT_DAY_MINUTES),
  },
);

export const ACCOUNT_PROFILE_BY_ACCOUNT_POLICY = policyOf(
  "account-profile-by-account",
  {
    figure: ACCOUNT_PROFILE_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

/** Counted for the address an e-mail change asks for, for a free, a taken and the account's own address alike. Apart from
 *  the registration and reset buckets, so that change requests cannot use up an address's other budgets. */
export const ACCOUNT_EMAIL_CHANGE_MAIL_BY_ADDRESS_POLICY = policyOf(
  "account-email-change-mail-by-address",
  {
    figure: ACCOUNT_EMAIL_CHANGE_MAIL_PER_ADDRESS_DAY_FIGURE,
    window: utcMinutes(ACCOUNT_DAY_MINUTES),
  },
);

export const ACCOUNT_EMAIL_CHANGE_BY_ACCOUNT_POLICY = policyOf(
  "account-email-change-by-account",
  {
    figure: ACCOUNT_EMAIL_CHANGE_PER_ACCOUNT_DAY_FIGURE,
    window: utcMinutes(ACCOUNT_DAY_MINUTES),
  },
);

export const STAFF_KITCHENS_LIST_BY_ACCOUNT_POLICY = policyOf(
  "staff-kitchens-list-by-account",
  {
    figure: STAFF_KITCHENS_LIST_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_KITCHEN_OPEN_BY_ACCOUNT_POLICY = policyOf(
  "staff-kitchen-open-by-account",
  {
    figure: STAFF_KITCHEN_OPEN_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_AUDIT_PAGE_BY_ACCOUNT_POLICY = policyOf(
  "staff-audit-page-by-account",
  {
    figure: STAFF_AUDIT_PAGE_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_PRICE_USAGE_BY_ACCOUNT_POLICY = policyOf(
  "staff-price-usage-by-account",
  {
    figure: STAFF_PRICE_USAGE_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY = policyOf(
  "staff-presets-list-by-account",
  {
    figure: STAFF_PRESETS_LIST_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY = policyOf(
  "staff-preset-image-by-account",
  {
    figure: STAFF_PRESET_IMAGE_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY = policyOf(
  "staff-preset-visibility-by-account",
  {
    figure: STAFF_PRESET_VISIBILITY_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY = policyOf(
  "staff-preset-move-by-account",
  {
    figure: STAFF_PRESET_MOVE_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_PRESET_UPDATE_BY_ACCOUNT_POLICY = policyOf(
  "staff-preset-update-by-account",
  {
    figure: STAFF_PRESET_UPDATE_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_PRESET_WORKING_COPY_BY_ACCOUNT_POLICY = policyOf(
  "staff-preset-working-copy-by-account",
  {
    figure: STAFF_PRESET_WORKING_COPY_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_PRESET_DELETE_BY_ACCOUNT_POLICY = policyOf(
  "staff-preset-delete-by-account",
  {
    figure: STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_PRESET_DELETE_BY_ACCOUNT_DAY_POLICY = policyOf(
  "staff-preset-delete-by-account-day",
  {
    figure: STAFF_PRESET_DELETE_PER_ACCOUNT_DAY_FIGURE,
    window: utcMinutes(ACCOUNT_DAY_MINUTES),
  },
);

export const STAFF_PRESET_FROM_KITCHEN_BY_ACCOUNT_POLICY = policyOf(
  "staff-preset-from-kitchen-by-account",
  {
    figure: STAFF_PRESET_FROM_KITCHEN_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_TRANSLATIONS_READ_BY_ACCOUNT_POLICY = policyOf(
  "staff-translations-read-by-account",
  {
    figure: STAFF_TRANSLATIONS_READ_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_TRANSLATION_DRAFT_BY_ACCOUNT_POLICY = policyOf(
  "staff-translation-draft-by-account",
  {
    figure: STAFF_TRANSLATION_DRAFT_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_TRANSLATION_PUBLISH_BY_ACCOUNT_POLICY = policyOf(
  "staff-translation-publish-by-account",
  {
    figure: STAFF_TRANSLATION_PUBLISH_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_TRANSLATION_RESTORE_BY_ACCOUNT_POLICY = policyOf(
  "staff-translation-restore-by-account",
  {
    figure: STAFF_TRANSLATION_RESTORE_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const STAFF_TRANSLATION_PREVIEW_BY_ACCOUNT_POLICY = policyOf(
  "staff-translation-preview-by-account",
  {
    figure: STAFF_TRANSLATION_PREVIEW_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

export const ACCOUNT_EXPORT_BY_ACCOUNT_POLICY = policyOf(
  "account-export-by-account",
  {
    figure: ACCOUNT_EXPORT_PER_ACCOUNT_DAY_FIGURE,
    window: utcMinutes(ACCOUNT_DAY_MINUTES),
  },
);

/** A copy of a kitchen, counted for the account that makes it; the mint's per-network bucket is counted beside it. */
export const DESIGN_DUPLICATE_BY_ACCOUNT_POLICY = policyOf(
  "design-duplicate-by-account",
  {
    figure: DESIGN_DUPLICATE_PER_ACCOUNT_DAY_FIGURE,
    window: utcMinutes(ACCOUNT_DAY_MINUTES),
  },
);

export const PAYMENT_CHECKOUT_BY_ACCOUNT_POLICY = policyOf(
  "payment-checkout-by-account",
  {
    figure: PAYMENT_CHECKOUT_PER_ACCOUNT_HOUR_FIGURE,
    window: utcMinutes(ACCOUNT_HOUR_MINUTES),
  },
);

/** The session twin of the write credential's bucket: the same figure and window, under a name of its own, so an
 *  account's saves and a write token's are counted apart (ADR 0156). */
export const SAVE_BY_ACCOUNT_POLICY = policyOf("design-save-by-account", {
  figure: SAVES_PER_CREDENTIAL_FIGURE,
  window: utcMinutes(SAVE_WINDOW_MINUTES),
});

export const MINT_POLICY_NAME = MINT_POLICY.name;
export const E2E_MINT_POLICY_NAME = E2E_MINT_POLICY.name;

/** What a request is limited for. A bucket has an e2e twin when the suite's one shared block would count it: the
 *  credential's, the reads, and the contact form's buckets by a browser, an address and a stored request have none,
 *  since no test makes them often enough, and the suite's server counts no read under the shared bucket. A policy
 *  report has none either: the suite expects the production figure to be reached by no test (ADR 0161). The global
 *  cap on preset creation has none for the same reason: no test saves 100 presets in a day, and nor has the preset
 *  reads' bucket, which the suite's server counts no more than it counts the other reads. Nor has any account
 *  purpose: the e2e round decides whether one needs it. */
export type PolicyPurpose =
  | "mint"
  | "save-by-block"
  | "save-by-credential"
  | "share-write"
  | "preset-creation"
  | "read"
  | "preset-read"
  | "staff-changed-count"
  | "csp-report"
  | "contact-every-by-block"
  | "contact-new-by-block-hour"
  | "contact-new-by-block-day"
  | "contact-new-by-visitor"
  | "contact-new-by-address"
  | "contact-tries-by-request"
  | "account-register-by-block-hour"
  | "account-register-by-block-day"
  | "account-login-by-block"
  | "account-login-by-address-quarter-hour"
  | "account-login-by-address-day"
  | "account-reset-request-by-block"
  | "account-token-complete-by-block"
  | "account-register-mail-by-address"
  | "account-reset-mail-by-address"
  | "account-login-resend-by-address"
  | "account-claim-by-account"
  | "save-by-account"
  | "account-password-check-by-account-hour"
  | "account-password-check-by-account-day"
  | "account-profile-by-account"
  | "account-email-change-mail-by-address"
  | "account-email-change-by-account"
  | "account-export-by-account"
  | "duplicate-by-account"
  | "payment-checkout-by-account"
  | "staff-kitchens-list-by-account"
  | "staff-kitchen-open-by-account"
  | "staff-audit-page-by-account"
  | "staff-price-usage-by-account"
  | "staff-presets-list-by-account"
  | "staff-preset-image-by-account"
  | "staff-preset-visibility-by-account"
  | "staff-preset-move-by-account"
  | "staff-preset-update-by-account"
  | "staff-preset-working-copy-by-account"
  | "staff-preset-delete-by-account"
  | "staff-preset-delete-by-account-day"
  | "staff-preset-from-kitchen-by-account"
  | "staff-translations-read-by-account"
  | "staff-translation-draft-by-account"
  | "staff-translation-publish-by-account"
  | "staff-translation-restore-by-account"
  | "staff-translation-preview-by-account";

interface Twins {
  readonly production: LimitPolicy;
  readonly e2e: LimitPolicy;
}

const TWINS_OF_PURPOSE: Readonly<Record<PolicyPurpose, Twins>> = {
  mint: { production: MINT_POLICY, e2e: E2E_MINT_POLICY },
  "save-by-block": {
    production: SAVE_BY_BLOCK_POLICY,
    e2e: E2E_SAVE_BY_BLOCK_POLICY,
  },
  "save-by-credential": {
    production: SAVE_BY_CREDENTIAL_POLICY,
    e2e: SAVE_BY_CREDENTIAL_POLICY,
  },
  "share-write": {
    production: SHARE_WRITE_POLICY,
    e2e: E2E_SHARE_WRITE_POLICY,
  },
  "preset-creation": {
    production: PRESET_CREATION_POLICY,
    e2e: PRESET_CREATION_POLICY,
  },
  read: { production: READ_POLICY, e2e: READ_POLICY },
  "preset-read": { production: PRESET_READ_POLICY, e2e: PRESET_READ_POLICY },
  "staff-changed-count": {
    production: STAFF_CHANGED_COUNT_POLICY,
    e2e: STAFF_CHANGED_COUNT_POLICY,
  },
  "csp-report": { production: CSP_REPORT_POLICY, e2e: CSP_REPORT_POLICY },
  "contact-every-by-block": {
    production: CONTACT_EVERY_BY_BLOCK_POLICY,
    e2e: E2E_CONTACT_EVERY_BY_BLOCK_POLICY,
  },
  "contact-new-by-block-hour": {
    production: CONTACT_NEW_BY_BLOCK_HOUR_POLICY,
    e2e: E2E_CONTACT_NEW_BY_BLOCK_HOUR_POLICY,
  },
  "contact-new-by-block-day": {
    production: CONTACT_NEW_BY_BLOCK_DAY_POLICY,
    e2e: E2E_CONTACT_NEW_BY_BLOCK_DAY_POLICY,
  },
  "contact-new-by-visitor": {
    production: CONTACT_NEW_BY_VISITOR_POLICY,
    e2e: CONTACT_NEW_BY_VISITOR_POLICY,
  },
  "contact-new-by-address": {
    production: CONTACT_NEW_BY_ADDRESS_POLICY,
    e2e: CONTACT_NEW_BY_ADDRESS_POLICY,
  },
  "contact-tries-by-request": {
    production: CONTACT_TRIES_BY_REQUEST_POLICY,
    e2e: CONTACT_TRIES_BY_REQUEST_POLICY,
  },
  "account-register-by-block-hour": sameInProduction(
    ACCOUNT_REGISTER_BY_BLOCK_HOUR_POLICY,
  ),
  "account-register-by-block-day": sameInProduction(
    ACCOUNT_REGISTER_BY_BLOCK_DAY_POLICY,
  ),
  "account-login-by-block": sameInProduction(ACCOUNT_LOGIN_BY_BLOCK_POLICY),
  "account-login-by-address-quarter-hour": sameInProduction(
    ACCOUNT_LOGIN_BY_ADDRESS_QUARTER_HOUR_POLICY,
  ),
  "account-login-by-address-day": sameInProduction(
    ACCOUNT_LOGIN_BY_ADDRESS_DAY_POLICY,
  ),
  "account-reset-request-by-block": sameInProduction(
    ACCOUNT_RESET_REQUEST_BY_BLOCK_POLICY,
  ),
  "account-token-complete-by-block": sameInProduction(
    ACCOUNT_TOKEN_COMPLETE_BY_BLOCK_POLICY,
  ),
  "account-register-mail-by-address": sameInProduction(
    ACCOUNT_REGISTER_MAIL_BY_ADDRESS_POLICY,
  ),
  "account-reset-mail-by-address": sameInProduction(
    ACCOUNT_RESET_MAIL_BY_ADDRESS_POLICY,
  ),
  "account-login-resend-by-address": sameInProduction(
    ACCOUNT_LOGIN_RESEND_BY_ADDRESS_POLICY,
  ),
  "account-claim-by-account": sameInProduction(ACCOUNT_CLAIM_BY_ACCOUNT_POLICY),
  "save-by-account": sameInProduction(SAVE_BY_ACCOUNT_POLICY),
  "account-password-check-by-account-hour": sameInProduction(
    ACCOUNT_PASSWORD_CHECK_BY_ACCOUNT_HOUR_POLICY,
  ),
  "account-password-check-by-account-day": sameInProduction(
    ACCOUNT_PASSWORD_CHECK_BY_ACCOUNT_DAY_POLICY,
  ),
  "account-profile-by-account": sameInProduction(
    ACCOUNT_PROFILE_BY_ACCOUNT_POLICY,
  ),
  "account-email-change-mail-by-address": sameInProduction(
    ACCOUNT_EMAIL_CHANGE_MAIL_BY_ADDRESS_POLICY,
  ),
  "account-email-change-by-account": sameInProduction(
    ACCOUNT_EMAIL_CHANGE_BY_ACCOUNT_POLICY,
  ),
  "account-export-by-account": sameInProduction(
    ACCOUNT_EXPORT_BY_ACCOUNT_POLICY,
  ),
  "duplicate-by-account": sameInProduction(DESIGN_DUPLICATE_BY_ACCOUNT_POLICY),
  "payment-checkout-by-account": sameInProduction(
    PAYMENT_CHECKOUT_BY_ACCOUNT_POLICY,
  ),
  "staff-kitchens-list-by-account": sameInProduction(
    STAFF_KITCHENS_LIST_BY_ACCOUNT_POLICY,
  ),
  "staff-kitchen-open-by-account": sameInProduction(
    STAFF_KITCHEN_OPEN_BY_ACCOUNT_POLICY,
  ),
  "staff-audit-page-by-account": sameInProduction(
    STAFF_AUDIT_PAGE_BY_ACCOUNT_POLICY,
  ),
  "staff-price-usage-by-account": sameInProduction(
    STAFF_PRICE_USAGE_BY_ACCOUNT_POLICY,
  ),
  "staff-presets-list-by-account": sameInProduction(
    STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY,
  ),
  "staff-preset-image-by-account": sameInProduction(
    STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY,
  ),
  "staff-preset-visibility-by-account": sameInProduction(
    STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY,
  ),
  "staff-preset-move-by-account": sameInProduction(
    STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY,
  ),
  "staff-preset-update-by-account": sameInProduction(
    STAFF_PRESET_UPDATE_BY_ACCOUNT_POLICY,
  ),
  "staff-preset-working-copy-by-account": sameInProduction(
    STAFF_PRESET_WORKING_COPY_BY_ACCOUNT_POLICY,
  ),
  "staff-preset-delete-by-account": sameInProduction(
    STAFF_PRESET_DELETE_BY_ACCOUNT_POLICY,
  ),
  "staff-preset-delete-by-account-day": sameInProduction(
    STAFF_PRESET_DELETE_BY_ACCOUNT_DAY_POLICY,
  ),
  "staff-preset-from-kitchen-by-account": sameInProduction(
    STAFF_PRESET_FROM_KITCHEN_BY_ACCOUNT_POLICY,
  ),
  "staff-translations-read-by-account": sameInProduction(
    STAFF_TRANSLATIONS_READ_BY_ACCOUNT_POLICY,
  ),
  "staff-translation-draft-by-account": sameInProduction(
    STAFF_TRANSLATION_DRAFT_BY_ACCOUNT_POLICY,
  ),
  "staff-translation-publish-by-account": sameInProduction(
    STAFF_TRANSLATION_PUBLISH_BY_ACCOUNT_POLICY,
  ),
  "staff-translation-restore-by-account": sameInProduction(
    STAFF_TRANSLATION_RESTORE_BY_ACCOUNT_POLICY,
  ),
  "staff-translation-preview-by-account": sameInProduction(
    STAFF_TRANSLATION_PREVIEW_BY_ACCOUNT_POLICY,
  ),
};

/** The twins of a purpose that has no e2e figure of its own: the production policy answers in both. */
function sameInProduction(policy: LimitPolicy): Twins {
  return { production: policy, e2e: policy };
}

/** Every policy once, for a check that no two share a name. */
export const ALL_LIMIT_POLICIES: readonly LimitPolicy[] = Object.freeze([
  ...new Set(
    Object.values(TWINS_OF_PURPOSE).flatMap(({ production, e2e }) => [
      production,
      e2e,
    ]),
  ),
]);

const E2E_TWINS: ReadonlySet<LimitPolicy> = new Set(
  Object.values(TWINS_OF_PURPOSE)
    .filter(({ production, e2e }) => e2e !== production)
    .map(({ e2e }) => e2e),
);

/** The name a log line gives the policy a judgement was made under: its own, or `none` when no policy was chosen. */
export function policyNameOf(choice: PolicyChoice): string {
  return choice.status === "chosen" ? choice.policy.name : "none";
}

/** Whether `policy` is the e2e twin of a production policy, whose figure is not the production one. */
export function isE2eTwin(policy: LimitPolicy): boolean {
  return E2E_TWINS.has(policy);
}

/** Whether `candidate` is one of the closed set's own, by identity: an object with the same name and figure is not. */
export function isOwnPolicy(candidate: unknown): candidate is LimitPolicy {
  return ALL_LIMIT_POLICIES.some((policy) => policy === candidate);
}

/**
 * What an organization's override of a policy may say: a figure and nothing else. A policy's name carries its window,
 * so another window is another policy and not an override; this answers a number, and a number names no window.
 */
type FigureOverrideReader = (
  policy: LimitPolicy,
  organization: OrganizationId,
) => number | undefined;

/** M18 has no override: the table, its reader and its screen are P2/P3 (ADR 0197 decision 13), so every organization
 *  gets the default. The one line that changes when an override can exist. */
const readFigureOverride: FigureOverrideReader = () => undefined;

/**
 * The most hits one organization's bucket of `policy` may count in its window: the one place a judge reads a figure,
 * and the only file that reads `LimitPolicy.figure` (a census test holds it). The policy is already chosen, an e2e twin
 * included, so the override of an organization is asked about the policy the request is judged under. In M18 it answers
 * the policy's own figure for every organization.
 */
export function effectiveFigureOf(
  policy: LimitPolicy,
  organization: OrganizationId,
): number {
  return readFigureOverride(policy, organization) ?? policy.figure;
}

export const E2E_RATE_LIMIT_POLICY_FLAG = "LEMNARIA_E2E_RATE_LIMIT_POLICY";

/** Only this exact value opts in, so a stray `true` or `01` cannot read as enabled. */
export const E2E_RATE_LIMIT_POLICY_FLAG_ENABLED = "1";

export type PolicyChoice =
  | { readonly status: "chosen"; readonly policy: LimitPolicy }
  | {
      readonly status: "unavailable";
      /** The variable that made the choice impossible, or nothing when no variable did. */
      readonly variable: typeof E2E_RATE_LIMIT_POLICY_FLAG | undefined;
    };

/** No policy was chosen and no variable made that so: what a purpose outside the list, and a sequence of no step,
 *  are answered. Written here once. */
export const NO_POLICY: PolicyChoice = Object.freeze({
  status: "unavailable",
  variable: undefined,
});

/**
 * Pure: the environment is handed in, and no request can reach it. The production policy of the purpose is the
 * default. One flag, exactly `1`, chooses the e2e twin of every purpose that has one, and beside
 * `CLIENT_NETWORK_SOURCE` as an own member, whatever it holds, the flag is a misconfiguration and nothing is chosen.
 * A purpose that is not one of the list's own is a misconfiguration too, and is answered so and not by a throw.
 */
export function choosePolicy(
  environment: NetworkEnvironment,
  purpose: PolicyPurpose,
): PolicyChoice {
  if (!Object.hasOwn(TWINS_OF_PURPOSE, purpose)) return NO_POLICY;
  const { production, e2e } = TWINS_OF_PURPOSE[purpose];
  const rule = e2eRuleOf(environment);
  if (rule === "misconfigured") return flagMisplacedChoice();
  return { status: "chosen", policy: rule === "e2e" ? e2e : production };
}

/** Which of the two twins an environment asks for: the production one unless exactly the flag `1` is set, and a flag
 *  beside `CLIENT_NETWORK_SOURCE` as an own member, whatever that holds, is a misconfiguration. One rule, read by the
 *  choice of a policy and the choice of a platform ceiling alike. */
type E2eRule = "production" | "e2e" | "misconfigured";

function e2eRuleOf(environment: NetworkEnvironment): E2eRule {
  if (!isFlagSet(environment)) return "production";
  return Object.hasOwn(environment, CLIENT_NETWORK_SOURCE_VARIABLE)
    ? "misconfigured"
    : "e2e";
}

function flagMisplacedChoice(): {
  readonly status: "unavailable";
  readonly variable: typeof E2E_RATE_LIMIT_POLICY_FLAG;
} {
  return { status: "unavailable", variable: E2E_RATE_LIMIT_POLICY_FLAG };
}

function isFlagSet(environment: NetworkEnvironment): boolean {
  return (
    Object.hasOwn(environment, E2E_RATE_LIMIT_POLICY_FLAG) &&
    environment[E2E_RATE_LIMIT_POLICY_FLAG] ===
      E2E_RATE_LIMIT_POLICY_FLAG_ENABLED
  );
}

/**
 * What a platform ceiling counts, apart from any organization: a network block, an e-mail address in its counted form,
 * or the whole platform in one bucket. A ceiling accepts a subject of its own kind alone.
 */
export type CeilingSubject = "network-block" | "address" | "whole-platform";

/**
 * A limit on a resource every organization shares (one mail sender, one sign-up form), counted once for the whole
 * platform and beside each organization's own limits, never instead of them (ADR 0197 decision 13). It is not a
 * `LimitPolicy`: it has no organization, no override applies to its figure, and `scope` keeps the two apart by type as
 * `isOwnCeiling` and `isOwnPolicy` keep them apart at run time.
 */
export interface PlatformCeiling {
  readonly scope: "platform";
  readonly name: string;
  /** The most hits the platform's one bucket per subject may count in its window; read by `platformCeilingFigureOf`. */
  readonly figure: number;
  readonly window: WindowRule;
  readonly countedPer: CeilingSubject;
}

function ceilingOf(
  stem: string,
  {
    figure,
    window,
    countedPer,
  }: Pick<PlatformCeiling, "figure" | "window" | "countedPer">,
): PlatformCeiling {
  return Object.freeze({
    scope: "platform",
    name: `${stem}-per-${labelOf(window)}`,
    figure,
    window,
    countedPer,
  });
}

const PLATFORM_HOUR_MINUTES = 60;
const PLATFORM_DAY_MINUTES = 1440;

/**
 * PROVISIONAL, and the owner has not ruled: Q7 recommends 5 sign-up submissions a Chișinău day for each network
 * block and 3 for each address, and 60 availability checks an hour for each network block. Q7 gives no figure for the
 * verify, page and directory-miss ceilings: 20, 300 and 60 an hour for each network block are the engineer's proposal.
 * The owner's answer changes these constants and no code.
 */
const PLATFORM_SIGNUP_SUBMIT_PER_BLOCK_DAY_FIGURE = 5;
const PLATFORM_SIGNUP_SUBMIT_PER_ADDRESS_DAY_FIGURE = 3;
/**
 * The owner's figure (2026-12-25, `M23-blocked-and-owner-questions.md`, Q-S4a-1): the sign-ups the whole platform may
 * send a verification mail for in a UTC day. The mail budget (`PLATFORM_MAIL_PER_DAY_FIGURE`) is
 * shared by every organization, and plus-tagged addresses from many network blocks could spend it all on sign-ups, so
 * sign-up has a share of its own, a quarter of it. Counted only for a request that would send a mail.
 */
const PLATFORM_SIGNUP_SUBMIT_PER_PLATFORM_DAY_FIGURE = 100;
const PLATFORM_SIGNUP_AVAILABILITY_PER_BLOCK_HOUR_FIGURE = 60;
const PLATFORM_SIGNUP_VERIFY_PER_BLOCK_HOUR_FIGURE = 20;
const PLATFORM_SIGNUP_PAGE_PER_BLOCK_HOUR_FIGURE = 300;
const PLATFORM_DIRECTORY_MISS_PER_BLOCK_HOUR_FIGURE = 60;

/**
 * PROVISIONAL, and the owner has not ruled: the mail the whole platform may send in a UTC day through its one sender.
 * 400 is the engineer's proposal, below the sender's own limit of about 500 recipients a day (ADR 0164 decision 8,
 * itself an inference); Q7's "ten times the per-organization figure" has no figure to multiply. The e2e twin is bounded
 * but stands above the sender's own daily limit, so the flag misplaced in production would in effect lift this ceiling;
 * how many mails one e2e run sends is still to be measured. The owner's answer changes these constants and no code.
 */
export const PLATFORM_MAIL_PER_DAY_FIGURE = 400;
export const E2E_PLATFORM_MAIL_PER_DAY_FIGURE = 10_000;

export const SIGNUP_SUBMIT_BY_BLOCK_CEILING = ceilingOf(
  "platform-signup-submit-by-block",
  {
    figure: PLATFORM_SIGNUP_SUBMIT_PER_BLOCK_DAY_FIGURE,
    window: CHISINAU_DAY,
    countedPer: "network-block",
  },
);

export const SIGNUP_SUBMIT_BY_ADDRESS_CEILING = ceilingOf(
  "platform-signup-submit-by-address",
  {
    figure: PLATFORM_SIGNUP_SUBMIT_PER_ADDRESS_DAY_FIGURE,
    window: CHISINAU_DAY,
    countedPer: "address",
  },
);

export const SIGNUP_SUBMIT_BY_PLATFORM_CEILING = ceilingOf(
  "platform-signup-submit-by-platform",
  {
    figure: PLATFORM_SIGNUP_SUBMIT_PER_PLATFORM_DAY_FIGURE,
    window: utcMinutes(PLATFORM_DAY_MINUTES),
    countedPer: "whole-platform",
  },
);

export const SIGNUP_AVAILABILITY_BY_BLOCK_CEILING = ceilingOf(
  "platform-signup-availability-by-block",
  {
    figure: PLATFORM_SIGNUP_AVAILABILITY_PER_BLOCK_HOUR_FIGURE,
    window: utcMinutes(PLATFORM_HOUR_MINUTES),
    countedPer: "network-block",
  },
);

export const SIGNUP_VERIFY_BY_BLOCK_CEILING = ceilingOf(
  "platform-signup-verify-by-block",
  {
    figure: PLATFORM_SIGNUP_VERIFY_PER_BLOCK_HOUR_FIGURE,
    window: utcMinutes(PLATFORM_HOUR_MINUTES),
    countedPer: "network-block",
  },
);

export const SIGNUP_PAGE_BY_BLOCK_CEILING = ceilingOf(
  "platform-signup-page-by-block",
  {
    figure: PLATFORM_SIGNUP_PAGE_PER_BLOCK_HOUR_FIGURE,
    window: utcMinutes(PLATFORM_HOUR_MINUTES),
    countedPer: "network-block",
  },
);

export const DIRECTORY_MISS_BY_BLOCK_CEILING = ceilingOf(
  "platform-directory-miss-by-block",
  {
    figure: PLATFORM_DIRECTORY_MISS_PER_BLOCK_HOUR_FIGURE,
    window: utcMinutes(PLATFORM_HOUR_MINUTES),
    countedPer: "network-block",
  },
);

export const MAIL_SENT_CEILING = ceilingOf("platform-mail-sent", {
  figure: PLATFORM_MAIL_PER_DAY_FIGURE,
  window: utcMinutes(PLATFORM_DAY_MINUTES),
  countedPer: "whole-platform",
});

export const E2E_MAIL_SENT_CEILING = ceilingOf("platform-mail-sent-e2e", {
  figure: E2E_PLATFORM_MAIL_PER_DAY_FIGURE,
  window: utcMinutes(PLATFORM_DAY_MINUTES),
  countedPer: "whole-platform",
});

/** What a platform ceiling is asked for: only these eight, and a name outside them is no ceiling. */
export type PlatformCeilingPurpose =
  | "signup-submit-by-block"
  | "signup-submit-by-address"
  | "signup-submit-by-platform"
  | "signup-availability-by-block"
  | "signup-verify-by-block"
  | "signup-page-by-block"
  | "directory-miss-by-block"
  | "mail-sent";

interface CeilingTwins {
  readonly production: PlatformCeiling;
  readonly e2e: PlatformCeiling;
}

function sameCeilingInProduction(ceiling: PlatformCeiling): CeilingTwins {
  return { production: ceiling, e2e: ceiling };
}

const CEILING_TWINS_OF_PURPOSE: Readonly<
  Record<PlatformCeilingPurpose, CeilingTwins>
> = {
  "signup-submit-by-block": sameCeilingInProduction(
    SIGNUP_SUBMIT_BY_BLOCK_CEILING,
  ),
  "signup-submit-by-address": sameCeilingInProduction(
    SIGNUP_SUBMIT_BY_ADDRESS_CEILING,
  ),
  "signup-submit-by-platform": sameCeilingInProduction(
    SIGNUP_SUBMIT_BY_PLATFORM_CEILING,
  ),
  "signup-availability-by-block": sameCeilingInProduction(
    SIGNUP_AVAILABILITY_BY_BLOCK_CEILING,
  ),
  "signup-verify-by-block": sameCeilingInProduction(
    SIGNUP_VERIFY_BY_BLOCK_CEILING,
  ),
  "signup-page-by-block": sameCeilingInProduction(SIGNUP_PAGE_BY_BLOCK_CEILING),
  "directory-miss-by-block": sameCeilingInProduction(
    DIRECTORY_MISS_BY_BLOCK_CEILING,
  ),
  "mail-sent": { production: MAIL_SENT_CEILING, e2e: E2E_MAIL_SENT_CEILING },
};

/** Every platform ceiling once: a set of its own, apart from `ALL_LIMIT_POLICIES`, so the figure census stays whole. */
export const PLATFORM_CEILINGS: readonly PlatformCeiling[] = Object.freeze([
  ...new Set(
    Object.values(CEILING_TWINS_OF_PURPOSE).flatMap(({ production, e2e }) => [
      production,
      e2e,
    ]),
  ),
]);

/** Whether `candidate` is one of the platform ceilings, by identity: an object with the same name and figure is not,
 *  and neither is a `LimitPolicy`. */
export function isOwnCeiling(candidate: unknown): candidate is PlatformCeiling {
  return PLATFORM_CEILINGS.some((ceiling) => ceiling === candidate);
}

/** The most hits one subject's bucket of `ceiling` may count in its window. No organization's override applies: the
 *  ceiling is what every organization shares. The one place a judge reads a ceiling's figure. */
export function platformCeilingFigureOf(ceiling: PlatformCeiling): number {
  return ceiling.figure;
}

export type PlatformCeilingChoice =
  | { readonly status: "chosen"; readonly ceiling: PlatformCeiling }
  | {
      readonly status: "unavailable";
      /** The variable that made the choice impossible, or nothing when no variable did. */
      readonly variable: typeof E2E_RATE_LIMIT_POLICY_FLAG | undefined;
    };

/**
 * Pure, and `choosePolicy`'s rule for the ceilings: the production ceiling of the purpose is the default, exactly the
 * flag `1` chooses the e2e twin of a purpose that has one, and the flag beside `CLIENT_NETWORK_SOURCE` is a
 * misconfiguration, so nothing is chosen. A purpose outside the list is answered so and not by a throw.
 */
export function choosePlatformCeiling(
  environment: NetworkEnvironment,
  purpose: PlatformCeilingPurpose,
): PlatformCeilingChoice {
  if (!Object.hasOwn(CEILING_TWINS_OF_PURPOSE, purpose)) {
    return { status: "unavailable", variable: undefined };
  }
  const { production, e2e } = CEILING_TWINS_OF_PURPOSE[purpose];
  const rule = e2eRuleOf(environment);
  if (rule === "misconfigured") return flagMisplacedChoice();
  return { status: "chosen", ceiling: rule === "e2e" ? e2e : production };
}
