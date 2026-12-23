import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { judgeSignUp, showSubdomainAsTyped } from "@/signup/signup-form-model";
import type {
  SignUpFields,
  SignUpIssue,
  SignUpJudgement,
} from "@/signup/signup-form-model";

import { readSource } from "../lib/server/server-source-support";

/**
 * M23 W5 early, adversarial: the sign-up form model over input the type says cannot arrive and over text a person can
 * paste. It must never accept what it should not, answer one reason per field in one stable order, and never carry a
 * typed value (above all the password) into an issue, an error or a line.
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

type Member = keyof SignUpFields;
const MEMBERS: readonly Member[] = [
  "companyName",
  "subdomain",
  "email",
  "password",
  "languages",
  "defaultLanguage",
  "hasConsented",
];

function judge(change: Partial<SignUpFields>): SignUpJudgement {
  return judgeSignUp({ ...VALID, ...change });
}

function brief(issue: SignUpIssue): string {
  return issue.kind === "own"
    ? `${issue.field}:${issue.reason}`
    : `${issue.issue.field}:${issue.issue.code}`;
}

function fieldOf(issue: SignUpIssue): string {
  return issue.kind === "own" ? issue.field : issue.issue.field;
}

function briefs(change: Partial<SignUpFields>): string[] {
  const judgement = judge(change);
  return judgement.kind === "refused" ? judgement.issues.map(brief) : [];
}

function wrongTyped(change: Record<string, unknown>): SignUpJudgement {
  return judgeSignUp({ ...VALID, ...change } as SignUpFields);
}

const THROWING_ON_ACCESS = new Proxy(
  {},
  {
    get() {
      throw new Error("a proxy that refuses every read");
    },
    has() {
      throw new Error("a proxy that refuses every probe");
    },
  },
);

const WRONG_VALUES: readonly (readonly [string, unknown])[] = [
  ["undefined", undefined],
  ["null", null],
  ["zero", 0],
  ["a number", 12],
  ["NaN", Number.NaN],
  ["true", true],
  ["false", false],
  ["a bigint", 10n],
  ["an empty object", {}],
  ["an object with a length", { length: 500 }],
  ["an empty array", []],
  ["an array of text", ["acme"]],
  ["a function", () => "acme"],
  ["a refusing proxy", THROWING_ON_ACCESS],
  ["a boxed string", Object("acme")],
];

describe("a member of the wrong type", () => {
  it("is never accepted, for any member but the consent (below) and any wrong value", () => {
    const accepted: string[] = [];

    for (const member of MEMBERS) {
      for (const [name, value] of WRONG_VALUES) {
        if (member === "hasConsented") continue;
        let judgement: SignUpJudgement | undefined;
        try {
          judgement = wrongTyped({ [member]: value });
        } catch {
          continue;
        }
        if (judgement.kind === "accepted") accepted.push(`${member}: ${name}`);
      }
    }

    expect(accepted).toEqual([]);
  });

  it("is answered, never thrown (a missing member is the commonest: the form's state before the visitor touched a field)", () => {
    const thrown: string[] = [];

    for (const member of MEMBERS) {
      for (const [name, value] of WRONG_VALUES) {
        try {
          wrongTyped({ [member]: value });
        } catch {
          thrown.push(`${member}: ${name}`);
        }
      }
    }

    expect(thrown).toEqual([]);
  });

  it("is told as consent not given, for any truthy value that is not the boolean true (the contact and registration rules ask `=== true`)", () => {
    const given: string[] = [];

    for (const value of ["false", "off", "no", 1, {}, [], "on", -1]) {
      const judgement = wrongTyped({ hasConsented: value });
      if (judgement.kind === "accepted") given.push(JSON.stringify(value));
    }

    expect(given).toEqual([]);
  });
});

describe("a member that is a getter", () => {
  function fieldsWith(
    member: Member,
    read: () => unknown,
    base: SignUpFields = VALID,
  ): SignUpFields {
    const fields = { ...base };
    Object.defineProperty(fields, member, { get: read, enumerable: true });
    return fields;
  }

  it("that throws gives its own error and nothing else: the model adds no value to it and accepts nothing", () => {
    for (const member of MEMBERS) {
      const fields = fieldsWith(member, () => {
        throw new Error("the getter's own error");
      });

      expect(() => judgeSignUp(fields), member).toThrow(
        "the getter's own error",
      );
    }
  });

  it("is read for the judgement and the accepted value alike: a member that changes between two reads is never accepted as a value that was not judged", () => {
    const shown: Record<string, string> = {
      companyName: "Acme Kitchens",
      subdomain: "acme",
      defaultLanguage: "ro",
    };
    const unjudged: Record<string, string> = {
      companyName: "\u202eAcme",
      subdomain: "../evil",
      defaultLanguage: "xx",
    };
    const accepted: string[] = [];

    for (const member of Object.keys(shown) as Member[]) {
      let reads = 0;
      const fields = fieldsWith(member, () => {
        reads += 1;
        return reads === 1 ? shown[member] : unjudged[member];
      });
      const judgement = judgeSignUp(fields);
      if (judgement.kind !== "accepted") continue;
      const value = (judgement.signUp as unknown as Record<string, string>)[
        member
      ];
      if (value !== shown[member]) accepted.push(`${member}: ${String(value)}`);
    }

    expect(accepted).toEqual([]);
  });
});

describe("very long input", () => {
  const MEGA = 1_000_000;

  function within(limitMs: number, work: () => void): void {
    const started = performance.now();
    work();
    expect(performance.now() - started).toBeLessThan(limitMs);
  }

  it("is refused for each field quickly, with the one reason the rule gives", () => {
    within(3_000, () => {
      expect(briefs({ companyName: "a".repeat(MEGA) })).toEqual([
        "companyName:TOO_LONG",
      ]);
      expect(briefs({ subdomain: "a".repeat(MEGA) })).toEqual([
        "subdomain:INVALID",
      ]);
      expect(
        briefs({ email: `${"a".repeat(MEGA)}@acme.example.test` }),
      ).toEqual(["email:TOO_LONG"]);
      expect(briefs({ password: "a".repeat(MEGA) })).toEqual([
        "password:PASSWORD_TOO_LONG",
      ]);
      expect(
        briefs({ languages: Array.from({ length: 200_000 }, () => "xx") }),
      ).toEqual(["languages:NOT_SERVED"]);
    });
  });

  it("holds a long run of combining marks to the same bounds: the name by code points, the password before it is normalised", () => {
    within(3_000, () => {
      expect(briefs({ companyName: `A${"\u0301".repeat(MEGA)}` })).toEqual([
        "companyName:TOO_LONG",
      ]);
      expect(briefs({ password: "\u0301".repeat(MEGA) })).toEqual([
        "password:PASSWORD_TOO_LONG",
      ]);
      expect(
        briefs({ email: `a${"\u0301".repeat(MEGA)}@acme.example.test` }),
      ).toEqual(["email:TOO_LONG"]);
    });
  });

  it("quietly merges a long list of the same language into one", () => {
    const judgement = judge({
      languages: Array.from({ length: 300_000 }, () => "ro"),
    });

    expect(judgement).toMatchObject({
      kind: "accepted",
      signUp: { languages: ["ro"] },
    });
  });
});

describe("the company name, as a person can paste it", () => {
  const REFUSED_AS_UNUSABLE: readonly (readonly [string, string])[] = [
    ["a zero-width space", "\u200b"],
    ["a name with a zero-width space inside", "Ac\u200bme"],
    ["a right-to-left override before the name", "\u202eAcme"],
    ["a left-to-right isolate", "\u2066Acme\u2069"],
    ["a right-to-left mark", "Acme\u200f"],
    ["an Arabic letter mark", "Acme\u061c"],
    ["a byte-order mark", "\ufeffAcme"],
    ["a soft hyphen", "Ac\u00adme"],
    ["a word joiner", "Ac\u2060me"],
    ["an invisible function application", "Ac\u2061me"],
    ["a Mongolian vowel separator", "Ac\u180eme"],
    ["a tag character", "Acme\u{e0041}"],
    ["a private-use character", "Acme\ue000"],
    ["a NUL", "Ac\u0000me"],
    ["a newline", "Acme\nKitchens"],
    ["a carriage return", "Acme\rKitchens"],
    ["a next-line", "Acme\u0085Kitchens"],
    ["a line separator", "Acme\u2028Kitchens"],
    ["a paragraph separator", "Acme\u2029Kitchens"],
    ["the opener of an encoded word", "=?utf-8?q?Acme?="],
    ["the opener of an encoded word after a name", "Acme =?"],
    ["a Hangul filler alone", "\u3164"],
    ["a braille blank alone", "\u2800"],
    ["a combining mark alone", "\u0301"],
    ["spaces alone", "   "],
    ["a no-break space alone", "\u00a0"],
    ["an ideographic space alone", "\u3000"],
  ];

  it.each(REFUSED_AS_UNUSABLE)("refuses %s as NOT_USABLE", (_name, value) => {
    expect(briefs({ companyName: value })).toEqual(["companyName:NOT_USABLE"]);
  });

  it.each([
    ["a name in Hebrew", "\u05e9\u05dc\u05d5\u05dd"],
    ["a name in Arabic", "\u0645\u0637\u0627\u0628\u062e"],
    ["a name mixing scripts and digits", "Acme \u05e9\u05dc\u05d5\u05dd 123"],
    ["a Cyrillic name", "\u041c\u0435\u0431\u0435\u043b\u044c"],
    ["a letter with a combining mark", "A\u0301cme"],
    ["a name with an emoji", "Acme \u{1f373}"],
    ["a name with an apostrophe and an ampersand", "O'Neil & Sons <Kitchens>"],
    ["a name with a quote and a backslash", 'Acme "Pro" \\ Sons'],
    ["a name that looks like markup", "<script>alert(1)</script>"],
    ["a name with a lone question mark", "Acme?"],
  ])("accepts %s, as typed", (_name, value) => {
    expect(judge({ companyName: value })).toMatchObject({
      kind: "accepted",
      signUp: { companyName: value },
    });
  });

  it("keeps the characters that are not refused as the visitor typed them: composed and decomposed forms stay two different names, both accepted", () => {
    const composed = "Caf\u00e9";
    const decomposed = "Cafe\u0301";

    const first = judge({ companyName: composed });
    const second = judge({ companyName: decomposed });

    expect(first).toMatchObject({ signUp: { companyName: composed } });
    expect(second).toMatchObject({ signUp: { companyName: decomposed } });
    expect(composed).not.toBe(decomposed);
    expect(composed.normalize("NFC")).toBe(decomposed.normalize("NFC"));
  });

  it("counts a name by what the table counts, so a decomposed twin of a name that fits can be too long", () => {
    const composed = "\u00e9".repeat(120);
    const decomposed = "e\u0301".repeat(120);

    expect(briefs({ companyName: composed })).toEqual([]);
    expect(briefs({ companyName: decomposed })).toEqual([
      "companyName:TOO_LONG",
    ]);
  });

  it("accepts a name that reads as another shop: no rule here, and no uniqueness in the table, asks that a name be its own", () => {
    for (const name of [
      "Lemnaria",
      "LEMNARIA",
      "Lemnaria Support",
      "L\u0435mnaria",
      "Lemnaria\u3164",
      "Acme Kitchens ",
      " Acme Kitchens",
    ]) {
      expect(judge({ companyName: name }), name).toMatchObject({
        kind: "accepted",
        signUp: { companyName: name },
      });
    }
  });

  it("tells a name of spaces alone as unusable and not as missing (the sentence for it then speaks of characters that cannot be used)", () => {
    expect(briefs({ companyName: "   " })).toEqual(["companyName:NOT_USABLE"]);
    expect(briefs({ companyName: "" })).toEqual(["companyName:REQUIRED"]);
  });
});

describe("the subdomain, as a person can type it", () => {
  const TYPED: readonly (readonly [string, string])[] = [
    ["", "subdomain:REQUIRED"],
    [" acme", "subdomain:INVALID"],
    ["acme ", "subdomain:INVALID"],
    ["acme.", "subdomain:INVALID"],
    [".acme", "subdomain:INVALID"],
    ["acme.example.test", "subdomain:INVALID"],
    ["ac", "subdomain:INVALID"],
    ["a".repeat(41), "subdomain:INVALID"],
    ["-acme", "subdomain:INVALID"],
    ["acme-", "subdomain:INVALID"],
    ["ac--me", "subdomain:INVALID"],
    ["xn--acme", "subdomain:INVALID"],
    ["xn--80ak6aa92e", "subdomain:INVALID"],
    ["\uff41\uff43\uff4d\uff45", "subdomain:INVALID"],
    ["\u0430\u0441\u043c\u0435", "subdomain:INVALID"],
    ["acme\n", "subdomain:INVALID"],
    ["acme\u0000", "subdomain:INVALID"],
    ["acme\u200b", "subdomain:INVALID"],
    ["Acme", "subdomain:INVALID"],
    ["ADMIN", "subdomain:RESERVED"],
    ["Admin", "subdomain:RESERVED"],
    ["admin", "subdomain:RESERVED"],
    ["admin ", "subdomain:INVALID"],
    ["admin.", "subdomain:INVALID"],
    ["ADM\u0130N", "subdomain:INVALID"],
  ];

  it.each(TYPED)("%j is %s", (typed, expected) => {
    expect(briefs({ subdomain: typed })).toEqual([expected]);
  });

  it("is accepted from 3 to 40 characters and no other length", () => {
    expect(briefs({ subdomain: "abc" })).toEqual([]);
    expect(briefs({ subdomain: "a".repeat(40) })).toEqual([]);
    expect(briefs({ subdomain: "a".repeat(41) })).toEqual([
      "subdomain:INVALID",
    ]);
  });

  it("is lower-cased for the visitor in one step that is stable and ends in text the rule judges as the visitor sees it", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 60 }), (typed) => {
        const shown = showSubdomainAsTyped(typed);

        expect(showSubdomainAsTyped(shown)).toBe(shown);
        expect(briefs({ subdomain: shown })).toEqual(
          briefs({ subdomain: showSubdomainAsTyped(shown) }),
        );
      }),
      { numRuns: 500 },
    );
  });

  it("accepts only text of letters, digits and hyphens, never one that lower-cases into something other than it is", () => {
    const alphabet = fc.constantFrom(
      ..."abcXYZ019-.\u0130\u212a\u0131\u00df\u03a3 \u0430".split(""),
    );
    fc.assert(
      fc.property(
        fc
          .array(alphabet, { minLength: 0, maxLength: 12 })
          .map((characters) => characters.join("")),
        (typed) => {
          const judgement = judge({ subdomain: typed });
          if (judgement.kind !== "accepted") return;

          expect(judgement.signUp.subdomain).toMatch(/^[a-z0-9-]{3,40}$/);
          expect(judgement.signUp.subdomain).toBe(typed);
          expect(typed.toLowerCase()).toBe(typed);
        },
      ),
      { numRuns: 2_000 },
    );
  });
});

describe("the password, beside the address it protects", () => {
  it("is refused when it is the address, in any case and in a compatible form of its letters", () => {
    const address = "owner@acme.example.test";

    expect(briefs({ email: address, password: address })).toEqual([
      "password:PASSWORD_IS_EMAIL",
    ]);
    expect(briefs({ email: address, password: address.toUpperCase() })).toEqual(
      ["password:PASSWORD_IS_EMAIL"],
    );
    expect(
      briefs({
        email: address,
        password: "\uff4f\uff57\uff4eer@acme.example.test",
      }),
    ).toEqual(["password:PASSWORD_IS_EMAIL"]);
  });

  it("is refused when it is the address the account will hold, which is the address as the rule trims it", () => {
    const address = "owner@acme.example.test";
    const accepted: string[] = [];

    for (const typed of [
      ` ${address}`,
      `${address} `,
      `\t${address}\n`,
      `owner@acme.example.test\u200b`,
      `ow\u200bner@acme.example.test`,
    ]) {
      const judgement = judge({ email: typed, password: address });
      if (judgement.kind === "accepted") accepted.push(JSON.stringify(typed));
    }

    expect(accepted).toEqual([]);
  });

  it("is judged by its normalised length: one character that expands is enough, and one that expands too far is too long", () => {
    expect(briefs({ password: "\ufdfa" })).toEqual([]);
    expect(briefs({ password: "\ufdfa".repeat(8) })).toEqual([
      "password:PASSWORD_TOO_LONG",
    ]);
  });
});

describe("every field judged at once", () => {
  const BROKEN: Record<Member, Partial<SignUpFields>> = {
    companyName: { companyName: "" },
    subdomain: { subdomain: "" },
    email: { email: "not an address" },
    password: { password: "short" },
    languages: { languages: [] },
    defaultLanguage: { defaultLanguage: "xx" },
    hasConsented: { hasConsented: false },
  };
  function memberAt(index: number): Member {
    const member = MEMBERS[index];
    if (member === undefined) throw new Error(`no member ${String(index)}`);
    return member;
  }
  const FORM_ORDER: readonly string[] = [
    "companyName",
    "subdomain",
    "email",
    "password",
    "languages",
    "defaultLanguage",
    "consent",
  ];

  it("gives exactly one issue for each field that is broken and none for the others, for every one of the 128 subsets, in the form's order", () => {
    for (let mask = 0; mask < 1 << MEMBERS.length; mask += 1) {
      const chosen = MEMBERS.filter((_member, index) => (mask >> index) & 1);
      const change = chosen.reduce<Partial<SignUpFields>>(
        (merged, member) => ({ ...merged, ...BROKEN[member] }),
        {},
      );
      const judgement = judge(change);

      const fields =
        judgement.kind === "refused" ? judgement.issues.map(fieldOf) : [];
      const expected = FORM_ORDER.filter((_field, index) =>
        chosen.includes(memberAt(index)),
      );
      const subsetOfLanguagesBroken = chosen.includes("languages");
      const withoutDefault = subsetOfLanguagesBroken
        ? expected.filter((field) => field !== "defaultLanguage")
        : expected;

      expect(fields, `subset ${String(mask)}`).toEqual(withoutDefault);
    }
  });

  it("is the same answer twice, whatever order the members were written in", () => {
    fc.assert(
      fc.property(
        fc.record({
          companyName: fc.string({ unit: "binary", maxLength: 140 }),
          subdomain: fc.string({ maxLength: 45 }),
          email: fc.oneof(fc.emailAddress(), fc.string({ maxLength: 30 })),
          password: fc.string({ unit: "binary", maxLength: 140 }),
          languages: fc.array(fc.constantFrom("ro", "ru", "en", ""), {
            maxLength: 4,
          }),
          defaultLanguage: fc.constantFrom("ro", "ru", "en", ""),
          hasConsented: fc.boolean(),
        }),
        fc.shuffledSubarray([...MEMBERS], { minLength: 7, maxLength: 7 }),
        (fields, order) => {
          const reordered = Object.fromEntries(
            order.map((member) => [member, fields[member]]),
          ) as unknown as SignUpFields;

          expect(judgeSignUp(reordered)).toEqual(judgeSignUp(fields));
          expect(judgeSignUp(fields)).toEqual(judgeSignUp(fields));
        },
      ),
      { numRuns: 400 },
    );
  });

  it("gives at most one issue for a field and puts them in the form's order, for any input", () => {
    fc.assert(
      fc.property(
        fc.record({
          companyName: fc.string({ unit: "binary", maxLength: 140 }),
          subdomain: fc.string({ maxLength: 45 }),
          email: fc.oneof(fc.emailAddress(), fc.string({ maxLength: 30 })),
          password: fc.string({ unit: "binary", maxLength: 140 }),
          languages: fc.array(fc.constantFrom("ro", "ru", "en", ""), {
            maxLength: 4,
          }),
          defaultLanguage: fc.constantFrom("ro", "ru", "en", ""),
          hasConsented: fc.boolean(),
        }),
        (fields) => {
          const judgement = judgeSignUp(fields);
          if (judgement.kind === "accepted") return;
          const seen = judgement.issues.map(fieldOf);

          expect(new Set(seen).size).toBe(seen.length);
          expect(seen).toEqual(
            [...seen].sort(
              (left, right) =>
                FORM_ORDER.indexOf(left) - FORM_ORDER.indexOf(right),
            ),
          );
          expect(seen.length).toBeGreaterThan(0);
        },
      ),
      { numRuns: 600 },
    );
  });
});

describe("what a refusal carries", () => {
  const SECRET = "SENTINEL-password-7f3a";
  const TYPED = {
    companyName: "SENTINEL-company-1\u200b",
    subdomain: "SENTINEL-subdomain-2",
    email: "SENTINEL-email-3",
    password: SECRET,
    languages: ["SENTINEL-language-4"],
    defaultLanguage: "SENTINEL-default-5",
    hasConsented: false,
  } satisfies SignUpFields;

  it("is a field and a reason, and none of the typed values, in any form it can be written", () => {
    const judgement = judgeSignUp(TYPED);

    expect(judgement.kind).toBe("refused");
    for (const text of [
      JSON.stringify(judgement),
      JSON.stringify(judgement, null, 2),
      JSON.stringify(Object.entries(judgement)),
    ]) {
      expect(text).not.toContain("SENTINEL");
    }
  });

  it("has issues of exactly three shapes, with only the keys the shape names", () => {
    const judgement = judgeSignUp({ ...TYPED, password: "short" });
    if (judgement.kind !== "refused") throw new Error("expected a refusal");

    for (const issue of judgement.issues) {
      if (issue.kind === "own") {
        expect(Object.keys(issue).sort()).toEqual(["field", "kind", "reason"]);
      } else {
        expect(Object.keys(issue).sort()).toEqual(["issue", "kind"]);
        expect(Object.keys(issue.issue).sort()).toEqual(["code", "field"]);
      }
    }
    expect(Object.keys(judgement).sort()).toEqual(["issues", "kind"]);
  });

  it("holds the password in no refusal, whatever else is wrong: a sweep over passwords that carry a marker", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "binary", maxLength: 40 }),
        fc.boolean(),
        (padding, withValidRest) => {
          const password = `${padding}PW-MARKER-9c1`;
          const base = withValidRest ? VALID : TYPED;
          const judgement = judgeSignUp({ ...base, password });

          if (judgement.kind === "refused") {
            expect(JSON.stringify(judgement.issues)).not.toContain("PW-MARKER");
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("is not logged: the model and its message keys write no line", () => {
    for (const file of [
      "signup/signup-form-model.ts",
      "signup/signup-message-keys.ts",
      "lib/server/organization/signup-availability.ts",
    ]) {
      expect(readSource(file), file).not.toMatch(
        /\bconsole\b|\blogger\b|\.log\(/,
      );
    }
  });
});

describe("the languages, as a hostile list", () => {
  it.each([
    ["a prototype name", ["__proto__"]],
    ["a name every object has", ["constructor"]],
    ["a method name", ["toString"]],
    ["a code in capitals", ["RO"]],
    ["a code with a space", ["ro "]],
    ["a code with a region", ["ro-MD"]],
    ["an empty code", [""]],
    ["a code the platform does not serve", ["en"]],
    ["a number among the codes", ["ro", 5]],
    ["undefined among the codes", ["ro", undefined]],
    ["an array in the list", [["ro"]]],
  ])("refuses %s as NOT_SERVED", (_name, languages) => {
    const judgement = wrongTyped({ languages });

    expect(judgement.kind).toBe("refused");
    expect(
      judgement.kind === "refused" ? judgement.issues.map(brief) : [],
    ).toEqual(["languages:NOT_SERVED"]);
  });

  it("tells a default that is served but not chosen as not among the languages, and judges it against nothing when the list is refused", () => {
    expect(briefs({ languages: ["ru"], defaultLanguage: "ro" })).toEqual([
      "defaultLanguage:NOT_AMONG_LANGUAGES",
    ]);
    expect(briefs({ languages: ["xx"], defaultLanguage: "ro" })).toEqual([
      "languages:NOT_SERVED",
    ]);
    expect(briefs({ languages: [], defaultLanguage: "" })).toEqual([
      "languages:NONE_CHOSEN",
    ]);
  });

  it("gives back a list of its own: changing it changes neither the form's list nor the next judgement", () => {
    const typed = ["ru", "ro"];
    const judgement = judge({ languages: typed });
    if (judgement.kind !== "accepted") throw new Error("expected acceptance");

    (judgement.signUp.languages as string[]).push("xx");

    expect(typed).toEqual(["ru", "ro"]);
    expect(judge({ languages: typed })).toMatchObject({
      signUp: { languages: ["ro", "ru"] },
    });
  });
});
