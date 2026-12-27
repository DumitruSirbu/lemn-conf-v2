import {
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
  SUBDOMAIN_MAX_LENGTH,
  SUBDOMAIN_MIN_LENGTH,
} from "@lemnaria/configurator-domain";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { resolveAccountKitCopy, resolveSignUpCopy } from "@/i18n/content";
import {
  FIELD_ORDER,
  refusalOfIssue,
  refusalOfWire,
  textOfRefusal,
  type Refusal,
} from "@/signup/signup-refusals";

import roMessages from "../../src/messages/ro.json";

// Where a refusal comes from and the sentence it is told in.

const translate = createTranslator({ locale: "ro", messages: roMessages });
const copy = resolveSignUpCopy(translate);
const kit = resolveAccountKitCopy(translate);

describe("refusalOfWire", () => {
  it.each([
    [{ field: "companyName", code: "TOO_LONG" }],
    [{ field: "subdomain", code: "RESERVED" }],
    [{ field: "languages", code: "NOT_SERVED" }],
    [{ field: "defaultLanguage", code: "NOT_AMONG_LANGUAGES" }],
  ])("places %j beside its field", (raw) => {
    expect(refusalOfWire(raw)).toEqual({
      field: raw.field,
      reason: raw.code,
    });
  });

  it("places an e-mail issue under the account codes", () => {
    expect(refusalOfWire({ field: "email", code: "MALFORMED" })).toEqual({
      field: "email",
      issue: { field: "email", code: "MALFORMED" },
    });
  });

  it.each([
    "REQUIRED",
    "MALFORMED",
    "TOO_LONG",
    "FORBIDDEN_CHARACTER",
    "NOT_TEXT",
  ])("places the e-mail code %s beside the e-mail", (code) => {
    expect(refusalOfWire({ field: "email", code })).toEqual({
      field: "email",
      issue: { field: "email", code },
    });
  });

  it.each([
    ["an unknown e-mail code", { field: "email", code: "SOMETHING_NEW" }],
    [
      "a prototype name as the e-mail code",
      { field: "email", code: "toString" },
    ],
    ["an unknown field", { field: "password", code: "REQUIRED" }],
    ["an unknown code", { field: "subdomain", code: "TAKEN" }],
    ["a code of another field", { field: "companyName", code: "INVALID" }],
    ["a prototype name as the field", { field: "toString", code: "X" }],
    ["a non-string code", { field: "subdomain", code: 1 }],
    ["not an object", "subdomain"],
  ])("places nothing for %s", (_name, raw) => {
    expect(refusalOfWire(raw)).toBeUndefined();
  });
});

describe("refusalOfIssue", () => {
  it("keeps the form's own reasons and wraps the account's by the e-mail field", () => {
    expect(
      refusalOfIssue({
        kind: "own",
        field: "subdomain",
        reason: "INVALID",
      } as never),
    ).toEqual({ field: "subdomain", reason: "INVALID" });
    expect(
      refusalOfIssue({
        kind: "account",
        issue: { field: "email", code: "REQUIRED" },
      } as never),
    ).toEqual({
      field: "email",
      issue: { field: "email", code: "REQUIRED" },
    });
  });
});

describe("textOfRefusal", () => {
  const refusals: readonly Refusal[] = [
    { field: "companyName", reason: "REQUIRED" },
    { field: "companyName", reason: "NOT_USABLE" },
    { field: "companyName", reason: "TOO_LONG" },
    { field: "subdomain", reason: "REQUIRED" },
    { field: "subdomain", reason: "RESERVED" },
    { field: "subdomain", reason: "INVALID" },
    { field: "subdomain", reason: "TAKEN" },
    { field: "languages", reason: "NONE_CHOSEN" },
    { field: "languages", reason: "NOT_SERVED" },
    { field: "defaultLanguage", reason: "NOT_AMONG_LANGUAGES" },
    { field: "email", issue: { field: "email", code: "MALFORMED" } },
  ];

  it("has its own non-empty sentence for every refusal", () => {
    const sentences = refusals.map((refusal) =>
      textOfRefusal(copy, kit, refusal),
    );

    expect(sentences.every((text) => text.length > 0)).toBe(true);
    expect(new Set(sentences).size).toBe(refusals.length);
  });

  it("tells a taken name in the availability line's words", () => {
    expect(
      textOfRefusal(copy, kit, { field: "subdomain", reason: "TAKEN" }),
    ).toBe(copy.availability.taken);
  });

  it("puts the rule's own limits in the sentences that name them", () => {
    expect(
      textOfRefusal(copy, kit, { field: "companyName", reason: "TOO_LONG" }),
    ).toContain(String(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH));
    expect(
      textOfRefusal(copy, kit, { field: "subdomain", reason: "INVALID" }),
    ).toContain(String(SUBDOMAIN_MAX_LENGTH));
    expect(SUBDOMAIN_MIN_LENGTH).toBeGreaterThan(0);
  });
});

describe("FIELD_ORDER", () => {
  it("is the order the form draws its fields in", () => {
    expect(FIELD_ORDER).toEqual([
      "companyName",
      "subdomain",
      "email",
      "languages",
      "defaultLanguage",
    ]);
  });
});
