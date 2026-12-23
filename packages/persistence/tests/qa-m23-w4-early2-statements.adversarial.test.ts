import { isStorableText } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import { consumeSignUpStatement } from "../src/provisioning-consume-statement.js";
import {
  INSERT_COLUMNS,
  holdNameStatements,
  isNameHeldStatement,
  pruneExpiredSignUpsStatement,
} from "../src/provisioning-sign-up-store-statements.js";
import {
  CONSUMED_SIGN_UP_KEPT_DAYS,
  SIGN_UP_LIFETIME_HOURS,
} from "../src/provisioning-sign-up-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import { liveSignUpGuardStatement } from "../src/provisioning-sign-up-statements.js";
import { grantsOfDecisionTwo } from "./support/qa-m23-w4-early-support.js";
import {
  PHC_PASSWORD_HASH,
  REFERENCE_NOW,
  SIGN_UP_COLUMNS,
  flatText,
  predicateHolds,
  publicGrantsOnSignUps,
  signUpColumnsNamedIn,
  tokenHashOf,
  updatedColumnsOf,
} from "./support/qa-m23-w4-early2-support.js";
import {
  recordedStatement,
  statementsBuiltUnder,
} from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * M23 W4 early stores, adversarial: the public store's statements against decision 6's grants, the consume statement
 * against decision 2's, and the sign-up row's clock as the statements read it. Text only: whether a database grants or
 * schedules anything is the privilege test and the probes.
 */
const SIGN_UP: NewSignUp = {
  id: "signUpIdForTheTest000",
  tokenHash: tokenHashOf("token-hash-sentinel"),
  slug: "acme",
  displayName: "Acme",
  email: "owner@acme.example.test",
  emailNormalForm: "owner@acme.example.test",
  passwordHash: PHC_PASSWORD_HASH,
  locales: ["ro", "ru"],
  defaultLocale: "ro",
  consentVersion: "1.0",
};

const publicGrants = publicGrantsOnSignUps();
const provisioningRow = grantsOfDecisionTwo().get("organization_signups");

function publicStatements(): Record<string, RecordedStatement> {
  const [deleteExpired, insert] = holdNameStatements(
    recordedStatement,
    SIGN_UP,
  );
  return {
    "hold: delete the expired": deleteExpired,
    "hold: insert unless held": insert,
    "is the name held": isNameHeldStatement(recordedStatement, "acme"),
    prune: pruneExpiredSignUpsStatement(recordedStatement),
  };
}

describe("decision 6's grants, read from the decision", () => {
  it("are an insert of the eleven columns, a select of three, and delete", () => {
    expect(publicGrants.insert).toEqual([...INSERT_COLUMNS]);
    expect(publicGrants.select).toEqual(["slug", "expires_at", "consumed_at"]);
    expect(publicGrants.canDelete).toBe(true);
  });
});

