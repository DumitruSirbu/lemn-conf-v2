import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  resolveAccountKitchensCopy,
  resolveAccountRegisterCopy,
  resolveContent,
} from "../../src/i18n/content";
import { createI18nRequestConfig } from "../../src/i18n/request";
import { LEMNARIA } from "../lib/server/organization/directory-for-tests";
import { useOrganizationDirectory } from "../support/request-world";

/**
 * M23 W2 S6, adversarial: the three sentences whose wording gained `{brand}` in 59d0f105 read, for the organization named
 * "Lemnaria", exactly as they read before it. The literals below were copied from `git show 59d0f105~1:<messages file>`
 * and are not read from the files, so a later edit of a file cannot move the expectation with it. Rich text is compared
 * as its words, with the tags dropped.
 */
const translationStore = vi.hoisted(() => ({
  texts: {} as unknown,
  versionNumber: 800,
}));

vi.mock("next/root-params", () => ({ locale: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));
vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore: () => ({
    readNewestVersionId: () =>
      Promise.resolve({
        versionId: `translationVersion${String(translationStore.versionNumber)}`,
        sequenceNumber: translationStore.versionNumber,
      }),
    readTexts: () =>
      Promise.resolve({ kind: "found", texts: translationStore.texts }),
  }),
}));
vi.mock("@/lib/server/translations/translation-created-rows", () => ({
  readActiveCreatedRows: () =>
    Promise.resolve({ bookVersionId: "book", rows: [] }),
}));

/* eslint-disable no-restricted-syntax -- the claim is about the wording: the sentences as they read before 59d0f105. */
const BEFORE = {
  ro: {
    whatsapp:
      "Bună ziua! Designul bucătăriei mele din configuratorul Lemnaria, cererea R-1: L-1",
    legal:
      "Contul este un contract pentru serviciu; vezi cum folosim datele în Nota de confidențialitate. Personalul Lemnaria poate vedea bucătăriile salvate în cont.",
    hideBody:
      "Ai trimis-o deja magazinului. Dacă o ascunzi, dispare din lista ta și nu o vei mai putea deschide sau edita. Nu este o ștergere: echipa Lemnaria o vede în continuare. Doar personalul magazinului o poate face din nou vizibilă. Dacă ai un link de partajare activ, se oprește.",
  },
  ru: {
    whatsapp:
      "Добрый день! Дизайн моей кухни из конфигуратора Lemnaria, заявка R-1: L-1",
    legal:
      "Аккаунт — это договор на услугу; как мы используем данные, смотри в Уведомлении о конфиденциальности. Сотрудники Lemnaria могут видеть кухни, сохранённые в аккаунте.",
    hideBody:
      "Эта кухня уже отправлена в магазин. Если скрыть её, она исчезнет из твоего списка, и ты больше не сможешь её открыть или изменить. Это не удаление: команда Lemnaria по-прежнему видит её. Снова показать её может только персонал магазина. Ссылка для просмотра, если она есть, перестанет работать.",
  },
} as const;
/* eslint-enable no-restricted-syntax */

/** The words of a rendered sentence, however deeply the renderer nested its pieces. */
function wordsOf(piece: ReactNode): string {
  if (Array.isArray(piece)) return piece.map(wordsOf).join("");
  return typeof piece === "string" ? piece : "";
}

const keepWords = (chunks: ReactNode) => chunks;

async function translatorFor(locale: "ro" | "ru") {
  const { messages } = await createI18nRequestConfig(locale);
  return createTranslator({
    locale,
    messages: messages as NonNullable<
      Parameters<typeof createTranslator>[0]["messages"]
    >,
  });
}

beforeEach(() => {
  vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
  translationStore.texts = {};
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [{ ...LEMNARIA, displayName: "Lemnaria" }],
      domains: [],
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each(["ro", "ru"] as const)(
  "the sentences that gained a name, for the organization called Lemnaria, in %s",
  (locale) => {
    it("says the WhatsApp message to the shop exactly as it did before the name was a placeholder", async () => {
      const translate = await translatorFor(locale);

      const sentence = resolveContent(
        translate,
      ).submissionResult.whatsappMessageToShop({
        reference: "R-1",
        link: "L-1",
      });

      expect(sentence).toBe(BEFORE[locale].whatsapp);
    });

    it("says the legal line of the registration form exactly as it did before, words and order", async () => {
      const translate = await translatorFor(locale);

      const sentence = resolveAccountRegisterCopy(translate).legal(keepWords);

      expect(wordsOf(sentence)).toBe(BEFORE[locale].legal);
    });

    it("says the body of the hide-a-sent-kitchen dialog exactly as it did before, words and order", async () => {
      const translate = await translatorFor(locale);

      const sentence =
        resolveAccountKitchensCopy(translate).remove.hideBody(keepWords);

      expect(wordsOf(sentence)).toBe(BEFORE[locale].hideBody);
    });

    it("keeps the tags the sentences have, so the words are not all that is unchanged: one notice link, two strong spans", async () => {
      const translate = await translatorFor(locale);
      const tagsSeen: string[] = [];
      const record = (tag: string) => (chunks: ReactNode) => {
        tagsSeen.push(`${tag}:${wordsOf(chunks)}`);
        return chunks;
      };

      const legal = translate.rich("accountRegister.legal", {
        notice: record("notice"),
        brand: "Lemnaria",
      });
      const hideBody = translate.rich("accountKitchens.hideBody", {
        strong: record("strong"),
        brand: "Lemnaria",
      });

      expect(wordsOf(legal)).toBe(BEFORE[locale].legal);
      expect(wordsOf(hideBody)).toBe(BEFORE[locale].hideBody);

      expect(
        tagsSeen.filter((entry) => entry.startsWith("notice:")),
      ).toHaveLength(1);
      expect(
        tagsSeen.filter((entry) => entry.startsWith("strong:")),
      ).toHaveLength(2);
    });
  },
);
