// @vitest-environment happy-dom
//
// *the button* on the staff 3D page, attacked at the press (M13 W8b, ADR 0186 decision 13): one press is one
// request, a request in flight cannot be dismissed, a made preset switches the control off for the page view, and the
// dialog's focus goes where a keyboard person needs it. The scene is a stub that draws a `<main>`; the capture is a stub.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { captureSceneImage } from "@/scene/capture-scene-image";
import { getStaffSessionExpiry } from "@/staff/staff-session-expiry";

import {
  ADMINISTRATOR,
  CAPTURED,
  CATALOGUES,
  FADE_MS,
  LOCALES,
  SAVED_NOTICE_MS,
  bodyOf,
  elementOf,
  has,
  heldPresetRequest,
  mountPage,
  pressChip,
  pressKey,
  pressSave,
  presetRequestsOf,
  resetAfterEach,
  serve,
  settle,
  startServer,
  statusLine,
  type MountedPage,
} from "../support/staff-3d-preset-harness";
import { click } from "../support/render-with-intl";
import type { StaffKitchensServer } from "../support/staff-kitchens-wire";

vi.mock("@/scene/capture-scene-image", () => ({
  captureSceneImage: vi.fn(),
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

let server: StaffKitchensServer;
let page: MountedPage | undefined;

beforeEach(() => {
  server = startServer();
});

afterEach(() => {
  resetAfterEach(page);
  page = undefined;
});

async function openedFor(locale: "ro" | "ru"): Promise<MountedPage> {
  page = await mountPage({ locale, context: ADMINISTRATOR });
  await pressChip(page);
  return page;
}

async function afterSavedNotice(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SAVED_NOTICE_MS + FADE_MS);
  });
}

