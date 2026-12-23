// @vitest-environment happy-dom
//
// M23 W2 S7, adversarial QA (part B): the shop's phone where the author's tests stop. Words that tell a customer to phone
// where no number is shown, the write conditions against the flag in every combination, and a presentation that changes
// between two navigations while the screen keeps its state: shown then hidden then shown again, with focus, the
// WhatsApp action's request in flight, and a late answer. Fakes only.

import type { DesignId } from "@lemnaria/configurator-domain";
import { act, createElement, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sharePort = vi.hoisted(() => ({
  issueShareLink: vi.fn(),
  shareLinkStatus: vi.fn(),
}));

vi.mock("@/persistence/share-link-client", () => sharePort);

import { AlreadySentView } from "@/contact/already-sent-view";
import { SubmissionFailure } from "@/contact/submission-failure";
import { SendOnWhatsapp } from "@/done/send-on-whatsapp";
import {
  OrganizationPresentationProvider,
  type OrganizationPresentation,
} from "@/organization/organization-presentation";
import { SentKitchenNote } from "@/price/sent-kitchen-note";
import { CallShopLink } from "@/shop/call-shop-link";
import { useConfiguratorStore } from "@/store/configurator-store";
import type { WriteAccess } from "@/store/configurator-store";

import roMessages from "../../src/messages/ro.json";
import {
  allIn,
  click,
  mountInCatalogue,
  requireIn,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";
import {
  SHOP_PHONE_HIDDEN,
  SHOP_PHONE_SHOWN,
} from "../support/shop-phone-presentation";
import { watchUnhandledRejections } from "../support/qa-m23-w2-s3-proxy-support";

const DESIGN_ID = "design0123456789abcde" as DesignId;
const OTHER_DESIGN_ID = "design0123456789abcdf" as DesignId;
const SHARE_PATH = "/s/AbCdEfGhIjKl";
const LOCALES: readonly TestLocale[] = ["ro", "ru"];
const TELEPHONY = /telefon|телефон/i;

let screen: MountedScreen | undefined;
let flip: (presentation: OrganizationPresentation) => void = () => undefined;

function mounted(): MountedScreen {
  if (screen === undefined) throw new Error("the test mounted nothing");
  return screen;
}

/** Holds the presentation in state, as a layout that re-renders with another reading does, and hands the setter out. */
function Switchable({
  initial,
  children,
}: {
  readonly initial: OrganizationPresentation;
  readonly children: ReactNode;
}) {
  const [presentation, setPresentation] = useState(initial);
  flip = (next) => {
    act(() => {
      setPresentation(next);
    });
  };
  return createElement(OrganizationPresentationProvider, {
    value: presentation,
    children,
  });
}

function mountSwitchable(
  initial: OrganizationPresentation,
  element: ReactNode,
  locale: TestLocale = "ro",
): HTMLElement {
  screen = mountInCatalogue(
    createElement(Switchable, { initial, children: element }) as never,
    locale,
  );
  return screen.container;
}

function theCustomerMayShare(): void {
  useConfiguratorStore.setState({
    canWrite: true,
    hasPersistedSuccessfully: true,
    designId: DESIGN_ID,
  });
}

function pendingRequest<Value>() {
  let resolve: (value: Value) => void = () => undefined;
  const promise = new Promise<Value>((onResolve) => {
    resolve = onResolve;
  });
  return { promise, resolve };
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function byId(container: ParentNode, testId: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

beforeEach(() => {
  sharePort.issueShareLink.mockReset();
  sharePort.shareLinkStatus.mockReset();
  sharePort.shareLinkStatus.mockResolvedValue(false);
  sharePort.issueShareLink.mockResolvedValue(SHARE_PATH);
  vi.stubGlobal("location", { origin: "https://lemnaria.example" });
  useConfiguratorStore.setState(useConfiguratorStore.getInitialState());
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  useConfiguratorStore.setState(useConfiguratorStore.getInitialState());
});

describe("a sentence that tells the customer to phone, where no number is shown", () => {
  it.each(LOCALES)(
    "says nothing of a telephone in the note above the price of a kitchen already sent, in %s, where the shop's phone is hidden",
    (locale) => {
      const container = mountSwitchable(
        SHOP_PHONE_HIDDEN,
        createElement(SentKitchenNote, { isSent: true }),
        locale,
      );

      expect(
        requireIn(container, '[data-testid="sent-kitchen-note"]').textContent,
      ).not.toMatch(TELEPHONY);
    },
  );

  it.each(LOCALES)(
    "keeps its words where the shop's phone is shown, in %s: Lemnaria's note as it was",
    (locale) => {
      const container = mountSwitchable(
        SHOP_PHONE_SHOWN,
        createElement(SentKitchenNote, { isSent: true }),
        locale,
      );

      expect(
        requireIn(container, '[data-testid="sent-kitchen-note"]').textContent,
      ).toMatch(TELEPHONY);
    },
  );
});

describe("the write conditions against the flag, every combination", () => {
  const WRITE_ACCESS: readonly WriteAccess[] = [
    true,
    false,
    "checking",
    "check-failed",
  ];
  const combinations = WRITE_ACCESS.flatMap((canWrite) =>
    [true, false].flatMap((hasPersisted) =>
      [DESIGN_ID, OTHER_DESIGN_ID, null].map(
        (held) => ({ canWrite, hasPersisted, held }) as const,
      ),
    ),
  );

  function isActionDrawn(
    presentation: OrganizationPresentation,
    { canWrite, hasPersisted, held }: (typeof combinations)[number],
  ): boolean {
    useConfiguratorStore.setState({
      canWrite,
      hasPersistedSuccessfully: hasPersisted,
      designId: held,
    });
    const container = mountSwitchable(
      presentation,
      createElement(SendOnWhatsapp, { designId: DESIGN_ID, reference: "LM-1" }),
    );
    const isDrawn = byId(container, "done-whatsapp") !== null;
    mounted().unmount();
    screen = undefined;
    return isDrawn;
  }

  it("draws nothing for any combination of the write conditions where the phone is hidden", () => {
    const drawn = combinations.filter((combination) =>
      isActionDrawn(SHOP_PHONE_HIDDEN, combination),
    );

    expect(drawn).toEqual([]);
  });

  it("draws the action where the phone is shown for exactly the combinations that saved this design and may write, as before", () => {
    const drawn = combinations
      .filter((combination) => isActionDrawn(SHOP_PHONE_SHOWN, combination))
      .map(({ canWrite }) => canWrite);

    expect(drawn).toEqual([true, "checking", "check-failed"]);
  });
});

describe("a presentation that changes while the screen stays", () => {
  it.each(LOCALES)(
    "swaps the already-sent advice and the call link in place, keeps the heading and its focus, and goes back, in %s",
    (locale) => {
      const container = mountSwitchable(
        SHOP_PHONE_SHOWN,
        createElement(AlreadySentView, { designId: DESIGN_ID }),
        locale,
      );
      const heading = requireIn(
        container,
        '[data-testid="contact-already-sent-heading"]',
      );
      const withNumber = requireIn(
        container,
        '[data-testid="contact-already-sent-advice"]',
      ).textContent;
      expect(document.activeElement).toBe(heading);

      flip(SHOP_PHONE_HIDDEN);
      const hiddenAdvice = requireIn(
        container,
        '[data-testid="contact-already-sent-advice"]',
      ).textContent;

      expect(byId(container, "call-shop-link")).toBeNull();
      expect(container.querySelector('a[href^="tel:"]')).toBeNull();
      expect(hiddenAdvice).not.toBe(withNumber);
      expect(hiddenAdvice).not.toMatch(TELEPHONY);
      expect(
        byId(container, "contact-already-sent-heading"),
        "the heading is the same element",
      ).toBe(heading);
      expect(document.activeElement).toBe(heading);

      flip(SHOP_PHONE_SHOWN);

      expect(
        requireIn(container, '[data-testid="contact-already-sent-advice"]')
          .textContent,
      ).toBe(withNumber);
      expect(allIn(container, '[data-testid="call-shop-link"]')).toHaveLength(
        1,
      );
      expect(byId(container, "contact-already-sent-heading")).toBe(heading);
      expect(document.activeElement).toBe(heading);
    },
  );

  it("keeps the not-sent screen's retry, its focus and its sentences while the call link comes and goes after it", () => {
    const container = mountSwitchable(
      SHOP_PHONE_SHOWN,
      createElement(SubmissionFailure, {
        screen: "not-sent",
        isRetrying: false,
        isRetryOff: false,
        keptSentence: roMessages.submissionResult.failureKept,
        keptCard: null,
        contactValue: "KEPT-CONTACT-VALUE",
        onRetry: () => undefined,
      }),
    );
    const retry = requireIn(container, '[data-testid="contact-retry"]');
    retry.focus();
    const keptValue = requireIn(
      container,
      '[data-testid="failure-contact-value"]',
    );

    flip(SHOP_PHONE_HIDDEN);
    expect(byId(container, "call-shop-link")).toBeNull();
    expect(byId(container, "contact-retry")).toBe(retry);
    expect(document.activeElement).toBe(retry);
    expect(byId(container, "failure-contact-value")).toBe(keptValue);
    flip(SHOP_PHONE_SHOWN);

    expect(allIn(container, '[data-testid="call-shop-link"]')).toHaveLength(1);
    expect(byId(container, "contact-retry")).toBe(retry);
    expect(document.activeElement).toBe(retry);
  });

  it("draws no empty card and no leftover spacing when the link goes: the failure actions hold the retry alone", () => {
    const container = mountSwitchable(
      SHOP_PHONE_SHOWN,
      createElement(SubmissionFailure, {
        screen: "lost-connection",
        isRetrying: true,
        isRetryOff: true,
        keptSentence: roMessages.submissionResult.failureKept,
        keptCard: null,
        contactValue: "x",
        onRetry: () => undefined,
      }),
    );
    const actions = (): HTMLElement =>
      requireIn(container, '[data-testid="contact-retry"]').closest("div") ??
      container;
    expect(actions().children).toHaveLength(2);

    flip(SHOP_PHONE_HIDDEN);

    expect(actions().children).toHaveLength(1);
    expect(actions().innerHTML).not.toMatch(/<a\b/);
  });

  it("draws the call link alone as nothing at all, whatever the presentation changes to and from", () => {
    const container = mountSwitchable(
      SHOP_PHONE_HIDDEN,
      createElement(CallShopLink),
    );
    expect(container.innerHTML).toBe("");

    flip(SHOP_PHONE_SHOWN);
    expect(allIn(container, "a")).toHaveLength(1);
    flip(SHOP_PHONE_HIDDEN);

    expect(container.innerHTML).toBe("");
  });
});

describe("the WhatsApp action when the presentation changes under it", () => {
  async function pressSend(container: HTMLElement): Promise<void> {
    click(requireIn(container, '[data-testid="done-whatsapp-send"]'));
    await flush();
  }

  it("goes at once, with its live region, and comes back at its first step with no trace of the link it had made", async () => {
    theCustomerMayShare();
    const container = mountSwitchable(
      SHOP_PHONE_SHOWN,
      createElement(SendOnWhatsapp, { designId: DESIGN_ID, reference: "LM-1" }),
    );
    await pressSend(container);
    expect(byId(container, "done-whatsapp-open")).not.toBeNull();
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);

    flip(SHOP_PHONE_HIDDEN);

    expect(container.innerHTML).toBe("");
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(0);
    flip(SHOP_PHONE_SHOWN);
    expect(byId(container, "done-whatsapp-send")).not.toBeNull();
    expect(byId(container, "done-whatsapp-open")).toBeNull();
  });

  it("leaves the focus on the page and not on a control that is gone, when the action goes while the customer holds it", async () => {
    theCustomerMayShare();
    const container = mountSwitchable(
      SHOP_PHONE_SHOWN,
      createElement(SendOnWhatsapp, { designId: DESIGN_ID, reference: "LM-1" }),
    );
    await pressSend(container);
    const open = requireIn(container, '[data-testid="done-whatsapp-open"]');
    open.focus();
    expect(document.activeElement).toBe(open);

    flip(SHOP_PHONE_HIDDEN);

    expect(open.isConnected).toBe(false);
    expect(document.activeElement?.isConnected).toBe(true);
  });

  it("raises no error and no unhandled rejection when a request answers after the action has gone, and shows nothing for it", async () => {
    const watch = watchUnhandledRejections();
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    theCustomerMayShare();
    const status = pendingRequest<boolean>();
    sharePort.shareLinkStatus.mockReturnValue(status.promise);
    const container = mountSwitchable(
      SHOP_PHONE_SHOWN,
      createElement(SendOnWhatsapp, { designId: DESIGN_ID, reference: "LM-1" }),
    );
    click(requireIn(container, '[data-testid="done-whatsapp-send"]'));
    flip(SHOP_PHONE_HIDDEN);

    status.resolve(true);
    await flush();
    await new Promise<void>((resolve) => setImmediate(resolve));
    watch.stop();

    expect(container.innerHTML).toBe("");
    expect(watch.seen).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
  });

  it("raises no error when a request fails after the action has gone", async () => {
    const watch = watchUnhandledRejections();
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    theCustomerMayShare();
    let fail: (reason: Error) => void = () => undefined;
    sharePort.shareLinkStatus.mockReturnValue(
      new Promise<boolean>((_resolve, reject) => {
        fail = reject;
      }),
    );
    const container = mountSwitchable(
      SHOP_PHONE_SHOWN,
      createElement(SendOnWhatsapp, { designId: DESIGN_ID, reference: "LM-1" }),
    );
    click(requireIn(container, '[data-testid="done-whatsapp-send"]'));
    flip(SHOP_PHONE_HIDDEN);

    fail(new Error("the share route is down"));
    await flush();
    await new Promise<void>((resolve) => setImmediate(resolve));
    watch.stop();

    expect(container.innerHTML).toBe("");
    expect(watch.seen).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
  });

  it("starts a fresh press when the action comes back, and a press made before it went does not count against it", async () => {
    theCustomerMayShare();
    const status = pendingRequest<boolean>();
    sharePort.shareLinkStatus.mockReturnValueOnce(status.promise);
    const container = mountSwitchable(
      SHOP_PHONE_SHOWN,
      createElement(SendOnWhatsapp, { designId: DESIGN_ID, reference: "LM-1" }),
    );
    click(requireIn(container, '[data-testid="done-whatsapp-send"]'));
    flip(SHOP_PHONE_HIDDEN);
    flip(SHOP_PHONE_SHOWN);
    sharePort.shareLinkStatus.mockResolvedValue(false);

    await pressSend(container);

    expect(byId(container, "done-whatsapp-open")).not.toBeNull();
    expect(sharePort.shareLinkStatus).toHaveBeenCalledTimes(2);
  });
});
