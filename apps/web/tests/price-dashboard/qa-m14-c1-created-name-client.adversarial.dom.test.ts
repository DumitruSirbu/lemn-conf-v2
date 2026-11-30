// @vitest-environment happy-dom
//
// M14 C1, A6-1's client half: a created hardware class's published name is what the kitchen defaults rows DRAW, in the
// DOM, under a provider holding the merged catalogue. `created-row-overlay.test.ts` stops at the resolver
// (`content.bookText`); this renders the real client component (`"use client"`, `useTranslations`, `resolveBookText`) so a
// row that reached the resolver and not the screen would show here.
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";

import { KitchenDefaultsRows } from "@/price-dashboard/kitchen-defaults-rows";
import type { KitchenDefaultsDesk } from "@/price-dashboard/use-kitchen-defaults";
import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";
import {
  createdRowKeyOf,
  type CreatedRow,
} from "@/translations/created-row-keys";
import { mergeCreatedRowTexts } from "@/translations/created-row-overlay";

import { allIn } from "../support/render-with-intl";

const TIER_ID = "ClassTier000000000001";
const AUTHORED = "Clasa GTV";
const ROW: CreatedRow = {
  id: TIER_ID,
  kind: "hardware",
  name: AUTHORED,
  description: "",
};
const NAME_KEY = createdRowKeyOf(TIER_ID, "name");
const SYNTAX = "{x} <b>'don't''";

function deskOffering(): KitchenDefaultsDesk {
  return {
    input: {
      state: {
        revision: "1",
        availabilityRevision: "1",
        saved: true,
        defaults: {} as never,
      },
      materials: [],
      hardware: [{ tierId: TIER_ID, name: AUTHORED, nameKey: NAME_KEY }],
      disabled: [],
    },
    draft: {
      materialTierId: "none",
      hardwareTierId: TIER_ID,
      cabinetDepthMm: 560,
      finish: { kind: "free-colour", value: "#ffffff" },
      handle: "steel",
      topRowHandle: "steel",
    },
    colourResetFrom: null,
    modified: new Set(),
    unoffered: new Set(),
    choose: () => undefined,
    chooseMaterial: () => undefined,
  } as unknown as KitchenDefaultsDesk;
}

function hardwareLabelsIn(
  locale: "ro" | "ru",
  storedTexts: unknown,
): readonly string[] {
  const files = locale === "ro" ? ro : ru;
  const { messages } = mergeCreatedRowTexts({
    messages: files,
    storedTexts,
    locale,
    rows: [ROW],
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: messages as typeof ro,
        timeZone: "Europe/Chisinau",
        children: createElement(KitchenDefaultsRows, { desk: deskOffering() }),
      }),
    );
  });
  const labels = allIn(container, "label").map((label) => label.textContent);
  act(() => {
    root.unmount();
  });
  container.remove();
  return labels;
}

describe("a created class's published name on the kitchen defaults rows (A6-1, client half)", () => {
  const PUBLISHED = {
    ru: { [NAME_KEY]: { text: "Класс GTV", base: null } },
    ro: { [NAME_KEY]: { text: "Clasa GTV Premium", base: AUTHORED } },
  };

  it("draws the published Russian name in /ru and the published Romanian override in /ro", () => {
    expect(hardwareLabelsIn("ru", PUBLISHED)).toContain("Класс GTV");
    expect(hardwareLabelsIn("ro", PUBLISHED)).toContain("Clasa GTV Premium");
  });

  it("draws the authored word where nothing is published, in both languages", () => {
    expect(hardwareLabelsIn("ru", {})).toContain(AUTHORED);
    expect(hardwareLabelsIn("ro", {})).toContain(AUTHORED);
  });

  it("draws the Romanian word in /ru while only Romanian is published, and never the other language's text", () => {
    const onlyRomanian = { ro: PUBLISHED.ro };
    expect(hardwareLabelsIn("ru", onlyRomanian)).toContain(AUTHORED);
    expect(hardwareLabelsIn("ru", onlyRomanian)).not.toContain(
      "Clasa GTV Premium",
    );
  });

  it("draws a published name holding braces, quotes and angle brackets exactly as typed (A6-3, client half)", () => {
    const labels = hardwareLabelsIn("ru", {
      ru: { [NAME_KEY]: { text: SYNTAX, base: null } },
    });
    expect(labels).toContain(SYNTAX);
  });

  it("draws the name of a row the book no longer holds as the authored word, and throws nothing for its entry", () => {
    const labels = hardwareLabelsIn("ru", {
      ru: {
        [createdRowKeyOf("Gone00000000000000001", "name")]: {
          text: "Сирота",
          base: null,
        },
      },
    });
    expect(labels).toContain(AUTHORED);
    expect(labels).not.toContain("Сирота");
  });
});
