// What the adversarial tests of hide, show and move share: a presets page that a test can unmount while a request is
// still out (the implementer's support module can only tear everything down at once), a library of any size, a stand-in
// server that answers a move from the request it was sent as the server's own rule does, and the page read by index.
import { act, createElement } from "react";
import { vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { StaffPresetsScreen } from "@/staff/staff-presets-screen";
import { resetStaffSessionExpiryForTests } from "@/staff/staff-session-expiry";
import type { StaffShellContext } from "@/staff/staff-shell";

import {
  mountInCatalogue,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";
import {
  installStaffKitchensServer,
  type RecordedRequest,
  type ServerAnswer,
  type StaffKitchensServer,
} from "../support/staff-kitchens-wire";
import {
  staffPresetIdOf,
  wirePreset,
  wirePresetList,
} from "../support/staff-presets-wire";

export type WriteAnswer = ServerAnswer | "hold" | "offline";
export const ID = staffPresetIdOf;
export const LIST_PATH = "/api/staff/presets";

const CONTEXT: StaffShellContext = {
  role: "administrator",
  email: "elena.munteanu@lemnaria.md",
  navigation: ["kitchens", "audit", "presets"],
};
const SIGNED_IN: ServerAnswer = {
  body: {
    state: "signed-in",
    email: CONTEXT.email,
    capabilities: ["preset.manage", "account.manage.own"],
  },
};

/** A library of `count` presets, serial 1..count, each typed-named `n<serial>x` so a name is never the tail of another. */
export function numberedLibrary(count: number): ServerAnswer {
  return {
    body: wirePresetList(
      Array.from({ length: count }, (_, index) =>
        wirePreset(index + 1, { typedName: nameOf(index + 1) }),
      ),
    ),
  };
}

export function nameOf(serial: number): string {
  return `n${String(serial)}x`;
}

/** The order after `presetId` is taken out and put at `toPosition` (from 1), as the store's own comment states it. */
export function orderAfterMove(
  order: readonly string[],
  presetId: string,
  toPosition: number,
): string[] {
  const others = order.filter((id) => id !== presetId);
  return [
    ...others.slice(0, toPosition - 1),
    presetId,
    ...others.slice(toPosition - 1),
  ];
}

export interface QaScreen {
  readonly server: StaffKitchensServer;
  readonly container: HTMLElement;
  readonly unmount: () => void;
  /** What `GET /api/staff/presets` answers; a function is asked once per read. */
  listAnswer: WriteAnswer | (() => WriteAnswer);
  /** What a write answers; the default is the server's own answer to a move and the matching one to a hide. */
  writeAnswer: (request: RecordedRequest) => WriteAnswer;
}

/** The answer a faithful server gives: a move is carried out on the order the request carried. */
export function faithfulAnswer(request: RecordedRequest): WriteAnswer {
  const segments = request.url.pathname.split("/");
  const presetId = segments.at(-2) ?? "";
  const body = JSON.parse(request.init.body as string) as Record<
    string,
    unknown
  >;
  if (segments.at(-1) === "visibility") {
    return { body: { id: presetId, status: body.status } };
  }
  return {
    body: {
      order: orderAfterMove(
        body.expectedOrder as string[],
        presetId,
        body.toPosition as number,
      ),
    },
  };
}

export async function mountQaScreen(
  locale: TestLocale,
  list: WriteAnswer = numberedLibrary(3),
): Promise<QaScreen> {
  vi.useFakeTimers();
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  vi.stubGlobal("location", {
    assign: () => undefined,
    reload: () => undefined,
  });
  const server = installStaffKitchensServer();
  let mounted: MountedScreen | undefined;
  const kept: { element?: HTMLElement } = {};
  const qa: QaScreen = {
    server,
    get container() {
      if (kept.element === undefined) throw new Error("not mounted");
      return kept.element;
    },
    unmount: () => {
      mounted?.unmount();
      mounted = undefined;
    },
    listAnswer: list,
    writeAnswer: faithfulAnswer,
  };
  server.script((request) => {
    const { pathname } = request.url;
    if (pathname === LIST_PATH) {
      return typeof qa.listAnswer === "function"
        ? qa.listAnswer()
        : qa.listAnswer;
    }
    if (pathname.endsWith("/position") || pathname.endsWith("/visibility")) {
      return qa.writeAnswer(request);
    }
    return SIGNED_IN;
  });
  mounted = mountInCatalogue(
    createElement(StaffPresetsScreen, { locale, context: CONTEXT }),
    locale,
  );
  kept.element = mounted.container;
  await settleQa();
  return qa;
}

/** Tears down what the screen's own `unmount` leaves: the clock, the stand-in `fetch`, the page. */
export function releaseQaScreen(qa: QaScreen | undefined): void {
  qa?.unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
}

export async function settleQa(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
}

/** Lets `ms` pass on the page's clock, then settles. */
export async function passQa(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await settleQa();
}

export function cardsOf(qa: QaScreen): HTMLElement[] {
  return Array.from(
    qa.container.querySelectorAll<HTMLElement>(
      '[data-testid="staff-preset-card"]',
    ),
  );
}

/** `#n` and name of each card, top to bottom. */
export function orderOnScreen(qa: QaScreen): string[] {
  return cardsOf(qa).map(
    (card) =>
      `${card.querySelector('[data-testid="staff-preset-position"]')?.textContent ?? ""}${
        card.querySelector('[data-testid="staff-preset-name"]')?.textContent ??
        ""
      }`,
  );
}

export type CardPart = "move-up" | "move-down" | "toggle" | "name";

export function partOf(
  qa: QaScreen,
  index: number,
  part: CardPart,
): HTMLElement {
  const card = cardsOf(qa)[index];
  const found = card?.querySelector<HTMLElement>(
    `[data-testid="staff-preset-${part}"]`,
  );
  if (found === null || found === undefined) {
    throw new Error(`card ${String(index)} has no ${part}`);
  }
  return found;
}

/** Presses a control as a keyboard does: focus is on it first. */
export function press(control: HTMLElement): void {
  act(() => {
    control.focus();
    control.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
  });
}

export function writesTo(qa: QaScreen): RecordedRequest[] {
  return qa.server.requests.filter((request) => request.init.method === "POST");
}

export function listReadsOf(qa: QaScreen): RecordedRequest[] {
  return qa.server.requests.filter(
    (request) =>
      request.url.pathname === LIST_PATH && request.init.method === "GET",
  );
}

export function liveTextsOf(qa: QaScreen): string[] {
  const page = qa.container.querySelector('[data-testid="staff-presets-page"]');
  if (page === null) return [];
  return Array.from(
    page.querySelectorAll('[role="status"], [role="alert"], [aria-live]'),
  )
    .map((region) => region.textContent.trim())
    .filter((text) => text !== "");
}

export function noticeTextOf(qa: QaScreen): string {
  return (
    qa.container
      .querySelector('[data-testid="staff-presets-notice"]')
      ?.textContent.trim() ?? ""
  );
}
