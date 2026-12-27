import { createTranslator } from "next-intl";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { resolveContent, resolveSignUpCopy } from "../../src/i18n/content";
import {
  CATALOGUES,
  leafAt,
  requireLeafAt,
  shopCatalogueOf,
  SIGN_UP_NAMESPACE_NAME,
  type Catalogue,
  type CatalogueLocale,
} from "../support/catalogues";

// M23 W5-S4a: the sign-up words are read through `content.ts` by one resolver that is asked of the full catalogue, the one
// the sign-up host serves. Plain leaves are asserted against the catalogue by key, the ones that take values by what they
// substitute, and the reused rows by the account key they reference.

function copyOf(locale: CatalogueLocale, messages: Catalogue) {
  const failures: unknown[] = [];
  const translate = createTranslator({
    locale,
    messages,
    onError: (failure) => failures.push(failure),
  });
  return { copy: resolveSignUpCopy(translate), failures };
}

function joined(sentence: ReactNode): string {
  return typeof sentence === "string"
    ? sentence
    : (sentence as readonly string[]).join("");
}

describe.each(CATALOGUES)("the sign-up copy in %s", (locale, messages) => {
  it("is made from the full catalogue without one missing message or formatting error", () => {
    const { copy, failures } = copyOf(locale, messages);

    expect(failures).toEqual([]);
    expect(copy.title).toBe(requireLeafAt(messages, "signUp.title"));
  });

  it("says each plain sentence its key holds, and references the account sentences it reuses", () => {
    const { copy } = copyOf(locale, messages);
    const keyed: readonly (readonly [string, string])[] = [
      [copy.companyName.label, "signUp.companyName.label"],
      [copy.emailLabel, "signUp.email.label"],
      [copy.submit, "signUp.submit"],
      [copy.startAgain, "signUp.startAgain"],
      [copy.availability.taken, "signUp.availability.taken"],
      [copy.confirmation.lead, "signUp.confirmation.lead"],
      [copy.confirmation.unsettledBody, "signUp.confirmation.unsettledBody"],
      [copy.confirmation.takenTitle, "signUp.confirmation.takenTitle"],
      [copy.notFound.body, "signUp.notFound.body"],
      [copy.inbox.title, "accountCheckInbox.title"],
      [copy.inbox.validity, "accountCheckInbox.validity"],
      [copy.inbox.helpTitle, "accountForm.checkInboxHelpTitle"],
      [copy.inbox.spam, "accountForm.checkInboxSpam"],
      [copy.confirmation.expiredTitle, "accountReset.linkInvalidTitle"],
      [copy.notFound.title, "accountNotFound.title"],
    ];

    for (const [sentence, key] of keyed) {
      expect(sentence, key).toBe(requireLeafAt(messages, key));
    }
  });

  it("holds no reused sentence of its own: the namespace has no key for the four rows the plan says reuse", () => {
    for (const reused of [
      "signUp.inbox.title",
      "signUp.inbox.validity",
      "signUp.confirmation.expiredTitle",
      "signUp.notFound.title",
    ]) {
      expect(leafAt(messages, reused), reused).toBeUndefined();
    }
  });

  it("puts the numbers it is given into the length and the minimum", () => {
    const { copy } = copyOf(locale, messages);

    for (const sentence of [
      copy.subdomain.hint(3, 63),
      copy.errors.subdomainInvalid(3, 63),
      copy.availability.invalid(3, 63),
    ]) {
      expect(sentence).toContain("3");
      expect(sentence).toContain("63");
      expect(sentence).not.toMatch(/[{}]/);
    }
    expect(copy.errors.companyNameTooLong(80)).toContain("80");
    expect(copy.confirmation.passwordHint(12)).toContain("12");
  });

  it("puts the address in the inbox sentence, in the tag the caller draws", () => {
    const { copy } = copyOf(locale, messages);
    const address = "owner@acme.example.test";
    const chunks: string[] = [];

    const sentence = joined(
      copy.inbox.body(address, (inner) => {
        chunks.push(joined(inner));
        return `<${joined(inner)}>`;
      }),
    );

    expect(chunks).toEqual([address]);
    expect(sentence).toContain(`<${address}>`);
  });
});

describe("the shop's resolver", () => {
  it("does not carry the sign-up copy, and is made without it from the catalogue a shop's request holds", () => {
    const [locale, messages] = CATALOGUES[0];
    const translate = createTranslator({
      locale,
      messages: shopCatalogueOf(messages),
    });

    expect(SIGN_UP_NAMESPACE_NAME in resolveContent(translate)).toBe(false);
  });
});
