import { describe, expect, it } from "vitest";

import { MigrationExecutionError } from "../src/migration-errors.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { Organization } from "../src/organization-directory.js";
import {
  PlatformOutcomeUnknownError,
  parsePlatformArguments,
} from "../src/platform-organization.js";
import type { PlatformResult } from "../src/platform-organization.js";
import {
  describePlatformFailure,
  describePlatformResult,
  quoteStrangerText,
} from "../src/platform-organization-report.js";
import {
  REACTIVATION,
  SUSPENSION,
  changeStatusStatement,
  expireSignUpsStatements,
  listOrganizationsStatement,
} from "../src/platform-organization-statements.js";
import { pruneExpiredSignUpsStatement } from "../src/provisioning-sign-up-store-statements.js";
import { markersFoundOn } from "./support/leaked-connection-markers.js";

/**
 * `platform:org` read with no database (plan D1, D3, D7, D8, D9): the arguments it accepts and refuses, the text of
 * each statement it sends, and what it prints. What the statements do on a table is `platform-organization.live.test.ts`'s.
 */
const ARGV_PREFIX = ["node", "platform-org.ts"];
const argvOf = (...args: string[]): string[] => [...ARGV_PREFIX, ...args];

describe("the arguments", () => {
  it.each([
    [["production", "list"], { kind: "list" }],
    [["test", "expire-signups"], { kind: "expire-signups" }],
    [
      ["test", "suspend", "acme-kitchens"],
      { kind: "suspend", slug: "acme-kitchens" },
    ],
    [["test", "reactivate", "a"], { kind: "reactivate", slug: "a" }],
  ])("%j is accepted as %j", (args, command) => {
    expect(parsePlatformArguments(argvOf(...args)).command).toEqual(command);
  });

  it("carries the environment as typed, so the target check compares what the operator declared", () => {
    expect(parsePlatformArguments(argvOf("preview", "list")).environment).toBe(
      "preview",
    );
  });

  const TYPED = "TYPED-NOT-AN-ARGUMENT-3f9";

  it.each([
    ["no argument at all", []],
    [
      "an environment that is a pasted connection string",
      [`postgres://u:${TYPED}@h/d`, "list"],
    ],
    ["an environment with an escape code", [`\u001b[2J${TYPED}`, "list"]],
    ["an empty environment", ["", "list"]],
    ["an environment and no action", ["test"]],
    ["an unknown action", ["test", TYPED]],
    ["an action in upper case", ["test", "LIST"]],
    ["suspend with no slug", ["test", "suspend"]],
    ["reactivate with no slug", ["test", "reactivate"]],
    ["list with a slug", ["test", "list", "acme"]],
    ["expire-signups with a slug", ["test", "expire-signups", "acme"]],
    ["an extra argument after list", ["test", "list", "--force"]],
    ["an extra argument after a slug", ["test", "suspend", "acme", "extra"]],
    ["a slug with a capital", ["test", "suspend", `A${TYPED}`]],
    ["a slug with a space", ["test", "suspend", `a ${TYPED}`]],
    ["a slug with a quote", ["test", "suspend", `a'${TYPED}`]],
    [
      "a slug with a leading dash",
      ["test", "suspend", `-${TYPED.toLowerCase()}`],
    ],
    [
      "a slug with a trailing dash",
      ["test", "suspend", `${TYPED.toLowerCase()}-`],
    ],
    [
      "a slug that is SQL",
      ["test", "suspend", `x'; drop table organizations; --${TYPED}`],
    ],
    ["an empty slug", ["test", "suspend", ""]],
    ["a slug of 64 characters", ["test", "suspend", "a".repeat(64)]],
    [
      "a slug that is a connection string",
      ["test", "suspend", `postgres://u:${TYPED}@h/d`],
    ],
  ])(
    "refuses %s, and says what the rule is without quoting what was typed",
    (_name, args) => {
      let refusal: unknown;
      try {
        parsePlatformArguments(argvOf(...args));
      } catch (error) {
        refusal = error;
      }

      expect(refusal).toBeInstanceOf(MigrationExecutionError);
      expect((refusal as Error).message).not.toContain(TYPED);
      expect((refusal as Error).message).not.toContain("drop table");
    },
  );

  it("accepts a slug of 63 characters, the longest label the table allows", () => {
    const slug = "a".repeat(63);

    expect(
      parsePlatformArguments(argvOf("test", "suspend", slug)).command,
    ).toEqual({
      kind: "suspend",
      slug,
    });
  });
});

interface SentText {
  readonly text: string;
  readonly values: readonly unknown[];
}

