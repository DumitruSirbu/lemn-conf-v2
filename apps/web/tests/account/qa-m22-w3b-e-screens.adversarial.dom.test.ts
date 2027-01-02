// @vitest-environment happy-dom

// M22 W3b-E, adversarial pass over the two screens. What the screen suites do not cover: every status a response can
// have, what of a response is read, presses after the first answer, and the count's sentences written out by hand (the
// existing plural test compares the screen with the same translator that draws it).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OrderStandingScreen } from "@/account/payments/order-standing-screen";
import { TestPaymentScreen } from "@/account/payments/test-payment-screen";

import ro from "../../src/messages/ro.json";
import ru from "../../src/messages/ru.json";
import { CATALOGUES, type CatalogueLocale } from "../support/catalogues";
import { priceWordsIn } from "../support/price-words";
import {
  mountInCatalogue,
  type MountedScreen,
} from "../support/render-with-intl";

const ORDER_REF = "abcdefghij_-123456789";
const FIRST_STATUS = 200;
const LAST_STATUS = 599;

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
  unmount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function unmount(): void {
  mounted?.unmount();
  mounted = undefined;
}

function showMockPage(locale: CatalogueLocale = "ro"): HTMLElement {
  mounted = mountInCatalogue(
    createElement(TestPaymentScreen, { locale, orderRef: ORDER_REF }),
    locale,
  );
  return mounted.container;
}

function buttonsOf(screen: HTMLElement): HTMLButtonElement[] {
  return [...screen.querySelectorAll("button")];
}

async function pressTogether(...buttons: (HTMLButtonElement | undefined)[]) {
  await act(async () => {
    for (const button of buttons) button?.click();
    await Promise.resolve();
  });
}

const headingOf = (screen: HTMLElement) =>
  screen.querySelector("h1")?.textContent;

/** A response that records every member the screen asks it for. */
function watchedResponse(status: number) {
  const read = new Set<string>();
  const response = new Proxy({} as Response, {
    get(_target, property) {
      // `then` is the promise machinery asking, not the screen.
      if (property === "then") return undefined;
      read.add(String(property));
      return property === "status" ? status : undefined;
    },
  });
  return { response, read };
}

describe("what the mock's page does with an answer", () => {
  it("leaves only for a 200, fails for every other status, and reads nothing but the status", async () => {
    const strays: number[] = [];
    for (let status = FIRST_STATUS; status <= LAST_STATUS; status += 1) {
      assign.mockReset();
      const { response, read } = watchedResponse(status);
      fetched.mockResolvedValue(response);
      const screen = showMockPage();

      await pressTogether(buttonsOf(screen)[0]);

      const hasLeft = assign.mock.calls.length === 1;
      const hasFailed = headingOf(screen) === ro.accountForm.requestFailedTitle;
      const isAsExpected =
        status === 200
          ? hasLeft && !hasFailed
          : !hasLeft && hasFailed && assign.mock.calls.length === 0;
      if (!isAsExpected || [...read].join() !== "status") strays.push(status);
      unmount();
    }
    expect(strays).toEqual([]);
  });

  it("goes to the return page of its own language", async () => {
    fetched.mockResolvedValue(new Response(null, { status: 200 }));

    await pressTogether(buttonsOf(showMockPage("ru"))[1]);

    expect(assign.mock.calls).toEqual([
      [`/ru/account/credits?order=${ORDER_REF}`],
    ]);
  });
});

describe("a second choice on the mock's page", () => {
  beforeEach(() => {
    fetched.mockResolvedValue(new Response(null, { status: 200 }));
  });

  it("is dropped when decline and complete are pressed in one turn", async () => {
    const [complete, decline] = buttonsOf(showMockPage());

    await pressTogether(decline, complete, decline);

    expect(fetched).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetched.mock.calls[0]?.[1]?.body as string)).toEqual({
      order: ORDER_REF,
      result: "declined",
    });
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it("is dropped after a 200, while the next page is still loading", async () => {
    const screen = showMockPage();
    await pressTogether(buttonsOf(screen)[0]);

    const [complete, decline] = buttonsOf(screen);
    await pressTogether(complete, decline);

    expect(fetched).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(buttonsOf(screen).every((button) => button.disabled)).toBe(true);
  });

  it("is not offered after a failure: the page offers a reload that sends nothing", async () => {
    const reload = vi
      .spyOn(window.location, "reload")
      .mockImplementation(() => undefined);
    fetched.mockResolvedValue(new Response(null, { status: 503 }));
    const screen = showMockPage();
    await pressTogether(buttonsOf(screen)[0]);

    await pressTogether(...buttonsOf(screen));

    expect(reload).toHaveBeenCalledTimes(1);
    expect(fetched).toHaveBeenCalledTimes(1);
  });
});

