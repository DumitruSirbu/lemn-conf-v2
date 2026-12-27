import {
  judgeAccountEmail,
  judgeSubdomain,
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
} from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { routing } from "@/i18n/routing";
import { isUsableMailDisplayName } from "@/mail/usable-mail-display-name";
import { judgeSignUp, showSubdomainAsTyped } from "@/signup/signup-form-model";
import type { SignUpFields, SignUpIssue } from "@/signup/signup-form-model";

import { readSource } from "../lib/server/server-source-support";

// The sign-up form's judgement (parent plan 5.3 item 1): the rules that exist, called as they are, and one reason per
// refused field from a closed list. The tests compare the judgement with those rules rather than with a copy of them.
const VALID: SignUpFields = {
  companyName: "Acme Kitchens",
  subdomain: "acme",
  email: "owner@acme.example.test",
  languages: ["ro", "ru"],
  defaultLanguage: "ro",
};

function issuesOf(change: Partial<SignUpFields>): readonly SignUpIssue[] {
  const judgement = judgeSignUp({ ...VALID, ...change });
  return judgement.kind === "refused" ? judgement.issues : [];
}

/** The field an issue is on, and its reason or code. */
function brief(issue: SignUpIssue): string {
  return issue.kind === "own"
    ? `${issue.field}:${issue.reason}`
    : `${issue.issue.field}:${issue.issue.code}`;
}

const briefIssuesOf = (change: Partial<SignUpFields>) =>
  issuesOf(change).map(brief);

describe("a form every rule accepts", () => {
  it("gives the values a submit may use", () => {
    expect(judgeSignUp(VALID)).toEqual({
      kind: "accepted",
      signUp: {
        companyName: "Acme Kitchens",
        subdomain: "acme",
        email: "owner@acme.example.test",
        languages: ["ro", "ru"],
        defaultLanguage: "ro",
      },
    });
  });

  it("carries the address as the account rule trims it and the name as typed", () => {
    const judgement = judgeSignUp({
      ...VALID,
      email: "  owner@acme.example.test ",
      companyName: " Acme ",
    });

    expect(judgement).toMatchObject({
      kind: "accepted",
      signUp: { email: "owner@acme.example.test", companyName: " Acme " },
    });
  });

  it("gives each served language once, in the platform's order, however it was chosen", () => {
    const judgement = judgeSignUp({
      ...VALID,
      languages: ["ru", "ro", "ru"],
    });

    expect(judgement).toMatchObject({
      kind: "accepted",
      signUp: { languages: routing.locales },
    });
  });
});

describe("the subdomain", () => {
  it("is judged as typed: a capital is invalid, and the visitor sees it lower-cased before it is judged", () => {
    expect(briefIssuesOf({ subdomain: "Acme" })).toEqual(["subdomain:INVALID"]);
    expect(showSubdomainAsTyped("Acme")).toBe("acme");
    expect(
      judgeSignUp({ ...VALID, subdomain: showSubdomainAsTyped("Acme") }).kind,
    ).toBe("accepted");
  });

  it.each([
    ["", "subdomain:REQUIRED"],
    ["admin", "subdomain:RESERVED"],
    ["ADMIN", "subdomain:RESERVED"],
    ["ab", "subdomain:INVALID"],
    ["xn--abc", "subdomain:INVALID"],
    ["has space", "subdomain:INVALID"],
    [" acme", "subdomain:INVALID"],
  ])("%j is %s", (subdomain, expected) => {
    expect(briefIssuesOf({ subdomain })).toEqual([expected]);
  });

  it("is lower-cased nowhere but where the visitor sees it", () => {
    expect(showSubdomainAsTyped("ABC-def9")).toBe("abc-def9");
    expect(
      readSource("signup/signup-form-model.ts").match(/toLowerCase/g),
    ).toHaveLength(1);
  });
});

