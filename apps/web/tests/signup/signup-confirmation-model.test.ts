import {
  judgeAccountEmail,
  judgePassword,
} from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { judgeConfirmation } from "@/signup/signup-confirmation-model";
import type {
  ConfirmationFields,
  ConfirmationIssue,
} from "@/signup/signup-confirmation-model";

import { readSource } from "../lib/server/server-source-support";

// The confirmation page's judgement: the password chosen there and the terms accepted there, the rules that exist
// called as they are, against the address the link was sent to. The tests compare the judgement with those rules rather
// than with a copy of them.
const LINK_EMAIL = "owner@acme.example.test";
const VALID: ConfirmationFields = {
  password: "a long enough password",
  hasConsented: true,
};

function issuesOf(
  change: Partial<ConfirmationFields>,
  linkEmail: string = LINK_EMAIL,
): readonly ConfirmationIssue[] {
  const judgement = judgeConfirmation({ ...VALID, ...change }, linkEmail);
  return judgement.kind === "refused" ? judgement.issues : [];
}

/** The field an issue is on, and its reason or code. */
function brief(issue: ConfirmationIssue): string {
  return issue.kind === "own"
    ? `${issue.field}:${issue.reason}`
    : `${issue.issue.field}:${issue.issue.code}`;
}

const briefIssuesOf = (
  change: Partial<ConfirmationFields>,
  linkEmail: string = LINK_EMAIL,
) => issuesOf(change, linkEmail).map(brief);

describe("a confirmation every rule accepts", () => {
  it("gives the password", () => {
    expect(judgeConfirmation(VALID, LINK_EMAIL)).toEqual({
      kind: "accepted",
      confirmation: { password: "a long enough password" },
    });
  });

  it("carries the password as typed, padding included, in the form the rule hashes", () => {
    expect(
      judgeConfirmation(
        { ...VALID, password: "  twelve spaces around  " },
        LINK_EMAIL,
      ),
    ).toMatchObject({
      kind: "accepted",
      confirmation: { password: "  twelve spaces around  " },
    });
  });

  it("carries the password as judgePassword returns it: the NFKC form, so a login in an equivalent form matches", () => {
    const typed = "\uff21\uff22\uff23 full width letters \uff11\uff12\uff13";
    const normalised = judgePassword({ password: typed, email: LINK_EMAIL });

    expect(normalised).toMatchObject({ ok: true });
    expect(typed.normalize("NFKC")).not.toBe(typed);
    expect(
      judgeConfirmation({ ...VALID, password: typed }, LINK_EMAIL),
    ).toMatchObject({
      kind: "accepted",
      confirmation: { password: typed.normalize("NFKC") },
    });
  });
});

describe("the password refuses with the account forms' own issues", () => {
  it.each([
    [{ password: "" }, "password:PASSWORD_REQUIRED"],
    [{ password: "short" }, "password:PASSWORD_TOO_SHORT"],
    [{ password: "x".repeat(129) }, "password:PASSWORD_TOO_LONG"],
    [{ password: LINK_EMAIL }, "password:PASSWORD_IS_EMAIL"],
  ] as const)("%j is %s", (change, expected) => {
    expect(briefIssuesOf(change)).toEqual([expected]);
    expect(issuesOf(change).every((issue) => issue.kind === "account")).toBe(
      true,
    );
  });
});

describe("the consent", () => {
  it("is refused unless it was given", () => {
    expect(briefIssuesOf({ hasConsented: false })).toEqual([
      "consent:NOT_GIVEN",
    ]);
  });

  it.each([["true"], [1], ["on"], [{}], [[]], [null], [undefined]])(
    "is not given by %j: only the value true is consent",
    (hasConsented) => {
      expect(
        briefIssuesOf({ hasConsented } as unknown as ConfirmationFields),
      ).toEqual(["consent:NOT_GIVEN"]);
    },
  );
});

describe("the password is judged against the address the link was sent to", () => {
  it("is refused when it is the address, in any case and in a compatible form of its letters", () => {
    const held = judgeAccountEmail("  Owner@Acme.Example.Test ");
    if (!held.ok) throw new Error("the fixture address must be accepted");

    expect(
      briefIssuesOf({ password: held.email.toUpperCase() }, held.email),
    ).toEqual(["password:PASSWORD_IS_EMAIL"]);
  });

  it("is judged against the address given and not against another one", () => {
    expect(
      briefIssuesOf({ password: LINK_EMAIL }, "other@acme.example.test"),
    ).toEqual([]);
  });
});

describe("a member of the wrong type or a missing one", () => {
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
    "is answered with its own reason and never thrown on, when every member is a %s",
    (_type, value) => {
      const everyMember = Object.fromEntries(
        Object.keys(VALID).map((name) => [name, value]),
      ) as unknown as ConfirmationFields;

      const judgement = judgeConfirmation(everyMember, LINK_EMAIL);

      expect(judgement.kind).toBe("refused");
      const issues = judgement.kind === "refused" ? judgement.issues : [];
      // `true` is the one value that is consent, so a page of `true`s still fails on its password.
      expect(issues.map(brief).includes("consent:NOT_GIVEN")).toBe(
        value !== true,
      );
      expect(
        issues.some((issue) => issue.kind === "account"),
        "the password has its own reason",
      ).toBe(true);
    },
  );

  it.each([undefined, null, 7, "text"])(
    "is answered with a reason for every member when the whole page is %j",
    (page) => {
      expect(
        judgeConfirmation(page as unknown as ConfirmationFields, LINK_EMAIL)
          .kind,
      ).toBe("refused");
    },
  );

  it.each([
    [{ password: undefined }, "password:PASSWORD_REQUIRED"],
    [{ password: 7 }, "password:PASSWORD_NOT_TEXT"],
  ])("%j is %s, and nothing else", (change, expected) => {
    expect(
      briefIssuesOf(change as unknown as Partial<ConfirmationFields>),
    ).toEqual([expected]);
  });
});

describe("a page that is wrong everywhere", () => {
  it("gives the password first and the terms second", () => {
    expect(briefIssuesOf({ password: "", hasConsented: false })).toEqual([
      "password:PASSWORD_REQUIRED",
      "consent:NOT_GIVEN",
    ]);
  });

  it("never carries a value in an issue", () => {
    const text = JSON.stringify(
      issuesOf({ password: "SECRET" }, "SECRET-MAIL@acme.example.test"),
    );

    expect(text).not.toContain("SECRET");
  });
});

describe("the rules are the ones that exist (agreement over random input)", () => {
  const typed = fc.oneof(
    fc.string({ maxLength: 40 }),
    fc.constantFrom(LINK_EMAIL, "a@b.co", "\u200b", " ", "x".repeat(129)),
  );

  it("refuses a password exactly when it is empty or judgePassword does", () => {
    fc.assert(
      fc.property(typed, (password) => {
        const refused = issuesOf({ password }).some(
          (issue) =>
            issue.kind === "account" && issue.issue.field === "password",
        );

        expect(refused).toBe(
          password === "" || !judgePassword({ password, email: LINK_EMAIL }).ok,
        );
      }),
      { numRuns: 300, seed: 20_261_227 },
    );
  });
});

describe("the module", () => {
  it("imports its rule and states none of its own: no pattern, no bound, no server-only code", () => {
    const source = readSource("signup/signup-confirmation-model.ts");

    expect(source).toContain('from "@lemnaria/configurator-domain"');
    expect(source).not.toMatch(
      /new RegExp|\/\^|\.test\(|server-only|process\.env/,
    );
    expect(source).not.toMatch(/\b(?:12|40|63|120|128|254)\b/);
  });
});
