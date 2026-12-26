import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  readableSettingsOf,
  requireValidOrganizationSettings,
} from "../src/organization-settings.js";
import type { UncheckedOrganizationSettings } from "../src/organization-settings.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import { readOrganizationSettingsStatement } from "../src/organization-settings-statements.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { readRepositoryFile } from "./support/m18-runbook-text.js";
import {
  SECTION_5,
  codePointLength,
  rowArbitrary,
  storeAcceptsRow,
  tableAcceptsLocales,
  tableAcceptsRow,
} from "./support/qa-m23-w2-s2-row-model.js";
import type { RowFields } from "./support/qa-m23-w2-s2-row-model.js";

/**
 * M23 W2 S2, adversarial QA of the shape rule (`readableSettingsOf`, `requireValidOrganizationSettings`) against an
 * independent model of section 5, and of section 5's own last line. What the developer's `organization-settings.test.ts`
 * lacks: generated rows on both sides of every line, the exhaustive check of the locale line, and shapes a JSON row can
 * never have but a fake's seed can (sparse, proxied, frozen, array-like).
 *
 * The ruling holds throughout: a well-formed two-letter code the platform does not know is accepted, and the store may be
 * stricter than the table (a duplicate).
 */
const PLAN_PATH = "docs/milestones/M23-W2-settings-and-languages-plan.md";

function section5Sql(): string {
  const plan = readRepositoryFile(PLAN_PATH);
  const start = plan.indexOf("## 5. Migration `0057`");
  const fenceStart = plan.indexOf("```sql", start);
  const fenceEnd = plan.indexOf("```", fenceStart + 6);
  expect(start, "section 5 of the plan").toBeGreaterThanOrEqual(0);
  return plan.slice(fenceStart + 6, fenceEnd);
}

describe("the model is section 5, read from the plan's own SQL (a drift in either is found here)", () => {
  const sql = section5Sql();

  it("holds the locale bounds, joined pattern and length line the model uses", () => {
    expect(sql).toContain(
      `cardinality(locales) between ${String(SECTION_5.localeCount.least)} and ${String(SECTION_5.localeCount.most)}`,
    );
    expect(sql).toContain(`~ '${SECTION_5.joinedPattern}'`);
    expect(sql).toContain(
      `char_length(array_to_string(locales, ',')) = ${String(SECTION_5.joinedLengthFactor)} * cardinality(locales) - ${String(SECTION_5.joinedLengthOffset)}`,
    );
    expect(sql).toContain("array_position(locales, null) is null");
  });

  it("holds the name and address bounds the model uses, and the default rule", () => {
    expect(sql).toContain(
      `char_length(display_name) between ${String(SECTION_5.displayName.least)} and ${String(SECTION_5.displayName.most)}`,
    );
    expect(sql).toContain(
      `char_length(notification_address) between ${String(SECTION_5.notificationAddress.least)} and ${String(SECTION_5.notificationAddress.most)}`,
    );
    expect(sql).toContain("check (default_locale = any (locales))");
  });

  it("is a statement over exactly the columns section 5 creates, none invented and none left out", async () => {
    const created = [
      ...sql
        .slice(sql.indexOf("create table"), sql.indexOf(");"))
        .matchAll(/^ {2}([a-z_]+) (?:bigint|text|boolean)/gm),
    ].map((match) => match[1] ?? "");
    const [statement] = await statementsBuiltUnder(
      parseOrganizationId(7),
      (scope) => [readOrganizationSettingsStatement(scope)],
    );
    const selected = [
      ...(statement?.text ?? "").matchAll(/\bs\.([a-z_]+)/g),
    ].map((match) => match[1] ?? "");

    expect(created).toHaveLength(8);
    expect(created).toContain("organization_id");
    expect(new Set(selected)).toEqual(new Set(created));
    expect(statement?.text).toContain("from organization_settings s");
  });
});

