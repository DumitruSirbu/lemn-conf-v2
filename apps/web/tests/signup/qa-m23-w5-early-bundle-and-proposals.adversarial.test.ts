import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  SUBDOMAIN_MAX_LENGTH,
  SUBDOMAIN_MIN_LENGTH,
  ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
} from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { resolveAccountFieldError } from "@/i18n/content";
import type { AccountFieldIssue, ContentTranslator } from "@/i18n/content";
import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";
import { judgeConfirmation } from "@/signup/signup-confirmation-model";
import type { ConfirmationIssue } from "@/signup/signup-confirmation-model";
import { judgeSignUp } from "@/signup/signup-form-model";
import type { SignUpFields, SignUpIssue } from "@/signup/signup-form-model";
import {
  SIGN_UP_AVAILABILITY_KEYS,
  SIGN_UP_CONFIRMATION_ERROR_KEYS,
  SIGN_UP_ERROR_KEYS,
} from "@/signup/signup-message-keys";
import proposals from "@/signup/signup-message-proposals.json";

/* eslint-disable no-restricted-syntax -- claims about the wording of the proposed Romanian: the polite forms it must not use and the letters it must spell by the rule. */
/**
 * M23 W5 early, adversarial: what a browser would load for the form model (followed by reading imports, nothing built),
 * whether every reason the model can give has a key and a proposal that takes the values it is given, and whether the
 * proposed Romanian is Romanian.
 */
const WEB_ROOT = resolve(import.meta.dirname, "../..");
const SOURCE_ROOT = join(WEB_ROOT, "src");
const DOMAIN_ROOT = resolve(WEB_ROOT, "../../packages/configurator-domain");

interface Edge {
  readonly specifier: string;
}

function valueEdgesOf(text: string): Edge[] {
  const edges: Edge[] = [];
  const statement =
    /(?:^|\n)\s*(import|export)\s+(type\s+)?([^;"']*?)\s*from\s*["']([^"']+)["']|(?:^|\n)\s*import\s*["']([^"']+)["']/g;
  for (const match of text.matchAll(statement)) {
    if (match[5] !== undefined) {
      edges.push({ specifier: match[5] });
      continue;
    }
    const isWholeTypeStatement = match[2] !== undefined;
    const names = (match[3] ?? "")
      .replace(/[{}]/g, "")
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part !== "");
    const isOnlyTypes =
      isWholeTypeStatement ||
      ((match[3] ?? "").trim().startsWith("{") &&
        names.length > 0 &&
        names.every((part) => part.startsWith("type ")));
    if (!isOnlyTypes && match[4] !== undefined) {
      edges.push({ specifier: match[4] });
    }
  }
  return edges;
}