/* eslint-disable no-restricted-syntax -- the sentences are written out so that each plural form is judged against
   the words a person should read, not against the translator that draws them. */
const ADDED_RO: readonly (readonly [number, string])[] = [
  [1, "S-a adăugat 1 credit în contul tău."],
  [2, "S-au adăugat 2 credite în contul tău."],
  [19, "S-au adăugat 19 credite în contul tău."],
  [20, "S-au adăugat 20 de credite în contul tău."],
  [21, "S-au adăugat 21 de credite în contul tău."],
  [100, "S-au adăugat 100 de credite în contul tău."],
  [101, "S-au adăugat 101 credite în contul tău."],
  [119, "S-au adăugat 119 credite în contul tău."],
  [120, "S-au adăugat 120 de credite în contul tău."],
  [1000, "S-au adăugat 1.000 de credite în contul tău."],
];
/* eslint-enable no-restricted-syntax */

const ADDED_RU: readonly (readonly [number, string])[] = [
  [1, "На твой счёт зачислен 1 кредит."],
  [2, "На твой счёт зачислено 2 кредита."],
  [5, "На твой счёт зачислено 5 кредитов."],
  [11, "На твой счёт зачислено 11 кредитов."],
  [12, "На твой счёт зачислено 12 кредитов."],
  [21, "На твой счёт зачислен 21 кредит."],
  [22, "На твой счёт зачислено 22 кредита."],
  [25, "На твой счёт зачислено 25 кредитов."],
  [101, "На твой счёт зачислен 101 кредит."],
  [111, "На твой счёт зачислено 111 кредитов."],
  [1000, "На твой счёт зачислено 1\u00a0000 кредитов."],
];

describe.each([
  ["ro", ADDED_RO],
  ["ru", ADDED_RU],
] as const)("the added count in %s", (locale, sentences) => {
  it.each(sentences)("says %i credits in its own form", (credits, sentence) => {
    mounted = mountInCatalogue(
      createElement(OrderStandingScreen, {
        locale,
        standing: { kind: "added", credits },
      }),
      locale,
    );

    expect(mounted.container.querySelector("section p")?.textContent).toBe(
      sentence,
    );
  });
});

const NEW_NAMESPACES = ["accountCredits", "accountTestPayment"] as const;
const ICU_SYNTAX = /\{brand\}|\{count, plural,|\b(?:one|few|many|other) \{/g;

function newTextsOf(messages: typeof ro): string[] {
  return NEW_NAMESPACES.flatMap((namespace) => [
    ...Object.values(messages[namespace]),
    messages.staffTranslations.where[namespace],
  ]);
}

describe("the new keys of both catalogues", () => {
  it.each(CATALOGUES)(
    "name no price in %s, the staff editor's group names included",
    (locale, messages) => {
      const words = newTextsOf(messages).join(" ");

      expect(priceWordsIn(words, locale)).toEqual([]);
    },
  );

  it("are translated: no Russian text is its Romanian twin or holds a Romanian word", () => {
    const romanian = newTextsOf(ro);
    const russian = newTextsOf(ru as typeof ro);

    for (const [index, text] of russian.entries()) {
      expect(text).not.toBe(romanian[index]);
      expect(text).toMatch(/\p{Script=Cyrillic}/u);
      expect(text.replaceAll(ICU_SYNTAX, "")).not.toMatch(/\p{Script=Latin}/u);
    }
    for (const text of romanian) {
      expect(text).not.toMatch(/\p{Script=Cyrillic}/u);
    }
  });
});
