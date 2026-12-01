import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  MigrationExecutionError,
  MigrationTargetMismatchError,
} from "@lemnaria/persistence";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

import {
  declarationOf,
  describePull,
  pullLocale,
  readDeclaredEnvironmentArgument,
  runTranslationsPull,
  type ReadableTranslationStore,
} from "../../scripts/translations-pull";

// `pnpm translations:pull <environment>` (M14 W3; ADR 0188 D10): the files are brought up to date with the newest published
// version, only by keys they already have, and a run with nothing to apply changes nothing. No test here opens a
// connection: the store is a counted stand-in, and the files are copies in a directory of the test's own.

const MESSAGES_DIRECTORY = join(import.meta.dirname, "../../src/messages");
const FILE_NAMES = ["ro.json", "ru.json", "ro.d.json.ts"] as const;
const LISTED_PRODUCTION_DATABASE = "lemn-conf-v2";
const LISTED_PREVIEW_DATABASE = "lemn-conf-v2-preview";

let workingDirectory = "";

beforeEach(() => {
  workingDirectory = mkdtempSync(join(tmpdir(), "translations-pull-"));
  for (const name of FILE_NAMES) {
    copyFileSync(join(MESSAGES_DIRECTORY, name), join(workingDirectory, name));
  }
});

afterEach(() => {
  rmSync(workingDirectory, { recursive: true, force: true });
});

function fileBytes(directory: string, name: string): Buffer {
  return readFileSync(join(directory, name));
}

function storeHolding(texts: unknown): ReadableTranslationStore & {
  readonly readNewestVersionId: ReturnType<typeof vi.fn>;
} {
  return {
    readNewestVersionId: vi.fn(() =>
      Promise.resolve({
        versionId: "translationVersion009",
        sequenceNumber: 9,
      }),
    ),
    readTexts: vi.fn(() => Promise.resolve({ kind: "found" as const, texts })),
  };
}

/** What the three files hold now, by name, so two moments are compared byte for byte. */
function filesOfTheWorkingDirectory(): Record<string, string> {
  return Object.fromEntries(
    FILE_NAMES.map((name) => [
      name,
      fileBytes(workingDirectory, name).toString("utf8"),
    ]),
  );
}

function pull(
  texts: unknown,
  options: { environment?: string; databaseName?: string } = {},
) {
  const store = storeHolding(texts);
  const openStore = vi.fn(() => store);
  const run = runTranslationsPull({
    environment: options.environment ?? "production",
    databaseName: options.databaseName ?? LISTED_PRODUCTION_DATABASE,
    openStore,
    messagesDirectory: workingDirectory,
  });
  return { run, store, openStore };
}

function catalogueIn(name: "ro.json" | "ru.json"): Record<string, unknown> {
  return JSON.parse(
    readFileSync(join(workingDirectory, name), "utf8"),
  ) as Record<string, unknown>;
}

function keyPathsOf(node: unknown, prefix = ""): string[] {
  if (typeof node !== "object" || node === null) return [prefix];
  return Object.entries(node).flatMap(([name, value]) =>
    keyPathsOf(value, prefix === "" ? name : `${prefix}.${name}`),
  );
}

describe("a run with nothing to apply (A3-8)", () => {
  it.each([
    ["no texts at all", {}],
    [
      "an entry equal to the file text (already pulled: inert)",
      { ro: { brand: { text: roMessages.brand, base: roMessages.brand } } },
    ],
    [
      "an entry written over another file text (stale)",
      { ro: { brand: { text: "A text", base: "Another file text" } } },
    ],
  ])(
    "leaves the three files byte-identical, and a second run too, for %s",
    async (_name, texts) => {
      const before = filesOfTheWorkingDirectory();

      const first = await pull(texts).run;
      const second = await pull(texts).run;

      expect(filesOfTheWorkingDirectory()).toEqual(before);
      expect(first.writtenFiles).toEqual([]);
      expect(second.writtenFiles).toEqual([]);
      expect(describePull(first).join("\n")).toContain("wrote nothing");
    },
  );

  it("regenerates, from the current Romanian catalogue, exactly the declaration that is checked in", () => {
    const checkedIn = readFileSync(
      join(MESSAGES_DIRECTORY, "ro.d.json.ts"),
      "utf8",
    );

    expect(declarationOf(roMessages)).toBe(checkedIn);
  });

  it("writes the files in the form they have: the catalogue as indented JSON with one trailing newline", () => {
    for (const [name, catalogue] of [
      ["ro.json", roMessages],
      ["ru.json", ruMessages],
    ] as const) {
      const pulled = pullLocale({
        fileText: readFileSync(join(MESSAGES_DIRECTORY, name), "utf8"),
        storedTexts: {},
        locale: name === "ro.json" ? "ro" : "ru",
      });

      expect(pulled.fileText).toBe(`${JSON.stringify(catalogue, null, 2)}\n`);
      expect(pulled.changedKeys).toEqual([]);
    }
  });
});

