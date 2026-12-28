// The staff 3D page with an administrator's *Salvează ca preset* on it (M13 W8b), as the adversarial specs of the control
// meet it: a root they can re-render (a role changes under a mounted page) and unmount, the kitchen read and the preset
// route as a scripted server, and the usual words for pressing and waiting. A spec file mocks
// `@/app/s/[token]/shared-design-view` (the scene it draws a `<main>` with) and `@/scene/capture-scene-image` itself,
// because `vi.mock` must stand in the file that is under test.
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { captureSceneImage } from "@/scene/capture-scene-image";
import { PriceBookProvider } from "@/price/price-book-provider";
import { StaffKitchen3dScreen } from "@/staff/staff-kitchen-3d-screen";
import { resetStaffSessionExpiryForTests } from "@/staff/staff-session-expiry";
import type { StaffShellContext } from "@/staff/staff-shell";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { flushPromises } from "./render-hook";
import { click, requireIn, type TestLocale } from "./render-with-intl";
import { SAMPLE_PRICE_ROOT } from "./sample-price-root";
import { STAFF_KITCHEN_ID, WIRE_DESIGN } from "./staff-kitchen-wire";
import {
  installStaffKitchensServer,
  type RecordedRequest,
  type ServerAnswer,
  type StaffKitchensServer,
} from "./staff-kitchens-wire";

export const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
export const LOCALES: readonly TestLocale[] = ["ro", "ru"];

export const ADMINISTRATOR: StaffShellContext = {
  role: "administrator",
  email: "ana.munteanu@lemnaria.md",
  navigation: ["kitchens", "presets"],
};
export const OPERATOR: StaffShellContext = {
  role: "operator",
  email: "mihai.rusu@lemnaria.md",
  navigation: ["kitchens"],
};

export const CAPTURED = {
  imageType: "image/png",
  base64: "iVBORw0KGgo=",
} as const;
export const CREATED: ServerAnswer = { status: 201, body: { id: "preset-1" } };
export const SAVED_NOTICE_MS = 1000;
export const FADE_MS = 200;

const READ_PATH = `/api/staff/kitchens/${STAFF_KITCHEN_ID}/3d`;
const PRESET_PATH = `/api/staff/kitchens/${STAFF_KITCHEN_ID}/preset`;
const SIGNED_IN_BODY = {
  state: "signed-in",
  email: ADMINISTRATOR.email,
  capabilities: ["design.read.any", "preset.create", "account.manage.own"],
};

/** A mounted page whose context a test can change, as the server does when it renders the same page for another role. */
export interface MountedPage {
  readonly container: HTMLDivElement;
  readonly rerenderAs: (context: StaffShellContext) => void;
  readonly unmount: () => void;
}

export interface PageChoice {
  readonly locale: TestLocale;
  readonly context: StaffShellContext;
  readonly version?: "sent" | "current" | undefined;
}

export const originalMatchMedia = window.matchMedia;

/** What every spec of the control starts from: the clock is the test's, the capture answers, `fetch` is the server. */
export function startServer(): StaffKitchensServer {
  vi.useFakeTimers();
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  vi.mocked(captureSceneImage).mockReset();
  vi.mocked(captureSceneImage).mockResolvedValue(CAPTURED);
  return installStaffKitchensServer();
}

/** The kitchen's own read answers with `source`, and the preset route with `presetAnswer`. */
export function serve(
  server: StaffKitchensServer,
  source: "as-sent" | "current",
  presetAnswer: ServerAnswer | "hold" | "offline" = CREATED,
): void {
  server.script((request) => {
    if (request.url.pathname === READ_PATH) {
      return { body: { design: WIRE_DESIGN, source } };
    }
    if (request.url.pathname === PRESET_PATH) return presetAnswer;
    return { body: SIGNED_IN_BODY };
  });
}

export function presetRequestsOf(
  server: StaffKitchensServer,
): RecordedRequest[] {
  return server.requests.filter(({ url }) => url.pathname === PRESET_PATH);
}

export async function settle(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
  await flushPromises(2);
}

export async function mountPage({
  locale,
  context,
  version,
}: PageChoice): Promise<MountedPage> {
  const container = document.createElement("div");
  document.body.append(container);
  const root: Root = createRoot(container);
  let isMounted = true;
  const draw = (shownTo: StaffShellContext): void => {
    act(() => {
      root.render(pageElement({ locale, context: shownTo, version }));
    });
  };
  draw(context);
  await settle();
  return {
    container,
    rerenderAs: draw,
    unmount: () => {
      if (!isMounted) return;
      isMounted = false;
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function pageElement({ locale, context, version }: PageChoice) {
  return createElement(PriceBookProvider, {
    reviewMode: "quote",
    catalogue: undefined,
    root: SAMPLE_PRICE_ROOT,
    children: createElement(NextIntlClientProvider, {
      locale,
      messages: CATALOGUES[locale] as typeof roMessages,
      timeZone: "Europe/Chisinau",
      children: createElement(StaffKitchen3dScreen, {
        locale,
        context,
        designId: STAFF_KITCHEN_ID,
        version,
      }),
    }),
  });
}

export function has(page: MountedPage, testId: string): boolean {
  return page.container.querySelector(`[data-testid="${testId}"]`) !== null;
}

export function elementOf(page: MountedPage, testId: string): HTMLElement {
  return requireIn(page.container, `[data-testid="${testId}"]`);
}

export async function pressChip(page: MountedPage): Promise<void> {
  click(elementOf(page, "staff-save-as-preset"));
  await settle();
}

export async function pressSave(page: MountedPage): Promise<void> {
  click(elementOf(page, "staff-preset-from-kitchen-confirm"));
  await settle();
}

export function statusLine(page: MountedPage): string {
  return elementOf(page, "staff-preset-from-kitchen-status").textContent;
}

export function pressKey(
  target: Element | Document,
  key: string,
  options: KeyboardEventInit = {},
): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...options,
      }),
    );
  });
}

/** The scripted preset request that is still unanswered, once the save has reached it. */
export function heldPresetRequest(server: StaffKitchensServer) {
  const [request] = server.held.filter(
    ({ url }) => url.pathname === PRESET_PATH,
  );
  if (request === undefined) throw new Error("no preset request is held");
  return request;
}

export function bodyOf(request: RecordedRequest | undefined): unknown {
  return JSON.parse(request?.init.body as string);
}

export function resetAfterEach(page: MountedPage | undefined): void {
  page?.unmount();
  window.matchMedia = originalMatchMedia;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
}