describe("section 5's last line, over every array of 1 to 3 elements built from the tricky alphabet", () => {
  const ALPHABET: readonly (string | null)[] = [
    "ro",
    "ru",
    "xx",
    "",
    "r",
    "ron",
    "RO",
    "ro,ru",
    "r,",
    ",",
    ",ru",
    "ro\n",
    "a,b,c",
    "ｒｏ",
    "é",
    null,
  ];
  const NEEDS_NO_COMMA = /^[a-z]{2}$/;

  function everyArrayUpTo(length: number): (string | null)[][] {
    let layer: (string | null)[][] = [[]];
    const all: (string | null)[][] = [];
    for (let size = 1; size <= length; size += 1) {
      layer = layer.flatMap((prefix) =>
        ALPHABET.map((element) => [...prefix, element]),
      );
      all.push(...layer);
    }
    return all;
  }

  const arrays = everyArrayUpTo(3);

  it("sweeps a space big enough to hold every element shape in every position", () => {
    expect(arrays).toHaveLength(16 + 256 + 4096);
  });

  it("makes the table admit an array exactly when every element is two lower-case letters: no element can hold two codes", () => {
    const disagreements = arrays.filter((locales) => {
      const intended = locales.every(
        (element) => element !== null && NEEDS_NO_COMMA.test(element),
      );
      return tableAcceptsLocales(locales) !== intended;
    });

    expect(disagreements).toEqual([]);
  });

  it("is needed: without the line the table admits arrays with an element that holds a comma, and only those", () => {
    const admittedWithoutIt = arrays.filter(
      (locales) =>
        tableAcceptsLocales(locales, false) && !tableAcceptsLocales(locales),
    );

    expect(admittedWithoutIt.length).toBeGreaterThan(0);
    expect(admittedWithoutIt).toContainEqual(["ro,ru"]);
    for (const locales of admittedWithoutIt) {
      expect(locales.some((element) => element?.includes(",") === true)).toBe(
        true,
      );
    }
  });

  it("is what the store's code reads: the shape rule agrees with the model on every one of these arrays (distinct or not)", () => {
    const wrong = arrays.filter((locales) => {
      const first = locales[0] ?? "ro";
      const row: RowFields = {
        locales,
        defaultLocale: first,
        displayName: "A",
        notificationAddress: null,
        usesDeploymentNotificationAddress: false,
        usesDeploymentShopPhone: false,
        usesDeploymentOrigin: false,
      };
      return (
        (readableSettingsOf(row as UncheckedOrganizationSettings) !==
          "unreadable") !==
        storeAcceptsRow(row)
      );
    });

    expect(wrong).toEqual([]);
  });

  it("holds beyond three: 4 to 8 elements built from valid codes are admitted exactly while the count is 8 or fewer and distinct", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.constantFrom(
            "ro",
            "ru",
            "xx",
            "de",
            "en",
            "fr",
            "it",
            "es",
            "pl",
            "nl",
            "ab",
          ),
          {
            minLength: 1,
            maxLength: 10,
          },
        ),
        (locales) => {
          const row: RowFields = {
            locales,
            defaultLocale: locales[0],
            displayName: "A",
            notificationAddress: null,
            usesDeploymentNotificationAddress: false,
            usesDeploymentShopPhone: false,
            usesDeploymentOrigin: false,
          };
          const expected =
            locales.length <= 8 && new Set(locales).size === locales.length;
          expect(
            readableSettingsOf(row as UncheckedOrganizationSettings) !==
              "unreadable",
          ).toBe(expected);
        },
      ),
      { seed: 20_261_223, numRuns: 1500 },
    );
  });
});

describe("generated rows: the shape rule against the model of section 5, field by field", () => {
  const OPTIONS = { seed: 20_261_223, numRuns: 6000 } as const;

  it("accepts exactly the rows the model accepts, and refuses without throwing", () => {
    fc.assert(
      fc.property(rowArbitrary, (row) => {
        const answer = readableSettingsOf(row as UncheckedOrganizationSettings);

        expect(answer !== "unreadable").toBe(storeAcceptsRow(row));
      }),
      OPTIONS,
    );
  });

  it("refuses to hold, by throwing, exactly the rows it refuses to read (one rule, two entrances)", () => {
    fc.assert(
      fc.property(rowArbitrary, (row) => {
        let holds = true;
        try {
          requireValidOrganizationSettings(
            row as UncheckedOrganizationSettings,
          );
        } catch {
          holds = false;
        }

        expect(holds).toBe(storeAcceptsRow(row));
      }),
      OPTIONS,
    );
  });

  it("answers a row it accepts field for field, with a locales list that is a new array", () => {
    fc.assert(
      fc.property(rowArbitrary, (row) => {
        const answer = readableSettingsOf(row as UncheckedOrganizationSettings);
        if (answer === "unreadable") return;

        expect(answer).toEqual({
          locales: row.locales,
          defaultLocale: row.defaultLocale,
          displayName: row.displayName,
          notificationAddress: row.notificationAddress,
          usesDeploymentNotificationAddress:
            row.usesDeploymentNotificationAddress,
          usesDeploymentShopPhone: row.usesDeploymentShopPhone,
          usesDeploymentOrigin: row.usesDeploymentOrigin,
        });
        expect(answer.locales).not.toBe(row.locales);
      }),
      OPTIONS,
    );
  });

  it("never admits a row the table itself would refuse (the store may be stricter, never looser)", () => {
    fc.assert(
      fc.property(rowArbitrary, (row) => {
        if (
          readableSettingsOf(row as UncheckedOrganizationSettings) !==
          "unreadable"
        ) {
          expect(tableAcceptsRow(row)).toBe(true);
        }
      }),
      OPTIONS,
    );
  });

  it("reaches both outcomes in volume, so an agreement of two constants cannot pass", () => {
    const outcomes = fc
      .sample(rowArbitrary, { seed: 7, numRuns: 4000 })
      .map((row) => storeAcceptsRow(row));
    const accepted = outcomes.filter(Boolean).length;

    expect(accepted).toBeGreaterThan(100);
    expect(outcomes.length - accepted).toBeGreaterThan(200);
  });
});

