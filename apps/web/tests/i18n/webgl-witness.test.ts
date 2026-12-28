import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import { WebGLUnavailable } from "@/components/webgl-unavailable";
import {
  PriceBookProvider,
  type PriceDisplay,
} from "@/price/price-book-provider";
import { NO_PRICE_BOOK } from "@/price/price-book-root";
import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";

function renderClient(
  locale: "ro" | "ru",
  messages: typeof ro,
  display: PriceDisplay = "shown",
) {
  return renderToStaticMarkup(
    createElement(PriceBookProvider, {
      reviewMode: "quote",
      catalogue: undefined,
      root: NO_PRICE_BOOK,
      display,
      children: createElement(NextIntlClientProvider, {
        children: createElement(WebGLUnavailable, {}),
        locale,
        messages,
        timeZone: "Europe/Chisinau",
      }),
    }),
  );
}

/** Both displays' markup together: a footnote has a form for a customer who is shown a price and one for a customer who
 *  is shown none, and every leaf is drawn by one of them. */
function renderClientInBothDisplays(locale: "ro" | "ru", messages: typeof ro) {
  return `${renderClient(locale, messages, "shown")}${renderClient(locale, messages, "hidden")}`;
}

describe("webglUnavailable next-intl witness", () => {
  it("renders the complete Romanian client namespace without key or empty leakage", () => {
    const markup = renderClient("ro", ro);
    const inBothDisplays = renderClientInBothDisplays("ro", ro);
    for (const message of Object.values(ro.webglUnavailable)) {
      expect(inBothDisplays).toContain(message);
    }
    expect(markup).not.toContain("webglUnavailable.");
    expect(markup).not.toContain(">undefined<");
    expect(markup).toContain('href="/ro/configurator/contact"');
    expect(markup).not.toContain("intent=link");
    expect(markup.match(/configurator\/contact/g)).toHaveLength(1);
  });

  it("renders Russian independently from Romanian on the client", () => {
    const russian = renderClient("ru", ru as typeof ro);
    const russianInBothDisplays = renderClientInBothDisplays(
      "ru",
      ru as typeof ro,
    );
    for (const message of Object.values(ru.webglUnavailable)) {
      expect(russianInBothDisplays).toContain(message);
    }
    for (const romanianMessage of Object.values(ro.webglUnavailable)) {
      expect(russianInBothDisplays).not.toContain(romanianMessage);
    }
    expect(russian).not.toContain("webglUnavailable.");
    expect(russian).not.toContain(">undefined<");
    expect(russian).toContain('href="/ru/configurator/contact"');
    expect(russian).not.toContain("intent=link");
  });

  // Test 3, "resolves the server-provided witness value for each isolated locale", removed here
  // rather than in S4 as the plan's D7 originally scheduled: M7 wave 7E3a S3 deletes
  // `[locale]/configurator/configure/page.tsx` (replaced by a Route Handler that never renders
  // `ConfigureScreen`), which was this test's only subject, so the deletion could not wait. Tests
  // 1-2 above and `webgl-unavailable-i18n` (both, on `/d/{id}`) keep the client path witnessed.
});