describe("a run with applying texts", () => {
  const PULLED_RO = `${roMessages.brand} (pulled)`;
  const PULLED_RU = `${ruMessages.brand} (pulled)`;
  const APPLYING = {
    ro: { brand: { text: PULLED_RO, base: roMessages.brand } },
    ru: { brand: { text: PULLED_RU, base: ruMessages.brand } },
  };

  it("changes only the keys that applied, keeps every key's place, and prints the keys and no text", async () => {
    const before = { ro: catalogueIn("ro.json"), ru: catalogueIn("ru.json") };

    const report = await pull(APPLYING).run;

    const after = { ro: catalogueIn("ro.json"), ru: catalogueIn("ru.json") };
    expect(after.ro.brand).toBe(PULLED_RO);
    expect(after.ru.brand).toBe(PULLED_RU);
    expect(keyPathsOf(after.ro)).toEqual(keyPathsOf(before.ro));
    expect(keyPathsOf(after.ru)).toEqual(keyPathsOf(before.ru));
    expect({ ...after.ro, brand: roMessages.brand }).toEqual(before.ro);
    expect(report.changedKeysByLocale).toEqual({
      ro: ["brand"],
      ru: ["brand"],
    });
    expect(report.writtenFiles).toEqual(["ro.json", "ru.json", "ro.d.json.ts"]);
    const printed = describePull(report).join("\n");
    expect(printed).toContain("ro brand");
    expect(printed).not.toContain(PULLED_RO);
  });

  it("regenerates the declaration from what it wrote, so the freshness gate stays green", async () => {
    await pull(APPLYING).run;

    const declaration = readFileSync(
      join(workingDirectory, "ro.d.json.ts"),
      "utf8",
    );
    expect(declaration).toBe(declarationOf(catalogueIn("ro.json")));
    expect(declaration).toContain(PULLED_RO);
  });

  it("changes nothing on a second run: the pulled text now equals its file text and is inert", async () => {
    await pull(APPLYING).run;
    const afterTheFirst = filesOfTheWorkingDirectory();

    const second = await pull(APPLYING).run;

    expect(second.writtenFiles).toEqual([]);
    expect(filesOfTheWorkingDirectory()).toEqual(afterTheFirst);
  });
});

describe("the environment is checked before anything is opened (A3-8)", () => {
  it("refuses a label that is not the database's environment, having opened nothing and read nothing", async () => {
    const { run, openStore, store } = pull(
      {},
      { environment: "production", databaseName: LISTED_PREVIEW_DATABASE },
    );

    await expect(run).rejects.toBeInstanceOf(MigrationTargetMismatchError);

    expect(openStore).not.toHaveBeenCalled();
    expect(store.readNewestVersionId).not.toHaveBeenCalled();
    FILE_NAMES.forEach((name) => {
      expect(
        fileBytes(workingDirectory, name).equals(
          fileBytes(MESSAGES_DIRECTORY, name),
        ),
      ).toBe(true);
    });
  });

  it("opens the store once the label names the database", async () => {
    const { run, openStore } = pull(
      {},
      { environment: "preview", databaseName: LISTED_PREVIEW_DATABASE },
    );

    await run;

    expect(openStore).toHaveBeenCalledTimes(1);
  });

  it("refuses a run with no environment named", () => {
    expect(() => readDeclaredEnvironmentArgument(["node", "pull"])).toThrow(
      MigrationExecutionError,
    );
    expect(() =>
      readDeclaredEnvironmentArgument(["node", "pull", "  "]),
    ).toThrow(MigrationExecutionError);
    expect(readDeclaredEnvironmentArgument(["node", "pull", " preview "])).toBe(
      "preview",
    );
  });
});

