// @vitest-environment happy-dom
//
// Adversarial QA of wave L3-U4: a `429` that reaches the note field, in each form its `Retry-After` is told, and
// what the staff session store does when the page that raised it is gone.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getStaffSessionExpiry,
  resolveStaffSessionExpired,
} from "@/staff/staff-session-expiry";

import { click, requireIn, type TestLocale } from "../support/render-with-intl";
import {
  noteCreated,
  routeKitchen,
  typeIntoTextarea,
  writesOf,
} from "../support/staff-kitchen-actions-screen";
import { wireKitchen } from "../support/staff-kitchen-wire";
import {
  RATE_LIMITED_ANSWER,
  UNAUTHENTICATED_ANSWER,
} from "../support/staff-kitchens-wire";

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

const LOCALE: TestLocale = "ro";
const TYPED = "Clientul vrea fronturi din nuc.";

let harness: ScreenHarness;

beforeEach(() => {
  harness = setUpScreenHarness();
});

afterEach(() => {
  harness.tearDown();
});

function notes(): HTMLElement {
  return requireIn(harness.container(), '[data-testid="staff-notes"]');
}

function field(): HTMLTextAreaElement {
  return requireIn<HTMLTextAreaElement>(notes(), "textarea");
}

function noteButton(): HTMLButtonElement {
  return requireIn<HTMLButtonElement>(notes(), 'button[type="submit"]');
}

function serve(routes: {
  readonly note?: () => KitchenAnswer;
  readonly kitchen?: Record<string, unknown>;
}): void {
  harness.answers(
    routeKitchen({
      read: () => ({ body: routes.kitchen ?? wireKitchen() }),
      ...(routes.note === undefined ? {} : { note: routes.note }),
    }),
  );
}

describe("a 429 that reaches the note field, in each form its Retry-After is told", () => {
  it.each([
    ["a countdown", 30],
    ["whole minutes", 900],
    ["a clock time", 7200],
  ])(
    "reads as a failure that holds nothing when told as %s, and one request goes out for the next press",
    async (_, seconds) => {
      let attempt = 0;
      serve({
        note: () => {
          attempt += 1;
          return attempt === 1
            ? RATE_LIMITED_ANSWER(seconds)
            : noteCreated({ text: TYPED });
        },
      });
      await harness.mount({ locale: LOCALE });
      typeIntoTextarea(field(), TYPED);
      click(noteButton());
      await harness.settle();

      expect(noteButton().getAttribute("aria-disabled")).toBeNull();
      expect(writesOf(harness.server)).toHaveLength(1);
      click(noteButton());
      await harness.settle();

      expect(writesOf(harness.server)).toHaveLength(2);
    },
  );
});

describe("the staff session store after the page that raised it is gone", () => {
  it("asks for no kitchen on the unmounted page's behalf when the person has signed in again", async () => {
    let reads = 0;
    harness.answers(() => {
      reads += 1;
      return reads === 1 ? UNAUTHENTICATED_ANSWER : { body: wireKitchen() };
    });
    await harness.mount({ locale: LOCALE });
    expect(getStaffSessionExpiry()).toBeDefined();
    harness.unmount();
    const readsBefore = harness.kitchenRequests().length;

    resolveStaffSessionExpired();
    await harness.settle();

    expect(harness.kitchenRequests()).toHaveLength(readsBefore);
  });
});
