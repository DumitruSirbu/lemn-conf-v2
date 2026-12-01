// M14 W1 (A1-6): the three states of a stored entry, and a stored document that is hostile. The files are read by key;
// the stored documents are built with `JSON.parse`, because an object literal naming `__proto__` sets a prototype instead
// of making the own key a database row would hold.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";
import {
  editorModelOf,
  serialiseEditorModel,
  wordSlotsOf,
  withWordSlots,
} from "@/translations/editor-fields";
import { admitText } from "@/translations/text-admission";
import { classifyEntry, mergeTexts } from "@/translations/text-overlay";

import { catalogueLeaves } from "../support/catalogues";

const FILES = { ro, ru } as const;
const KEY = "accountForm.rateLimitedAt";
const FILE_TEXT = catalogueLeaves(ro).find(([key]) => key === KEY)?.[1] ?? "";

/** The leaf with its words replaced, so it differs from the file and still has the file's shape. */
function rewordedKeepingShape(text: string): string {
  const model = editorModelOf(text, "ro");
  const words = wordSlotsOf(model).map((run) =>
    run.trim() === "" ? run : `${run.trim()} x`,
  );
  return serialiseEditorModel(withWordSlots(model, words));
}

const REWORDED = rewordedKeepingShape(FILE_TEXT);

function storedDocument(entries: Record<string, unknown>): unknown {
  return JSON.parse(JSON.stringify({ ro: entries, ru: {} }));
}

function messagesAt(messages: Readonly<Record<string, unknown>>, key: string) {
  return key
    .split(".")
    .reduce<unknown>(
      (cursor, segment) =>
        (cursor as Readonly<Record<string, unknown>> | undefined)?.[segment],
      messages,
    );
}

describe("the three states of an entry", () => {
  it("applies when it was written over this file text and passes admission again", () => {
    const merged = mergeTexts(
      ro,
      storedDocument({ [KEY]: { text: REWORDED, base: FILE_TEXT } }),
      "ro",
    );
    expect(merged.stateByKey.get(KEY)).toBe("applies");
    expect(messagesAt(merged.messages, KEY)).toBe(REWORDED);
  });

  it("is inert when its text is the file text, even when its base is something else, and renders the file text", () => {
    for (const base of [FILE_TEXT, REWORDED, null]) {
      const merged = mergeTexts(
        ro,
        storedDocument({ [KEY]: { text: FILE_TEXT, base } }),
        "ro",
      );
      expect(merged.stateByKey.get(KEY), String(base)).toBe("inert");
      expect(JSON.stringify(merged.messages)).toBe(JSON.stringify(ro));
    }
  });

  it("is stale when its base is not the file text, and then the messages are the files, byte for byte", () => {
    const merged = mergeTexts(
      ro,
      storedDocument({ [KEY]: { text: REWORDED, base: `${FILE_TEXT} older` } }),
      "ro",
    );
    expect(merged.stateByKey.get(KEY)).toBe("stale");
    expect(JSON.stringify(merged.messages)).toBe(JSON.stringify(ro));
  });

  it("is stale when it no longer passes admission, so a corrupt row never reaches next-intl", () => {
    const merged = mergeTexts(
      ro,
      storedDocument({ [KEY]: { text: "{unclosed", base: FILE_TEXT } }),
      "ro",
    );
    expect(merged.stateByKey.get(KEY)).toBe("stale");
    expect(JSON.stringify(merged.messages)).toBe(JSON.stringify(ro));
  });

  it("is stale when the key was removed, which the merge never reads, and a removed key throws nothing", () => {
    expect(
      classifyEntry({
        locale: "ro",
        deployedText: undefined,
        entry: { text: "x", base: "y" },
        reading: "icu",
      }),
    ).toBe("stale");
    const merged = mergeTexts(
      ro,
      storedDocument({ "removed.key": { text: "x", base: "y" } }),
      "ro",
    );
    expect(merged.stateByKey.size).toBe(0);
    expect(JSON.stringify(merged.messages)).toBe(JSON.stringify(ro));
  });

  it("never applies over a deployed value that is not a string", () => {
    const files = { count: 5, nested: { text: "x" } };
    const merged = mergeTexts(
      files,
      JSON.parse(
        '{"ro":{"count":{"text":"6","base":"5"},"nested":{"text":"y","base":"x"}}}',
      ),
      "ro",
    );
    expect(merged.stateByKey.get("count")).toBe("stale");
    expect(merged.messages).toEqual(files);
  });

  it("is pure and idempotent: the same inputs give the same result, and merging a merge changes nothing", () => {
    const stored = storedDocument({
      [KEY]: { text: REWORDED, base: FILE_TEXT },
    });
    const first = mergeTexts(ro, stored, "ro");
    const second = mergeTexts(ro, stored, "ro");
    expect(JSON.stringify(second.messages)).toBe(
      JSON.stringify(first.messages),
    );
    expect([...second.stateByKey]).toEqual([...first.stateByKey]);
    const again = mergeTexts(first.messages, stored, "ro");
    expect(JSON.stringify(again.messages)).toBe(JSON.stringify(first.messages));
  });

  it("changes only its own language's catalogue", () => {
    const stored = storedDocument({
      [KEY]: { text: REWORDED, base: FILE_TEXT },
    });
    const russian = mergeTexts(ru, stored, "ru");
    expect(JSON.stringify(russian.messages)).toBe(JSON.stringify(ru));
  });
});

