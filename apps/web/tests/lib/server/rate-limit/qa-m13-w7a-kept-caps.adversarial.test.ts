import { describe, expect, it } from "vitest";

import * as policy from "@/lib/server/rate-limit/limit-policy";

/**
 * M13 W7a, A7-6: the caps that stay for everyone are not moved by the exemption's wave (ADR 0187 *Context*: T-1, O-7,
 * O-8). Their figures are written out here, so a change to one is a decision made in this file and not a side effect.
 */
const KEPT_FIGURES: readonly (readonly [string, number])[] = [
  ["PRESET_CREATIONS_PER_DAY_FIGURE", 100],
  ["STAFF_AUDIT_PAGE_PER_ACCOUNT_HOUR_FIGURE", 300],
  ["STAFF_PRICE_USAGE_PER_ACCOUNT_HOUR_FIGURE", 120],
  ["CONTACT_NEW_PER_BLOCK_HOUR_FIGURE", 3],
  ["CONTACT_NEW_PER_BLOCK_DAY_FIGURE", 10],
  ["CONTACT_NEW_PER_VISITOR_HOUR_FIGURE", 2],
  ["CONTACT_NEW_PER_ADDRESS_DAY_FIGURE", 3],
  ["CONTACT_EVERY_PER_BLOCK_HOUR_FIGURE", 30],
  ["CONTACT_TRIES_PER_REQUEST_HOUR_FIGURE", 10],
  ["STAFF_KITCHENS_LIST_PER_ACCOUNT_HOUR_FIGURE", 300],
  ["STAFF_KITCHEN_OPEN_PER_ACCOUNT_HOUR_FIGURE", 600],
  ["ACCOUNT_REGISTER_PER_BLOCK_HOUR_FIGURE", 5],
  ["ACCOUNT_REGISTER_PER_BLOCK_DAY_FIGURE", 20],
  ["ACCOUNT_LOGIN_PER_BLOCK_HOUR_FIGURE", 30],
  ["ACCOUNT_LOGIN_PER_ADDRESS_QUARTER_HOUR_FIGURE", 10],
  ["ACCOUNT_LOGIN_PER_ADDRESS_DAY_FIGURE", 100],
  ["ACCOUNT_RESET_REQUEST_PER_BLOCK_HOUR_FIGURE", 10],
  ["ACCOUNT_TOKEN_COMPLETE_PER_BLOCK_HOUR_FIGURE", 20],
  ["ACCOUNT_REGISTER_MAIL_PER_ADDRESS_DAY_FIGURE", 5],
  ["ACCOUNT_RESET_MAIL_PER_ADDRESS_DAY_FIGURE", 5],
  ["ACCOUNT_LOGIN_RESEND_PER_ADDRESS_DAY_FIGURE", 5],
  ["ACCOUNT_PASSWORD_CHECK_PER_ACCOUNT_HOUR_FIGURE", 10],
  ["ACCOUNT_PASSWORD_CHECK_PER_ACCOUNT_DAY_FIGURE", 30],
  ["ACCOUNT_EMAIL_CHANGE_MAIL_PER_ADDRESS_DAY_FIGURE", 5],
  ["ACCOUNT_EMAIL_CHANGE_PER_ACCOUNT_DAY_FIGURE", 5],
];

describe("the caps that stay for everyone keep their figures (A7-6)", () => {
  it.each(KEPT_FIGURES)("%s is %i", (name, figure) => {
    expect((policy as Record<string, unknown>)[name]).toBe(figure);
  });
});
