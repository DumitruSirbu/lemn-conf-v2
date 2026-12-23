// @vitest-environment happy-dom
//
// W2-9 on the three uses of the shop's phone: shown where the organization's settings were read and say the deployment's
// shop phone is its own, hidden where they say not, hidden where they could not be read, and hidden with no provider at
// all. The rule is the one flag the layout provides, so it is read the same way by the server's first render and by the
// browser's, which these tests hydrate to prove. What this cannot see: the layout's own reading of the settings (the
// layout's tests) and the painted page (the visual pass).
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { DesignId } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
}));
vi.mock("@/scene/kitchen-canvas", () => ({
  default: () => null,
  ViewOnlyKitchenCanvas: () => null,
}));
vi.mock("@/app/configurator/configure/locale-menu", () => ({
  LocaleMenu: () => createElement("div", { "data-testid": "locale-menu" }),
}));
vi.mock("@/components/webgl-unavailable", () => ({
  WebGLUnavailable: () => createElement("main"),
}));
vi.mock("@/persistence/share-link-client", () => ({
  issueShareLink: vi.fn(),
  shareLinkStatus: vi.fn(),
}));

import { AlreadySentView } from "@/contact/already-sent-view";
import { SubmissionFailure } from "@/contact/submission-failure";
import { DoneScreen } from "@/done/done-screen";
import { SendOnWhatsapp } from "@/done/send-on-whatsapp";
import { CallShopLink } from "@/shop/call-shop-link";
import { shopPhoneDisplay, shopTelAddress } from "@/shop/shop-phone";
import { useConfiguratorStore } from "@/store/configurator-store";

import {
  elementIn,
  mountContactScreen,
  type ScreenLocale,
} from "../contact/contact-screen-harness";
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { mountInCatalogue } from "../support/render-with-intl";
import {
  SHOP_PHONE_HIDDEN,
  SHOP_PHONE_SHOWN,
  underPresentation,
} from "../support/shop-phone-presentation";

const MESSAGES = { ro: roMessages, ru: ruMessages } as const;
const LOCALES: readonly ScreenLocale[] = ["ro", "ru"];
const DESIGN_ID = "design0123456789abcde" as DesignId;
const SHOP_DIGITS_OR_DISPLAY = [
  shopPhoneDisplay(),
  shopTelAddress(),
  shopTelAddress().slice("tel:".length),
] as const;

let unmounts: (() => void)[] = [];

beforeEach(() => {
  useConfiguratorStore.setState(useConfiguratorStore.getInitialState());
});

afterEach(() => {
  for (const unmount of unmounts) unmount();
  unmounts = [];
  vi.restoreAllMocks();
});

function mounted(element: ReactElement, locale: ScreenLocale = "ro") {
  const screen = mountInCatalogue(element, locale);
  unmounts.push(screen.unmount);
  return screen.container;
}

function theCustomerMayShare(): void {
  useConfiguratorStore.setState({
    canWrite: true,
    hasPersistedSuccessfully: true,
    designId: DESIGN_ID,
  });
}

/** Everything a customer could tap, press or tab to, in the order the focus takes. */
function focusOrderOf(container: ParentNode): string[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
    ),
  ).map(
    (element) =>
      element.getAttribute("data-testid") ?? element.tagName.toLowerCase(),
  );
}

function shopNumberIn(container: ParentNode): string[] {
  const html = (container as HTMLElement).innerHTML;
  return [
    ...SHOP_DIGITS_OR_DISPLAY.filter((number) => html.includes(number)),
    ...(html.includes("wa.me") ? ["wa.me"] : []),
    ...(html.includes("tel:") ? ["tel:"] : []),
  ];
}

const NOT_SHOWN = [
  ["settings that say it is not shown", SHOP_PHONE_HIDDEN],
  ["settings that could not be read, or no provider", undefined],
] as const;

function underOrAlone(
  presentation: typeof SHOP_PHONE_SHOWN | undefined,
  element: ReactElement,
): ReactElement {
  return presentation === undefined
    ? element
    : underPresentation(presentation, element);
}

describe("the call link", () => {
  it("is Lemnaria's card as it was: one anchor to the shop's number, the label and the arrow, nothing else", () => {
    const container = mounted(
      underPresentation(SHOP_PHONE_SHOWN, createElement(CallShopLink)),
    );

    const link = elementIn(container, '[data-testid="call-shop-link"]');
    expect(container.children).toHaveLength(1);
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe(shopTelAddress());
    expect(
      Array.from(link.querySelectorAll("span")).map((span) => [
        span.textContent,
        span.getAttribute("aria-hidden"),
      ]),
    ).toEqual([
      [MESSAGES.ro.submissionResult.callShop, null],
      ["→", "true"],
    ]);
    expect(link.getAttributeNames().sort()).toEqual([
      "class",
      "data-testid",
      "href",
    ]);
  });

  it.each(NOT_SHOWN)(
    "leaves nothing at all under %s",
    (_name, presentation) => {
      const container = mounted(
        underOrAlone(presentation, createElement(CallShopLink)),
      );

      expect(container.innerHTML).toBe("");
    },
  );
});

