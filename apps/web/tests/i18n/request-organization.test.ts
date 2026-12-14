import { beforeEach, describe, expect, it, vi } from "vitest";

import { createI18nRequestConfig } from "../../src/i18n/request";
import roMessages from "../../src/messages/ro.json";
import {
  ACME,
  ACME_HOST,
} from "../lib/server/organization/directory-for-tests";
import { serveRequestsFrom } from "../support/request-world";

// M18 W6b S7 (D4): the request config reads the overlay of the organization the request's host names, once, and hands it
// to the loader with the locale.

const loaderAsked = vi.hoisted(
  () => [] as { organization: unknown; locale: string }[],
);

vi.mock("next/root-params", () => ({ locale: vi.fn() }));
vi.mock("@/lib/server/translations/effective-messages", () => ({
  loadEffectiveMessagesForRequest: (organization: unknown, locale: string) => {
    loaderAsked.push({ organization, locale });
    return Promise.resolve(roMessages);
  },
}));

beforeEach(() => {
  loaderAsked.length = 0;
});

describe("the request config's overlay", () => {
  it("is the one of the organization the request's host names, for the locale asked", async () => {
    serveRequestsFrom(ACME_HOST);

    await createI18nRequestConfig("ru");

    expect(loaderAsked).toEqual([{ organization: ACME.id, locale: "ru" }]);
  });
});