describe.each(LOCALES)("the preset control's press in %s", (locale) => {
  const words = CATALOGUES[locale].presetSave;

  describe("one press is one request", () => {
    it("sends one request, with the scene captured once, when the confirm action is pressed twice before the answer", async () => {
      serve(server, "as-sent", "hold");
      const open = await openedFor(locale);
      const confirm = elementOf(open, "staff-preset-from-kitchen-confirm");

      // Two events of their own, each flushed as the browser flushes a discrete event: React 19 inside one `act` would
      // queue both before the button is disabled, which no browser does.
      click(confirm);
      click(confirm);
      await settle();

      expect(vi.mocked(captureSceneImage)).toHaveBeenCalledTimes(1);
      expect(presetRequestsOf(server)).toHaveLength(1);
    });

    it("sends one request when the confirm action is pressed again while the scene is still being captured", async () => {
      serve(server, "as-sent");
      let finishCapture: (image: typeof CAPTURED) => void = () => undefined;
      vi.mocked(captureSceneImage).mockReturnValue(
        new Promise((resolve) => {
          finishCapture = resolve;
        }),
      );
      const open = await openedFor(locale);

      await pressSave(open);
      await pressSave(open);
      finishCapture(CAPTURED);
      await settle();

      expect(vi.mocked(captureSceneImage)).toHaveBeenCalledTimes(1);
      expect(presetRequestsOf(server)).toHaveLength(1);
    });

    it("sends nothing when the confirm action is pressed after the preset was made, before the dialog closes", async () => {
      serve(server, "as-sent");
      const open = await openedFor(locale);
      await pressSave(open);

      expect(statusLine(open)).toBe(words.saved);
      click(elementOf(open, "staff-preset-from-kitchen-confirm"));
      await settle();

      expect(presetRequestsOf(server)).toHaveLength(1);
      expect(vi.mocked(captureSceneImage)).toHaveBeenCalledTimes(1);
    });

    it("sends the body as exactly version, imageType and image, with nothing of the kitchen or the person", async () => {
      serve(server, "as-sent");
      const open = await openedFor(locale);

      await pressSave(open);

      const body = bodyOf(presetRequestsOf(server)[0]) as Record<
        string,
        unknown
      >;
      expect(Object.keys(body).sort()).toEqual([
        "image",
        "imageType",
        "version",
      ]);
      expect(body).toEqual({
        version: "sent",
        imageType: CAPTURED.imageType,
        image: CAPTURED.base64,
      });
    });

    it("opens one dialog, not two, when the button is pressed twice", async () => {
      serve(server, "as-sent");
      const mounted = await mountPage({ locale, context: ADMINISTRATOR });
      page = mounted;

      act(() => {
        const chip = elementOf(mounted, "staff-save-as-preset");
        chip.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        chip.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      await settle();

      expect(
        mounted.container.querySelectorAll(
          '[data-testid="staff-preset-from-kitchen-dialog"]',
        ),
      ).toHaveLength(1);
    });
  });

  describe("a made preset", () => {
    it("switches the control off even when the dialog is dismissed during the saved notice", async () => {
      serve(server, "as-sent");
      const open = await openedFor(locale);
      await pressSave(open);

      click(elementOf(open, "staff-preset-from-kitchen-scrim"));
      await settle();
      await afterSavedNotice();

      expect(has(open, "staff-preset-from-kitchen-dialog")).toBe(false);
      const chip = elementOf(open, "staff-save-as-preset");
      expect(chip.getAttribute("aria-disabled")).toBe("true");
      expect(chip.hasAttribute("disabled")).toBe(false);
      expect(chip.textContent).toBe(words.saved);
      click(chip);
      await settle();
      expect(has(open, "staff-preset-from-kitchen-dialog")).toBe(false);
      expect(presetRequestsOf(server)).toHaveLength(1);
    });

    it("does not offer the dialog again after a refusal then a success", async () => {
      serve(server, "as-sent", {
        status: 503,
        body: { status: "unavailable" },
      });
      const open = await openedFor(locale);
      await pressSave(open);
      expect(statusLine(open)).toBe(words.refusal.unavailable);
      serve(server, "as-sent");

      await pressSave(open);
      await afterSavedNotice();
      click(elementOf(open, "staff-save-as-preset"));
      await settle();

      expect(has(open, "staff-preset-from-kitchen-dialog")).toBe(false);
      expect(presetRequestsOf(server)).toHaveLength(2);
    });
  });

  describe("a request in flight", () => {
    it.each([
      ["the scrim", "staff-preset-from-kitchen-scrim"],
      ["the close action", "staff-preset-from-kitchen-confirm-back"],
      ["the round ×", "staff-preset-from-kitchen-close"],
    ])("is not dismissed by %s", async (_, testId) => {
      serve(server, "as-sent", "hold");
      const open = await openedFor(locale);
      await pressSave(open);

      click(elementOf(open, testId));
      await settle();

      expect(has(open, "staff-preset-from-kitchen-dialog")).toBe(true);
      expect(statusLine(open)).toBe(words.saving);
      expect(presetRequestsOf(server)).toHaveLength(1);
    });

    it("says it is saved and closes when the held answer arrives after the person pressed Escape and the scrim", async () => {
      serve(server, "as-sent", "hold");
      const open = await openedFor(locale);
      await pressSave(open);
      pressKey(document, "Escape");
      click(elementOf(open, "staff-preset-from-kitchen-scrim"));

      act(() => {
        heldPresetRequest(server).answer({ status: 201, body: { id: "p" } });
      });
      await settle();

      expect(statusLine(open)).toBe(words.saved);
      await afterSavedNotice();
      expect(has(open, "staff-preset-from-kitchen-dialog")).toBe(false);
      expect(elementOf(open, "staff-save-as-preset").textContent).toBe(
        words.saved,
      );
    });

    it("lets Escape and the scrim close the dialog again once a refusal has come back", async () => {
      serve(server, "as-sent", "hold");
      const open = await openedFor(locale);
      await pressSave(open);
      act(() => {
        heldPresetRequest(server).answer({ status: 503, body: {} });
      });
      await settle();
      expect(statusLine(open)).toBe(words.refusal.unavailable);

      pressKey(document, "Escape");
      await settle();

      expect(has(open, "staff-preset-from-kitchen-dialog")).toBe(false);
    });
  });

  describe("focus", () => {
    it("keeps Tab inside the dialog: from the round × to the close action, and from the close action back to the round ×", async () => {
      serve(server, "as-sent");
      const open = await openedFor(locale);
      const dialog = elementOf(open, "staff-preset-from-kitchen-dialog");
      const back = elementOf(open, "staff-preset-from-kitchen-confirm-back");
      const cross = elementOf(open, "staff-preset-from-kitchen-close");

      cross.focus();
      pressKey(cross, "Tab");
      expect(document.activeElement).toBe(back);

      pressKey(back, "Tab", { shiftKey: true });
      expect(document.activeElement).toBe(cross);
      expect(dialog.contains(document.activeElement)).toBe(true);
    });

    it("moves focus to the close action while the request is out and back to the confirm action when a refusal returns", async () => {
      serve(server, "as-sent", "hold");
      const open = await openedFor(locale);
      const confirm = elementOf(open, "staff-preset-from-kitchen-confirm");
      confirm.focus();

      await pressSave(open);
      expect(document.activeElement).toBe(
        elementOf(open, "staff-preset-from-kitchen-confirm-back"),
      );

      act(() => {
        heldPresetRequest(server).answer({ status: 500 });
      });
      await settle();
      expect(document.activeElement).toBe(confirm);
    });

    it.each([
      [
        "Escape",
        () => {
          pressKey(document, "Escape");
        },
      ],
      [
        "the scrim",
        (open: MountedPage) => {
          click(elementOf(open, "staff-preset-from-kitchen-scrim"));
        },
      ],
      [
        "the round ×",
        (open: MountedPage) => {
          click(elementOf(open, "staff-preset-from-kitchen-close"));
        },
      ],
    ] as const)(
      "goes back to the button when the dialog is closed by %s",
      async (_, dismiss) => {
        serve(server, "as-sent");
        const open = await openedFor(locale);

        dismiss(open);
        await settle();

        expect(has(open, "staff-preset-from-kitchen-dialog")).toBe(false);
        expect(document.activeElement).toBe(
          elementOf(open, "staff-save-as-preset"),
        );
        expect(open.container.querySelector("[inert]")).toBeNull();
      },
    );

    it("leaves nothing inert once the dialog has closed after a saved notice", async () => {
      serve(server, "as-sent");
      const open = await openedFor(locale);
      await pressSave(open);
      await afterSavedNotice();

      expect(open.container.querySelector("[inert]")).toBeNull();
      expect(document.activeElement).toBe(
        elementOf(open, "staff-save-as-preset"),
      );
    });
  });

  describe("a page that goes while a request is out", () => {
    it("raises no session sheet when the page is gone before a 401 comes back", async () => {
      serve(server, "as-sent", "hold");
      const open = await openedFor(locale);
      await pressSave(open);

      open.unmount();
      act(() => {
        heldPresetRequest(server).answer({
          status: 401,
          body: { status: "unauthenticated" },
        });
      });
      await settle();

      expect(getStaffSessionExpiry()).toBeUndefined();
    });

    it("raises no session sheet when the page is gone before the scene is captured and the route then answers 401", async () => {
      serve(server, "as-sent", {
        status: 401,
        body: { status: "unauthenticated" },
      });
      let finishCapture: (image: typeof CAPTURED) => void = () => undefined;
      vi.mocked(captureSceneImage).mockReturnValue(
        new Promise((resolve) => {
          finishCapture = resolve;
        }),
      );
      const open = await openedFor(locale);
      await pressSave(open);

      open.unmount();
      finishCapture(CAPTURED);
      await settle();

      expect(getStaffSessionExpiry()).toBeUndefined();
    });
  });
});
