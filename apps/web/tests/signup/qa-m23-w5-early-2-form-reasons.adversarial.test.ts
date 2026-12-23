import {
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
  ORGANIZATION_DISPLAY_NAME_MIN_LENGTH,
  isStorableOrganizationName,
} from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { judgeSignUp } from "@/signup/signup-form-model";
import type { SignUpFields, SignUpIssue } from "@/signup/signup-form-model";

/**
 * M23 W5 early, second pass, adversarial: the form model's reasons after the name rule moved out of `lib/server` and the
 * form stopped reading the domain's minimum name length. Every reason is still told, each field once and in the form's
 * order, and the form accepts no name that the domain refuses to store. (The reasons and their order were also compared,
 * on generated input, with the committed version of the module; that comparison needs the old file, so it is a one-off
 * and is not kept.)
 */
const VALID: SignUpFields = {
  companyName: "Acme Kitchens",
  subdomain: "acme",
  email: "owner@acme.example.test",
  password: "a long enough password",
  languages: ["ro", "ru"],
  defaultLanguage: "ro",
  hasConsented: true,
};

const FORM_ORDER = [
  "companyName",
  "subdomain",
  "email",
  "password",
  "languages",
  "defaultLanguage",
  "consent",
] as const;

function fieldOf(issue: SignUpIssue): string {
  return issue.kind === "own" ? issue.field : issue.issue.field;
}

function briefOf(issue: SignUpIssue): string {
  return issue.kind === "own"
    ? `${issue.field}:${issue.reason}`
    : `${issue.issue.field}:${issue.issue.code}`;
}

function issuesOf(fields: unknown): readonly string[] {
  const judgement = judgeSignUp(fields as SignUpFields);
  return judgement.kind === "refused" ? judgement.issues.map(briefOf) : [];
}

const EVERY_REASON: readonly (readonly [string, Partial<SignUpFields>])[] = [
  ["companyName:REQUIRED", { companyName: "" }],
  ["companyName:REQUIRED", { companyName: undefined as unknown as string }],
  ["companyName:NOT_USABLE", { companyName: "   " }],
  ["companyName:NOT_USABLE", { companyName: "Ac\u200bme" }],
  ["companyName:NOT_USABLE", { companyName: 12 as unknown as string }],
  [
    "companyName:TOO_LONG",
    { companyName: "a".repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH + 1) },
  ],
  ["subdomain:REQUIRED", { subdomain: "" }],
  ["subdomain:RESERVED", { subdomain: "admin" }],
  ["subdomain:INVALID", { subdomain: "Acme" }],
  ["subdomain:INVALID", { subdomain: "a" }],
  ["email:REQUIRED", { email: "" }],
  ["email:MALFORMED", { email: "no-at-sign" }],
  ["email:NOT_TEXT", { email: 5 as unknown as string }],
  ["password:PASSWORD_REQUIRED", { password: "" }],
  ["password:PASSWORD_TOO_SHORT", { password: "short" }],
  ["password:PASSWORD_NOT_TEXT", { password: 5 as unknown as string }],
  ["password:PASSWORD_IS_EMAIL", { password: "owner@acme.example.test" }],
  ["languages:NONE_CHOSEN", { languages: [] }],
  ["languages:NOT_SERVED", { languages: ["ro", "en"] }],
  ["defaultLanguage:NOT_AMONG_LANGUAGES", { languages: ["ru"] }],
  ["consent:NOT_GIVEN", { hasConsented: false }],
];

describe("every reason the model tells, each as the one refusal of an otherwise valid form", () => {
  it.each(EVERY_REASON)("%s", (expected, change) => {
    expect(issuesOf({ ...VALID, ...change })).toEqual([expected]);
  });

  it("covers every reason of the closed list the model types, so a reason added to it is told here too", () => {
    const covered = new Set(EVERY_REASON.map(([brief]) => brief));

    for (const own of [
      "companyName:REQUIRED",
      "companyName:NOT_USABLE",
      "companyName:TOO_LONG",
      "subdomain:REQUIRED",
      "subdomain:RESERVED",
      "subdomain:INVALID",
      "languages:NONE_CHOSEN",
      "languages:NOT_SERVED",
      "defaultLanguage:NOT_AMONG_LANGUAGES",
      "consent:NOT_GIVEN",
    ]) {
      expect(covered.has(own), own).toBe(true);
    }
  });
});

