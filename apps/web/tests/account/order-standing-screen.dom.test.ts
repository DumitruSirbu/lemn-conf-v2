// @vitest-environment happy-dom

// M22 §13.2 D27 to D29: what the return page of a checkout shows, in both languages.
import { createElement } from "react";
import { createTranslator } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  OrderStandingScreen,
  PaymentsUnavailableScreen,
  type OrderStanding,
} from "@/account/payments/order-standing-screen";

import { CATALOGUES, type CatalogueLocale } from "../support/catalogues";
import { priceWordsIn } from "../support/price-words";
import {
  mountInCatalogue,
  type MountedScreen,
} from "../support/render-with-intl";

let mounted: MountedScreen | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const LONGER_THAN_ANY_POLL_MS = 3_600_000;

function show(standing: OrderStanding, locale: CatalogueLocale): HTMLElement {
  mounted = mountInCatalogue(
    createElement(OrderStandingScreen, { locale, standing }),
    locale,
  );
  return mounted.container;
}

const STANDINGS: readonly [OrderStanding, string, string][] = [
  [{ kind: "confirming" }, "confirmingTitle", "neutral"],
  [{ kind: "added", credits: 30 }, "addedTitle", "success"],
  [{ kind: "not-completed" }, "notCompletedTitle", "error"],
  [{ kind: "refunded" }, "refundedTitle", "neutral"],
];

describe.each(CATALOGUES)("the return page in %s", (locale, messages) => {
  const translate = createTranslator({ locale, messages });
  const copy = messages.accountCredits;

  it.each(STANDINGS)("heads %o with its own title", (standing, key, tone) => {
    const screen = show(standing, locale);

    expect(screen.querySelector("h1")?.textContent).toBe(
      copy[key as keyof typeof copy],
    );
    expect(screen.querySelector("section")?.dataset.tone).toBe(tone);
    expect(screen.querySelector("section")?.dataset.glyph).toBe(
      tone === "neutral" ? "question" : undefined,
    );
  });

  it.each([1, 2, 19, 20, 21, 30, 75])("counts %i credits", (count) => {
    const screen = show({ kind: "added", credits: count }, locale);

    expect(screen.querySelector("section p")?.textContent).toBe(
      translate("accountCredits.addedBody", { count }),
    );
    expect(screen.querySelector("section p")?.textContent).toContain(
      String(count),
    );
  });

  it("names no price in any of its words", () => {
    const words = Object.values(copy).join(" ");

    expect(priceWordsIn(words, locale)).toEqual([]);
  });

  it.each(STANDINGS)(
    "leads %o only back, so the order stays in no link",
    (standing) => {
      const screen = show(standing, locale);

      const links = [...screen.querySelectorAll("a")].map((link) =>
        link.getAttribute("href"),
      );

      expect(links.length).toBeGreaterThan(0);
      expect(new Set(links)).toEqual(new Set([`/${locale}`]));
      expect(screen.querySelectorAll("button")).toHaveLength(
        standing.kind === "confirming" ? 1 : 0,
      );
    },
  );

  it("offers a reload while confirming, and reloads only when it is pressed", () => {
    vi.useFakeTimers();
    const reload = vi
      .spyOn(window.location, "reload")
      .mockImplementation(() => undefined);
    const asked = vi.spyOn(window, "fetch");
    const button = show({ kind: "confirming" }, locale).querySelector("button");

    vi.advanceTimersByTime(LONGER_THAN_ANY_POLL_MS);
    expect(reload).not.toHaveBeenCalled();
    button?.click();

    expect(button?.textContent).toBe(messages.accountForm.reloadPage);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(asked).not.toHaveBeenCalled();
  });
});

describe.each(CATALOGUES)(
  "a payment page that cannot be served, in %s",
  (locale, messages) => {
    it("says a read failed, asks for no second attempt and leads back", () => {
      mounted = mountInCatalogue(
        createElement(PaymentsUnavailableScreen, { locale }),
        locale,
      );
      const screen = mounted.container;

      expect(screen.querySelector("h1")?.textContent).toBe(
        messages.accountForm.unavailableTitle,
      );
      expect(screen.querySelector("section p")?.textContent).toBe(
        messages.accountCredits.unavailableBody,
      );
      expect(screen.textContent).not.toContain(
        messages.accountForm.requestFailedTitle,
      );
      expect(screen.textContent).not.toContain(
        messages.accountForm.unavailableBody,
      );
      expect(screen.querySelectorAll("button")).toHaveLength(0);
      expect(screen.querySelector(`a[href="/${locale}"]`)).not.toBeNull();
    });
  },
);
