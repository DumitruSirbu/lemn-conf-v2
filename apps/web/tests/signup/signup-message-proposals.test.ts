import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";
import proposals from "@/signup/signup-message-proposals.json";
import {
  SIGN_UP_AVAILABILITY_KEYS,
  SIGN_UP_ERROR_KEYS,
} from "@/signup/signup-message-keys";

import {
  sourceFilesMatching,
  readSource,
} from "../lib/server/server-source-support";
import { leafAt, type Catalogue } from "../support/catalogues";

// The words the sign-up form needs, approved by the owner on 2026-12-23, in one data file (parent plan 5.3 item 1) that
// the catalogues carry since M23 W5-S4a. `approved` was shown word for word; `approved-as-described` only as short labels
// and error messages. The Romanian text is in JSON because Romanian belongs in no TypeScript file.
const KEYS = proposals.map(({ key }) => key);
const CYRILLIC = /\p{Script=Cyrillic}/u;
const VALUE_MARK = /\{(\w+)(?=[,}])/g;

describe("the proposals", () => {
  it("has each key once, and every entry says how the owner approved it", () => {
    expect(new Set(KEYS).size).toBe(KEYS.length);
    expect(new Set(proposals.map(({ status }) => status))).toEqual(
      new Set(["approved", "approved-as-described"]),
    );
  });

  it("has a Romanian text for every key and no Russian anywhere", () => {
    for (const { key, ro: text } of proposals) {
      expect(text.length, key).toBeGreaterThan(0);
      expect(CYRILLIC.test(text), key).toBe(false);
      expect(CYRILLIC.test(key), key).toBe(false);
    }
    expect(Object.keys(proposals[0] ?? {}).sort()).toEqual([
      "key",
      "ro",
      "status",
      "values",
    ]);
  });

  it("names, in `values`, exactly the values its text marks", () => {
    for (const { key, ro: text, values } of proposals) {
      const marked = [...text.matchAll(VALUE_MARK)].map((match) => match[1]);
      expect([...values].sort(), key).toEqual([...new Set(marked)].sort());
    }
  });

  it("covers every reason of the model and every availability answer", () => {
    const used = [
      ...Object.values(SIGN_UP_ERROR_KEYS),
      ...Object.values(SIGN_UP_AVAILABILITY_KEYS),
    ];

    for (const key of used) expect(KEYS, key).toContain(key);
    expect(new Set(used).size).toBe(used.length);
  });

  it("proposes nothing the model has no use for: every error and availability key is mapped, bar the one named", () => {
    const used = new Set([
      ...Object.values(SIGN_UP_ERROR_KEYS),
      ...Object.values(SIGN_UP_AVAILABILITY_KEYS),
    ]);
    const loadingState = "signUp.availability.checking";
    const answers = KEYS.filter(
      (key) =>
        key.startsWith("signUp.errors.") ||
        key.startsWith("signUp.availability."),
    );

    expect(answers.filter((key) => !used.has(key))).toEqual([loadingState]);
  });

  it("tells a name's length wherever it tells the shape it is refused for", () => {
    const invalid = [
      "signUp.errors.subdomainInvalid",
      "signUp.availability.invalid",
    ];

    for (const key of invalid) {
      const entry = proposals.find((candidate) => candidate.key === key);
      expect([...(entry?.values ?? [])].sort(), key).toEqual(["least", "most"]);
    }
  });

  it("sits under `signUp`, and the Romanian catalogue holds each text word for word", () => {
    for (const { key, ro: text } of proposals) {
      expect(key.startsWith("signUp."), key).toBe(true);
      expect(leafAt(ro, key), key).toBe(text);
    }
  });

  it("is in the Russian catalogue too, as a draft in Cyrillic with the values its Romanian text marks", () => {
    for (const { key, ro: text, values } of proposals) {
      const russian = leafAt(ru as Catalogue, key);
      expect(russian, key).toBeDefined();
      expect(russian, key).not.toBe(text);
      const marked = [...(russian ?? "").matchAll(VALUE_MARK)].map(
        (match) => match[1],
      );
      expect([...values].sort(), key).toEqual([...new Set(marked)].sort());
    }
  });
});

describe("nothing reads the proposals", () => {
  it("is imported by no file under src: no catalogue, no component, no module", () => {
    const readers = sourceFilesMatching(/signup-message-proposals/).filter(
      (path) => !/^signup\/signup-message-keys\.ts$/.test(path),
    );

    expect(readers).toEqual([]);
    expect(readSource("signup/signup-message-keys.ts")).not.toMatch(
      /from\s+["'][^"']*signup-message-proposals/,
    );
  });

  it("is not a file the message loader reads: it sits outside src/messages", () => {
    const loader = readFileSync(
      join(import.meta.dirname, "../../src/i18n/request.ts"),
      "utf8",
    );

    expect(loader).not.toContain("signup-message-proposals");
  });
});