describe("a stored text that is hostile to a generated file (A3-10; security read N5, B2)", () => {
  // What admission lets through: a backtick, a comment terminator, a quote and a backslash. A dollar-brace cannot be
  // admitted (an apostrophe that quotes the brace is refused as `syntax-typed`: nothing is escaped silently), so it is
  // proved at the generator below, where a file text of a later release could carry one.
  const AWKWARD = 'Lem`naria */ "q" \\ `';
  const DOLLAR_BRACE = 'price: ${amount} */ `x` "y" \\u2028 \\';

  function parsesWithoutDiagnostics(declaration: string): boolean {
    const { diagnostics } = ts.transpileModule(declaration, {
      fileName: "generated-declaration.ts",
      reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    });
    return diagnostics?.length === 0;
  }

  function declaredCatalogueOf(declaration: string): unknown {
    const head = "declare const messages: ";
    const tail = ";\nexport default messages;";
    return JSON.parse(
      declaration.slice(declaration.indexOf(head) + head.length, -tail.length),
    );
  }

  it("writes a declaration that parses, round-trips the text, and holds it only as a JSON string", async () => {
    const texts = {
      ro: { brand: { text: AWKWARD, base: roMessages.brand } },
    };

    const report = await pull(texts).run;

    expect(report.changedKeysByLocale.ro).toEqual(["brand"]);
    const declaration = readFileSync(
      join(workingDirectory, "ro.d.json.ts"),
      "utf8",
    );
    expect(parsesWithoutDiagnostics(declaration)).toBe(true);
    expect((declaredCatalogueOf(declaration) as { brand: string }).brand).toBe(
      AWKWARD,
    );
    expect(catalogueIn("ro.json").brand).toBe(AWKWARD);
  });

  it("serialises a dollar-brace, a backtick, a comment terminator and a quote of any catalogue leaf as one JSON string", () => {
    const catalogue = { brand: DOLLAR_BRACE, nested: { text: AWKWARD } };

    const declaration = declarationOf(catalogue);

    expect(parsesWithoutDiagnostics(declaration)).toBe(true);
    expect(declaredCatalogueOf(declaration)).toEqual(catalogue);
  });

  it("does not admit a text that would need an escape: nothing is escaped silently", async () => {
    const texts = {
      ro: { brand: { text: "price: ${amount}", base: roMessages.brand } },
    };

    const report = await pull(texts).run;

    expect(report.writtenFiles).toEqual([]);
  });

  it("ignores a stored entry under a key the files do not have, and adds no key to any file", async () => {
    const before = { ro: keyPathsOf(roMessages), ru: keyPathsOf(ruMessages) };
    // Parsed from text, because an object literal's `__proto__` sets a prototype and a stored document has an own member.
    const hostile = JSON.parse(
      '{"ro":{"brand.extra":{"text":"x","base":null},"no.such.key":{"text":"x","base":"y"},' +
        '"__proto__":{"text":"x","base":"y"},"constructor":{"text":"x","base":"y"}},' +
        '"ru":{"no.such.key":{"text":"x","base":null}}}',
    ) as unknown;

    const report = await pull(hostile).run;

    expect(report.writtenFiles).toEqual([]);
    expect(keyPathsOf(catalogueIn("ro.json"))).toEqual(before.ro);
    expect(keyPathsOf(catalogueIn("ru.json"))).toEqual(before.ru);
    expect(({} as Record<string, unknown>).text).toBeUndefined();
  });

  it("never writes a Catalog row's text: those keys are not in the files, so they are ignored", async () => {
    const texts = {
      ru: {
        "createdRow.AbCdEfGhIjKlMnOpQrStU.name": { text: "x", base: null },
      },
    };

    const report = await pull(texts).run;

    expect(report.writtenFiles).toEqual([]);
  });
});

describe("a created row's texts never reach the files (A6-5, extends A3-8)", () => {
  const ROW_ID = "ClassTier000000000001";
  const CREATED_ENTRIES = {
    ro: {
      [`createdRow.${ROW_ID}.name`]: {
        text: "Clasa GTV Premium",
        base: "Clasa GTV",
      },
    },
    ru: { [`createdRow.${ROW_ID}.name`]: { text: "Класс GTV", base: null } },
  };

  it("leaves the three files byte-identical, and a second run too, for entries of created rows alone", async () => {
    const before = filesOfTheWorkingDirectory();

    const first = await pull(CREATED_ENTRIES).run;
    const second = await pull(CREATED_ENTRIES).run;

    expect(filesOfTheWorkingDirectory()).toEqual(before);
    expect(first.writtenFiles).toEqual([]);
    expect(second.writtenFiles).toEqual([]);
    expect(first.changedKeysByLocale).toEqual({ ro: [], ru: [] });
  });

  it("writes an applying deployed text beside them and still no created-row key or word, in any of the files", async () => {
    const texts = {
      ro: {
        ...CREATED_ENTRIES.ro,
        brand: { text: `${roMessages.brand} (pulled)`, base: roMessages.brand },
      },
      ru: CREATED_ENTRIES.ru,
    };

    const report = await pull(texts).run;

    expect(report.changedKeysByLocale).toEqual({ ro: ["brand"], ru: [] });
    for (const name of FILE_NAMES) {
      const written = fileBytes(workingDirectory, name).toString("utf8");
      expect(written, name).not.toContain(ROW_ID);
      expect(written, name).not.toContain("Clasa GTV");
      expect(written, name).not.toContain("Класс GTV");
    }
  });
});
