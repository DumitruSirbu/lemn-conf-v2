// M14 W1 (A1-8 and A1-9): the editor's fields round-trip every leaf byte for byte, a plural gets its own locale's
// categories, and every namespace has exactly one group.
import { TYPE } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";

import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";
import {
  ACCOUNT_MAIL_FAMILIES,
  GROUP_IDS,
  GROUPED_NAMESPACES,
  groupOfKey,
  groupOfNamespace,
  isAccountMailRow,
  rowIdOfKey,
} from "@/translations/catalogue-groups";
import {
  editorFieldsOf,
  editorModelOf,
  serialiseEditorModel,
  wordSlotsOf,
  withWordSlots,
} from "@/translations/editor-fields";
import {
  cldrPluralCategories,
  isExactValueSwitch,
  keywordBranchesOf,
  parseAsRuntime,
  pluralNodesOf,
} from "@/translations/icu-shape";

import {
  catalogueLeaves,
  shopCatalogueOf,
  type CatalogueLocale,
} from "../support/catalogues";

// The deployed keys: the sign-up namespace is no deployed key and the panel never edits it.
const FILES: readonly (readonly [CatalogueLocale, typeof ro])[] = [
  ["ro", shopCatalogueOf(ro)],
  ["ru", shopCatalogueOf(ru as typeof ro)],
];

const LEAVES = FILES.flatMap(([locale, messages]) =>
  catalogueLeaves(messages).map(([key, text]) => ({ locale, key, text })),
);

describe("A1-8 the editor round-trips", () => {
  it("serialises the fields of every leaf, unchanged, to exactly that leaf", () => {
    // 4148 until the getting-started panel added 13 keys in each language (M20 W3) and the payment pages 17
    // (M22 W3b).
    expect(LEAVES).toHaveLength(4208);
    for (const { locale, key, text } of LEAVES) {
      expect(
        serialiseEditorModel(editorModelOf(text, locale)),
        `${locale} ${key}`,
      ).toBe(text);
    }
  }, 120_000);

  it("changes only the words when the words slots are replaced, and refuses a different number of them", () => {
    const text = ro.accountForm.rateLimitedAt;
    const model = editorModelOf(text, "ro");
    const slots = wordSlotsOf(model);
    expect(serialiseEditorModel(withWordSlots(model, slots))).toBe(text);
    const reworded = withWordSlots(
      model,
      slots.map(() => "x"),
    );
    expect(serialiseEditorModel(reworded)).toBe("x<strong>x</strong>x{time}x");
    expect(() => withWordSlots(model, ["only one"])).toThrow();
  });

  it("shows a chip for each argument, `#` and tag, and a words slot wherever two meet or one ends", () => {
    const fields = editorFieldsOf(
      editorModelOf(ro.accountForm.rateLimitedAt, "ro"),
    );
    expect(fields).toHaveLength(1);
    const kinds = fields[0]?.parts.map((part) =>
      part.kind === "chip" ? part.chip : "words",
    );
    expect(kinds).toEqual([
      "words",
      "tag-open",
      "words",
      "tag-close",
      "words",
      "argument",
      "words",
    ]);
  });

  it("gives one field per plural category of the leaf's own locale", () => {
    let pluralLeaves = 0;
    for (const { locale, key, text } of LEAVES) {
      const nodes = pluralNodesOf(parseAsRuntime(text, locale)).filter(
        (node) => !isExactValueSwitch(Object.keys(node.options)),
      );
      for (const node of nodes) {
        pluralLeaves += 1;
        const branches = editorFieldsOf(editorModelOf(text, locale))
          .filter((field) => field.id.startsWith(`plural:${node.value}/`))
          .map((field) => field.branch ?? "");
        expect(
          [...keywordBranchesOf(branches)].sort(),
          `${locale} ${key}`,
        ).toEqual(cldrPluralCategories(locale, node.pluralType));
      }
    }
    expect(pluralLeaves).toBe(2 * 60);
    expect(
      editorFieldsOf(editorModelOf(ru.accountKitchens.count, "ru")).filter(
        (field) => field.id.startsWith("plural:"),
      ),
    ).toHaveLength(4);
    expect(
      editorFieldsOf(editorModelOf(ro.accountKitchens.count, "ro")).filter(
        (field) => field.id.startsWith("plural:"),
      ),
    ).toHaveLength(3);
  });

  it("gives one field per branch of a select", () => {
    const selects = LEAVES.flatMap(({ locale, key, text }) =>
      parseAsRuntime(text, locale).flatMap((element) =>
        element.type === TYPE.select ? [{ locale, key, text, element }] : [],
      ),
    );
    expect(selects.length).toBeGreaterThanOrEqual(2);
    for (const { locale, key, text, element } of selects) {
      const branches = editorFieldsOf(editorModelOf(text, locale))
        .filter((field) => field.id.startsWith(`select:${element.value}/`))
        .map((field) => field.branch);
      expect(branches, `${locale} ${key}`).toEqual(
        Object.keys(element.options),
      );
    }
  });
});

describe("A1-9 groups", () => {
  it("maps every namespace of the catalogue to exactly one of the eight groups, and nothing else", () => {
    expect(GROUP_IDS).toHaveLength(8);
    const namespaces = Object.keys(shopCatalogueOf(ro));
    expect(namespaces).toHaveLength(64);
    expect([...GROUPED_NAMESPACES].sort()).toEqual([...namespaces].sort());
    expect(Object.keys(shopCatalogueOf(ru as typeof ro)).sort()).toEqual(
      [...namespaces].sort(),
    );
    for (const namespace of namespaces) {
      expect(GROUP_IDS, namespace).toContain(groupOfNamespace(namespace));
    }
    for (const group of GROUP_IDS) {
      expect(
        namespaces.filter((name) => groupOfNamespace(name) === group),
        group,
      ).not.toEqual([]);
    }
  });

  it("fails an unmapped namespace, naming it", () => {
    expect(() => groupOfNamespace("noSuchNamespace")).toThrow(
      /noSuchNamespace/,
    );
    expect(() => groupOfNamespace("__proto__")).toThrow(/__proto__/);
    expect(() => groupOfKey("noSuchNamespace.leaf")).toThrow(/noSuchNamespace/);
  });

  it("finds the nine account e-mails, each one row of its several keys, and leaves the two plain leaves as rows", () => {
    expect(ACCOUNT_MAIL_FAMILIES).toHaveLength(9);
    expect(rowIdOfKey("accountMail.confirmEmail.subject")).toBe(
      "accountMail.confirmEmail",
    );
    expect(rowIdOfKey("accountMail.confirmEmail.note")).toBe(
      "accountMail.confirmEmail",
    );
    expect(rowIdOfKey("accountMail.noReply")).toBe("accountMail.noReply");
    expect(rowIdOfKey("leadNotice.subject")).toBe("leadNotice.subject");
    expect(isAccountMailRow("accountMail.resetPassword")).toBe(true);
    expect(isAccountMailRow("accountMail.noReply")).toBe(false);
    for (const family of ACCOUNT_MAIL_FAMILIES) {
      expect(groupOfKey(`${family}.subject`)).toBe("mail");
    }
  });
});
