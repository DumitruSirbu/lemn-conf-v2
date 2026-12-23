import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { judgeConfirmation } from "@/signup/signup-confirmation-model";
import type {
  ConfirmationFields,
  ConfirmationIssue,
  ConfirmationJudgement,
} from "@/signup/signup-confirmation-model";

import { readSource } from "../lib/server/server-source-support";

/**
 * The confirmation model over input the type says cannot arrive and over text a person can paste: it never accepts what
 * it should not, answers one reason per field in the page's order, and never carries the password into an issue or a
 * line. These are the password and consent checks that the sign-up form's hostile tests held before both moved to the
 * confirmation page.
 */
const LINK_EMAIL = "owner@acme.example.test";
const VALID: ConfirmationFields = {
  password: "a long enough password",
  hasConsented: true,
};

function judge(change: Record<string, unknown>): ConfirmationJudgement {
  return judgeConfirmation(
    { ...VALID, ...change } as ConfirmationFields,
    LINK_EMAIL,
  );
}

function brief(issue: ConfirmationIssue): string {
  return issue.kind === "own"
    ? `${issue.field}:${issue.reason}`
    : `${issue.issue.field}:${issue.issue.code}`;
}

function briefs(change: Record<string, unknown>): string[] {
  const judgement = judge(change);
  return judgement.kind === "refused" ? judgement.issues.map(brief) : [];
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
  ["a bigint", 10n],
  ["an empty object", {}],
  ["an object with a length", { length: 500 }],
  ["an empty array", []],
  ["an array of text", ["a long enough password"]],
  ["a function", () => "a long enough password"],
  ["a refusing proxy", THROWING_ON_ACCESS],
  ["a boxed string", Object("a long enough password")],
];

describe("a member of the wrong type", () => {
  it("is never accepted as a password, whatever the wrong value, and is answered, never thrown", () => {
    const accepted: string[] = [];
    const thrown: string[] = [];

    for (const [name, value] of [...WRONG_VALUES, ["true", true] as const]) {
      try {
        if (judge({ password: value }).kind === "accepted") accepted.push(name);
      } catch {
        thrown.push(name);
      }
    }

    expect({ accepted, thrown }).toEqual({ accepted: [], thrown: [] });
  });

  it("is never taken as consent unless it is the boolean true", () => {
    const given: string[] = [];

    for (const value of [
      ...WRONG_VALUES.map(([, wrong]) => wrong),
      "false",
      "off",
      "no",
      "on",
      "true",
      1,
      -1,
      false,
    ]) {
      if (judge({ hasConsented: value }).kind === "accepted") {
        given.push(typeof value);
      }
    }

    expect(given).toEqual([]);
  });
});

describe("a member that is a getter", () => {
  function pageWith(member: string, read: () => unknown): ConfirmationFields {
    const fields = { ...VALID };
    Object.defineProperty(fields, member, { get: read, enumerable: true });
    return fields;
  }

  it("that throws gives its own error and nothing else", () => {
    for (const member of Object.keys(VALID)) {
      const fields = pageWith(member, () => {
        throw new Error("the getter's own error");
      });

      expect(() => judgeConfirmation(fields, LINK_EMAIL), member).toThrow(
        "the getter's own error",
      );
    }
  });

  it("is read once: a password that changes between two reads is never accepted as a value that was not judged", () => {
    let reads = 0;
    const fields = pageWith("password", () => {
      reads += 1;
      return reads === 1 ? "a long enough password" : "short";
    });

    const judgement = judgeConfirmation(fields, LINK_EMAIL);

    expect(judgement).toEqual({
      kind: "accepted",
      confirmation: { password: "a long enough password" },
    });
    expect(reads).toBe(1);
  });
});

describe("very long input", () => {
  const MEGA = 1_000_000;

  it("is refused quickly with the one reason the rule gives, even as a long run of combining marks", () => {
    const started = performance.now();

    expect(briefs({ password: "a".repeat(MEGA) })).toEqual([
      "password:PASSWORD_TOO_LONG",
    ]);
    expect(briefs({ password: "\u0301".repeat(MEGA) })).toEqual([
      "password:PASSWORD_TOO_LONG",
    ]);

    expect(performance.now() - started).toBeLessThan(3_000);
  });
});

describe("the password, beside the address it protects", () => {
  it("is refused when it is the address, in any case and in a compatible form of its letters", () => {
    expect(briefs({ password: LINK_EMAIL })).toEqual([
      "password:PASSWORD_IS_EMAIL",
    ]);
    expect(briefs({ password: LINK_EMAIL.toUpperCase() })).toEqual([
      "password:PASSWORD_IS_EMAIL",
    ]);
    expect(
      briefs({ password: "\uff4f\uff57\uff4eer@acme.example.test" }),
    ).toEqual(["password:PASSWORD_IS_EMAIL"]);
  });

  it("is judged by its normalised length: one character that expands is enough, and one that expands too far is too long", () => {
    expect(briefs({ password: "\ufdfa" })).toEqual([]);
    expect(briefs({ password: "\ufdfa".repeat(8) })).toEqual([
      "password:PASSWORD_TOO_LONG",
    ]);
  });
});

describe("text with half a surrogate pair", () => {
  it("is accepted as a password, and two such passwords reach the hasher as one (UTF-8 turns each half into U+FFFD)", () => {
    const first = "\ud800aaaaaaaaaaaa";
    const second = "\ud801aaaaaaaaaaaa";

    expect(judge({ password: first }).kind).toBe("accepted");
    expect(judge({ password: second }).kind).toBe("accepted");
    expect(Buffer.from(first, "utf8").equals(Buffer.from(second, "utf8"))).toBe(
      true,
    );
  });
});

describe("what a refusal carries", () => {
  it("is a field and a reason, and no typed value, in any form it can be written", () => {
    const judgement = judgeConfirmation(
      { password: "SENTINEL-password-7f3a", hasConsented: false },
      "SENTINEL-address@acme.example.test",
    );

    expect(judgement.kind).toBe("refused");
    for (const text of [
      JSON.stringify(judgement),
      JSON.stringify(judgement, null, 2),
      JSON.stringify(Object.entries(judgement)),
    ]) {
      expect(text).not.toContain("SENTINEL");
    }
  });

  it("has issues of exactly two shapes, with only the keys the shape names", () => {
    const judgement = judge({ password: "short", hasConsented: false });
    if (judgement.kind !== "refused") throw new Error("expected a refusal");

    expect(judgement.issues.map((issue) => issue.kind).sort()).toEqual([
      "account",
      "own",
    ]);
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
        (padding, hasConsented) => {
          const judgement = judge({
            password: `${padding}PW-MARKER-9c1`,
            hasConsented,
          });

          if (judgement.kind === "refused") {
            expect(JSON.stringify(judgement.issues)).not.toContain("PW-MARKER");
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("is not logged: the model writes no line", () => {
    expect(readSource("signup/signup-confirmation-model.ts")).not.toMatch(
      /\bconsole\b|\blogger\b|\.log\(/,
    );
  });
});
