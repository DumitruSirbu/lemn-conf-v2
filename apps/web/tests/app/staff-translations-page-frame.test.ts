// What the translations page draws for each answer of the staff gate (M14 W5, A5-6): the gate is replaced here so that every
// answer is reached, the staff account refused the page (an operator) included. That account keeps the staff frame and the
// navigation its role has, and is told in this page's own words; nothing here answers `403`.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ForbiddenScreen } from "@/account/forbidden-screen";
import type { StaffShellContext } from "@/staff/staff-shell";
import {
  TranslationsForbiddenScreen,
  TranslationsScreen,
  TranslationsUnavailableScreen,
} from "@/staff/translations/translations-screen";

import type { StaffPageRead } from "@/lib/server/staff/staff-page";
import { GATE_SESSION } from "../support/staff-gate-session";

const gate = vi.hoisted(() => ({
  answer: undefined as StaffPageRead | undefined,
  asked: [] as { locale: string; page: string }[],
}));

vi.mock("next/server", () => ({ connection: () => Promise.resolve() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/server/staff/staff-page", () => ({
  readStaffPage: (request: { locale: string; page: string }) => {
    gate.asked.push(request);
    if (gate.answer === undefined) throw new Error("no answer planned");
    return Promise.resolve(gate.answer);
  },
}));

const { default: StaffTranslationsPage } = await import(
  "../../src/app/[locale]/staff/translations/page"
);

const OPERATOR_SHELL: StaffShellContext = {
  role: "operator",
  email: "staff@example.test",
  navigation: ["kitchens"],
};
const ADMINISTRATOR_SHELL: StaffShellContext = {
  role: "administrator",
  email: "admin@example.test",
  navigation: ["kitchens", "translations", "audit"],
};

beforeEach(() => {
  gate.answer = undefined;
  gate.asked = [];
});

async function pageFor(answer: StaffPageRead) {
  gate.answer = answer;
  return StaffTranslationsPage({
    params: Promise.resolve({ locale: "ro" }),
    searchParams: Promise.resolve({}),
  });
}

describe("the translations page for each answer of the staff gate", () => {
  it("is the framework's not-found for a locale the site does not serve, before the gate is asked", async () => {
    gate.answer = { kind: "unavailable" };

    await expect(
      StaffTranslationsPage({
        params: Promise.resolve({ locale: "xx" }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(gate.asked).toEqual([]);
  });

  it("asks the gate for the translations page in the page's language", async () => {
    await pageFor({ kind: "unavailable" });

    expect(gate.asked).toEqual([{ locale: "ro", page: "translations" }]);
  });

  it("draws the screen for an administrator, handing it the frame the server worked out", async () => {
    const page = await pageFor({
      kind: "signed-in",
      shell: ADMINISTRATOR_SHELL,
      organizationKind: "manufacturer",
      ...GATE_SESSION,
    });

    expect(page.type).toBe(TranslationsScreen);
    expect(page.props).toEqual({ locale: "ro", context: ADMINISTRATOR_SHELL });
  });

  it("draws this page's own refusal inside the staff frame for an operator, and no screen of the texts (A5-6)", async () => {
    const page = await pageFor({
      kind: "staff-forbidden",
      shell: OPERATOR_SHELL,
    });

    expect(page.type).toBe(TranslationsForbiddenScreen);
    expect(page.props).toEqual({ locale: "ro", context: OPERATOR_SHELL });
  });

  it("draws the account area's forbidden screen, with no word of the staff area, for anyone else", async () => {
    const page = await pageFor({ kind: "forbidden" });

    expect(page.type).toBe(ForbiddenScreen);
    expect(page.props).toEqual({ locale: "ro" });
  });

  it("draws the notice for a gate that could not read the session", async () => {
    const page = await pageFor({ kind: "unavailable" });

    expect(page.type).toBe(TranslationsUnavailableScreen);
    expect(page.props).toEqual({ locale: "ro" });
  });
});