describe("the already-sent page", () => {
  it.each(LOCALES)(
    "with the phone shown says the number and offers the one link that dials it, in %s",
    (locale) => {
      const container = mounted(
        underPresentation(
          SHOP_PHONE_SHOWN,
          createElement(AlreadySentView, { designId: DESIGN_ID }),
        ),
        locale,
      );

      const advice = elementIn(
        container,
        '[data-testid="contact-already-sent-advice"]',
      );
      expect(advice.textContent).toContain(shopPhoneDisplay());
      expect(
        container.querySelectorAll('[data-testid="call-shop-link"]'),
      ).toHaveLength(1);
      expect(container.querySelectorAll('a[href^="tel:"]')).toHaveLength(1);
    },
  );

  describe.each(NOT_SHOWN)("under %s", (_name, presentation) => {
    it.each(LOCALES)(
      "says the sentence without a number and leaves no number, link or empty control, in %s",
      (locale) => {
        const container = mounted(
          underOrAlone(
            presentation,
            createElement(AlreadySentView, { designId: DESIGN_ID }),
          ),
          locale,
        );

        expect(
          elementIn(container, '[data-testid="contact-already-sent-advice"]')
            .textContent,
        ).toBe(MESSAGES[locale].submissionResult.alreadySentAdviceWithoutPhone);
        expect(shopNumberIn(container)).toEqual([]);
        expect(container.textContent).not.toContain("{phone}");
        expect(
          container.querySelector('[data-testid="call-shop-link"]'),
        ).toBeNull();
      },
    );

    it("keeps the page whole: the heading first and focused, then the advice, the changed-kitchen sentence and the way back, and a focus order of the ways back alone", () => {
      const container = mounted(
        underOrAlone(
          presentation,
          createElement(AlreadySentView, { designId: DESIGN_ID }),
        ),
      );

      const inOrder = [
        "contact-already-sent-heading",
        "contact-already-sent-advice",
        "contact-already-sent-changed-kitchen",
        "contact-already-sent-bottom",
      ].map((testId) => elementIn(container, `[data-testid="${testId}"]`));
      inOrder.slice(1).forEach((element, index) => {
        const previous = inOrder[index];
        expect(
          previous !== undefined &&
            Boolean(
              previous.compareDocumentPosition(element) &
                Node.DOCUMENT_POSITION_FOLLOWING,
            ),
        ).toBe(true);
      });
      expect(document.activeElement).toBe(inOrder[0]);
      expect(container.querySelectorAll("h1")).toHaveLength(1);
      expect(
        focusOrderOf(container).filter((entry) => entry === "call-shop-link"),
      ).toEqual([]);
      expect(
        container.querySelectorAll(
          '[data-testid="contact-already-sent-bottom"] a',
        ),
      ).toHaveLength(1);
    });
  });
});

describe("the page where the server cannot take a request", () => {
  it("keeps the sentence and the call link where the phone is shown", () => {
    const screen = mountContactScreen({ isSendable: false });
    unmounts.push(screen.unmount);

    expect(
      elementIn(screen.container, '[data-testid="contact-unavailable"]')
        .textContent,
    ).toBe(roMessages.contact.unavailable);
    expect(
      screen.container.querySelectorAll('[data-testid="call-shop-link"]'),
    ).toHaveLength(1);
  });

  it.each(NOT_SHOWN)(
    "is the sentence alone, with no form, no control and no number, under %s",
    (_name, presentation) => {
      const screen = mountContactScreen({
        isSendable: false,
        presentation: presentation ?? SHOP_PHONE_HIDDEN,
      });
      unmounts.push(screen.unmount);

      expect(
        elementIn(screen.container, '[data-testid="contact-unavailable"]')
          .textContent,
      ).toBe(roMessages.contact.unavailable);
      expect(focusOrderOf(screen.container)).not.toContain("call-shop-link");
      expect(screen.container.querySelector("form")).toBeNull();
      expect(screen.container.querySelector("button")).toBeNull();
      expect(shopNumberIn(screen.container)).toEqual([]);
    },
  );
});