describe("the public statements against those grants, in every clause", () => {
  it.each(Object.entries(publicStatements()))(
    "%s: names no column to read but the three granted, in where, returning, conflict or subselect",
    (_name, statement) => {
      const { read } = signUpColumnsNamedIn(statement.text);

      expect(
        read.filter((column) => !publicGrants.select.includes(column)),
      ).toEqual([]);
    },
  );

  it("writes only granted columns in the one insert, and no other statement writes", () => {
    const [, insert] = holdNameStatements(recordedStatement, SIGN_UP);
    const { written } = signUpColumnsNamedIn(insert.text);

    expect(written).toEqual(publicGrants.insert);
    for (const [name, statement] of Object.entries(publicStatements())) {
      if (name === "hold: insert unless held") continue;
      expect(signUpColumnsNamedIn(statement.text).written, name).toEqual([]);
      expect(flatText(statement.text), name).not.toMatch(/\b(update|insert)\b/);
    }
  });

  it("leaves no granted column unused: each of the three select columns and the delete is used, and the insert uses all eleven", () => {
    const statements = Object.values(publicStatements());
    const read = new Set(
      statements.flatMap(({ text }) => signUpColumnsNamedIn(text).read),
    );

    expect([...read].sort()).toEqual([...publicGrants.select].sort());
    expect(
      statements.filter(({ text }) => /\bdelete from\b/.test(flatText(text))),
    ).toHaveLength(2);
  });

  it("returns only the slug, in a count, and never a row's other columns, a token hash or an id", () => {
    for (const statement of Object.values(publicStatements())) {
      const text = flatText(statement.text);
      const returned = [...text.matchAll(/returning ([a-z_*, ]+)/g)].map(
        (found) => found[1]?.trim(),
      );

      for (const item of returned) expect(item).toBe("slug");
      expect(text).not.toMatch(/returning \*|select \*|\bon conflict\b/);
    }
  });

  it("holds no organization, no policy and no context: it names no tenant table", () => {
    for (const statement of Object.values(publicStatements())) {
      const tables = [
        ...flatText(statement.text).matchAll(
          /\b(?:from|into|join|update)\s+([a-z_]+)/g,
        ),
      ].map((found) => found[1]);

      expect(
        tables.filter(
          (table) =>
            table !== "organization_signups" &&
            table !== "stored" &&
            table !== "removed",
        ),
      ).toEqual([]);
    }
  });

  it("binds every value of the row that no process rule judges, and a hostile value there is a value", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "binary", maxLength: 60 }).filter(isStorableText),
        (hostile) => {
          const reference = holdNameStatements(recordedStatement, SIGN_UP).map(
            ({ text }) => text,
          );
          const hostileStatements = holdNameStatements(recordedStatement, {
            ...SIGN_UP,
            displayName: hostile,
            email: hostile,
            emailNormalForm: hostile,
            passwordHash: hostile,
            consentVersion: hostile,
            defaultLocale: hostile,
            locales: [hostile],
          });

          expect(hostileStatements.map(({ text }) => text)).toEqual(reference);
          expect(hostileStatements[1].values).toContain(hostile);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("refuses a hostile value in a field a process rule judges, before any statement is made, and the refusal carries no value", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "binary", minLength: 1, maxLength: 60 }),
        fc.constantFrom("slug", "tokenHash", "id", "locales"),
        (hostile, field) => {
          const marked = `HOSTILE-${hostile}`;
          const row: NewSignUp =
            field === "locales"
              ? { ...SIGN_UP, locales: [marked, marked] }
              : { ...SIGN_UP, [field]: marked };
          let message = "";

          expect(() => {
            try {
              holdNameStatements(recordedStatement, row);
            } catch (failure) {
              message = failure instanceof Error ? failure.message : "";
              throw failure;
            }
          }).toThrow(RangeError);

          expect(message).not.toContain("HOSTILE-");
        },
      ),
      { numRuns: 300 },
    );
  });

  it("refuses an id that is not 21 characters before any statement is made, so the delete is never sent without its insert", () => {
    for (const id of ["", "short", `${"a".repeat(20)}\n`, "a".repeat(22)]) {
      expect(() =>
        holdNameStatements(recordedStatement, { ...SIGN_UP, id }),
      ).toThrow(RangeError);
    }
  });
});

describe("the consume statement against the provisioning role's grants and decision 6's erase", () => {
  async function consume(): Promise<RecordedStatement> {
    const [statement] = await statementsBuiltUnder(
      parseOrganizationId(424_242),
      (scope) => [consumeSignUpStatement(scope, { signUpId: SIGN_UP.id })],
    );
    if (statement === undefined) throw new Error("no statement");
    return statement;
  }

  it("sets exactly the five columns decision 2 grants UPDATE on, and reads only granted columns", async () => {
    const statement = await consume();
    const granted = provisioningRow?.get("UPDATE") ?? [];
    const selectable = provisioningRow?.get("SELECT") ?? [];

    expect(updatedColumnsOf(statement.text).sort()).toEqual(
      [...granted].sort(),
    );
    const where = flatText(statement.text).split(" where ")[1] ?? "";
    const read = [...where.matchAll(/\b[a-z_]+\b/g)]
      .map((found) => found[0])
      .filter((word) => (SIGN_UP_COLUMNS as readonly string[]).includes(word));
    expect(read.filter((column) => !selectable.includes(column))).toEqual([]);
  });

  it("erases the address, its normal form and the hash to null, and sets the time and the organization", async () => {
    const text = flatText((await consume()).text);

    for (const column of ["email", "email_normal_form", "password_hash"]) {
      expect(text).toContain(`${column} = null`);
    }
    expect(text).toContain("consumed_at = now()");
    expect(text).toMatch(/organization_id = \?::bigint/);
    expect(text).not.toMatch(/returning|from |select /);
  });

  it("matches only a row that is not consumed, so a second run cannot move a consumed row to another organization", async () => {
    const text = flatText((await consume()).text);

    expect(text).toMatch(/where id = \?::text and consumed_at is null$/);
  });

  it("keeps, in a consumed row, exactly what decision 6 lets it keep, and names it: the id, the token hash, the slug, the display name, the languages, the consent version and the expiry", async () => {
    const erased = updatedColumnsOf((await consume()).text);
    const kept = SIGN_UP_COLUMNS.filter((column) => !erased.includes(column));

    expect(kept).toEqual([
      "id",
      "token_hash",
      "slug",
      "display_name",
      "locales",
      "default_locale",
      "consent_version",
      "expires_at",
      "created_at",
    ]);
  });
});

