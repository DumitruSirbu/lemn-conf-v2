// @vitest-environment happy-dom

// M22 §13.2 D27 and §13.10: what the mock's page says and sends, and what it does with each status.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestPaymentScreen } from "@/account/payments/test-payment-screen";

import ro from "../../src/messages/ro.json";

import { CATALOGUES, type CatalogueLocale } from "../support/catalogues";
import { priceWordsIn } from "../support/price-words";
import {
  mountInCatalogue,
  type MountedScreen,
} from "../support/render-with-intl";

const ORDER_REF = "abcdefghij_-123456789";

let mounted: MountedScreen | undefined;
const fetched = vi.fn<typeof fetch>();
const assign = vi.fn();

beforeEach(() => {
  fetched.mockReset();
  assign.mockReset();
  vi.stubGlobal("fetch", fetched);
  vi.spyOn(window.location, "assign").mockImplementation(assign);
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function show(locale: CatalogueLocale = "ro"): HTMLElement {
  mounted = mountInCatalogue(
    createElement(TestPaymentScreen, { locale, orderRef: ORDER_REF }),
    locale,
  );
  return mounted.container;
}

function buttonsOf(screen: HTMLElement): HTMLButtonElement[] {
  return [...screen.querySelectorAll("button")];
}

async function press(screen: HTMLElement, which: 0 | 1): Promise<void> {
  await act(async () => {
    buttonsOf(screen)[which]?.click();
    await Promise.resolve();
  });
}

const answered = (status: number, body = "") =>
  Promise.resolve(new Response(body === "" ? null : body, { status }));

describe.each(CATALOGUES)("the mock's page in %s", (locale, messages) => {
  const copy = messages.accountTestPayment;

  it("says it is a test and offers to complete and to decline", () => {
    const screen = show(locale);

    expect(screen.querySelector("h1")?.textContent).toBe(copy.title);
    expect(screen.textContent).toContain(copy.body);
    expect(buttonsOf(screen).map((button) => button.textContent)).toEqual([
      copy.complete,
      copy.decline,
    ]);
  });

  it("names no price in any of its words", () => {
    expect(priceWordsIn(Object.values(copy).join(" "), locale)).toEqual([]);
  });
});

describe("loading the mock's page", () => {
  it("sends nothing and goes nowhere", () => {
    show();

    expect(fetched).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("choosing on the mock's page", () => {
  it.each([
    [0, "succeeded"],
    [1, "declined"],
  ] as const)(
    "with button %i sends the order and %s, and leaves for the return page on a 200",
    async (which, result) => {
      fetched.mockImplementation(() => answered(200));

      await press(show(), which);

      expect(fetched.mock.calls).toEqual([
        [
          "/api/payments/mock/completion",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ order: ORDER_REF, result }),
            referrerPolicy: "same-origin",
          },
        ],
      ]);
      expect(assign.mock.calls).toEqual([
        [`/ro/account/credits?order=${ORDER_REF}`],
      ]);
    },
  );

  it("sends once, whichever buttons are pressed again while the answer is awaited", async () => {
    fetched.mockImplementation(() => new Promise<Response>(() => undefined));
    const screen = show();

    await act(async () => {
      const [complete, decline] = buttonsOf(screen);
      complete?.click();
      complete?.click();
      decline?.click();
      await Promise.resolve();
    });

    expect(fetched).toHaveBeenCalledTimes(1);
    expect(buttonsOf(screen).map((button) => button.disabled)).toEqual([
      true,
      true,
    ]);
  });

  it.each([
    [201, ""],
    [401, '{"status":"unauthenticated"}'],
    [404, ""],
    [503, ""],
    [503, '{"status":"unavailable"}'],
  ])(
    "draws the failed request for a %i answering %j, and stays",
    async (status, body) => {
      fetched.mockImplementation(() => answered(status, body));
      const screen = show();

      await press(screen, 0);

      expect(screen.querySelector("h1")?.textContent).toBe(
        ro.accountForm.requestFailedTitle,
      );
      expect(assign).not.toHaveBeenCalled();
    },
  );

  it("draws the failed request when no answer comes", async () => {
    fetched.mockRejectedValue(new TypeError("offline"));
    const screen = show();

    await press(screen, 1);

    expect(screen.querySelector("h1")?.textContent).toBe(
      ro.accountForm.requestFailedTitle,
    );
    expect(assign).not.toHaveBeenCalled();
  });
});