describe("the order of the issues", () => {
  it("is the form's order, with each field at most once, for any combination of refused fields", () => {
    const wrong: Record<(typeof FORM_ORDER)[number], Partial<SignUpFields>> = {
      companyName: { companyName: "" },
      subdomain: { subdomain: "" },
      email: { email: "" },
      password: { password: "" },
      languages: { languages: [] },
      defaultLanguage: { defaultLanguage: "xx" },
      consent: { hasConsented: false },
    };

    fc.assert(
      fc.property(fc.subarray([...FORM_ORDER]), (refused) => {
        const fields = Object.assign(
          {},
          VALID,
          ...refused.map((field) => wrong[field]),
        ) as SignUpFields;
        const told = issuesOf(fields).map((brief) => brief.split(":")[0]);
        // A refused language list is the one refusal that excuses the default, which is judged only against accepted ones.
        const expected = FORM_ORDER.filter(
          (field) =>
            refused.includes(field) &&
            !(field === "defaultLanguage" && refused.includes("languages")),
        );

        expect(told).toEqual(expected);
      }),
      { numRuns: 300 },
    );
  });

  it("is stable on hostile input: at most one issue per field, in the form's order, never thrown on", () => {
    const hostile = fc.oneof(
      fc.string({ unit: "binary", maxLength: 40 }),
      fc.constantFrom(undefined, null, 0, 1n, true, {}, [], ["ro"]),
    );
    fc.assert(
      fc.property(
        fc.record(
          {
            companyName: hostile,
            subdomain: hostile,
            email: hostile,
            password: hostile,
            languages: hostile,
            defaultLanguage: hostile,
            hasConsented: hostile,
          },
          { requiredKeys: [] },
        ),
        (fields) => {
          const judgement = judgeSignUp(fields as unknown as SignUpFields);
          if (judgement.kind !== "refused") return;
          const told = judgement.issues.map(fieldOf);
          const positions = told.map((field) =>
            FORM_ORDER.indexOf(field as (typeof FORM_ORDER)[number]),
          );

          expect(new Set(told).size).toBe(told.length);
          expect(positions.every((position) => position >= 0)).toBe(true);
          expect(positions).toEqual([...positions].sort((a, b) => a - b));
        },
      ),
      { numRuns: 2_000 },
    );
  });
});

describe("a name the form accepts is a name the domain can store (the form no longer reads the domain's minimum length)", () => {
  const isAccepted = (companyName: string) =>
    judgeSignUp({ ...VALID, companyName }).kind === "accepted";

  it("holds at every length from 0 to one over the maximum, for a plain name: accepted exactly when it is storable", () => {
    for (
      let length = 0;
      length <= ORGANIZATION_DISPLAY_NAME_MAX_LENGTH + 1;
      length += 1
    ) {
      const name = "a".repeat(length);

      expect(isAccepted(name), String(length)).toBe(
        isStorableOrganizationName(name),
      );
    }
  });

  it("holds around the minimum the domain states, whatever it is: nothing shorter than it is accepted", () => {
    for (
      let length = 0;
      length < ORGANIZATION_DISPLAY_NAME_MIN_LENGTH;
      length += 1
    ) {
      expect(isAccepted("a".repeat(length)), String(length)).toBe(false);
    }
    expect(isAccepted("a".repeat(ORGANIZATION_DISPLAY_NAME_MIN_LENGTH))).toBe(
      true,
    );
  });

  it("holds at the maximum counted in code points: an emoji is one character, and half of it never reaches the table", () => {
    const emoji = "\u{1f373}";

    expect(isAccepted(emoji.repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH))).toBe(
      true,
    );
    expect(
      isAccepted(emoji.repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH + 1)),
    ).toBe(false);
  });

  it("is never violated by a generated name: accepted means storable", () => {
    let accepted = 0;
    const names = fc.oneof(
      { weight: 5, arbitrary: fc.string({ maxLength: 130 }) },
      { weight: 3, arbitrary: fc.string({ unit: "binary", maxLength: 130 }) },
      {
        weight: 2,
        arbitrary: fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 .&'-]{0,3}$/),
      },
    );
    fc.assert(
      fc.property(names, (companyName) => {
        if (!isAccepted(companyName)) return;
        accepted += 1;

        expect(isStorableOrganizationName(companyName), companyName).toBe(true);
      }),
      { numRuns: 5_000 },
    );
    expect(accepted).toBeGreaterThan(200);
  });
});
