// The wrapper of a page that holds no figure: it tells the page whether the customer is shown a price, from the kind of
// the organization the request's host names and from nothing else, and it neither reads the price book nor hands the page one.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { usePriceBookRoot, usePriceDisplay } from "@/price/price-book-provider";

import {
  serveRequestsAsConsumerOrganization,
  serveRequestsFrom,
  setRequestHeaders,
} from "../../support/request-world";

const readActivePriceBook = vi.hoisted(() => vi.fn());

vi.mock("@/lib/server/active-price-book", () => ({ readActivePriceBook }));

const { withPriceDisplay } = await import(
  "@/lib/server/with-active-price-book"
);

function Probe() {
  return createElement(
    "p",
    {
      "data-display": usePriceDisplay(),
      "data-root": usePriceBookRoot().kind,
    },
    "probe",
  );
}

async function seenBy(): Promise<{
  display: string | undefined;
  root: string | undefined;
}> {
  const markup = renderToStaticMarkup(
    await withPriceDisplay(createElement(Probe)),
  );
  return {
    display: /data-display="([^"]*)"/.exec(markup)?.[1],
    root: /data-root="([^"]*)"/.exec(markup)?.[1],
  };
}

beforeEach(() => {
  readActivePriceBook.mockReset();
});

describe("a page told only whether a price is shown", () => {
  it("hides the price in a consumer organization", async () => {
    serveRequestsAsConsumerOrganization();

    expect(await seenBy()).toEqual({ display: "hidden", root: "none" });
  });

  it("shows the price in a manufacturer organization", async () => {
    expect(await seenBy()).toEqual({ display: "shown", root: "none" });
  });

  it("never reads the price book", async () => {
    await seenBy();
    serveRequestsAsConsumerOrganization();
    await seenBy();

    expect(readActivePriceBook).not.toHaveBeenCalled();
  });

  it("is not moved by headers that claim another kind", async () => {
    serveRequestsAsConsumerOrganization();
    setRequestHeaders({
      host: "unmapped.example",
      "x-organization-kind": "manufacturer",
      "x-price-display": "shown",
    });
    expect((await seenBy()).display).toBe("shown");

    serveRequestsFrom("lemnaria.example");
    setRequestHeaders({
      host: "lemnaria.example",
      "x-organization-kind": "consumer",
      "x-price-display": "hidden",
    });
    expect((await seenBy()).display).toBe("shown");
  });
});
