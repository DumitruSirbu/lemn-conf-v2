import { describe, expect, it } from "vitest";

import { PLATFORM_NAME } from "@/signup/platform-name";

import {
  CATALOGUES,
  catalogueLeaves,
  SIGN_UP_NAMESPACE_NAME,
  type Catalogue,
} from "../support/catalogues";

/**
 * M23 W5-S4a, plan section 10, *The name*: the platform speaks as `Furniture Builder` wherever it speaks for itself, and
 * the deployed shop's name is nowhere in what a new manufacturer reads. The mail and its sender are held to that in the
 * mail's own tests and in the submit route's; this holds every word of the sign-up pages to it.
 */

/** The sentences of other namespaces that the sign-up pages reuse, by key (plan section 10, the "reused" rows). */
const REUSED_KEY_PREFIXES = [
  "accountCheckInbox.title",
  "accountCheckInbox.validity",
  "accountForm.checkInboxHelpTitle",
  "accountForm.checkInboxSpam",
  "accountForm.rateLimited",
  "accountForm.offline",
  "accountForm.requestFailed",
  "accountForm.retry",
  "accountForm.unavailable",
  "accountForm.challenge",
  "accountFieldErrors.password",
  "accountFieldErrors.email",
  "accountReset.linkInvalidTitle",
  "accountNotFound.title",
] as const;

const SHOP_NAME_IN_ANY_CASE = /lemnaria/i;

function leavesOfSignUp(messages: Catalogue) {
  const namespace = (messages as Readonly<Record<string, unknown>>)[
    SIGN_UP_NAMESPACE_NAME
  ] as Record<string, unknown>;
  return catalogueLeaves(namespace, SIGN_UP_NAMESPACE_NAME);
}

function reusedLeaves(messages: Catalogue) {
  return catalogueLeaves(messages).filter(([key]) =>
    REUSED_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)),
  );
}

describe("the platform's name", () => {
  it("is Furniture Builder, one constant, and `brand` in the message files is the shop's and stays so", () => {
    expect(PLATFORM_NAME).toBe("Furniture Builder");
    for (const [, messages] of CATALOGUES) {
      expect(messages.brand).toBe("Lemnaria");
    }
  });
});

describe.each(CATALOGUES)("the sign-up words in %s", (_locale, messages) => {
  it("are many, so that a sweep over them is not empty", () => {
    expect(leavesOfSignUp(messages).length).toBeGreaterThan(40);
    expect(reusedLeaves(messages).length).toBeGreaterThan(20);
  });

  it("never say the shop's name, in any leaf of the namespace or in any sentence they reuse", () => {
    const sayingIt = [...leavesOfSignUp(messages), ...reusedLeaves(messages)]
      .filter(([, text]) => SHOP_NAME_IN_ANY_CASE.test(text))
      .map(([key]) => key);

    expect(sayingIt).toEqual([]);
  });

  it("take no `{brand}` on a page: the only sign-up sentences that print a name are the mail's subject and first sentence (and the account footer it reuses), which the builder gives the platform's", () => {
    const takingABrand = [
      ...leavesOfSignUp(messages),
      ...reusedLeaves(messages),
    ]
      .filter(([, text]) => text.includes("{brand}"))
      .map(([key]) => key);

    expect(takingABrand).toEqual(["signUp.mail.subject", "signUp.mail.intro"]);
  });
});