const HOSTILE_NAMES = [
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "a..b",
  "",
];

describe("a hostile stored document", () => {
  // Every hostile payload carries fields a naive deep merge would copy onto `Object.prototype`.
  const ENTRY = { text: "x", base: "y", polluted: "yes" };

  /** The name used at the top level of the document, under a locale and as a key's own field. */
  function hostileDocument(
    top: string,
    underLocale: string,
    nested: string,
  ): string {
    return JSON.stringify({
      [top]: ENTRY,
      ro: {
        [underLocale]: ENTRY,
        [KEY]: { text: REWORDED, base: `${FILE_TEXT} older`, [nested]: ENTRY },
      },
      ru: { [underLocale]: ENTRY },
    });
  }

  it("gives the files byte for byte, pollutes nothing and throws nothing", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...HOSTILE_NAMES),
        fc.constantFrom(...HOSTILE_NAMES),
        fc.constantFrom(...HOSTILE_NAMES),
        fc.constantFrom("ro", "ru"),
        (top, underLocale, nested, locale) => {
          const stored: unknown = JSON.parse(
            hostileDocument(top, underLocale, nested),
          );
          const merged = mergeTexts(FILES[locale], stored, locale);
          expect(JSON.stringify(merged.messages)).toBe(
            JSON.stringify(FILES[locale]),
          );
          for (const field of ["polluted", "text", "base"]) {
            expect(Reflect.get({}, field), field).toBeUndefined();
          }
          expect(Object.getPrototypeOf(merged.messages)).toBe(Object.prototype);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("refuses each hostile key at admission as unknown-key, and an undeclared locale as unknown-locale", () => {
    for (const key of HOSTILE_NAMES) {
      expect(
        admitText({ locale: "ro", key, text: "x", baseText: "x" }),
        `key ${JSON.stringify(key)}`,
      ).toEqual({ ok: false, code: "unknown-key" });
    }
    for (const locale of ["fr", "", "__proto__", "constructor", "RO"]) {
      expect(
        admitText({ locale, key: KEY, text: FILE_TEXT, baseText: FILE_TEXT }),
        `locale ${JSON.stringify(locale)}`,
      ).toEqual({ ok: false, code: "unknown-locale" });
    }
  });

  it("does not let a stored entry add a key the deploy does not have", () => {
    const merged = mergeTexts(
      ro,
      JSON.parse(
        '{"ro":{"brand.injected":{"text":"x","base":null},"injected":{"text":"x","base":null}}}',
      ),
      "ro",
    );
    expect(JSON.stringify(merged.messages)).toBe(JSON.stringify(ro));
  });
});
