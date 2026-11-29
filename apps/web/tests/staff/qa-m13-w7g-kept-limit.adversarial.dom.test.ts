// @vitest-environment happy-dom
//
// Adversarial QA of wave M13-W7g: the one limit the note, status and unhide hooks can still meet is the kept kitchen-open
// bucket, through the quiet re-read that follows a 409 or a 404. The three write routes name no limiter, so a `429` that
// reaches a write hook is not the route's; it must read as a plain failure and hold nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roMessages from "../../src/messages/ro.json";
import { allIn, click, requireIn } from "../support/render-with-intl";
import {
  chooseOption,
  conflict,
  ONE_REFUSAL,
  readsOf,
  routeKitchen,
  statusSaved,
  writesOf,
} from "../support/staff-kitchen-actions-screen";
import { wireKitchen } from "../support/staff-kitchen-wire";
import { RATE_LIMITED_ANSWER } from "../support/staff-kitchens-wire";

import {
  setUpScreenHarness,
  type KitchenAnswer,
  type ScreenHarness,
} from "./qa-l3-u3-harness.adversarial";

vi.mock("@/scene/kitchen-canvas", async () => {
  const { createElement: element } = await import("react");
  return {
    default: () => null,
    ViewOnlyKitchenCanvas: () => element("canvas"),
  };
});

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
  detectWebGLSupport: () => true,
}));

const actions = roMessages.staffActions;
const lists = roMessages.staffKitchens;
const A_DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_AFTER_FORMS_SECONDS = [1, 30, 900, 7200] as const;

let harness: ScreenHarness;

beforeEach(() => {
  harness = setUpScreenHarness();
});

afterEach(() => {
  harness.tearDown();
});

function statusControl(): HTMLElement {
  return requireIn(harness.container(), '[data-testid="staff-status-control"]');
}

function statusButton(): HTMLButtonElement {
  return requireIn<HTMLButtonElement>(statusControl(), "button");
}

function statusBadgeText(): string | null {
  return requireIn(
    harness.container(),
    '[data-testid="staff-kitchen-status"] [data-kind="status"]',
  ).textContent;
}

async function saveStatus(value: string): Promise<void> {
  chooseOption(requireIn<HTMLSelectElement>(statusControl(), "select"), value);
  click(statusButton());
  await harness.settle();
}

function pageStillShowsTheKitchen(): boolean {
  return (
    allIn(harness.container(), '[data-testid="staff-kitchen-profile"]')
      .length === 1
  );
}

function serveWithRereadAnswering(
  reread: KitchenAnswer,
  routes: Parameters<typeof routeKitchen>[0],
  firstRead: Record<string, unknown> = wireKitchen(),
): void {
  let reads = 0;
  harness.answers(
    routeKitchen({
      ...routes,
      read: () => {
        reads += 1;
        return reads === 1 ? { body: firstRead } : reread;
      },
    }),
  );
}

describe("a status conflict whose re-read goes through the kept kitchen-open bucket and is limited", () => {
  describe.each(RETRY_AFTER_FORMS_SECONDS)("with a wait of %i s", (seconds) => {
    it.each([
      ["changed-meanwhile", lists.statusNew, actions.statusChangedMeanwhile],
      ["not-sent", lists.statusNew, actions.statusNotSent],
    ])(
      "keeps the page as it was, does not claim a re-read after the 409 %s, and asks once",
      async (word, badgeBefore, claimsReread) => {
        serveWithRereadAnswering(RATE_LIMITED_ANSWER(seconds), {
          status: () => conflict(word),
        });
        await harness.mount();

        await saveStatus("contacted");
        await harness.pass(A_DAY_MS);

        expect(readsOf(harness.server)).toHaveLength(2);
        expect(writesOf(harness.server)).toHaveLength(1);
        expect(statusBadgeText()).toBe(badgeBefore);
        expect(pageStillShowsTheKitchen()).toBe(true);
        const sentence = requireIn(
          statusControl(),
          '[data-tone="warning"]',
        ).textContent;
        expect(sentence).not.toContain(claimsReread);
        expect(sentence).toContain(
          word === "not-sent"
            ? actions.statusNotSentUnread
            : actions.statusChangedMeanwhileUnread,
        );
      },
    );
  });

  it("does not hold the save button for the re-read's wait, so the person's own press after the 409 is sent at once", async () => {
    let writes = 0;
    let reads = 0;
    harness.answers(
      routeKitchen({
        read: () => {
          reads += 1;
          return reads === 1
            ? { body: wireKitchen() }
            : RATE_LIMITED_ANSWER(900);
        },
        status: () => {
          writes += 1;
          return writes === 1
            ? conflict("changed-meanwhile")
            : statusSaved("contacted");
        },
      }),
    );
    await harness.mount();
    await saveStatus("contacted");
    expect(statusButton().getAttribute("aria-disabled")).toBeNull();

    click(statusButton());
    await harness.settle();

    expect(writesOf(harness.server)).toHaveLength(2);
    expect(statusBadgeText()).toBe(lists.statusContacted);
  });
});

