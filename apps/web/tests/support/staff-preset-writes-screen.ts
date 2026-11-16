// The presets page with its writes, as a DOM test drives it: the screen mounted over the stand-in for `fetch`, the list and
// the two write routes answered by variables a test sets, and the page read as a person reads it (the order of the cards,
// the live regions, where focus is). State is the module's: a suite calls `unmountWritesScreen` in `afterEach`.
import { act, createElement } from "react";
import { vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { resetStaffSessionExpiryForTests } from "@/staff/staff-session-expiry";
import { StaffPresetsScreen } from "@/staff/staff-presets-screen";
import type { StaffShellContext } from "@/staff/staff-shell";

import { flushPromises } from "./render-hook";
import {
  allIn,
  mountInCatalogue,
  requireIn,
  type MountedScreen,
  type TestLocale,
} from "./render-with-intl";
import {
  installStaffKitchensServer,
  type HeldRequest,
  type RecordedRequest,
  type ServerAnswer,
  type StaffKitchensServer,
} from "./staff-kitchens-wire";
import {
  PRESET_CARD,
  presetLineOf,
  staffPresetIdOf,
  wirePreset,
  wirePresetList,
} from "./staff-presets-wire";

export type ScriptedAnswer = ServerAnswer | "hold" | "offline";

const LIST_PATH = "/api/staff/presets";
const WRITE_PATH_ENDINGS = [
  "/position",
  "/visibility",
  "/working-copy",
  "/delete",
];
const ADMINISTRATOR_ADDRESS = "elena.munteanu@lemnaria.md";
const CONTEXT: StaffShellContext = {
  role: "administrator",
  email: ADMINISTRATOR_ADDRESS,
  navigation: ["kitchens", "audit", "presets"],
};
const LIVE_REGIONS = '[role="status"], [role="alert"], [aria-live]';

const PAGE = '[data-testid="staff-presets-page"]';
export const SKELETON = '[data-testid="staff-presets-skeleton"]';
export const NOTICE_REGION = '[data-testid="staff-presets-notice"]';
export const TOAST_REGION = '[data-testid="staff-presets-toast-region"]';
export const TOAST = '[data-testid="staff-presets-toast"]';

/** The names the cards of `libraryOf` carry, in the order they start in. */
export const NAMES = ["Alfa", "Beta", "Gamma", "Delta"] as const;

export interface WritesScreen {
  readonly server: StaffKitchensServer;
  /** What `GET /api/staff/presets` answers next. */
  listAnswer: ScriptedAnswer;
  /** What either write route answers next. */
  writeAnswer: ScriptedAnswer;
  /** When set, answers each write from its request, in place of `writeAnswer`: a stand-in for a server that stores. */
  writeResponder: ((request: RecordedRequest) => ScriptedAnswer) | undefined;
}

let screen: MountedScreen | undefined;
let current: WritesScreen | undefined;

/** Every address the page was sent to by a full navigation (`location.assign`) since the screen was mounted. */
export const navigations: string[] = [];

/** One entry for each `location.reload()` since the screen was mounted. */
export const reloads: string[] = [];

/** The wire list of the first `count` presets, named by `NAMES`, in order. */
export function libraryOf(
  count: number,
  statuses: Readonly<Record<number, "published" | "hidden">> = {},
): ServerAnswer {
  return {
    body: wirePresetList(
      NAMES.slice(0, count).map((typedName, index) =>
        wirePreset(index + 1, {
          typedName,
          status: statuses[index + 1] ?? "published",
        }),
      ),
    ),
  };
}

/** The wire list of the presets given by serial, in that order, each named after its serial. The server renumbers. */
export function listInOrder(serials: readonly number[]): ServerAnswer {
  return {
    body: wirePresetList(
      serials.map((serial, index) =>
        wirePreset(serial, {
          position: index + 1,
          typedName: NAMES[serial - 1],
        }),
      ),
    ),
  };
}

export function orderAnswer(serials: readonly number[]): ServerAnswer {
  return { body: { order: serials.map(staffPresetIdOf) } };
}

/** Mounts the screen with a list of `libraryOf(count)` and waits until it is drawn. */
export async function mountWritesScreen(
  locale: TestLocale,
  list: ServerAnswer = libraryOf(3),
): Promise<WritesScreen> {
  vi.useFakeTimers();
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  navigations.length = 0;
  reloads.length = 0;
  vi.stubGlobal("location", {
    assign: (address: string) => navigations.push(address),
    reload: () => reloads.push("reload"),
  });
  const server = installStaffKitchensServer();
  const writes: WritesScreen = {
    server,
    listAnswer: list,
    writeAnswer: { status: 503, body: { status: "unavailable" } },
    writeResponder: undefined,
  };
  server.script((request) => answerOf(writes, request));
  screen = mountInCatalogue(
    createElement(StaffPresetsScreen, { locale, context: CONTEXT }),
    locale,
  );
  current = writes;
  await settle();
  return writes;
}

function answerOf(writes: WritesScreen, request: RecordedRequest) {
  const { pathname } = request.url;
  if (pathname === LIST_PATH) return writes.listAnswer;
  if (WRITE_PATH_ENDINGS.some((ending) => pathname.endsWith(ending))) {
    return writes.writeResponder?.(request) ?? writes.writeAnswer;
  }
  return {
    body: {
      state: "signed-in",
      email: ADMINISTRATOR_ADDRESS,
      capabilities: ["preset.manage", "account.manage.own"],
    },
  };
}

/** Takes the page away and leaves the stand-ins as they are, so an answer can still arrive for a page that has gone. */
export function leavePage(): void {
  screen?.unmount();
  screen = undefined;
}

export function unmountWritesScreen(): void {
  screen?.unmount();
  screen = undefined;
  current = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
}

export async function settle(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
  await flushPromises(2);
}

/** Lets `ms` of the page's own time pass, then settles. */
export async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await settle();
}

