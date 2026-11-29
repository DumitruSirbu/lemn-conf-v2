// @vitest-environment happy-dom
//
// *Salvează ca preset* on the real kitchen page (M13 W8b, ADR 0186 decision 13): an administrator is offered the link
// beside "open in 3D", naming the copy the version switch shows; an operator is not offered it. The server is a stand-
// in for `fetch`; the 3D canvas is a stub.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { StaffKitchenScreen } from "@/staff/staff-kitchen-page";
import { resetStaffSessionExpiryForTests } from "@/staff/staff-session-expiry";
import type { StaffShellContext } from "@/staff/staff-shell";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { flushPromises } from "../support/render-hook";
import {
  allIn,
  click,
  mountInCatalogue,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";
import {
  STAFF_KITCHEN_ID,
  WIRE_DESIGN,
  wireKitchen,
} from "../support/staff-kitchen-wire";
import { installStaffKitchensServer } from "../support/staff-kitchens-wire";

vi.mock("@/scene/kitchen-canvas", async () => {
  const { createElement: element } = await import("react");
  return {
    default: () => null,
    ViewOnlyKitchenCanvas: () =>
      element("canvas", { "data-testid": "stub-canvas" }),
  };
});

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
  detectWebGLSupport: () => true,
}));

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const LOCALES: readonly TestLocale[] = ["ro", "ru"];
const ADMINISTRATOR: StaffShellContext = {
  role: "administrator",
  email: "ana.munteanu@lemnaria.md",
  navigation: ["kitchens", "presets"],
};
const OPERATOR: StaffShellContext = {
  role: "operator",
  email: "mihai.rusu@lemnaria.md",
  navigation: ["kitchens"],
};
const KITCHEN_ADDRESS = `/api/staff/kitchens/${STAFF_KITCHEN_ID}`;
const LINK = '[data-testid="staff-kitchen-save-as-preset"]';
const OPEN_3D = '[data-testid="staff-kitchen-open-3d"]';
const FEWER_BODIES_DESIGN: unknown = {
  ...(WIRE_DESIGN as { placements: unknown[] }),
  placements: (WIRE_DESIGN as { placements: unknown[] }).placements.slice(0, 3),
};

let screen: MountedScreen | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  vi.stubGlobal("location", { assign: () => undefined });
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function mountWith(
  kitchen: Record<string, unknown>,
  locale: TestLocale,
  context: StaffShellContext,
): Promise<void> {
  installStaffKitchensServer().script((request) =>
    request.url.pathname === KITCHEN_ADDRESS
      ? { body: kitchen }
      : {
          body: {
            state: "signed-in",
            email: context.email,
            capabilities: ["design.read.any", "account.manage.own"],
          },
        },
  );
  screen = mountInCatalogue(
    createElement(StaffKitchenScreen, {
      locale,
      context,
      designId: STAFF_KITCHEN_ID,
    }),
    locale,
  );
  for (let round = 0; round < 4; round += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
  await flushPromises(2);
}

function links(selector: string): HTMLAnchorElement[] {
  if (screen === undefined) throw new Error("nothing is mounted");
  return allIn<HTMLAnchorElement>(screen.container, selector);
}

function chooseVersion(version: "sent" | "current"): void {
  if (screen === undefined) throw new Error("nothing is mounted");
  const choice = allIn<HTMLInputElement>(
    screen.container,
    '[data-testid="staff-kitchen-versions"] input',
  ).find((input) => input.value === version);
  if (choice === undefined) throw new Error(`no choice ${version}`);
  click(choice);
}

describe.each(LOCALES)(
  "the save-as-preset link on the kitchen page in %s",
  (locale) => {
    const base = `/${locale}/staff/kitchens/${STAFF_KITCHEN_ID}/3d`;

    it("is offered to an administrator, beside the open-in-3D link, to the 3D view", async () => {
      await mountWith(wireKitchen(), locale, ADMINISTRATOR);

      expect(links(LINK)).toHaveLength(1);
      expect(links(LINK)[0]?.textContent).toBe(
        CATALOGUES[locale].presetSave.open,
      );
      expect(links(LINK)[0]?.getAttribute("href")).toBe(base);
      expect(links(LINK)[0]?.parentElement).toBe(
        links(OPEN_3D)[0]?.parentElement,
      );
    });

    it("is not offered to an operator, who still has the open-in-3D link", async () => {
      await mountWith(wireKitchen(), locale, OPERATOR);

      expect(links(LINK)).toHaveLength(0);
      expect(links(OPEN_3D)).toHaveLength(1);
    });

    it("names the copy the version switch shows, and follows the choice", async () => {
      await mountWith(
        wireKitchen({
          changedAfterSeen: true,
          kitchen: { asSent: FEWER_BODIES_DESIGN },
        }),
        locale,
        ADMINISTRATOR,
      );
      expect(links(LINK)[0]?.getAttribute("href")).toBe(
        `${base}?version=current`,
      );

      chooseVersion("sent");

      expect(links(LINK)[0]?.getAttribute("href")).toBe(`${base}?version=sent`);
    });
  },
);