const recordingTag = (
  strings: TemplateStringsArray,
  ...values: unknown[]
): SentText => ({
  text: strings.join("?").replace(/\s+/g, " ").trim(),
  values,
});

const DATABASE = "lemn_conf_m23_test";

describe("the statement of a status change", () => {
  const suspend = changeStatusStatement(recordingTag, {
    expectedDatabase: DATABASE,
    slug: "acme",
    rule: SUSPENSION,
  });

  it("locks the row, decides and writes in one statement, and writes only status", () => {
    expect(suspend.text).toContain("for update");
    expect(suspend.text.match(/\bupdate organizations\b/g)).toHaveLength(1);
    expect(suspend.text.match(/\bset\b/g)).toEqual(["set"]);
    expect(suspend.text).toContain("set status = ?::text");
    expect(suspend.text).not.toMatch(
      /\bdelete\b|\binsert\b|\btruncate\b|\bon conflict\b/,
    );
  });

  it("carries the database name as a condition of the row it locks, and answers it beside the row", () => {
    expect(suspend.text).toContain(
      "where slug = ?::text and current_database()::text = ?::text for update",
    );
    expect(suspend.text).toContain(
      "select (current_database()::text = ?::text) as is_expected_database",
    );
  });

  it("binds the slug, the name and the rule, in the order of the text, and nothing else", () => {
    expect(suspend.values).toEqual([
      "acme",
      DATABASE,
      true,
      true,
      "suspended",
      "active",
      "suspended",
      DATABASE,
    ]);
  });

  it("does not test status in the update's own where, which would read the statement's older snapshot", () => {
    const update = suspend.text.slice(
      suspend.text.indexOf("update organizations"),
    );

    expect(update.slice(0, update.indexOf("returning"))).not.toContain(
      "o.status",
    );
  });

  it("refuses the fallback and a non-manufacturer on suspend before it looks at the status, and not on reactivate", () => {
    const reactivate = changeStatusStatement(recordingTag, {
      expectedDatabase: DATABASE,
      slug: "acme",
      rule: REACTIVATION,
    });

    expect(suspend.text.indexOf("'refused-fallback'")).toBeLessThan(
      suspend.text.indexOf("'already'"),
    );
    expect(suspend.values.slice(2, 4)).toEqual([true, true]);
    expect(reactivate.values).toEqual([
      "acme",
      DATABASE,
      false,
      false,
      "active",
      "suspended",
      "active",
      DATABASE,
    ]);
  });

  it("never interpolates the slug into its text", () => {
    const hostile = changeStatusStatement(recordingTag, {
      expectedDatabase: DATABASE,
      slug: "x'; drop table organizations; --",
      rule: SUSPENSION,
    });

    expect(hostile.text).not.toContain("drop table");
    expect(hostile.text).toBe(suspend.text);
  });
});

describe("the statement of a listing", () => {
  it("puts the database condition in the join, reads only organizations and writes nothing", () => {
    const { text, values } = listOrganizationsStatement(recordingTag, DATABASE);

    expect(text).toContain(
      "left join organizations o on current_database()::text = ?::text",
    );
    expect(values).toEqual([DATABASE, DATABASE]);
    expect(text).not.toMatch(/\b(update|insert|delete)\b/);
  });
});

describe("the statements of expire-signups (plan D8)", () => {
  const [guard, before, prune, after] = expireSignUpsStatements(
    recordingTag,
    DATABASE,
  );

  it("is the nightly prune's own statement, built by its own builder, between two counts", () => {
    expect(prune).toEqual(pruneExpiredSignUpsStatement(recordingTag));
    expect(before).toEqual(after);
    expect(before.text).not.toMatch(/\b(delete|update|insert)\b/);
  });

  it("opens with a guard that raises unless the server is the database the run reached", () => {
    expect(guard.text).toContain(
      "power(case when current_database()::text = ?::text then 1 else 0 end, -1)",
    );
    expect(guard.values).toEqual([DATABASE]);
  });

  it("counts rows and returns no column of one", () => {
    expect(before.text).not.toMatch(
      /\b(email|token_hash|display_name|password)/,
    );
  });
});

const ORGANIZATION: Organization = {
  id: parseOrganizationId(7),
  slug: "acme",
  kind: "manufacturer",
  displayName: "Acme",
  status: "active",
};