export function page(): HTMLElement {
  if (screen === undefined) throw new Error("nothing is mounted");
  return screen.container;
}

export function cards(): HTMLElement[] {
  return allIn(page(), PRESET_CARD);
}

/** `#n` and name of each card, top to bottom. */
export function lines(): string[] {
  return cards().map(presetLineOf);
}

export function cardNamed(name: string): HTMLElement {
  const found = cards().find((card) => presetLineOf(card).endsWith(name));
  if (found === undefined) throw new Error(`no card is named ${name}`);
  return found;
}

export type CardControl =
  | "move-up"
  | "move-down"
  | "toggle"
  | "edit"
  | "delete";

export function controlOf(name: string, control: CardControl): HTMLElement {
  return requireIn(cardNamed(name), `[data-testid="staff-preset-${control}"]`);
}

/** Presses a control as a keyboard does: focus is on it first. */
export function pressWithFocus(control: HTMLElement): void {
  act(() => {
    control.focus();
    control.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
  });
}

export function writes(): RecordedRequest[] {
  return requestsTo((request) => request.init.method === "POST");
}

export function listReads(): RecordedRequest[] {
  return requestsTo(
    (request) =>
      request.url.pathname === LIST_PATH && request.init.method === "GET",
  );
}

function requestsTo(
  matches: (request: RecordedRequest) => boolean,
): RecordedRequest[] {
  if (current === undefined) throw new Error("nothing is mounted");
  return current.server.requests.filter(matches);
}

/** The JSON body of the first write sent. */
export function bodyOfWrite(): unknown {
  const [first] = writes();
  if (first === undefined) throw new Error("no write was sent");
  return JSON.parse(first.init.body as string);
}

/** The latest request of `method` still waiting for its answer. */
export function heldRequest(method: "GET" | "POST"): HeldRequest {
  if (current === undefined) throw new Error("nothing is mounted");
  const waiting = current.server.held.filter(
    (held) => held.init.method === method && !answered.has(held),
  );
  const found = waiting.at(-1);
  if (found === undefined) throw new Error(`no ${method} is held`);
  return found;
}

const answered = new WeakSet<HeldRequest>();

/** Answers a held request and lets the page take the answer. */
export async function answerHeld(
  held: HeldRequest,
  answer: ServerAnswer,
): Promise<void> {
  answered.add(held);
  await act(async () => {
    held.answer(answer);
    await Promise.resolve();
  });
  await settle();
}

/** The text of every live region and alert of the presets page that has any, in page order. */
export function liveTexts(): string[] {
  return allIn(requireIn(page(), PAGE), LIVE_REGIONS)
    .map((region) => region.textContent.trim())
    .filter((text) => text !== "");
}

export function textOf(selector: string): string {
  return requireIn(page(), selector).textContent.trim();
}
