// @vitest-environment happy-dom
//
// *Salvează ca preset* on the staff 3D page (M13 W8b, ADR 0186 decision 13). An administrator gets a button over the
// scene and a dialog that sends `POST /api/staff/kitchens/{id}/preset` with `{version, imageType, image}` and nothing
// else; an operator gets neither. The server is a stand-in for `fetch`; the share view is a stub that draws a `<main>`
// (the real one is the screen the dialog and the session sheet are drawn into), and the scene capture is a stub.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { StaffKitchen3dScreen } from "@/staff/staff-kitchen-3d-screen";
import {
  getStaffSessionExpiry,
  resetStaffSessionExpiryForTests,
} from "@/staff/staff-session-expiry";
import type { StaffShellContext } from "@/staff/staff-shell";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { flushPromises } from "../support/render-hook";
import {
  click,
  mountInCatalogue,
  requireIn,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";
import { STAFF_KITCHEN_ID, WIRE_DESIGN } from "../support/staff-kitchen-wire";
import {
  installStaffKitchensServer,
  type RecordedRequest,
  type ServerAnswer,
  type StaffKitchensServer,
} from "../support/staff-kitchens-wire";

const capture = vi.hoisted(() => ({ image: vi.fn() }));

vi.mock("@/scene/capture-scene-image", () => ({
  captureSceneImage: capture.image,
}));

vi.mock("@/app/s/[token]/shared-design-view", async () => {
  const { createElement: element } = await import("react");
  return {
    SharedDesignView: () =>
      element(
        "main",
        { "data-testid": "stub-shared-view" },
        element("p", { "data-testid": "stub-scene" }, "scene"),
      ),
  };
});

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
const READ_PATH = `/api/staff/kitchens/${STAFF_KITCHEN_ID}/3d`;
const PRESET_PATH = `/api/staff/kitchens/${STAFF_KITCHEN_ID}/preset`;
const SIGNED_IN_BODY = {
  state: "signed-in",
  email: ADMINISTRATOR.email,
  capabilities: ["design.read.any", "preset.create", "account.manage.own"],
};
const CAPTURED = { imageType: "image/png", base64: "iVBORw0KGgo=" } as const;
const CREATED: ServerAnswer = { status: 201, body: { id: "preset-1" } };
const SAVED_NOTICE_MS = 1000;
const FADE_MS = 200;

let screen: MountedScreen | undefined;
let server: StaffKitchensServer;
const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  vi.useFakeTimers();
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  capture.image.mockReset();
  capture.image.mockResolvedValue(CAPTURED);
  server = installStaffKitchensServer();
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  window.matchMedia = originalMatchMedia;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** The kitchen's own read answers with `source`, and the preset route with `presetAnswer`. */
function serve(
  source: "as-sent" | "current",
  presetAnswer: ServerAnswer | "offline" = CREATED,
): void {
  server.script((request) => {
    if (request.url.pathname === READ_PATH) {
      return { body: { design: WIRE_DESIGN, source } };
    }
    if (request.url.pathname === PRESET_PATH) return presetAnswer;
    return { body: SIGNED_IN_BODY };
  });
}

function presetRequests(): RecordedRequest[] {
  return server.requests.filter(({ url }) => url.pathname === PRESET_PATH);
}

async function settle(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
  await flushPromises(2);
}

async function mount(
  locale: TestLocale,
  context: StaffShellContext,
  version?: "sent" | "current",
): Promise<void> {
  screen = mountInCatalogue(
    createElement(StaffKitchen3dScreen, {
      locale,
      context,
      designId: STAFF_KITCHEN_ID,
      version,
    }),
    locale,
  );
  await settle();
}

function container(): HTMLElement {
  if (screen === undefined) throw new Error("nothing is mounted");
  return screen.container;
}

function has(testId: string): boolean {
  return container().querySelector(`[data-testid="${testId}"]`) !== null;
}

function elementOf(testId: string): HTMLElement {
  return requireIn(container(), `[data-testid="${testId}"]`);
}

async function openDialog(): Promise<void> {
  click(elementOf("staff-save-as-preset"));
  await settle();
}

async function pressSave(): Promise<void> {
  click(elementOf("staff-preset-from-kitchen-confirm"));
  await settle();
}

function statusLine(): string {
  return elementOf("staff-preset-from-kitchen-status").textContent;
}

function bodyOfOnlyRequest(): Record<string, unknown> {
  const [request] = presetRequests();
  return JSON.parse(request?.init.body as string) as Record<string, unknown>;
}

function stubPointer(kind: "fine" | "coarse"): void {
  window.matchMedia = ((query: string) => ({
    matches: query === "(pointer: fine)" && kind === "fine",
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

describe.each(LOCALES)("the staff 3D page's preset control in %s", (locale) => {
  const words = CATALOGUES[locale].presetSave;

  describe("who is offered it", () => {
    it("is not drawn for an operator, and no preset request is made", async () => {
      serve("as-sent");

      await mount(locale, OPERATOR);

      expect(has("stub-shared-view")).toBe(true);
      expect(has("staff-save-as-preset")).toBe(false);
      expect(has("staff-preset-from-kitchen-dialog")).toBe(false);
      expect(presetRequests()).toEqual([]);
    });

    it("is drawn for an administrator as the configurator's own words, inside the scene's screen", async () => {
      serve("as-sent");

      await mount(locale, ADMINISTRATOR);

      const button = elementOf("staff-save-as-preset");
      expect(button.textContent).toBe(words.open);
      expect(button.closest("main")).toBe(elementOf("stub-shared-view"));
      expect(presetRequests()).toEqual([]);
    });

    it("starts with its dialog closed for an administrator, and leaves the scene live", async () => {
      serve("as-sent");

      await mount(locale, ADMINISTRATOR);

      expect(has("staff-save-as-preset")).toBe(true);
      expect(has("staff-preset-from-kitchen-dialog")).toBe(false);
      expect(container().querySelector("[inert]")).toBeNull();
      expect(presetRequests()).toEqual([]);
    });

    it("is not drawn while the kitchen is still being read", async () => {
      server.script(() => "hold");

      await mount(locale, ADMINISTRATOR);

      expect(has("staff-save-as-preset")).toBe(false);
    });
  });

  describe("the dialog", () => {
    it.each(["fine", "coarse"] as const)(
      "opens on the dialog itself, with the intro and no name field, whatever the pointer (%s)",
      async (pointer) => {
        stubPointer(pointer);
        serve("as-sent");
        await mount(locale, ADMINISTRATOR);

        await openDialog();

        const dialog = elementOf("staff-preset-from-kitchen-dialog");
        expect(dialog.getAttribute("role")).toBe("dialog");
        expect(dialog.textContent).toContain(words.intro);
        expect(document.activeElement).toBe(dialog);
        expect(container().querySelector("input")).toBeNull();
        expect(elementOf("staff-preset-from-kitchen-confirm").textContent).toBe(
          words.confirm,
        );
      },
    );

    it("makes every other band of the scene's screen inert while it is open, and not itself", async () => {
      serve("as-sent");
      await mount(locale, ADMINISTRATOR);

      await openDialog();

      expect(elementOf("stub-scene").closest("[inert]")).not.toBeNull();
      expect(elementOf("staff-save-as-preset").hasAttribute("inert")).toBe(
        true,
      );
      expect(
        elementOf("staff-preset-from-kitchen-host").closest("[inert]"),
      ).toBeNull();
    });

    it("closes on the close action and gives focus back to the button", async () => {
      serve("as-sent");
      await mount(locale, ADMINISTRATOR);
      await openDialog();

      click(elementOf("staff-preset-from-kitchen-confirm-back"));
      await settle();

      expect(has("staff-preset-from-kitchen-dialog")).toBe(false);
      expect(document.activeElement).toBe(elementOf("staff-save-as-preset"));
      expect(elementOf("staff-save-as-preset").hasAttribute("inert")).toBe(
        false,
      );
      expect(presetRequests()).toEqual([]);
    });
  });

  describe("a save", () => {
    it("sends the copy on screen and the captured image, and nothing else, then says it is saved and closes", async () => {
      serve("as-sent");
      await mount(locale, ADMINISTRATOR, "sent");
      await openDialog();

      await pressSave();

      expect(presetRequests()).toHaveLength(1);
      const [request] = presetRequests();
      expect(request?.init.method).toBe("POST");
      expect(request?.init.referrerPolicy).toBe("same-origin");
      expect(bodyOfOnlyRequest()).toEqual({
        version: "sent",
        imageType: CAPTURED.imageType,
        image: CAPTURED.base64,
      });
      expect(statusLine()).toBe(words.saved);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(SAVED_NOTICE_MS + FADE_MS);
      });
      expect(has("staff-preset-from-kitchen-dialog")).toBe(false);
    });

    it("keeps the control off for the rest of the page view once the preset is made, with the saved line readable", async () => {
      serve("as-sent");
      await mount(locale, ADMINISTRATOR);
      await openDialog();
      await pressSave();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(SAVED_NOTICE_MS + FADE_MS);
      });

      const button = elementOf("staff-save-as-preset");
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.textContent).toBe(words.saved);
      click(button);
      await settle();

      expect(has("staff-preset-from-kitchen-dialog")).toBe(false);
      expect(presetRequests()).toHaveLength(1);
    });

    it("leaves the control on after a refusal, so the person can try again", async () => {
      serve("as-sent", { status: 503, body: { status: "unavailable" } });
      await mount(locale, ADMINISTRATOR);
      await openDialog();
      await pressSave();
      click(elementOf("staff-preset-from-kitchen-confirm-back"));
      await settle();

      const button = elementOf("staff-save-as-preset");
      expect(button.hasAttribute("aria-disabled")).toBe(false);
      expect(button.textContent).toBe(words.open);
    });

    it.each([
      [
        "the address names sent but only the current copy could be shown",
        "sent",
        "current",
        "current",
      ],
      [
        "the address names current and the current copy is shown",
        "current",
        "current",
        "current",
      ],
      [
        "the address names current but only the sent copy could be shown",
        "current",
        "as-sent",
        "sent",
      ],
      [
        "the address names nothing and the sent copy is shown",
        undefined,
        "as-sent",
        "sent",
      ],
    ] as const)(
      "names the copy the page shows, not the one the address asked for: %s",
      async (_, asked, source, expected) => {
        serve(source);
        await mount(locale, ADMINISTRATOR, asked);
        await openDialog();

        await pressSave();

        expect(bodyOfOnlyRequest().version).toBe(expected);
      },
    );

    it("holds the button and ignores Escape while the request is out", async () => {
      serve("as-sent", CREATED);
      await mount(locale, ADMINISTRATOR);
      await openDialog();
      server.script((request) =>
        request.url.pathname === PRESET_PATH
          ? "hold"
          : { body: SIGNED_IN_BODY },
      );

      await pressSave();
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      });

      expect(statusLine()).toBe(words.saving);
      expect(
        elementOf("staff-preset-from-kitchen-confirm").hasAttribute("disabled"),
      ).toBe(true);
      expect(has("staff-preset-from-kitchen-dialog")).toBe(true);
      expect(presetRequests()).toHaveLength(1);
    });

    it("sends nothing when the page is gone before the scene has been captured", async () => {
      serve("as-sent");
      let finishCapture: (image: typeof CAPTURED) => void = () => undefined;
      capture.image.mockReturnValue(
        new Promise((resolve) => {
          finishCapture = resolve;
        }),
      );
      await mount(locale, ADMINISTRATOR);
      await openDialog();
      await pressSave();

      screen?.unmount();
      screen = undefined;
      finishCapture(CAPTURED);
      await settle();

      expect(presetRequests()).toEqual([]);
    });

    it("sends nothing and says it failed when the scene cannot be captured", async () => {
      serve("as-sent");
      capture.image.mockRejectedValue(new Error("no scene"));
      await mount(locale, ADMINISTRATOR);
      await openDialog();

      await pressSave();

      expect(statusLine()).toBe(words.refusal.failed);
      expect(presetRequests()).toEqual([]);
    });
  });

  describe("what each answer says", () => {
    it.each([
      [
        "409 PRESET_LIBRARY_FULL",
        { status: 409, body: { code: "PRESET_LIBRARY_FULL" } },
        "libraryFull",
      ],
      [
        "422 PRESET_MATERIAL_NOT_OFFERED",
        { status: 422, body: { code: "PRESET_MATERIAL_NOT_OFFERED" } },
        "materialNotOffered",
      ],
      [
        "a 422 about the kitchen's findings",
        { status: 422, body: { code: "PRESET_HAS_FINDINGS" } },
        "failed",
      ],
      [
        "a 422 naming a missing sink",
        {
          status: 422,
          body: { code: "PRESET_MINIMUM_NOT_MET", missing: ["sink"] },
        },
        "missingSink",
      ],
      [
        "a 422 that is not a preset code",
        { status: 422, body: { code: "STAFF_KITCHEN_UNREADABLE" } },
        "failed",
      ],
      [
        "the staff bucket's 429 (no code)",
        {
          status: 429,
          body: { status: "rate-limited" },
          headers: { "retry-after": "30" },
        },
        "saveLimit",
      ],
      [
        "the creation cap's 429",
        { status: 429, body: { code: "PRESET_LIMIT_REACHED" } },
        "presetLimit",
      ],
      [
        "a 503",
        { status: 503, body: { status: "unavailable" } },
        "unavailable",
      ],
      ["a 403", { status: 403, body: { status: "forbidden" } }, "failed"],
      ["a 500", { status: 500 }, "failed"],
      ["no connection", "offline", "failed"],
    ] as const)(
      "tells %s as its own line, keeps the dialog and lets the person press again",
      async (_, answer, line) => {
        serve("as-sent", answer);
        await mount(locale, ADMINISTRATOR);
        await openDialog();

        await pressSave();

        expect(statusLine()).toBe(words.refusal[line]);
        expect(has("staff-preset-from-kitchen-dialog")).toBe(true);
        expect(
          elementOf("staff-preset-from-kitchen-confirm").hasAttribute(
            "disabled",
          ),
        ).toBe(false);
      },
    );

    it("closes the dialog and shows the session sheet, not inert, on a 401, and presses again only when the person does", async () => {
      serve("as-sent", { status: 401, body: { status: "unauthenticated" } });
      await mount(locale, ADMINISTRATOR);
      await openDialog();

      await pressSave();

      expect(getStaffSessionExpiry()).toBeDefined();
      expect(has("staff-preset-from-kitchen-dialog")).toBe(false);
      const sheet = elementOf("staff-session-sheet");
      expect(sheet.closest("[inert]")).toBeNull();
      expect(elementOf("stub-scene").closest("[inert]")).not.toBeNull();
      expect(presetRequests()).toHaveLength(1);
    });
  });
});
