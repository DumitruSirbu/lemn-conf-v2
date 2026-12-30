// What the presets page draws for each answer of the staff gate, whatever produced it: the gate is replaced here so that
// every answer is reached, the staff account refused the page (an operator, frame S1D) included. A staff member refused the
// page keeps the staff frame and its navigation.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ForbiddenScreen } from "@/account/forbidden-screen";
import {
  StaffPresetsScreen,
  StaffPresetsUnavailableScreen,
} from "@/staff/staff-presets-screen";
import {
  StaffForbiddenScreen,
  type StaffShellContext,
} from "@/staff/staff-shell";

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

const { default: StaffPresetsPage } = await import(
  "../../src/app/[locale]/staff/presets/page"
);

const SHELL: StaffShellContext = {
  role: "operator",
  email: "staff@example.test",
  navigation: ["kitchens"],
};

beforeEach(() => {
  gate.answer = undefined;
  gate.asked = [];
});

async function pageFor(answer: StaffPageRead) {
  gate.answer = answer;
  return StaffPresetsPage({ params: Promise.resolve({ locale: "ro" }) });
}

describe("the presets page for each answer of the staff gate", () => {
  it("is the framework's not-found for a locale the site does not serve, before the gate is asked", async () => {
    gate.answer = { kind: "unavailable" };

    await expect(
      StaffPresetsPage({ params: Promise.resolve({ locale: "xx" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(gate.asked).toEqual([]);
  });

  it("asks the gate for the presets page in the page's language", async () => {
    await pageFor({ kind: "unavailable" });

    expect(gate.asked).toEqual([{ locale: "ro", page: "presets" }]);
  });

  it("draws the screen for a staff member who may open it, handing it the frame the server worked out", async () => {
    const page = await pageFor({
      kind: "signed-in",
      shell: SHELL,
      organizationKind: "manufacturer",
      ...GATE_SESSION,
    });

    expect(page.type).toBe(StaffPresetsScreen);
    expect(page.props).toEqual({ locale: "ro", context: SHELL });
  });

  it("draws the forbidden screen inside the staff frame for an operator, as S1D does (A3-2)", async () => {
    const page = await pageFor({ kind: "staff-forbidden", shell: SHELL });

    expect(page.type).toBe(StaffForbiddenScreen);
    expect(page.props).toEqual({
      locale: "ro",
      page: "presets",
      context: SHELL,
    });
  });

  it("draws the account area's forbidden screen, with no word of the staff area, for anyone else", async () => {
    const page = await pageFor({ kind: "forbidden" });

    expect(page.type).toBe(ForbiddenScreen);
    expect(page.props).toEqual({ locale: "ro" });
  });

  it("draws the notice for a gate that could not read the session", async () => {
    const page = await pageFor({ kind: "unavailable" });

    expect(page.type).toBe(StaffPresetsUnavailableScreen);
    expect(page.props).toEqual({ locale: "ro" });
  });
});