describe("a stranger's text, as a printed line holds it (plan D7)", () => {
  it.each([
    ["an escape sequence", "\u001b[2Jx", '"\\u001b[2Jx"'],
    ["a right-to-left override", "a\u202eb", '"a\\u202eb"'],
    ["a zero-width space", "a\u200bb", '"a\\u200bb"'],
    ["a C1 control (CSI)", "a\u009bb", '"a\\u009bb"'],
    ["a line separator", "a\u2028b", '"a\\u2028b"'],
    ["a no-break space", "a\u00a0b", '"a\\u00a0b"'],
    ["a delete character", "a\u007fb", '"a\\u007fb"'],
    [
      "a tag character beyond the basic plane",
      "a\u{e0041}b",
      '"a\\udb40\\udc41b"',
    ],
    ["a lone surrogate", "a\ud800b", '"a\\ud800b"'],
    ["a newline", "a\nb", '"a\\nb"'],
    ["a quote and a backslash", 'a"\\b', '"a\\"\\\\b"'],
  ])("escapes %s", (_name, text, quoted) => {
    expect(quoteStrangerText(text)).toBe(quoted);
  });

  it("keeps printable text as it is: Cyrillic, a plain space and an emoji", () => {
    expect(quoteStrangerText("Кухня 😀")).toBe('"Кухня 😀"');
  });

  it("leaves no character outside printable text in the output, for any one UTF-16 unit", () => {
    const unprintable = /[^ ]*[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/u;
    const leaks: number[] = [];
    for (let unit = 0; unit <= 0xffff; unit += 1) {
      const printed = quoteStrangerText(String.fromCharCode(unit)).replaceAll(
        " ",
        "",
      );
      if (unprintable.test(printed)) leaks.push(unit);
    }

    expect(leaks).toEqual([]);
  });
});

describe("what the command prints", () => {
  const say = (result: PlatformResult): string[] =>
    describePlatformResult(result, DATABASE);

  it("starts every line of every result with the command and the database reached", () => {
    const results: PlatformResult[] = [
      {
        kind: "listed",
        organizations: [{ ...ORGANIZATION, isFallback: false }],
      },
      {
        kind: "changed",
        action: "suspend",
        organization: ORGANIZATION,
        statusAfter: "suspended",
      },
      { kind: "unchanged", action: "reactivate", organization: ORGANIZATION },
      {
        kind: "refused",
        action: "suspend",
        reason: "fallback",
        organization: ORGANIZATION,
      },
      { kind: "refused", action: "list", reason: "wrong-database" },
      {
        kind: "signups-pruned",
        before: { live: 1, expired: 2, consumed: 3 },
        removed: 2,
        after: { live: 1, expired: 0, consumed: 3 },
      },
    ];

    for (const result of results) {
      for (const line of say(result))
        expect(line).toMatch(/^\[platform-org\] lemn_conf_m23_test: /);
    }
  });

  it("says after a change that servers follow in about half a minute, never a figure it cannot promise", () => {
    const lines = say({
      kind: "changed",
      action: "suspend",
      organization: ORGANIZATION,
      statusAfter: "suspended",
    });

    expect(lines[0]).toContain(
      'suspended organization 7 acme "Acme": active -> suspended.',
    );
    expect(lines[1]).toContain("usually within about half a minute");
    expect(lines.join("\n")).not.toMatch(/\b30\b/);
  });

  it("says nothing of following after a repeat that wrote nothing", () => {
    const lines = say({
      kind: "unchanged",
      action: "suspend",
      organization: ORGANIZATION,
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("is already suspended; nothing was written.");
  });

  it("prints a display name of escape codes as an escaped string, on one line", () => {
    const lines = say({
      kind: "listed",
      organizations: [
        {
          ...ORGANIZATION,
          displayName: "\u001b]0;pwned\u0007\u202e",
          isFallback: true,
        },
      ],
    });

    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('fallback "\\u001b]0;pwned\\u0007\\u202e"');
    for (const line of lines)
      expect(line).toMatch(/^[\p{L}\p{N}\p{P}\p{S} ]+$/u);
  });

  it("prints counts and nothing of a sign-up row", () => {
    const [line] = say({
      kind: "signups-pruned",
      before: { live: 2, expired: 3, consumed: 1 },
      removed: 3,
      after: { live: 2, expired: 0, consumed: 1 },
    });

    expect(line).toContain(
      "before live 2, expired 3, consumed 1; removed 3; after live 2, expired 0, consumed 1.",
    );
  });

  it("prints a failure by its name and message when it is this package's, and by its type when it is not", () => {
    const unknown = new PlatformOutcomeUnknownError("not known");

    expect(describePlatformFailure(unknown)).toBe(
      "[platform-org] PlatformOutcomeUnknownError: not known",
    );
    expect(
      describePlatformFailure(new TypeError("postgres://u:SECRET-1@h/d")),
    ).toBe("[platform-org] the command failed with an unexpected TypeError.");
    expect(
      markersFoundOn(describePlatformFailure(new TypeError("FAKEPASSWORD_8B"))),
    ).toEqual([]);
  });
});