describe("the company name", () => {
  it.each([
    ["", "companyName:REQUIRED"],
    ["   ", "companyName:NOT_USABLE"],
    ["\u200b", "companyName:NOT_USABLE"],
    ["Acme\nKitchens", "companyName:NOT_USABLE"],
    ["Ac\u202eme", "companyName:NOT_USABLE"],
    ["=?utf-8?b?QQ==?=", "companyName:NOT_USABLE"],
    ["Acme\ud800", "companyName:NOT_USABLE"],
    ["\udc00Acme", "companyName:NOT_USABLE"],
  ])("%j is %s", (companyName, expected) => {
    expect(briefIssuesOf({ companyName })).toEqual([expected]);
  });

  it("is too long past the domain's longest length, counted in code points and not in UTF-16 units", () => {
    const longest = "x".repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH);
    const astralLongest = "\u{1F600}".repeat(
      ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
    );

    expect(astralLongest.length).toBe(2 * ORGANIZATION_DISPLAY_NAME_MAX_LENGTH);
    expect(briefIssuesOf({ companyName: longest })).toEqual([]);
    expect(briefIssuesOf({ companyName: astralLongest })).toEqual([]);
    expect(briefIssuesOf({ companyName: `${longest}x` })).toEqual([
      "companyName:TOO_LONG",
    ]);
    expect(briefIssuesOf({ companyName: `${astralLongest}x` })).toEqual([
      "companyName:TOO_LONG",
    ]);
  });

  it("tells an unusable name before a long one, so one field has one reason", () => {
    const name = `${"x".repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH)}\n`;

    expect(briefIssuesOf({ companyName: name })).toEqual([
      "companyName:NOT_USABLE",
    ]);
  });

  it("accepts a name in another script", () => {
    expect(briefIssuesOf({ companyName: "\u0410\u043a\u043c\u0435" })).toEqual(
      [],
    );
  });
});

describe("the address refuses with the account forms' own issues", () => {
  it.each([
    [{ email: "" }, "email:REQUIRED"],
    [{ email: "not an address" }, "email:MALFORMED"],
  ] as const)("%j is %s", (change, expected) => {
    expect(briefIssuesOf(change)).toEqual([expected]);
    expect(issuesOf(change).every((issue) => issue.kind === "account")).toBe(
      true,
    );
  });
});

describe("the languages", () => {
  it.each<readonly [string, Partial<SignUpFields>, readonly string[]]>([
    ["none chosen", { languages: [] }, ["languages:NONE_CHOSEN"]],
    ["one not served", { languages: ["en"] }, ["languages:NOT_SERVED"]],
    [
      "one served and one not",
      { languages: ["ro", "en"] },
      ["languages:NOT_SERVED"],
    ],
    [
      "a default outside the chosen",
      { languages: ["ro"], defaultLanguage: "ru" },
      ["defaultLanguage:NOT_AMONG_LANGUAGES"],
    ],
    [
      "no default",
      { defaultLanguage: "" },
      ["defaultLanguage:NOT_AMONG_LANGUAGES"],
    ],
    [
      "a default not served",
      { defaultLanguage: "en" },
      ["defaultLanguage:NOT_AMONG_LANGUAGES"],
    ],
    [
      "none chosen and a default: one wrong choice is not reported twice",
      { languages: [], defaultLanguage: "ro" },
      ["languages:NONE_CHOSEN"],
    ],
  ])("%s", (_name, change, expected) => {
    expect(briefIssuesOf(change)).toEqual(expected);
  });
});

describe("a field of the wrong type or a missing one", () => {
  const WRONG_TYPES: readonly unknown[] = [
    undefined,
    null,
    42,
    true,
    {},
    [],
    () => "text",
    Symbol("typed"),
    10n,
  ];

  it.each(WRONG_TYPES.map((value) => [typeof value, value] as const))(
    "is answered with its own reason and never thrown on, when every field is a %s",
    (_type, value) => {
      const everyField = Object.fromEntries(
        Object.keys(VALID).map((name) => [name, value]),
      ) as unknown as SignUpFields;

      const judgement = judgeSignUp(everyField);

      expect(judgement.kind).toBe("refused");
      const issues = judgement.kind === "refused" ? judgement.issues : [];
      expect(
        issues.map((issue) =>
          issue.kind === "own" ? issue.field : issue.issue.field,
        ),
      ).toEqual(
        expect.arrayContaining([
          "companyName",
          "subdomain",
          "email",
          "languages",
        ]),
      );
    },
  );

  it.each([undefined, null, 7, "text"])(
    "is answered with a reason for every field when the whole form is %j",
    (form) => {
      const judgement = judgeSignUp(form as unknown as SignUpFields);

      expect(judgement.kind).toBe("refused");
    },
  );

  it.each([
    [{ companyName: undefined }, "companyName:REQUIRED"],
    [{ companyName: 7 }, "companyName:NOT_USABLE"],
    [{ subdomain: undefined }, "subdomain:REQUIRED"],
    [{ subdomain: 7 }, "subdomain:INVALID"],
    [{ email: 7 }, "email:NOT_TEXT"],
    [{ languages: undefined }, "languages:NONE_CHOSEN"],
    [{ languages: "ro" }, "languages:NONE_CHOSEN"],
    [{ languages: [7] }, "languages:NOT_SERVED"],
    [{ defaultLanguage: 7 }, "defaultLanguage:NOT_AMONG_LANGUAGES"],
  ])("%j is %s, and nothing else", (change, expected) => {
    expect(briefIssuesOf(change as unknown as Partial<SignUpFields>)).toEqual([
      expected,
    ]);
  });
});

