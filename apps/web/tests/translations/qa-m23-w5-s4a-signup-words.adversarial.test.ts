import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  deployedTextOf,
  isEditableKey,
  keyCatalogueOf,
  DEPLOYED_KEY_LIST,
} from "@/lib/server/translations/translation-deployed";
import { isMailFamilyName } from "@/lib/server/translations/translation-mail-preview";
import ro from "@/messages/ro.json";
import {
  admitText,
  DEPLOYED_KEYS,
  isDeployedKey,
  SIGN_UP_NAMESPACE,
} from "@/translations/text-admission";

import { catalogueLeaves, SIGN_UP_NAMESPACE_NAME } from "../support/catalogues";

/**
 * M23 W5-S4a (QA), plan section 3a A1 and SU-11: no spelling of a sign-up key is a key a text may be stored under, a row
 * of the staff screen or a mail family; and the raw message files reach no client module outside the staff screen's own.
 */

const SIGN_UP_KEYS = catalogueLeaves(ro)
  .map(([key]) => key)
  .filter((key) => key.startsWith(`${SIGN_UP_NAMESPACE_NAME}.`));

function spellingsOf(key: string): string[] {
  const parts = key.split(".");
  return [
    key,
    key.toUpperCase(),
    key.toLowerCase(),
    swapCase(key),
    ` ${key}`,
    `${key} `,
    `${key}\u0000`,
    `${key}.`,
    `${key}.extra`,
    `.${key}`,
    key.replace(/\./g, "/"),
    key.replace(/\./g, ".."),
    key.replace(".", "[") + "]",
    key.normalize("NFD"),
    key.replace(/[a-z]/g, (letter) =>
      String.fromCodePoint((letter.codePointAt(0) ?? 0) + 0xfee0),
    ),
    parts.slice(0, -1).join("."),
    parts[0] ?? "",
    `${parts[0] ?? ""}.`,
    `__proto__.${key}`,
    `${parts[0] ?? ""}.__proto__`,
    `${key}.__proto__`,
    `${key}.constructor`,
  ];
}

function swapCase(text: string): string {
  return Array.from(text)
    .map((character) =>
      character === character.toLowerCase()
        ? character.toUpperCase()
        : character.toLowerCase(),
    )
    .join("");
}

const WORD_PROTOTYPE_KEYS = [
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "hasOwnProperty",
  "valueOf",
];

describe("no spelling of a sign-up key is a deployed key, an editable key or an admissible text", () => {
  it("is a sweep over every leaf of the namespace, so it is not empty", () => {
    expect(SIGN_UP_KEYS.length).toBeGreaterThanOrEqual(50);
  });

  it("holds for each of the 22 spellings of each of the namespace's leaves, except a spelling that is itself a deployed key", () => {
    const survivors: string[] = [];
    for (const key of SIGN_UP_KEYS) {
      for (const spelling of spellingsOf(key)) {
        if (DEPLOYED_KEY_LIST.includes(spelling)) continue;
        const isAdmitted = admitText({
          locale: "ro",
          key: spelling,
          text: "x",
          baseText: "x",
        }).ok;
        const isStorable =
          isDeployedKey(spelling) ||
          DEPLOYED_KEYS.has(spelling) ||
          isEditableKey(spelling) ||
          keyCatalogueOf([]).isEditableKey(spelling) ||
          (deployedTextOf("ro", spelling) !== null &&
            DEPLOYED_KEYS.has(spelling));
        if (isAdmitted || isStorable) survivors.push(spelling);
      }
    }

    expect(survivors).toEqual([]);
  });

  it.each(WORD_PROTOTYPE_KEYS)(
    "does not treat %s, alone or under the namespace, as a key",
    (name) => {
      for (const spelling of [
        name,
        `${SIGN_UP_NAMESPACE}.${name}`,
        `${SIGN_UP_NAMESPACE}.mail.${name}`,
      ]) {
        expect(isDeployedKey(spelling)).toBe(false);
        expect(isEditableKey(spelling)).toBe(false);
        expect(keyCatalogueOf([]).isEditableKey(spelling)).toBe(false);
        expect(
          admitText({ locale: "ro", key: spelling, text: "x", baseText: "x" })
            .ok,
        ).toBe(false);
      }
    },
  );

  it("holds for any text at all that begins with the namespace's name, over generated text", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (tail) => {
        const key = `${SIGN_UP_NAMESPACE}.${tail}`;

        expect(isDeployedKey(key)).toBe(false);
        expect(isEditableKey(key)).toBe(false);
        expect(
          admitText({ locale: "ro", key, text: "x", baseText: "x" }).ok,
        ).toBe(false);
      }),
      { numRuns: 300 },
    );
  });

  it("lists none of them in the keys the panel lists", () => {
    expect(
      DEPLOYED_KEY_LIST.filter((key) =>
        key.toLowerCase().startsWith(SIGN_UP_NAMESPACE.toLowerCase()),
      ),
    ).toEqual([]);
  });

  it("offers no mail family named for the sign-up mail, in any spelling of its name", () => {
    for (const name of [
      "signUp",
      "signUpMail",
      "signUp.mail",
      "signup",
      "verification",
      "signUpVerification",
      ...WORD_PROTOTYPE_KEYS,
    ]) {
      expect(isMailFamilyName(name), name).toBe(false);
    }
  });
});

