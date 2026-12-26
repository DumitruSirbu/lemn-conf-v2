import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  withOrganizationBrand,
  type DeployedMessages,
} from "@/lib/server/translations/effective-messages";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

// M23 W2 S6, W2-8 (a display name is never parsed as ICU), asked of the build a customer is served.
//
// What `organization-brand.test.ts` lacks: every one of its translators is the DEVELOPMENT build of use-intl. Vitest's
// workers run with `--conditions development` (`process.execArgv`), so the package's `exports` map hands them
// `dist/esm/development`. `brandMessageOf` is written against a rule of `getPlainMessage` that differs between the two
// builds: development also compiles any message holding `<` or `{`; production compiles only with values or an escape pair
// (`'{`, `'}`, `'<`, `'#`, `'|`, `''`). `next start` and the Vercel build use the production build.
// A worker cannot import it, so each case runs in a plain `node` child with no conditions, which resolves `use-intl` the
// way a production bundle does; the messages are made here by the real `withOrganizationBrand`.

const FILES = { ro: roMessages, ru: ruMessages as DeployedMessages };
const LOCALES = ["ro", "ru"] as const;
type Locale = (typeof LOCALES)[number];

const NEXT_INTL_PATH = createRequire(import.meta.url).resolve("next-intl");

/** Run by a plain `node`: reads `[{locale, message}]` and answers what the production `translate("brand")` returns. */
const PRODUCTION_READER = `
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const { NEXT_INTL_PATH } = process.env;
const corePath = createRequire(NEXT_INTL_PATH).resolve("use-intl/core");
const { createTranslator } = await import(corePath);
const cases = JSON.parse(readFileSync(0, "utf8"));
const read = (locale, message) =>
  createTranslator({ locale, messages: { brand: message }, onError: () => undefined })("brand");
const probe = createTranslator({ locale: "ro", messages: { probe: "x {y}" }, onError: () => undefined })("probe");
process.stdout.write(JSON.stringify({ corePath, probe, reads: cases.map((c) => read(c.locale, c.message)) }));
`;

interface ProductionAnswer {
  readonly corePath: string;
  readonly probe: string;
  readonly reads: readonly string[];
}

function productionReadsOf(
  cases: readonly { locale: Locale; message: string }[],
): ProductionAnswer {
  const stdout = execFileSync(
    process.execPath,
    ["--input-type=module", "-e", PRODUCTION_READER],
    {
      input: JSON.stringify(cases),
      env: { ...process.env, NEXT_INTL_PATH },
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  return JSON.parse(stdout) as ProductionAnswer;
}

/** What the request catalogue holds as `brand` for `displayName`: the real function's answer. */
function brandMessageFor(locale: Locale, displayName: string): string {
  return withOrganizationBrand({
    messages: FILES[locale],
    fileBrand: FILES[locale].brand,
    displayName,
  }).brand;
}

function productionReadsOfNames(
  locale: Locale,
  names: readonly string[],
): ProductionAnswer {
  return productionReadsOf(
    names.map((name) => ({ locale, message: brandMessageFor(locale, name) })),
  );
}

const SYNTAX_HEAVY_ALPHABET = [
  "'",
  "{",
  "}",
  "<",
  ">",
  "#",
  "|",
  "/",
  ",",
  " ",
  "a",
  "я",
];

const SYNTAX_HEAVY_NAME = fc
  .array(fc.constantFrom(...SYNTAX_HEAVY_ALPHABET), {
    minLength: 1,
    maxLength: 120,
  })
  .map((characters) => characters.join(""));

const PLAN_NAMES = [
  "Acme",
  "A{b}c",
  "It's",
  "<b>x</b>",
  "#1 {n, plural, other {#}}",
  "Я".repeat(120),
  "a",
  "😀".repeat(120),
];

const NAMES_WHOSE_FIRST_SYNTAX_IS_A_GREATER_THAN = [
  "A > B {x}",
  ">a<b",
  "a>b<c",
  "A>B<C",
  "x > <y>",
  "Kitchens > Pro {x}",
];

describe("the production build of the message reader", () => {
  it("is the build under test: a message with an unfilled argument and no escape pair is returned as written", () => {
    const answer = productionReadsOf([]);

    expect(answer.corePath).toContain("/dist/esm/production/");
    expect(answer.probe).toBe("x {y}");
  });

  describe.each(LOCALES)("in %s", (locale) => {
    it("reads the plan's own names (§9) exactly, which the development build already shows", () => {
      const { reads } = productionReadsOfNames(locale, PLAN_NAMES);

      expect(reads).toEqual(PLAN_NAMES);
    });

    it("reads back a name whose first of `{ } < >` is a `>` exactly: not with a stray apostrophe before it", () => {
      const { reads } = productionReadsOfNames(
        locale,
        NAMES_WHOSE_FIRST_SYNTAX_IS_A_GREATER_THAN,
      );

      expect(reads).toEqual(NAMES_WHOSE_FIRST_SYNTAX_IS_A_GREATER_THAN);
    });

    it("reads back 3,000 seeded syntax-heavy names of 1 to 120 characters exactly", () => {
      const names = fc.sample(SYNTAX_HEAVY_NAME, {
        numRuns: 3_000,
        seed: 20_261_223,
      });

      const { reads } = productionReadsOfNames(locale, names);

      const misread = names
        .map((name, index) => ({ name, shown: reads[index] }))
        .filter(({ name, shown }) => shown !== name);
      expect(misread.slice(0, 5)).toEqual([]);
    });
  });
});