describe("each field is read once, and the value judged is the value accepted", () => {
  it("accepts the values the first read gave, whatever a second read would give", () => {
    const reads = new Map<string, number>();
    const answerAt = (name: string, value: unknown): PropertyDescriptor => ({
      enumerable: true,
      get: (): unknown => {
        const count = (reads.get(name) ?? 0) + 1;
        reads.set(name, count);
        return count === 1 || name !== "companyName" ? value : "Other Kitchens";
      },
    });
    const descriptors: PropertyDescriptorMap = Object.fromEntries(
      Object.entries(VALID).map(([name, value]) => [
        name,
        answerAt(name, value),
      ]),
    );
    const fields = Object.defineProperties({}, descriptors) as SignUpFields;

    const judgement = judgeSignUp(fields);

    expect(judgement.kind).toBe("accepted");
    if (judgement.kind === "accepted") {
      expect(judgement.signUp.companyName).toBe(VALID.companyName);
    }
    expect([...reads.entries()].filter(([, count]) => count !== 1)).toEqual([]);
    expect(reads.size).toBe(Object.keys(VALID).length);
  });

  it("does not let a list that changes between reads be accepted as a different list", () => {
    const languages = ["ro", "ru"];
    const judgement = judgeSignUp({ ...VALID, languages });
    languages.push("xx");

    expect(judgement.kind).toBe("accepted");
    if (judgement.kind === "accepted") {
      expect(judgement.signUp.languages).toEqual(["ro", "ru"]);
    }
  });
});

describe("a form that is wrong everywhere", () => {
  it("gives one issue per refused field, in the order of the form", () => {
    const issues = briefIssuesOf({
      companyName: "",
      subdomain: "",
      email: "",
      languages: [],
    });

    expect(issues).toEqual([
      "companyName:REQUIRED",
      "subdomain:REQUIRED",
      "email:REQUIRED",
      "languages:NONE_CHOSEN",
    ]);
  });

  it("never carries a value in an issue", () => {
    const text = JSON.stringify(
      issuesOf({
        companyName: "SECRET-NAME\n",
        email: "SECRET-MAIL",
      }),
    );

    expect(text).not.toContain("SECRET");
  });
});

describe("the rules are the ones that exist (agreement over random input)", () => {
  const typed = fc.oneof(
    fc.string({ maxLength: 40 }),
    fc.stringMatching(/^[a-z0-9-]{0,45}$/),
    fc.constantFrom(
      "admin",
      "ADMIN",
      "acme",
      "a@b.co",
      "owner@acme.example.test",
      "\u200b",
      " ",
    ),
  );

  it("refuses a subdomain exactly when judgeSubdomain does, or when it is empty", () => {
    fc.assert(
      fc.property(typed, (subdomain) => {
        const refused = issuesOf({ subdomain }).some(
          (issue) => issue.kind === "own" && issue.field === "subdomain",
        );

        expect(refused).toBe(subdomain === "" || !judgeSubdomain(subdomain).ok);
      }),
      { numRuns: 300, seed: 20_261_224 },
    );
  });

  it("refuses a name exactly when it is empty, the mail's display-name rule refuses it, or it is too long", () => {
    fc.assert(
      fc.property(
        fc.oneof(typed, fc.string({ minLength: 100, maxLength: 150 })),
        (companyName) => {
          const refused = issuesOf({ companyName }).some(
            (issue) => issue.kind === "own" && issue.field === "companyName",
          );

          expect(refused).toBe(
            companyName === "" ||
              !isUsableMailDisplayName(companyName) ||
              Array.from(companyName).length >
                ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
          );
        },
      ),
      { numRuns: 300, seed: 20_261_225 },
    );
  });

  it("refuses an address exactly when judgeAccountEmail does", () => {
    fc.assert(
      fc.property(typed, (email) => {
        const refused = issuesOf({ email }).some(
          (issue) => issue.kind === "account" && issue.issue.field === "email",
        );

        expect(refused).toBe(!judgeAccountEmail(email).ok);
      }),
      { numRuns: 300, seed: 20_261_226 },
    );
  });
});

describe("the module", () => {
  it("imports its rules and states none of its own: no pattern, no bound, no server-only code", () => {
    const source = readSource("signup/signup-form-model.ts");

    expect(source).toContain('from "@lemnaria/configurator-domain"');
    expect(source).toContain('from "@/mail/usable-mail-display-name"');
    expect(source).not.toMatch(
      /new RegExp|\/\^|\.test\(|server-only|process\.env/,
    );
    expect(source).not.toMatch(/\b(?:12|40|63|120|128|254)\b/);
    expect(readSource("mail/usable-mail-display-name.ts")).not.toContain(
      '"server-only"',
    );
  });
});