describe("which client modules reach the raw message files", () => {
  const SOURCE_ROOT = resolve(import.meta.dirname, "../../src");
  /** One whole import or export statement, so that a type-only one that spans lines is read as one. */
  const STATEMENT =
    /\b(?:import|export)\s+(type\s+)?[\w$*{}\s,]*?\bfrom\s*["']([^"']+)["']|\bimport\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  const USE_CLIENT =
    /^\s*(?:(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*["']use client["']/;
  const EXTENSIONS = [".ts", ".tsx"];

  function filesBelow(folder: string): string[] {
    return readdirSync(folder, { recursive: true })
      .map(String)
      .filter(
        (name) => /\.(?:tsx?|json)$/.test(name) && !name.endsWith(".d.ts"),
      )
      .map((name) => join(folder, name));
  }

  function resolveSpecifier(
    from: string,
    specifier: string,
  ): string | undefined {
    const base = specifier.startsWith("@/")
      ? join(SOURCE_ROOT, specifier.slice(2))
      : specifier.startsWith(".")
        ? join(dirname(from), specifier)
        : undefined;
    if (base === undefined) return undefined;
    return [
      base,
      ...EXTENSIONS.map((extension) => `${base}${extension}`),
      ...EXTENSIONS.map((extension) => join(base, `index${extension}`)),
    ].find(
      (candidate) =>
        /\.(?:tsx?|json)$/.test(candidate) && existsSync(candidate),
    );
  }

  function valueImportsOf(file: string): string[] {
    const found: string[] = [];
    for (const match of readFileSync(file, "utf8").matchAll(STATEMENT)) {
      if (match[1] !== undefined) continue;
      const specifier = match[2] ?? match[3] ?? match[4] ?? "";
      const resolved = resolveSpecifier(file, specifier);
      if (resolved !== undefined) found.push(resolved);
    }
    return found;
  }

  /** The client modules (those that open with `"use client"`, a comment before it allowed) with a path of value imports to a target. */
  function clientModulesReaching(targets: readonly string[]): string[] {
    const files = filesBelow(SOURCE_ROOT).filter(
      (file) => !file.endsWith(".json"),
    );
    const edges = new Map(files.map((file) => [file, valueImportsOf(file)]));
    const clients = files.filter((file) =>
      USE_CLIENT.test(readFileSync(file, "utf8")),
    );
    return clients.filter((client) => {
      const seen = new Set([client]);
      const queue = [client];
      while (queue.length > 0) {
        const file = queue.pop() ?? "";
        for (const next of edges.get(file) ?? []) {
          if (targets.some((target) => next.endsWith(target))) return true;
          if (!seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
      return false;
    });
  }

  const KNOWN_STAFF_MODULES: string[] = [
    "staff/translations/field-notices.tsx",
    "staff/translations/plural-fields.tsx",
    "staff/translations/publish-dialog.tsx",
    "staff/translations/review-block.tsx",
    "staff/translations/summary-cell.tsx",
    "staff/translations/text-cell.tsx",
    "staff/translations/text-editor-panel.tsx",
    "staff/translations/text-row.tsx",
    "staff/translations/texts-filters.tsx",
    "staff/translations/translations-page.tsx",
    "staff/translations/translations-screen.tsx",
  ];
  const RAW_FILES = ["messages/ro.json", "messages/ru.json"];
  const reaching = () =>
    clientModulesReaching(RAW_FILES).map((file) =>
      file.slice(SOURCE_ROOT.length + 1),
    );

  it("finds the client modules at all, so that the two assertions below are not vacuous", () => {
    expect(reaching().length).toBeGreaterThan(0);
  });

  it("reach no page of a shop and not the sign-up host's: the only client modules that do are the staff translations screen's", () => {
    expect(
      reaching().filter((file) => !file.startsWith("staff/translations/")),
    ).toEqual([]);
  });

  // Owner-side ruling of 2026-12-25 (plan section 7, W5-S4a): the staff translations screen's bundle may carry the file,
  // since the words are public text, no page shows them and no row or override can hold them. This pins exactly the
  // modules that reach it today, so a new one is read before it is trusted.
  it("is exactly the staff translations screen's modules known today (field-check.ts reads text-admission.ts, which reads ro.json whole at load for DEPLOYED_KEYS), so a new client module that reaches the files is a decision", () => {
    expect(reaching().sort()).toEqual(KNOWN_STAFF_MODULES);
  });
});
