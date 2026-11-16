// @vitest-environment happy-dom
//
// Adversarial QA of wave M13-W7h: the note field and the status control lost their wait UI, so a `429` that reaches either
// is a plain failure. What is pinned here and was not: the whole family of stray `429`s (every Retry-After the classifier
// can be handed) draws no wait and holds nothing; the status button is off only while a request is out or after it saved,
// in every phase and after every answer; and the note button is on after every answer.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roMessages from "../../src/messages/ro.json";
import { allIn, click, requireIn } from "../support/render-with-intl";
import {
  chooseOption,
  conflict,
  invalidInput,
  noteCreated,
  ONE_REFUSAL,
  routeKitchen,
  statusSaved,
  typeIntoTextarea,
  writesOf,
} from "../support/staff-kitchen-actions-screen";
import { wireKitchen } from "../support/staff-kitchen-wire";
import {
  FORBIDDEN_ANSWER,
  RATE_LIMITED_ANSWER,
  UNAUTHENTICATED_ANSWER,
  UNAVAILABLE_ANSWER,
  type ServerAnswer,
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

const actions = roMessages.staffActions;
const notesCopy = roMessages.staffNotes;
const wording = roMessages.accountForm;
/** The bold first words every limit sentence of the account kit starts with, read from the catalogue. */
const LIMIT_HEADLINE =
  /<strong>(?<headline>.+?)<\/strong>/.exec(wording.rateLimitedFallback)?.groups
    ?.headline ?? "";
const A_DAY_MS = 24 * 60 * 60 * 1000;
const TYPED = "Clientul vrea fronturi din nuc.";
const STRAY_PRESSES = 3;

/** Every Retry-After the classifier can be handed, and none of it may make a wait. */
const STRAY_LIMITS: readonly (readonly [string, ServerAnswer])[] = [
  ["1 second", RATE_LIMITED_ANSWER(1)],
  ["59 seconds", RATE_LIMITED_ANSWER(59)],
  ["60 seconds", RATE_LIMITED_ANSWER(60)],
  ["900 seconds", RATE_LIMITED_ANSWER(900)],
  ["two days", RATE_LIMITED_ANSWER(2 * 86_400)],
  ["nought", RATE_LIMITED_ANSWER(0)],
  ["no Retry-After", { status: 429, body: { status: "rate-limited" } }],
  [
    "a date Retry-After",
    {
      status: 429,
      body: { status: "rate-limited" },
      headers: { "retry-after": "Wed, 21 Oct 2099 07:28:00 GMT" },
    },
  ],
  [
    "text Retry-After",
    {
      status: 429,
      body: { status: "rate-limited" },
      headers: { "retry-after": "soon" },
    },
  ],
  ["no body", { status: 429 }],
];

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

function statusSelect(): HTMLSelectElement {
  return requireIn<HTMLSelectElement>(statusControl(), "select");
}

function notes(): HTMLElement {
  return requireIn(harness.container(), '[data-testid="staff-notes"]');
}

function noteButton(): HTMLButtonElement {
  return requireIn<HTMLButtonElement>(notes(), 'button[type="submit"]');
}

function serve(
  routes: {
    readonly status?: () => KitchenAnswer;
    readonly note?: () => KitchenAnswer;
  },
  rereads: Record<string, unknown> = wireKitchen(),
): void {
  let reads = 0;
  harness.answers(
    routeKitchen({
      ...routes,
      read: () => {
        reads += 1;
        return { body: reads === 1 ? wireKitchen() : rereads };
      },
    }),
  );
}

async function pressStatusSave(value = "closed"): Promise<void> {
  chooseOption(statusSelect(), value);
  click(statusButton());
  await harness.settle();
}

async function pressNoteSave(): Promise<void> {
  typeIntoTextarea(requireIn<HTMLTextAreaElement>(notes(), "textarea"), TYPED);
  click(noteButton());
  await harness.settle();
}

function expectNoWaitUi(region: HTMLElement): void {
  expect(allIn(region, '[data-tone="warning"]')).toHaveLength(0);
  expect(allIn(region, '[data-tone="info"]')).toHaveLength(0);
  expect(region.textContent).not.toContain(LIMIT_HEADLINE);
  expect(region.textContent).not.toContain(wording.rateLimitedReady);
}

function expectStatusButtonOn(label: string): void {
  const button = statusButton();
  expect(button.getAttribute("aria-disabled")).toBeNull();
  expect(button.getAttribute("aria-busy")).toBeNull();
  expect(button.getAttribute("data-state")).toBe("idle");
  expect(button.textContent).toBe(label);
}

describe("a stray 429 that reaches the status control, in every form of its Retry-After", () => {
  it.each(STRAY_LIMITS)(
    "after %s reads as a failure, draws no wait, never switches the button off, and sends each of the next presses",
    async (_form, answer) => {
      serve({ status: () => answer });
      await harness.mount();

      await pressStatusSave();
      const alert = requireIn(statusControl(), '[role="alert"]');
      expect(alert.textContent).toContain(actions.statusErrorTitle);
      expect(alert.textContent).toContain(actions.statusErrorBody);
      expectNoWaitUi(statusControl());
      expectStatusButtonOn(actions.statusSave);
      const before = statusControl().textContent;

      await harness.pass(A_DAY_MS);
      expect(statusControl().textContent).toBe(before);
      for (let press = 1; press < STRAY_PRESSES; press += 1) {
        click(statusButton());
        await harness.settle();
      }

      expect(writesOf(harness.server)).toHaveLength(STRAY_PRESSES);
      expectStatusButtonOn(actions.statusSave);
    },
  );
});

describe("a stray 429 that reaches the note field, in every form of its Retry-After", () => {
  it.each(STRAY_LIMITS)(
    "after %s reads as a failure, draws no wait, keeps the text, and sends each of the next presses",
    async (_form, answer) => {
      serve({ note: () => answer });
      await harness.mount();

      await pressNoteSave();
      const alert = requireIn(notes(), '[role="alert"]');
      expect(alert.textContent).toContain(notesCopy.errorTitle);
      expectNoWaitUi(notes());
      expect(noteButton().getAttribute("aria-disabled")).toBeNull();
      expect(noteButton().textContent).toBe(notesCopy.submit);
      const before = notes().textContent;

      await harness.pass(A_DAY_MS);
      expect(notes().textContent).toBe(before);
      for (let press = 1; press < STRAY_PRESSES; press += 1) {
        click(noteButton());
        await harness.settle();
      }

      expect(writesOf(harness.server)).toHaveLength(STRAY_PRESSES);
      expect(requireIn<HTMLTextAreaElement>(notes(), "textarea").value).toBe(
        TYPED,
      );
    },
  );
});

describe("the status button across every phase and every answer", () => {
  const FAILURES: readonly (readonly [string, KitchenAnswer])[] = [
    [
      "a 400 that names the status",
      invalidInput("status", "STATUS_NOT_IN_LIST"),
    ],
    [
      "a 400 invalid-request",
      { status: 400, body: { status: "invalid-request" } },
    ],
    ["a 401", UNAUTHENTICATED_ANSWER],
    ["a 403", FORBIDDEN_ANSWER],
    ["a 404", ONE_REFUSAL],
    ["a 409 changed-meanwhile", conflict("changed-meanwhile")],
    ["a 409 status-not-recognised", conflict("status-not-recognised")],
    ["a 409 not-sent", conflict("not-sent")],
    ["a 429", RATE_LIMITED_ANSWER(900)],
    ["a 500", { status: 500 }],
    ["a 503", UNAVAILABLE_ANSWER],
    ["no connection", "offline"],
  ];

  it("is on before anything is pressed", async () => {
    serve({ status: () => statusSaved("closed") });
    await harness.mount();

    expectStatusButtonOn(actions.statusSave);
  });

  it("is off and busy while the request is out, and on again after the answer", async () => {
    serve({ status: () => "hold" });
    await harness.mount();
    chooseOption(statusSelect(), "closed");
    click(statusButton());
    await harness.settle();

    expect(statusButton().getAttribute("aria-disabled")).toBe("true");
    expect(statusButton().getAttribute("aria-busy")).toBe("true");
    expect(statusButton().getAttribute("data-state")).toBe("busy");
    expect(statusButton().textContent).toBe(actions.statusSaving);

    const [held] = harness.server.held;
    held?.answer(UNAVAILABLE_ANSWER);
    await harness.settle();

    expectStatusButtonOn(actions.statusSave);
  });

  it("is off with the confirmation after a save, and on again once the choice changes", async () => {
    serve({ status: () => statusSaved("closed") });
    await harness.mount();

    await pressStatusSave("closed");
    expect(statusButton().getAttribute("aria-disabled")).toBe("true");
    expect(statusButton().getAttribute("data-state")).toBe("saved");
    expect(statusButton().textContent).toBe(actions.statusSaved);
    click(statusButton());
    await harness.settle();
    expect(writesOf(harness.server)).toHaveLength(1);

    chooseOption(statusSelect(), "contacted");
    await harness.settle();

    expectStatusButtonOn(actions.statusSave);
  });

  it.each(FAILURES)(
    "is on, idle and not busy after %s",
    async (_name, answer) => {
      serve({ status: () => answer });
      await harness.mount();

      await pressStatusSave();
      await harness.pass(A_DAY_MS);

      const stillThere = allIn(
        harness.container(),
        '[data-testid="staff-status-control"]',
      );
      if (stillThere.length === 0) return;
      expectStatusButtonOn(actions.statusSave);
    },
  );

  it("is on again after a failure that followed a save, and the next press is sent", async () => {
    let attempt = 0;
    serve({
      status: () => {
        attempt += 1;
        return attempt === 1 ? statusSaved("closed") : RATE_LIMITED_ANSWER(900);
      },
    });
    await harness.mount();
    await pressStatusSave("closed");
    chooseOption(statusSelect(), "contacted");
    click(statusButton());
    await harness.settle();

    expectStatusButtonOn(actions.statusSave);
    click(statusButton());
    await harness.settle();

    expect(writesOf(harness.server)).toHaveLength(3);
  });
});

describe("the note button across every answer", () => {
  const FAILURES: readonly (readonly [string, KitchenAnswer])[] = [
    [
      "a 400 invalid-request",
      { status: 400, body: { status: "invalid-request" } },
    ],
    ["a 403", FORBIDDEN_ANSWER],
    ["a 404", ONE_REFUSAL],
    ["a 429", RATE_LIMITED_ANSWER(900)],
    ["a 500", { status: 500 }],
    ["a 503", UNAVAILABLE_ANSWER],
    ["no connection", "offline"],
  ];

  it.each(FAILURES)(
    "is on, with its own label, after %s",
    async (_n, answer) => {
      serve({ note: () => answer });
      await harness.mount();

      await pressNoteSave();
      await harness.pass(A_DAY_MS);

      const stillThere = allIn(
        harness.container(),
        '[data-testid="staff-notes"]',
      );
      if (stillThere.length === 0) return;
      expect(noteButton().getAttribute("aria-disabled")).toBeNull();
      expect(noteButton().getAttribute("aria-busy")).toBeNull();
      expect(noteButton().textContent).toBe(notesCopy.submit);
    },
  );

  it("is on again after a stored note, with the field cleared", async () => {
    serve({ note: () => noteCreated({ text: TYPED }) });
    await harness.mount();

    await pressNoteSave();

    expect(noteButton().getAttribute("aria-disabled")).toBeNull();
    expect(requireIn<HTMLTextAreaElement>(notes(), "textarea").value).toBe("");
  });
});