describe("an unhide answered 409 or 404 whose re-read is limited", () => {
  function hiddenKitchen(): Record<string, unknown> {
    return wireKitchen({ kitchen: { isHidden: true } });
  }

  async function confirmUnhide(): Promise<void> {
    click(
      requireIn(
        harness.container(),
        '[data-testid="staff-kitchen-hidden-banner"] > button',
      ),
    );
    await harness.settle();
    const dialog = requireIn(document.body, '[role="alertdialog"]');
    const confirm = allIn<HTMLButtonElement>(dialog, "button").find(
      (button) => button.textContent === actions.unhideConfirm,
    );
    if (confirm === undefined) throw new Error("no confirmation");
    click(confirm);
    await harness.settle();
  }

  function announcement(): string | null {
    return requireIn(
      harness.container(),
      '[data-testid="staff-kitchen-unhide-announcement"]',
    ).textContent;
  }

  it.each(RETRY_AFTER_FORMS_SECONDS)(
    "tells a 409 not-hidden without the promise of a re-read when the re-read waits %i s, and reads only once",
    async (seconds) => {
      serveWithRereadAnswering(
        RATE_LIMITED_ANSWER(seconds),
        { unhide: () => conflict("not-hidden") },
        hiddenKitchen(),
      );
      await harness.mount();

      await confirmUnhide();
      await harness.pass(A_DAY_MS);

      expect(announcement()).toBe(actions.unhideNotHiddenUnread);
      expect(readsOf(harness.server)).toHaveLength(2);
      expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    },
  );

  it.each(RETRY_AFTER_FORMS_SECONDS)(
    "tells a 404 as gone, with the advice to reload, when the re-read waits %i s",
    async (seconds) => {
      serveWithRereadAnswering(
        RATE_LIMITED_ANSWER(seconds),
        { unhide: () => ONE_REFUSAL },
        hiddenKitchen(),
      );
      await harness.mount();

      await confirmUnhide();
      await harness.pass(A_DAY_MS);

      expect(announcement()).toBe(actions.unhideGone);
      expect(readsOf(harness.server)).toHaveLength(2);
    },
  );
});

describe("a 429 that reaches the unhide dialog, which no route of it can give", () => {
  it("reads as a plain failure in an alert, holds nothing, and lets the next press go out at once", async () => {
    let attempt = 0;
    harness.answers(
      routeKitchen({
        read: () => ({ body: wireKitchen({ kitchen: { isHidden: true } }) }),
        unhide: () => {
          attempt += 1;
          return attempt === 1 ? RATE_LIMITED_ANSWER(900) : { status: 204 };
        },
      }),
    );
    await harness.mount();
    click(
      requireIn(
        harness.container(),
        '[data-testid="staff-kitchen-hidden-banner"] > button',
      ),
    );
    await harness.settle();
    const dialog = (): HTMLElement =>
      requireIn(document.body, '[role="alertdialog"]');
    const confirm = (): HTMLButtonElement => {
      const found = allIn<HTMLButtonElement>(dialog(), "button").find(
        (button) => button.textContent === actions.unhideConfirm,
      );
      if (found === undefined) throw new Error("no confirmation");
      return found;
    };
    click(confirm());
    await harness.settle();

    expect(requireIn(dialog(), '[role="alert"]')).not.toBeNull();
    expect(allIn(dialog(), '[data-tone="warning"]')).toHaveLength(0);
    expect(confirm().getAttribute("aria-disabled")).toBeNull();
    click(confirm());
    await harness.settle();

    expect(writesOf(harness.server)).toHaveLength(2);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });
});