function resolveLocal(from: string, specifier: string): string | undefined {
  const base = specifier.startsWith("@/")
    ? join(SOURCE_ROOT, specifier.slice(2))
    : specifier.startsWith(".")
      ? join(dirname(from), specifier)
      : undefined;
  if (base === undefined) return undefined;
  const bare = base.replace(/\.js$/, "");
  for (const candidate of [
    `${bare}.ts`,
    `${bare}.tsx`,
    join(bare, "index.ts"),
    base,
  ]) {
    if (/\.(?:ts|tsx)$/.test(candidate) && existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

interface Closure {
  readonly files: string[];
  readonly externals: Set<string>;
}

function closureOf(entry: string): Closure {
  const files: string[] = [];
  const externals = new Set<string>();
  const queue = [entry];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (files.includes(file)) continue;
    files.push(file);
    for (const { specifier } of valueEdgesOf(readFileSync(file, "utf8"))) {
      const local = resolveLocal(file, specifier);
      if (local !== undefined) queue.push(local);
      else if (!specifier.startsWith(".") && !specifier.startsWith("@/")) {
        externals.add(specifier);
      }
    }
  }
  return { files, externals };
}

function relative(files: readonly string[]): string[] {
  return files.map((file) => file.replace(`${SOURCE_ROOT}/`, "")).sort();
}

const MODEL = join(SOURCE_ROOT, "signup/signup-form-model.ts");
const KEYS = join(SOURCE_ROOT, "signup/signup-message-keys.ts");
const SERVER_ONLY = /["']server-only["']|["']use server["']/;
const NODE_ONLY =
  /from\s*["']node:|require\(["']node:|\bprocess\.(?:env|cwd|platform)\b|\bBuffer\./;
const SECRET_NAME =
  /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:KEY|SECRET|TOKEN|PASSWORD|URL|DSN)\b/;

describe("what a browser would load for the form model", () => {
  const model = closureOf(MODEL);

  it("is four files of this application and two packages, and nothing else: a change to that list is a decision", () => {
    expect(relative(model.files)).toEqual([
      "i18n/routing.ts",
      "mail/usable-mail-display-name.ts",
      "signup/signup-form-model.ts",
      "translations/text-characters.ts",
    ]);
    expect([...model.externals].sort()).toEqual([
      "@lemnaria/configurator-domain",
      "next-intl/routing",
    ]);
  });

  it("reaches no server-only module, no Node module, no environment read and no name of a secret, in any file it reaches", () => {
    for (const file of model.files) {
      const text = readFileSync(file, "utf8");

      expect(text, file).not.toMatch(SERVER_ONLY);
      expect(text, file).not.toMatch(NODE_ONLY);
      expect(text, file).not.toMatch(SECRET_NAME);
    }
  });

  it("reaches nothing under `lib/server`, and the name rule it asks lives outside it and imports nothing but the character classes", () => {
    const reached = relative(model.files);
    const nameRule = "mail/usable-mail-display-name.ts";

    expect(reached.filter((file) => file.startsWith("lib/server/"))).toEqual(
      [],
    );
    expect(reached).toContain(nameRule);
    expect(
      valueEdgesOf(readFileSync(join(SOURCE_ROOT, nameRule), "utf8")).map(
        ({ specifier }) => specifier,
      ),
    ).toEqual(["@/translations/text-characters"]);
  });

  it("does not reach the availability module, the adapters or the persistence package, by any value import", () => {
    const reached = relative(model.files).join("\n");

    expect(reached).not.toContain("signup-availability");
    expect(reached).not.toMatch(
      /persistence|neon|adapter|organization-directory/,
    );
    expect([...model.externals].join("\n")).not.toMatch(
      /persistence|neon|argon|pg|server-only/,
    );
  });

  it("is, for the message keys, a module with no value import at all: types only, so it adds nothing to a bundle", () => {
    expect(relative(closureOf(KEYS).files)).toEqual([
      "signup/signup-message-keys.ts",
    ]);
  });

  it("imports the domain package's root, which is everything it exports: every module of that package is reachable from the five names it takes", () => {
    const index = join(DOMAIN_ROOT, "src/index.ts");
    const domain = closureOf(index);
    const bytes = domain.files.reduce(
      (total, file) => total + statSync(file).size,
      0,
    );
    const manifest = JSON.parse(
      readFileSync(join(DOMAIN_ROOT, "package.json"), "utf8"),
    ) as { sideEffects?: unknown; dependencies?: Record<string, string> };

    expect(domain.files.length).toBeGreaterThan(100);
    expect(bytes).toBeGreaterThan(500_000);
    expect(Object.keys(manifest.dependencies ?? {})).toEqual(["zod"]);
    expect(manifest.sideEffects).toBeUndefined();
  });

  it("finds nothing in that package that a browser cannot run: no Node module, no environment read, no server-only marker", () => {
    const domain = closureOf(join(DOMAIN_ROOT, "src/index.ts"));
    const offenders = domain.files.filter((file) => {
      const text = readFileSync(file, "utf8");
      return NODE_ONLY.test(text) || SERVER_ONLY.test(text);
    });

    expect(
      offenders.map((file) => file.replace(`${DOMAIN_ROOT}/`, "")),
    ).toEqual([]);
    expect([...domain.externals].sort()).toEqual(["zod"]);
  });

  it("is not a first: client modules already import this package's root for values, so the sign-up page adds a route to a cost the account pages carry", () => {
    const clients = readdirSync(SOURCE_ROOT, { recursive: true })
      .map(String)
      .filter((path) => /\.(?:ts|tsx)$/.test(path))
      .filter((path) => {
        const text = readFileSync(join(SOURCE_ROOT, path), "utf8");
        return (
          /^\s*["']use client["']/m.test(text) &&
          valueEdgesOf(text).some(
            ({ specifier }) => specifier === "@lemnaria/configurator-domain",
          )
        );
      });

    expect(clients.length).toBeGreaterThan(20);
  });
});

describe("every reason the model can give has a key", () => {
  const VALID: SignUpFields = {
    companyName: "Acme",
    subdomain: "acme",
    email: "owner@acme.example.test",
    languages: ["ro"],
    defaultLanguage: "ro",
  };

  const PROBES: readonly Partial<SignUpFields>[] = [
    { companyName: "" },
    { companyName: "\u200b" },
    { companyName: "x".repeat(121) },
    { subdomain: "" },
    { subdomain: "admin" },
    { subdomain: "Bad Name" },
    { email: "" },
    { email: "no" },
    { email: "a\u0000@b.test" },
    { email: `${"a".repeat(260)}@b.test` },
    { languages: [] },
    { languages: ["xx"] },
    { languages: ["ru"], defaultLanguage: "ro" },
  ];

  function issuesOf(change: Partial<SignUpFields>): readonly SignUpIssue[] {
    const judgement = judgeSignUp({ ...VALID, ...change });
    return judgement.kind === "refused" ? judgement.issues : [];
  }

  const produced = PROBES.flatMap(issuesOf);
  const producedOwn = new Set(
    produced.flatMap((issue) =>
      issue.kind === "own" ? [`${issue.field}.${issue.reason}`] : [],
    ),
  );

  it("is produced by the probes below, each one of the nine, so no key is dead and the probes miss none", () => {
    expect([...producedOwn].sort()).toEqual(
      Object.keys(SIGN_UP_ERROR_KEYS).sort(),
    );
  });

  it("maps every reason any input gives to a key, for generated input as well", () => {
    fc.assert(
      fc.property(
        fc.record({
          companyName: fc.string({ unit: "binary", maxLength: 140 }),
          subdomain: fc.string({ maxLength: 45 }),
          email: fc.string({ maxLength: 30 }),
          languages: fc.array(fc.constantFrom("ro", "ru", "en", ""), {
            maxLength: 3,
          }),
          defaultLanguage: fc.constantFrom("ro", "ru", "en", ""),
        }),
        (fields) => {
          const judgement = judgeSignUp(fields);
          if (judgement.kind === "accepted") return;
          for (const issue of judgement.issues) {
            if (issue.kind === "own") {
              expect(Object.keys(SIGN_UP_ERROR_KEYS)).toContain(
                `${issue.field}.${issue.reason}`,
              );
            }
          }
        },
      ),
      { numRuns: 500 },
    );
  });

  it("gives every key a proposal, and only the proposals the keys name are the errors", () => {
    const proposed = new Set(proposals.map(({ key }) => key));

    for (const key of Object.values(SIGN_UP_ERROR_KEYS)) {
      expect(proposed.has(key), key).toBe(true);
    }
    for (const key of Object.values(SIGN_UP_AVAILABILITY_KEYS)) {
      expect(proposed.has(key), key).toBe(true);
    }
    expect(
      [...proposed].filter((key) => key.startsWith("signUp.errors.")).sort(),
    ).toEqual(Object.values(SIGN_UP_ERROR_KEYS).sort());
  });

  it("tells the address by the account forms' own messages: each code the model gives has a sentence in both catalogues, that is not the fallback, and takes the values it is given", () => {
    const accountIssues: AccountFieldIssue[] = produced.flatMap((issue) =>
      issue.kind === "account" ? [issue.issue] : [],
    );
    const seen = new Set(
      accountIssues.map(({ field, code }) => `${field}.${code}`),
    );
    const FALLBACK = "accountForm.requestFailedBody";

    expect([...seen].sort()).toEqual([
      "email.FORBIDDEN_CHARACTER",
      "email.MALFORMED",
      "email.REQUIRED",
      "email.TOO_LONG",
    ]);
    for (const [locale, messages] of [
      ["ro", ro],
      ["ru", ru],
    ] as const) {
      const translate = createTranslator({
        locale,
        messages,
        onError: (error) => {
          throw error;
        },
      }) as unknown as ContentTranslator;
      const keys: string[] = [];
      const recording = ((key: string, values?: Record<string, unknown>) => {
        keys.push(key);
        return (translate as unknown as (k: string, v?: unknown) => string)(
          key,
          values,
        );
      }) as unknown as ContentTranslator;

      for (const issue of accountIssues) {
        const text = resolveAccountFieldError(recording, issue);

        expect(text, `${locale} ${issue.field}.${issue.code}`).not.toBe("");
        expect(text).not.toMatch(/[{}]/);
      }
      expect(keys.length).toBe(accountIssues.length);
      expect(keys).not.toContain(FALLBACK);
    }
  });

  it("states the lengths its sentences take as the limits the rules use, and not as numbers of its own", () => {
    expect(SUBDOMAIN_MIN_LENGTH).toBe(3);
    expect(SUBDOMAIN_MAX_LENGTH).toBe(40);
    expect(PASSWORD_MIN_LENGTH).toBe(12);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
    expect(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH).toBe(120);
  });
});

describe("every reason the confirmation page can give has a key", () => {
  const VALID = { password: "a long enough password", hasConsented: true };
  const LINK_EMAIL = "owner@acme.example.test";
  const PROBES: readonly Partial<typeof VALID>[] = [
    { password: "" },
    { password: "short" },
    { password: "x".repeat(200) },
    { password: LINK_EMAIL },
    { hasConsented: false },
  ];
  const produced: readonly ConfirmationIssue[] = PROBES.flatMap((change) => {
    const judgement = judgeConfirmation({ ...VALID, ...change }, LINK_EMAIL);
    return judgement.kind === "refused" ? judgement.issues : [];
  });

  it("maps each own reason to a key and a proposal, and each key to a reason the probes give", () => {
    const own = new Set(
      produced.flatMap((issue) =>
        issue.kind === "own" ? [`${issue.field}.${issue.reason}`] : [],
      ),
    );
    const proposed = new Set(proposals.map(({ key }) => key));

    expect([...own].sort()).toEqual(
      Object.keys(SIGN_UP_CONFIRMATION_ERROR_KEYS).sort(),
    );
    for (const key of Object.values(SIGN_UP_CONFIRMATION_ERROR_KEYS)) {
      expect(proposed.has(key), key).toBe(true);
    }
  });

  it("tells the password by the account forms' own messages, in both catalogues, never by the fallback", () => {
    const codes = produced.flatMap((issue) =>
      issue.kind === "account" ? [issue.issue] : [],
    );

    expect(codes.map(({ field, code }) => `${field}.${code}`).sort()).toEqual([
      "password.PASSWORD_IS_EMAIL",
      "password.PASSWORD_REQUIRED",
      "password.PASSWORD_TOO_LONG",
      "password.PASSWORD_TOO_SHORT",
    ]);
    for (const [locale, messages] of [
      ["ro", ro],
      ["ru", ru],
    ] as const) {
      const translate = createTranslator({
        locale,
        messages,
        onError: (error) => {
          throw error;
        },
      }) as unknown as ContentTranslator;

      for (const issue of codes) {
        const text = resolveAccountFieldError(translate, issue);

        expect(text, `${locale} ${issue.code}`).not.toBe("");
        expect(text).not.toMatch(/[{}]/);
      }
    }
  });
});

/** What each value of a proposal is given when the text is shown: the limit its message speaks of. */
const SUPPLIED: Readonly<Record<string, Record<string, number | string>>> = {
  "signUp.subdomain.hint": {
    least: SUBDOMAIN_MIN_LENGTH,
    most: SUBDOMAIN_MAX_LENGTH,
  },
  "signUp.errors.subdomainInvalid": {
    least: SUBDOMAIN_MIN_LENGTH,
    most: SUBDOMAIN_MAX_LENGTH,
  },
  "signUp.availability.invalid": {
    least: SUBDOMAIN_MIN_LENGTH,
    most: SUBDOMAIN_MAX_LENGTH,
  },
  "signUp.confirmation.password.hint": { minimum: PASSWORD_MIN_LENGTH },
  "signUp.errors.companyNameTooLong": {
    most: ORGANIZATION_DISPLAY_NAME_MAX_LENGTH,
  },
  "signUp.mail.subject": { brand: "Acme Kitchens" },
  "signUp.mail.intro": { brand: "Acme Kitchens" },
  "signUp.mail.note": { hours: 24 },
};

function nested(
  entries: readonly { key: string; ro: string }[],
): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const { key, ro: text } of entries) {
    const parts = key.split(".");
    let node = root;
    for (const part of parts.slice(0, -1)) {
      node = (node[part] ??= {}) as Record<string, unknown>;
    }
    node[parts.slice(-1).join()] = text;
  }
  return root;
}

function translatorOf(entries: readonly { key: string; ro: string }[]) {
  return createTranslator({
    locale: "ro",
    messages: nested(entries),
    onError: (error) => {
      throw error;
    },
  }) as unknown as (
    key: string,
    values?: Record<string, number | string>,
  ) => string;
}

describe("the proposals, as the message formatter reads them", () => {
  const translate = translatorOf(proposals);

  it("every text is a message the formatter accepts, and takes exactly the values its entry lists: one fewer is an error, and the full set shows no brace", () => {
    for (const { key, values } of proposals) {
      const given = Object.fromEntries(values.map((name) => [name, 20]));

      expect(translate(key, given), key).not.toMatch(/[{}]/);
      for (const missing of values) {
        const without = Object.fromEntries(
          Object.entries(given).filter(([name]) => name !== missing),
        );
        expect(
          () => translate(key, without),
          `${key} without ${missing}`,
        ).toThrow();
      }
    }
  });

  it("has a value supplied for each value of each entry, from the rule's own limit", () => {
    for (const { key, values } of proposals) {
      expect(Object.keys(SUPPLIED[key] ?? {}).sort(), key).toEqual(
        [...values].sort(),
      );
    }
  });

  it("writes a number before `caractere` as Romanian writes it: no `de` from 1 to 19 (and from 101 to 119), `de` from 20", () => {
    const wrong: string[] = [];

    for (const { key } of proposals) {
      const supplied = SUPPLIED[key];
      if (supplied === undefined) continue;
      const text = translate(key, supplied);
      for (const match of text.matchAll(/(\d+)( de)? caractere/g)) {
        const number = Number(match[1]);
        const hundreds = number % 100;
        const needsDe = hundreds === 0 || hundreds >= 20;
        if (needsDe !== (match[2] !== undefined)) {
          wrong.push(
            `${key}: "${match[0]}" should be "${String(number)}${needsDe ? " de" : ""} caractere"`,
          );
        }
      }
    }

    expect(wrong).toEqual([]);
  });
});

describe("the mail's note, which counts hours in Romanian plural forms", () => {
  const translate = translatorOf(proposals);
  const noteFor = (hours: number) =>
    translate("signUp.mail.note", { hours }).split(" Dacă")[0];

  it.each([
    [1, "Link-ul este valabil o oră."],
    [2, "Link-ul este valabil 2 ore."],
    [19, "Link-ul este valabil 19 ore."],
    [20, "Link-ul este valabil 20 de ore."],
    [24, "Link-ul este valabil 24 de ore."],
    [101, "Link-ul este valabil 101 ore."],
    [119, "Link-ul este valabil 119 ore."],
    [120, "Link-ul este valabil 120 de ore."],
  ])("says %d hours as Romanian does", (hours, expected) => {
    expect(noteFor(hours)).toBe(expected);
  });
});

describe("the proposed Romanian, as written", () => {
  const CEDILLA = /[\u015e\u015f\u0162\u0163]/;
  const TEXTS = proposals.map(({ key, ro: text }) => [key, text] as const);

  it.each(TEXTS)(
    "%s uses comma-below letters, one space between words and no space at the ends",
    (_key, text) => {
      expect(text).not.toMatch(CEDILLA);
      expect(text).toBe(text.normalize("NFC"));
      expect(text).toBe(text.trim());
      expect(text).not.toMatch(/ {2}|\t|\n/);
    },
  );

  it.each(TEXTS)(
    "%s spells â and î by the rule: î begins or ends a word, â stands inside one",
    (_key, text) => {
      const words = text.split(/[^\p{L}-]+/u).filter((word) => word !== "");
      const misspelt = words.filter(
        (word) =>
          (/[\p{L}]î[\p{L}]/u.test(word) &&
            !/^(?:re|ne|în|prin|sub)î/i.test(word)) ||
          /^â|â$/i.test(word),
      );

      expect(misspelt).toEqual([]);
    },
  );

  it("ends each sentence of an error, a hint and the availability answers with a full stop, a label with none, and the progress texts with an ellipsis", () => {
    for (const [key, text] of TEXTS) {
      const isSentence =
        /\.(errors|hint|availability)\./.test(`.${key.slice(7)}`) ||
        key.includes(".errors.") ||
        key.endsWith(".hint") ||
        key.includes(".availability.");
      if (key.endsWith(".checking") || key.endsWith(".submitting")) {
        expect(text, key).toMatch(/…$/);
      } else if (isSentence) {
        expect(text, key).toMatch(/[.]$/);
      } else if (
        /\.(label|legend|title|submit)$/.test(key) &&
        !key.endsWith("consent.label")
      ) {
        expect(text, key).not.toMatch(/[.…]$/);
      }
    }
  });

  it("speaks to the visitor in one voice: the imperatives are the singular `tu` forms the catalogue uses, and none is the polite plural", () => {
    const politePlural =
      /\b(?:Introduceți|Alegeți|Folosiți|Adăugați|Încercați|Creați|Bifați|Aveți|Trebuie să fiți)\b/;

    for (const [key, text] of TEXTS) {
      expect(text, key).not.toMatch(politePlural);
    }
  });
});

describe("nothing reads the proposals but a test", () => {
  const REPOSITORY_ROOT = resolve(WEB_ROOT, "../..");
  const SKIPPED =
    /(?:^|\/)(?:node_modules|\.next|\.git|\.claude|dist|coverage|docs|tests)(?:\/|$)|tsbuildinfo$/;

  function filesUnder(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      if (SKIPPED.test(path.replace(`${REPOSITORY_ROOT}/`, ""))) return [];
      return entry.isDirectory() ? filesUnder(path) : [path];
    });
  }

  it("is named in no file of the repository outside the tests and the docs, but the message keys' comment", () => {
    const named = filesUnder(REPOSITORY_ROOT)
      .filter(
        (file) => !/\.(?:png|jpg|jpeg|webp|ico|woff2?|pdf|lock)$/.test(file),
      )
      .filter((file) => {
        try {
          return readFileSync(file, "utf8").includes(
            "signup-message-proposals",
          );
        } catch {
          return false;
        }
      })
      .map((file) => file.replace(`${REPOSITORY_ROOT}/`, ""))
      .sort();

    expect(named).toEqual(["apps/web/src/signup/signup-message-keys.ts"]);
  });

  it("is named in the keys module only in a comment", () => {
    const code = readFileSync(KEYS, "utf8")
      .split("\n")
      .filter(
        (line) =>
          !/^\s*\/\//.test(line) &&
          !/^\s*\*/.test(line) &&
          !/^\s*\/\*/.test(line),
      )
      .join("\n");

    expect(code).not.toContain("signup-message-proposals");
  });
});
