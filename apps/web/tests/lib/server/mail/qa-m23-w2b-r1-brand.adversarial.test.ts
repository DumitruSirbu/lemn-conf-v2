import { describe, expect, it } from "vitest";

import {
  isUsableMailDisplayName,
  type UsableMailDisplayName,
} from "@/lib/server/mail/mail-identity";
import {
  loadJobMailMessages,
  loadMailMessages,
} from "@/lib/server/translations/effective-messages";
import type { OrganizationId } from "@lemnaria/persistence";
import type { ResolvedMailIdentity } from "@/lib/server/organization/organization-mail-identity";

import {
  readTestSource,
  readSource,
  sourceFilesMatching,
  testFilesMatching,
} from "../server-source-support";

/**
 * M23 W2b mini-review, re-check. The only way to a `UsableMailDisplayName` is the guard `isUsableMailDisplayName`. Held in
 * three ways: the compiler (`@ts-expect-error` lines, which `tsc` turns into errors if the brand ever lets a plain string
 * through), a scan of the production source for a cast to it or from a loose object, and a scan of the tests for the one
 * file that is allowed to cast.
 */
describe("the type refuses what the guard did not judge (checked by the compiler)", () => {
  it("is not a plain string, a literal, a template, the result of a trim, or an unrelated brand", () => {
    // @ts-expect-error a string literal was not judged
    const fromLiteral: UsableMailDisplayName = "Acme";
    // @ts-expect-error a string typed value was not judged
    const fromString: UsableMailDisplayName = ["Acme"].join("");
    const judged: unknown = "Acme";
    // @ts-expect-error `unknown` is not a judged name
    const fromUnknown: UsableMailDisplayName = judged;
    // @ts-expect-error an object with the brand's key cannot be written without the symbol
    const fromObject: UsableMailDisplayName = Object.assign("Acme", {
      x: true,
    });

    expect([fromLiteral, fromString, fromUnknown, fromObject]).toHaveLength(4);
  });

  it("is what the guard gives, and only after it said yes; and a branded name is still a string", () => {
    const text = "Acme";

    if (!isUsableMailDisplayName(text)) throw new Error("refused");
    const name: UsableMailDisplayName = text;
    const asString: string = name;

    expect(asString).toBe("Acme");
  });

  it("is what both loaders and the resolved identity ask for, and none of them takes a string", () => {
    // @ts-expect-error a plain string is not a judged name
    const mailLoader = () => loadMailMessages(2 as never, "ro", "Acme");
    const jobLoader = () =>
      loadJobMailMessages({
        overlayOrganization: 2 as OrganizationId,
        locale: "ro",
        // @ts-expect-error a plain string is not a judged name
        displayName: "Acme",
        executor: {} as never,
      });
    const identity = (): Pick<ResolvedMailIdentity, "displayName"> => ({
      // @ts-expect-error a plain string is not a judged name
      displayName: "Acme",
    });

    expect([mailLoader, jobLoader, identity].every(Boolean)).toBe(true);
  });
});

describe("the production source never makes one by a cast", () => {
  it("has no cast to the brand, no angle-bracket cast, and no double cast that ends at it", () => {
    const castsAtIt = sourceFilesMatching(
      /\bas\s+(?:unknown\s+as\s+)?UsableMailDisplayName\b|<UsableMailDisplayName>\s*[\w(["'`]/,
    );

    expect(castsAtIt).toEqual([]);
  });

  it("names the type in the guard's signature and in the places that ask for it (account mail, the contact's two ports modules, the organization's identity and the e-mail preview, S8), and in no other module", () => {
    expect(sourceFilesMatching(/\bUsableMailDisplayName\b/).sort()).toEqual([
      "lib/server/account/queue-account-mail.ts",
      "lib/server/contact/contact-mail-ports.ts",
      "lib/server/contact/contact-production-ports.ts",
      "lib/server/mail/mail-identity.ts",
      "lib/server/organization/organization-mail-identity.ts",
      "lib/server/translations/effective-messages.ts",
      "lib/server/translations/translation-mail-preview.ts",
    ]);
  });

  it("keeps the brand's symbol private to its module: declared there, never exported, never named elsewhere", () => {
    const source = readSource("lib/server/mail/mail-identity.ts");

    expect(source).toMatch(
      /declare const usableMailDisplayNameBrand: unique symbol;/,
    );
    expect(source).not.toMatch(
      /export\s+(?:declare\s+)?const\s+usableMailDisplayNameBrand/,
    );
    expect(sourceFilesMatching(/usableMailDisplayNameBrand/)).toEqual([
      "lib/server/mail/mail-identity.ts",
    ]);
  });

  it("gives the mint only to the guard: the one place `isUsableMailDisplayName` is the type predicate", () => {
    expect(
      sourceFilesMatching(
        /\bname is UsableMailDisplayName\b|\bis UsableMailDisplayName\b/,
      ),
    ).toEqual(["lib/server/mail/mail-identity.ts"]);
  });
});

describe("the tests mint one by a cast in exactly one place", () => {
  it("is the support file, whose name says that it judges nothing", () => {
    const files = testFilesMatching(
      /\bas\s+(?:unknown\s+as\s+)?UsableMailDisplayName\b/,
    );

    expect(files).toEqual(["support/mail-display-name.ts"]);
    expect(readTestSource("support/mail-display-name.ts")).toMatch(
      /unjudgedNameForTest/,
    );
  });
});
