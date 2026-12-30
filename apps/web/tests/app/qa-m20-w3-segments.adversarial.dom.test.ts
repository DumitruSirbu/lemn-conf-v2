// @vitest-environment happy-dom
//
// Adversarial QA of M20 W3 S1 and S1b: the consumer organization's kitchens page has no segment control and never names
// drafts, in any state a person can walk it into, and asks for the sent kitchens alone. The manufacturer's page is the
// control that the search finds them.
import {
  staffKitchenSegmentsOf,
  staffKitchenVisibilityOf,
  type AdminOrganizationKind,
} from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { StaffKitchensScreen } from "@/staff/staff-kitchens-list";
import { resetStaffSessionExpiryForTests } from "@/staff/staff-session-expiry";

import { flushPromises } from "../support/render-hook";
import {
  allIn,
  click,
  mountInCatalogue,
  typeInto,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";
import {
  installStaffKitchensServer,
  UNAVAILABLE_ANSWER,
  wireList,
  wireRow,
  type ServerAnswer,
  type StaffKitchensServer,
} from "../support/staff-kitchens-wire";

const SETTLE_MS = 600;
const DRAFT_WORDS = /ciorn|черновик/i;
type AnswerName = "empty" | "rows" | "manyPages" | "failed";
const ANSWERS: Readonly<Record<AnswerName, ServerAnswer>> = {
  empty: { body: wireList([]) },
  rows: { body: wireList([wireRow(1), wireRow(2)], { changedCount: 1 }) },
  manyPages: { body: wireList([wireRow(1)], { total: 45 }) },
  failed: UNAVAILABLE_ANSWER,
};

interface Action {
  readonly control: "radio" | "checkbox" | "button" | "search" | "status";
  readonly pick: number;
  readonly answer: AnswerName;
}

const actions = fc.array(
  fc.record({
    control: fc.constantFrom(
      "radio" as const,
      "checkbox" as const,
      "button" as const,
      "search" as const,
      "status" as const,
    ),
    pick: fc.nat({ max: 20 }),
    answer: fc.constantFrom("empty", "rows", "manyPages", "failed"),
  }),
  { maxLength: 10 },
);

let screen: MountedScreen | undefined;
let server: StaffKitchensServer;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  leave();
  vi.useRealTimers();
});

function arrive(): void {
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  vi.stubGlobal("location", { assign: () => undefined });
  server = installStaffKitchensServer();
}

function leave(): void {
  screen?.unmount();
  screen = undefined;
  vi.unstubAllGlobals();
  document.body.replaceChildren();
}

async function settle(milliseconds = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
    await vi.advanceTimersByTimeAsync(0);
  });
  await flushPromises(2);
}

async function visit(
  kind: AdminOrganizationKind,
  {
    locale,
    isDesktop,
  }: { readonly locale: TestLocale; readonly isDesktop: boolean },
): Promise<HTMLElement> {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: isDesktop,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  screen = mountInCatalogue(
    createElement(StaffKitchensScreen, {
      locale,
      context: {
        role: "administrator",
        email: "admin@example.test",
        navigation: ["kitchens"],
      },
      segments: staffKitchenSegmentsOf(staffKitchenVisibilityOf(kind)),
    }),
    locale,
  );
  await settle();
  return screen.container;
}

async function perform(
  page: HTMLElement,
  { control, pick }: Action,
): Promise<void> {
  if (control === "search") {
    const box = page.querySelector<HTMLInputElement>('input[type="search"]');
    if (box !== null) typeInto(box, pick % 2 === 0 ? "" : `q${String(pick)}`);
  } else if (control === "status") {
    const select = page.querySelector("select");
    if (select !== null && !select.disabled) {
      act(() => {
        select.selectedIndex = pick % select.options.length;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
    }
  } else {
    const found = allIn<HTMLInputElement>(
      page,
      control === "button" ? "button" : `input[type="${control}"]`,
    );
    const target = found[pick % Math.max(found.length, 1)];
    if (target !== undefined) click(target);
  }
  await settle(SETTLE_MS);
}

function offeredRadios(page: HTMLElement): string[] {
  return allIn<HTMLInputElement>(page, 'input[type="radio"]').map(
    (radio) => radio.value,
  );
}

function askedSegments(): (string | null)[] {
  return server.requests
    .filter(({ url }) => url.pathname === "/api/staff/kitchens")
    .map(({ url }) => url.searchParams.get("segment"));
}

describe.each([
  { locale: "ro" as const, isDesktop: false },
  { locale: "ro" as const, isDesktop: true },
  { locale: "ru" as const, isDesktop: false },
  { locale: "ru" as const, isDesktop: true },
])("the kitchens page in $locale, desktop $isDesktop", (view) => {
  it("offers the consumer organization no segment, names no draft and asks for sent alone, whatever is done", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("empty", "rows", "failed"),
        actions,
        async (first, walk) => {
          arrive();
          let answer = ANSWERS[first];
          server.script(() => answer);
          const page = await visit("consumer", view);
          expect(page.innerHTML).not.toMatch(DRAFT_WORDS);
          for (const action of walk) {
            answer = ANSWERS[action.answer];
            await perform(page, action);
            expect(page.innerHTML).not.toMatch(DRAFT_WORDS);
            expect(offeredRadios(page)).toEqual([]);
            expect(page.querySelector("fieldset")).toBeNull();
          }
          expect(askedSegments().length).toBeGreaterThan(0);
          expect(askedSegments().filter((asked) => asked !== "sent")).toEqual(
            [],
          );
          leave();
        },
      ),
      { numRuns: 25 },
    );
  });

  it("keeps the status filter enabled, whether the list is empty or not", async () => {
    for (const answer of [ANSWERS.empty, ANSWERS.rows]) {
      arrive();
      server.script(() => answer);

      const page = await visit("consumer", view);

      expect(page.querySelector("select")?.disabled).toBe(false);
      leave();
    }
  });

  it("finds drafts by the same search on a manufacturer's page, which offers them second", async () => {
    arrive();
    server.script(() => ANSWERS.empty);

    const page = await visit("manufacturer", view);

    expect(offeredRadios(page)).toEqual(["sent", "drafts", "all"]);
    expect(page.innerHTML).toMatch(DRAFT_WORDS);
  });
});