describe("text lengths are counted in characters, never in UTF-16 units, at every bound", () => {
  const VALID = {
    locales: ["ro"],
    defaultLocale: "ro",
    displayName: "A",
    notificationAddress: null,
    usesDeploymentNotificationAddress: false,
    usesDeploymentShopPhone: false,
    usesDeploymentOrigin: false,
  } as const;
  const READABLE = (fields: Partial<UncheckedOrganizationSettings>): boolean =>
    readableSettingsOf({ ...VALID, ...fields }) !== "unreadable";

  it.each([
    ["a combining mark counts as its own character", "e\u0301".repeat(60), 120],
    [
      "a family emoji is five characters, not one",
      "\u{1F468}\u200d\u{1F469}\u200d\u{1F467}".repeat(24),
      120,
    ],
    ["a zero-width joiner counts", "\u200d".repeat(120), 120],
    [
      "a name of only spaces is a name (the table counts characters)",
      " ".repeat(3),
      3,
    ],
    ["a name of one tab", "\t", 1],
    ["the last code point", "\u{10FFFF}".repeat(120), 120],
  ])("%s", (_name, text, expectedLength) => {
    expect(codePointLength(text)).toBe(expectedLength);
    expect(READABLE({ displayName: text })).toBe(expectedLength <= 120);
    expect(READABLE({ displayName: `${text}x` })).toBe(
      expectedLength + 1 <= 120,
    );
  });

  it("refuses one character beyond 120 and holds 120 whatever their width", () => {
    for (const unit of ["a", "ж", "\u{1F600}", "e\u0301"]) {
      expect(
        READABLE({ displayName: unit.repeat(120 / codePointLength(unit)) }),
      ).toBe(true);
      expect(
        READABLE({
          displayName: `${unit.repeat(120 / codePointLength(unit))}a`,
        }),
      ).toBe(false);
    }
  });

  it.each([
    ["a NUL", "\u0000"],
    ["the first half of a pair", "\ud800"],
    ["the second half of a pair", "\udc00"],
    ["the halves in the wrong order", "\udc00\ud800"],
  ])(
    "refuses a name and an address that hold %s, which no text column can",
    (_name, bad) => {
      for (const name of [bad, `a${bad}`, `${bad}a`, `a${bad}b`]) {
        expect(READABLE({ displayName: name })).toBe(false);
      }
      expect(READABLE({ notificationAddress: `a${bad}@b.example` })).toBe(
        false,
      );
    },
  );

  it("holds an address of 3 to 254 characters at the same bounds, in any width", () => {
    for (const unit of ["a", "\u{1F600}", "e\u0301"]) {
      const per = codePointLength(unit);
      const wide = (count: number): string =>
        unit.repeat(Math.floor(count / per)) + "a".repeat(count % per);
      expect(codePointLength(wide(254))).toBe(254);
      expect(READABLE({ notificationAddress: wide(2) })).toBe(false);
      expect(READABLE({ notificationAddress: wide(3) })).toBe(true);
      expect(READABLE({ notificationAddress: wide(254) })).toBe(true);
      expect(READABLE({ notificationAddress: wide(255) })).toBe(false);
    }
  });
});