describe("the sign-up row's clock, in the statements that read it", () => {
  const [deleteExpired, insert] = holdNameStatements(
    recordedStatement,
    SIGN_UP,
  );
  const textOf = (statement: RecordedStatement | undefined): string =>
    flatText(statement?.text ?? "");

  /** The conjunction that follows `consumed_at is null` in a statement, up to the next closing parenthesis or end. */
  function predicateAfterSlug(text: string, from: string): string {
    const found = new RegExp(
      `${from}slug = \\?::text and (consumed_at is null and expires_at (?:>|<=) now\\(\\))`,
    ).exec(text);
    if (found?.[1] === undefined) throw new Error(`no predicate in ${text}`);
    return found[1];
  }

  const LIVE = "consumed_at is null and expires_at > now()";
  const DELETABLE = "consumed_at is null and expires_at <= now()";

  it("is one predicate for 'live' everywhere: the hold's guard, the held question and the provisioning guard", async () => {
    const holdGuard = predicateAfterSlug(
      textOf(insert),
      "where not exists \\( select 1 from organization_signups where ",
    );
    const held = predicateAfterSlug(
      textOf(isNameHeldStatement(recordedStatement, "acme")),
      "where ",
    );
    const [guardStatement] = await statementsBuiltUnder(
      parseOrganizationId(424_242),
      (scope) => [liveSignUpGuardStatement(scope, { signUpId: SIGN_UP.id })],
    );
    const guard = flatText(guardStatement?.text ?? "");

    expect(holdGuard).toBe(LIVE);
    expect(held).toBe(LIVE);
    expect(guard).toContain(`where id = ?::text and ${LIVE} for update`);
  });

  it("is the complement for the delete that frees a name: `<=` where live is `>`, so no row is both", () => {
    expect(predicateAfterSlug(textOf(deleteExpired), "where ")).toBe(DELETABLE);
  });

  it("holds for every unconsumed row with an expiry: at the instant, a millisecond before and a millisecond after, exactly one of live and deletable", () => {
    fc.assert(
      fc.property(fc.integer({ min: -3, max: 3 }), (offset) => {
        const row = { consumedAt: null, expiresAt: REFERENCE_NOW + offset };

        expect(predicateHolds(LIVE, row)).not.toBe(
          predicateHolds(DELETABLE, row),
        );
        expect(predicateHolds(LIVE, row)).toBe(offset > 0);
      }),
    );
  });

  it("holds for no consumed row: it is neither live nor deletable by the hold, whatever its expiry", () => {
    for (const expiresAt of [
      REFERENCE_NOW - 1,
      REFERENCE_NOW,
      REFERENCE_NOW + 1,
      null,
    ]) {
      const row = { consumedAt: REFERENCE_NOW - 5, expiresAt };

      expect(predicateHolds(LIVE, row)).toBe(false);
      expect(predicateHolds(DELETABLE, row)).toBe(false);
    }
  });

  it("leaves an unconsumed row with no expiry neither live nor deletable: it would hold its name for ever, so the table must say `expires_at not null`", () => {
    const immortal = { consumedAt: null, expiresAt: null };

    expect(predicateHolds(LIVE, immortal)).toBe(false);
    expect(predicateHolds(DELETABLE, immortal)).toBe(false);
  });

  it("stores the expiry as now() plus the day, with both read from one clock, in a statement that runs in the same transaction as the delete", () => {
    expect(textOf(insert)).toContain("now() + (?::int * interval '1 hour')");
    expect(insert.values).toContain(SIGN_UP_LIFETIME_HOURS);
    expect(SIGN_UP_LIFETIME_HOURS).toBe(24);
    expect(holdNameStatements(recordedStatement, SIGN_UP)).toHaveLength(2);
  });

  it("prunes a consumed row from seven days after its consumption, and an unconsumed one from its expiry, and keeps anything younger", () => {
    const prune = pruneExpiredSignUpsStatement(recordedStatement);
    const text = flatText(prune.text);
    const day = 86_400_000;

    expect(text).toContain("(consumed_at is null and expires_at <= now())");
    expect(text).toContain(
      "consumed_at is not null and consumed_at <= now() - (?::int * interval '1 hour')",
    );
    expect(prune.values).toEqual([CONSUMED_SIGN_UP_KEPT_DAYS * 24]);
    for (const offset of [-1, 0, 1]) {
      const consumedAt =
        REFERENCE_NOW - CONSUMED_SIGN_UP_KEPT_DAYS * day + offset;
      expect(
        consumedAt <= REFERENCE_NOW - CONSUMED_SIGN_UP_KEPT_DAYS * day,
      ).toBe(offset <= 0);
    }
  });

  it("counts the retention of a consumed row in hours, as an `interval '1 hour'`: seven of the day's twenty-four hours each, never a calendar day in the session's time zone (finding 9, fixed)", () => {
    const prune = flatText(
      pruneExpiredSignUpsStatement(recordedStatement).text,
    );

    expect(prune).toContain("interval '1 hour'");
    expect(prune).not.toContain("interval '1 day'");
    expect(textOf(insert)).toContain("interval '1 hour'");
  });
});
