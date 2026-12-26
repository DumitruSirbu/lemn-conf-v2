import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  isSubdomainShape,
  judgeSubdomain,
  RESERVED_SUBDOMAINS,
} from "../../src/organization/index.js";

const RESERVED = { ok: false, code: "reserved" };
const INVALID = { ok: false, code: "invalid" };

const RESERVED_WORDS: readonly string[] =
  Object.values(RESERVED_SUBDOMAINS).flat();

/** Alternates case from an upper-case first character: "admin" becomes "AdMiN". */
function inMixedCase(word: string): string {
  return Array.from(word, (character, index) =>
    index % 2 === 0 ? character.toUpperCase() : character,
  ).join("");
}

describe("isSubdomainShape", () => {
  it.each([
    ["three characters", "abc"],
    ["forty characters", "a".repeat(40)],
    ["digits only", "123"],
    ["a digit at each end", "1ab2"],
    ["an interior hyphen", "mobila-nord"],
    ["a double hyphen in the second and third characters", "a--b"],
    ["a double hyphen in the fourth and fifth characters", "abc--d"],
    ["a reserved word, which is not a question of shape", "lemnaria"],
  ])("accepts %s", (_label, candidate) => {
    expect(isSubdomainShape(candidate)).toBe(true);
  });

  it.each([
    ["the empty string", ""],
    ["one character", "a"],
    ["two characters", "ab"],
    ["forty-one characters", "a".repeat(41)],
    ["a leading hyphen", "-abc"],
    ["a trailing hyphen", "abc-"],
    ["hyphens only", "---"],
    ["an upper-case first letter", "Mobila"],
    ["an upper-case interior letter", "moBila"],
    ["an interior space", "mobila nord"],
    ["a leading space", " mobila"],
    ["a trailing space", "mobila "],
    ["a dot", "mobila.nord"],
    ["an underscore", "mobila_nord"],
    ["a Latin letter with a diacritic", "caf\u00E9"],
    ["Cyrillic", "\u043C\u0435\u0431\u0435\u043B\u044C"],
    ["one Cyrillic letter that looks Latin", "mobil\u0430"],
    ["a full-width letter", "mobil\uFF41"],
    ["a zero-width space", "mobila\u200B"],
    ["a trailing newline", "abc\n"],
    ["a leading newline", "\nabc"],
    ["a valid label on each of two lines", "abc\nabc"],
    ["a punycode label", "xn--mobil-abc"],
    ["any double hyphen in the third and fourth characters", "ab--c"],
  ])("refuses %s", (_label, candidate) => {
    expect(isSubdomainShape(candidate)).toBe(false);
  });
});

describe("RESERVED_SUBDOMAINS", () => {
  it.each([
    ...["www", "api", "app", "admin", "staff", "signup", "mail", "platform"],
    ...["lemnaria", "test", "staging", "preview", "ro", "ru", "en"],
    ...["smtp", "imap", "pop", "ftp", "ns1", "ns2", "mx", "autodiscover"],
    ...["autoconfig", "webmail", "postmaster", "cdn", "static", "assets"],
    ...["status", "support", "help", "login", "auth", "account", "billing"],
    ...["dashboard", "internal", "cron", "demo", "dev", "localhost"],
    ...["configurator", "marketplace", "superadmin", "super-admin"],
    ...["log-in", "log-out", "signout", "sign-out", "secure", "helpdesk"],
  ])("holds %s", (word) => {
    expect(RESERVED_WORDS).toContain(word);
  });

  it("holds each word once", () => {
    expect(new Set(RESERVED_WORDS).size).toBe(RESERVED_WORDS.length);
  });

  it("holds only lower-case label characters, so the lookup can match every word", () => {
    const unmatchable = RESERVED_WORDS.filter(
      (word) => !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(word),
    );

    expect(unmatchable).toEqual([]);
  });
});

describe("judgeSubdomain", () => {
  it("accepts a free, well-shaped name and answers it unchanged", () => {
    expect(judgeSubdomain("mobila-nord")).toEqual({
      ok: true,
      slug: "mobila-nord",
    });
  });

  it.each(RESERVED_WORDS)("refuses %s as reserved in any case", (word) => {
    expect(judgeSubdomain(word)).toEqual(RESERVED);
    expect(judgeSubdomain(word.toUpperCase())).toEqual(RESERVED);
    expect(judgeSubdomain(inMixedCase(word))).toEqual(RESERVED);
  });

  it.each([
    ["a capitalised name", "Mobila"],
    ["a two-letter name that is not reserved", "ab"],
    ["the empty string", ""],
    ["a punycode label", "xn--mobil-abc"],
    ["a reserved word with a space before it", " admin"],
    ["a reserved word with a newline after it", "admin\n"],
  ])("refuses %s as invalid", (_label, candidate) => {
    expect(judgeSubdomain(candidate)).toEqual(INVALID);
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a number", 123],
    ["an array holding a reserved word", ["admin"]],
    ["an object", { slug: "mobila-nord" }],
  ])("refuses %s, which is not text, as invalid", (_label, candidate) => {
    expect(judgeSubdomain(candidate)).toEqual(INVALID);
  });

  it.each([
    ["a longer word that starts with one", "administratia"],
    ["one joined to another word", "admin-mobila"],
    ["a name every object inherits", "constructor"],
  ])("does not mistake %s for a reserved word", (_label, candidate) => {
    expect(judgeSubdomain(candidate)).toEqual({ ok: true, slug: candidate });
  });
});

describe("judgeSubdomain over arbitrary strings", () => {
  const LEAST_RUNS_PER_ANSWER = 500;
  const SHAPE_ORACLE = /^(?!..--)[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

  const labelCharacter = fc.constantFrom(
    ...Array.from("abcdefghijklmnopqrstuvwxyz0123456789-"),
  );
  const reservedInRandomCase = fc
    .constantFrom(...RESERVED_WORDS)
    .chain((word) => fc.mixedCase(fc.constant(word)));
  const candidates = fc.oneof(
    fc.string({ unit: "binary", maxLength: 60 }),
    fc.string({ unit: labelCharacter, maxLength: 45 }),
    fc.mixedCase(fc.string({ unit: labelCharacter, maxLength: 45 })),
    fc.stringMatching(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/),
    fc.stringMatching(/^[a-z0-9]{2}--[a-z0-9]{1,30}$/),
    fc.stringMatching(/^[a-z0-9]{38,43}$/),
    reservedInRandomCase,
  );

  function expectedJudgementOf(candidate: string) {
    if (RESERVED_WORDS.includes(candidate.toLowerCase())) return RESERVED;
    if (!SHAPE_ORACLE.test(candidate)) return INVALID;
    return { ok: true, slug: candidate };
  }

  it("accepts exactly the unreserved strings of the allowed shape, and reaches every answer", () => {
    const reached = { accepted: 0, reserved: 0, invalid: 0 };

    fc.assert(
      fc.property(candidates, (candidate) => {
        const judgement = judgeSubdomain(candidate);
        reached[judgement.ok ? "accepted" : judgement.code] += 1;

        expect(judgement).toEqual(expectedJudgementOf(candidate));
      }),
      { numRuns: 5000 },
    );

    expect(reached.accepted).toBeGreaterThan(LEAST_RUNS_PER_ANSWER);
    expect(reached.reserved).toBeGreaterThan(LEAST_RUNS_PER_ANSWER);
    expect(reached.invalid).toBeGreaterThan(LEAST_RUNS_PER_ANSWER);
  });
});