describe("shapes a JSON row can never have, which a fake's seed can", () => {
  const VALID = {
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    displayName: "A",
    notificationAddress: null,
    usesDeploymentNotificationAddress: false,
    usesDeploymentShopPhone: false,
    usesDeploymentOrigin: false,
  } as const;
  const READ = (locales: unknown, defaultLocale: unknown = "ro") =>
    readableSettingsOf({ ...VALID, locales, defaultLocale });

  it("refuses array-likes: an object with indices and a length, a typed array, a Set, a string, an arguments object", () => {
    function argumentsObject(): unknown {
      // eslint-disable-next-line prefer-rest-params -- an `arguments` object is the shape under test.
      return arguments;
    }
    for (const notAnArray of [
      { 0: "ro", 1: "ru", length: 2 },
      new Uint8Array([1, 2]),
      new Set(["ro", "ru"]),
      "ro,ru",
      argumentsObject(),
      Object.assign(Object.create(Array.prototype) as object, {
        0: "ro",
        length: 1,
      }),
    ]) {
      expect(READ(notAnArray)).toBe("unreadable");
    }
  });

  it("holds a frozen array and a frozen row, and answers a list that is not frozen and not the same array", () => {
    const frozen = Object.freeze({
      ...VALID,
      locales: Object.freeze(["ro", "ru"]),
    });

    const answer = readableSettingsOf(frozen);

    expect(answer).not.toBe("unreadable");
    if (answer === "unreadable") return;
    expect(Object.isFrozen(answer)).toBe(false);
    expect(Object.isFrozen(answer.locales)).toBe(false);
    expect(answer.locales).not.toBe(frozen.locales);
    (answer.locales as string[]).push("xx");
    expect(frozen.locales).toEqual(["ro", "ru"]);
  });

  it("holds a proxied array, and answers a plain Array and a plain object, never the proxy", () => {
    const proxied = new Proxy(["ro", "ru"], {});

    const answer = readableSettingsOf({ ...VALID, locales: proxied });

    expect(answer).not.toBe("unreadable");
    if (answer === "unreadable") return;
    expect(answer.locales).not.toBe(proxied);
    expect(Object.getPrototypeOf(answer.locales)).toBe(Array.prototype);
    expect(Object.getPrototypeOf(answer)).toBe(Object.prototype);
  });

  it("holds an Array subclass and answers a plain Array", () => {
    class Languages extends Array<string> {}
    const subclass = Languages.from(["ro", "ru"]);

    const answer = readableSettingsOf({ ...VALID, locales: subclass });

    expect(answer).not.toBe("unreadable");
    if (answer === "unreadable") return;
    expect(Object.getPrototypeOf(answer.locales)).toBe(Array.prototype);
  });

  it("refuses an array with a hole, and never answers a list that holds `undefined` (the type says string)", () => {
    const withHole: unknown[] = new Array<unknown>(2);
    withHole[1] = "ro";
    const onlyHole: unknown[] = new Array<unknown>(1);

    for (const locales of [withHole, onlyHole]) {
      const answer = READ(locales);

      expect(
        answer === "unreadable" ||
          answer.locales.every((code) => typeof code === "string"),
      ).toBe(true);
    }
  });

  it("checks and keeps the same value: a field whose getter changes its answer after the checks cannot smuggle a refused value in", () => {
    const checkedReads = countReadsOfLocalesByTheChecks();
    let reads = 0;
    const flipping = {
      ...ROW_OF_VALID_FIELDS,
      get locales(): unknown {
        reads += 1;
        return reads <= checkedReads ? ["ro", "ru"] : ["RO", "ro,ru"];
      },
    };

    const answer = readableSettingsOf(flipping);

    expect(
      answer === "unreadable" ||
        answer.locales.every((code) => /^[a-z]{2}$/.test(code)),
    ).toBe(true);
  });

  it("refuses an array with an extra own property no more and no less than a plain one", () => {
    const decorated = Object.assign(["ro", "ru"], { extra: "x" });

    const answer = READ(decorated);

    expect(answer).not.toBe("unreadable");
    if (answer === "unreadable") return;
    expect(answer.locales).toEqual(["ro", "ru"]);
    expect(Object.keys(answer.locales)).toEqual(["0", "1"]);
  });

  it("does not throw on a row whose fields are all absent or hostile: it is unreadable", () => {
    const hostile = [
      {},
      { locales: Symbol("x") },
      { locales: () => ["ro"] },
      { locales: 10n },
      { locales: [Symbol("x")], defaultLocale: "ro" },
    ];
    for (const fields of hostile) {
      expect(readableSettingsOf(fields as never)).toBe("unreadable");
    }
  });
});

const ROW_OF_VALID_FIELDS = {
  defaultLocale: "ro",
  displayName: "A",
  notificationAddress: null,
  usesDeploymentNotificationAddress: false,
  usesDeploymentShopPhone: false,
  usesDeploymentOrigin: false,
} as const;

/** How many times the checks and the copy read `locales` in all, less the copy: the reads a check is made on. */
function countReadsOfLocalesByTheChecks(): number {
  let reads = 0;
  readableSettingsOf({
    ...ROW_OF_VALID_FIELDS,
    get locales(): unknown {
      reads += 1;
      return ["ro", "ru"];
    },
  });
  return reads - 1;
}