describe("the not-sent screen", () => {
  function failure(): ReactElement {
    return createElement(SubmissionFailure, {
      screen: "not-sent",
      isRetrying: false,
      isRetryOff: false,
      keptSentence: roMessages.submissionResult.failureKept,
      keptCard: null,
      contactValue: "contact",
      onRetry: () => undefined,
    });
  }

  it("keeps the retry and its sentences and draws no call link where the phone is hidden, and one where it is shown", () => {
    const hidden = mounted(underPresentation(SHOP_PHONE_HIDDEN, failure()));
    const shown = mounted(underPresentation(SHOP_PHONE_SHOWN, failure()));

    expect(hidden.querySelector('[data-testid="call-shop-link"]')).toBeNull();
    expect(shopNumberIn(hidden)).toEqual([]);
    expect(
      elementIn(hidden, '[data-testid="submission-failure"]').textContent,
    ).toContain(roMessages.submissionResult.failureNotSent);
    expect(hidden.querySelectorAll("button").length).toBeGreaterThanOrEqual(1);
    expect(
      shown.querySelectorAll('[data-testid="call-shop-link"]'),
    ).toHaveLength(1);
  });
});

describe("the WhatsApp action on the confirmation", () => {
  function doneScreen(): ReactElement {
    return createElement(DoneScreen, {
      designId: DESIGN_ID,
      revision: "4",
      sentReference: { kind: "sent", reference: "LM-2614" },
    });
  }

  it("is drawn above the way back where the phone is shown and the customer may share", () => {
    theCustomerMayShare();

    const container = mounted(
      underPresentation(SHOP_PHONE_SHOWN, doneScreen()),
    );

    expect(
      container.querySelectorAll('[data-testid="done-whatsapp"]'),
    ).toHaveLength(1);
  });

  it.each(NOT_SHOWN)(
    "is not drawn under %s even where the customer may share, and the way back is the only action left",
    (_name, presentation) => {
      theCustomerMayShare();

      const container = mounted(underOrAlone(presentation, doneScreen()));

      expect(
        container.querySelector('[data-testid="done-whatsapp"]'),
      ).toBeNull();
      expect(shopNumberIn(container)).toEqual([]);
      const bottom = elementIn(container, '[data-testid="done-bottom"]');
      expect(bottom.children).toHaveLength(1);
      expect(bottom.querySelectorAll("a, button")).toHaveLength(1);
    },
  );

  it("draws nothing of its own under hidden settings when mounted alone", () => {
    theCustomerMayShare();

    const container = mounted(
      underPresentation(
        SHOP_PHONE_HIDDEN,
        createElement(SendOnWhatsapp, {
          designId: DESIGN_ID,
          reference: "LM-2614",
        }),
      ),
    );

    expect(container.innerHTML).toBe("");
  });
});

describe("the server's first render and the browser's", () => {
  /** Server markup, then the browser hydrating it under the same provider: the markup must be what the server wrote and
   *  hydration must complain of nothing, so no frame ever shows a number the settings do not allow. */
  function hydrated(element: ReactElement) {
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const wrap = (inner: ReactElement) =>
      createElement(NextIntlClientProvider, {
        locale: "ro",
        messages: roMessages,
        timeZone: "Europe/Chisinau",
        children: inner,
      });
    const serverMarkup = renderToString(wrap(element));
    const container = document.createElement("div");
    container.innerHTML = serverMarkup;
    document.body.append(container);
    act(() => {
      hydrateRoot(container, wrap(element));
    });
    unmounts.push(() => {
      container.remove();
    });
    return { serverMarkup, container, errors };
  }

  it.each([
    ["shown", SHOP_PHONE_SHOWN, true],
    ["hidden", SHOP_PHONE_HIDDEN, false],
  ] as const)(
    "agree on the already-sent page with the phone %s, and a hydration of the server's markup changes nothing",
    (_name, presentation, isNumberThere) => {
      const { serverMarkup, container, errors } = hydrated(
        underPresentation(
          presentation,
          createElement(AlreadySentView, { designId: DESIGN_ID }),
        ),
      );

      expect(serverMarkup.includes(shopPhoneDisplay())).toBe(isNumberThere);
      expect(serverMarkup.includes("tel:")).toBe(isNumberThere);
      expect(container.innerHTML.includes(shopPhoneDisplay())).toBe(
        isNumberThere,
      );
      expect(errors).not.toHaveBeenCalled();
    },
  );

  it("writes no number on the server where the settings could not be read, and the browser keeps it so", () => {
    const { serverMarkup, container, errors } = hydrated(
      createElement(AlreadySentView, { designId: DESIGN_ID }),
    );

    expect(serverMarkup).not.toContain(shopPhoneDisplay());
    expect(serverMarkup).not.toContain("tel:");
    expect(shopNumberIn(container)).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe("what the three components read", () => {
  it.each([
    "../../src/shop/call-shop-link.tsx",
    "../../src/done/send-on-whatsapp.tsx",
    "../../src/contact/already-sent-view.tsx",
  ])(
    "%s takes the rule from the presentation context and finds no organization by slug or id",
    (path) => {
      const source = readFileSync(
        join(import.meta.dirname, path),
        "utf8",
      ).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

      expect(source).toContain("useOrganizationPresentation()");
      expect(source).toContain("isShopPhoneShown");
      expect(source).not.toMatch(
        /slug|organizationId|ORGANIZATION_ID|"lemnaria"/i,
      );
    },
  );
});
