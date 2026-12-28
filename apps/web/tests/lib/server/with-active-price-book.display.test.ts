// The page's wrapper decides whether the customer is shown a price, from the kind of the
// organization the request's host names, exhaustively, and from nothing the request carries beyond that host.
//
// Every consumer case runs with an ACTIVE price book. With no book there is nothing to show, so "no price" would pass
// for the wrong reason; the book reaching the provider is asserted in the same render as the hidden display.
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type { OrganizationKind } from "@lemnaria/persistence";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as requestOrganization from "@/lib/server/organization/request-organization";
import { usePriceBookRoot, usePriceDisplay } from "@/price/price-book-provider";
import { NO_PRICE_BOOK } from "@/price/price-book-root";

import {
  CONSUMER,
  CONSUMER_HOST,
  LEMNARIA,
} from "./organization/directory-for-tests";
import { readSource, sourceFilesMatching } from "./server-source-support";
import { SAMPLE_PRICE_ROOT } from "../../support/sample-price-root";
import {
  serveRequestsAsConsumerOrganization,
  serveRequestsFrom,
  setRequestHeaders,
  useOrganizationDirectory,
} from "../../support/request-world";

const readActivePriceBook = vi.hoisted(() => vi.fn());

vi.mock("@/lib/server/active-price-book", () => ({ readActivePriceBook }));

const { withActivePriceBook } = await import(
  "@/lib/server/with-active-price-book"
);

const UNKNOWN_KIND_HOST = "marketplace.example";
/** Maps to no organization, so the request falls back to Lemnaria, a manufacturer. */
const UNMAPPED_HOST = "unmapped.example";

/** What the page's screen sees through the provider the wrapper mounted: the display and the root's kind. */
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

async function seenBy(): Promise<{ display: string; root: string }> {
  const markup = renderToStaticMarkup(
    await withActivePriceBook(createElement(Probe)),
  );
  const display = /data-display="([^"]*)"/.exec(markup)?.[1];
  const root = /data-root="([^"]*)"/.exec(markup)?.[1];
  if (display === undefined || root === undefined)
    throw new Error(`the probe was not rendered: ${markup}`);
  return { display, root };
}

beforeEach(() => {
  readActivePriceBook.mockReset();
  readActivePriceBook.mockResolvedValue(SAMPLE_PRICE_ROOT);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the price display, decided on the server from the organization's kind", () => {
  it("hides the price in a consumer organization, with its active book still handed to the page", async () => {
    serveRequestsAsConsumerOrganization();

    expect(await seenBy()).toEqual({ display: "hidden", root: "active" });
  });

  it("shows the price in a manufacturer organization, as before", async () => {
    expect(await seenBy()).toEqual({ display: "shown", root: "active" });
  });

  it("hides the price in a consumer organization that has no book too, and still hands the page no book", async () => {
    readActivePriceBook.mockResolvedValue(NO_PRICE_BOOK);
    serveRequestsAsConsumerOrganization();

    expect(await seenBy()).toEqual({ display: "hidden", root: "none" });
  });

  it("throws on a kind it does not know, rather than showing or hiding by default", async () => {
    vi.spyOn(
      requestOrganization,
      "resolveRequestOrganization",
    ).mockResolvedValue({
      ...CONSUMER,
      kind: "marketplace" as OrganizationKind,
    });

    await expect(withActivePriceBook(null)).rejects.toThrow(
      /No price display is defined for organization kind "marketplace"/,
    );
  });

  it("is never reached with a kind the directory does not know: the directory refuses it first, and nothing is shown", async () => {
    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [
          LEMNARIA,
          { ...CONSUMER, kind: "marketplace" as OrganizationKind },
        ],
        domains: [{ host: UNKNOWN_KIND_HOST, organizationId: CONSUMER.id }],
      }),
    );
    serveRequestsFrom(UNKNOWN_KIND_HOST);

    await expect(withActivePriceBook(null)).rejects.toThrow(
      /The organization directory could not resolve a host: unexpected-answer/,
    );
    expect(readActivePriceBook).not.toHaveBeenCalled();
  });
});

describe("nothing the client sends moves the display", () => {
  const FORGED_HEADERS = {
    "x-organization-kind": "consumer",
    "x-forwarded-host": CONSUMER_HOST,
    "x-price-display": "hidden",
    unlockedTiers: "premium",
    accountId: "a".repeat(21),
    cookie: "organization_kind=consumer; price_display=hidden",
  };

  it("keeps a manufacturer's host shown under headers that claim to be a consumer", async () => {
    serveRequestsAsConsumerOrganization();
    setRequestHeaders({ host: UNMAPPED_HOST, ...FORGED_HEADERS });

    expect((await seenBy()).display).toBe("shown");
  });

  it("keeps a consumer's host hidden under headers that claim to be a manufacturer", async () => {
    serveRequestsAsConsumerOrganization();
    setRequestHeaders({
      host: CONSUMER_HOST,
      "x-organization-kind": "manufacturer",
      "x-price-display": "shown",
      cookie: "organization_kind=manufacturer; price_display=shown",
    });

    expect((await seenBy()).display).toBe("hidden");
  });
});

describe("the wrapper is the one place the display is decided and the book is mounted", () => {
  it("is the only production module that mounts PriceBookProvider", () => {
    const mounting = sourceFilesMatching(/<PriceBookProvider\b/);

    expect(mounting).toEqual(["lib/server/with-active-price-book.tsx"]);
  });

  it("passes the display explicitly, from the kind, and names no other source for it", () => {
    const source = readSource("lib/server/with-active-price-book.tsx");

    expect(source).toMatch(/display=\{display\}/);
    expect(source).toMatch(/organization\.kind/);
    expect(source).not.toMatch(/headers\(|cookies\(|searchParams/);
  });
});
