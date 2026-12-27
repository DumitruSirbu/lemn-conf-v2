// What the organization's kind decides beside the price display, in both wrappers: what the review's call to action
// does and which whole-kitchen catalogue the page offers. A consumer gets a PDF and the catalogue, a manufacturer a
// quote and none, with the book's presence making no difference to either, and a kind nobody defined is refused by
// both.
import { CONSUMER_WHOLE_KITCHEN_CATALOGUE } from "@lemnaria/configurator-domain";
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type { OrganizationKind } from "@lemnaria/persistence";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as requestOrganization from "@/lib/server/organization/request-organization";
import {
  useReviewMode,
  useWholeKitchenCatalogue,
} from "@/price/price-book-provider";
import { NO_PRICE_BOOK } from "@/price/price-book-root";

import { CONSUMER, LEMNARIA } from "./organization/directory-for-tests";
import { SAMPLE_PRICE_ROOT } from "../../support/sample-price-root";
import {
  serveRequestsAsConsumerOrganization,
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../support/request-world";

const readActivePriceBook = vi.hoisted(() => vi.fn());

vi.mock("@/lib/server/active-price-book", () => ({ readActivePriceBook }));

const { withActivePriceBook, withPriceDisplay } = await import(
  "@/lib/server/with-active-price-book"
);

const UNKNOWN_KIND_HOST = "marketplace.example";

interface WhatThePageSees {
  readonly reviewMode: string;
  readonly catalogue: unknown;
}

const sightings: WhatThePageSees[] = [];

function Probe() {
  sightings.push({
    reviewMode: useReviewMode(),
    catalogue: useWholeKitchenCatalogue(),
  });
  return createElement("p", null, "probe");
}

type Wrapper = (screen: ReturnType<typeof createElement>) => Promise<unknown>;

const WRAPPERS: readonly (readonly [string, Wrapper])[] = [
  ["withActivePriceBook", withActivePriceBook],
  ["withPriceDisplay", withPriceDisplay],
];

async function pageSeenThrough(wrap: Wrapper): Promise<WhatThePageSees> {
  sightings.length = 0;
  renderToStaticMarkup((await wrap(createElement(Probe))) as never);
  const [sighting] = sightings;
  if (sighting === undefined) throw new Error("the probe was not rendered");
  return sighting;
}

beforeEach(() => {
  readActivePriceBook.mockReset();
  readActivePriceBook.mockResolvedValue(SAMPLE_PRICE_ROOT);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(WRAPPERS)("%s", (_name, wrap) => {
  it("hands a consumer organization's page a PDF review and the consumer catalogue", async () => {
    serveRequestsAsConsumerOrganization();

    expect(await pageSeenThrough(wrap)).toEqual({
      reviewMode: "pdf",
      catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
    });
  });

  it("hands a manufacturer organization's page a quote review and no catalogue", async () => {
    expect(await pageSeenThrough(wrap)).toEqual({
      reviewMode: "quote",
      catalogue: undefined,
    });
  });

  it("throws on a kind it does not know, rather than choosing a mode or a catalogue by default", async () => {
    vi.spyOn(
      requestOrganization,
      "resolveRequestOrganization",
    ).mockResolvedValue({
      ...CONSUMER,
      kind: "marketplace" as OrganizationKind,
    });

    await expect(wrap(null as never)).rejects.toThrow(
      /No price display is defined for organization kind "marketplace"/,
    );
  });

  it("is never reached with a kind the directory does not know: the directory refuses it first, and nothing is chosen", async () => {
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

    await expect(wrap(null as never)).rejects.toThrow(
      /The organization directory could not resolve a host: unexpected-answer/,
    );
  });
});

describe("the consumer catalogue, with and without a book", () => {
  it.each([
    ["an active book", SAMPLE_PRICE_ROOT],
    ["no book", NO_PRICE_BOOK],
  ] as const)(
    "is the page's under %s, so the book's presence moves neither mode nor catalogue",
    async (_name, root) => {
      readActivePriceBook.mockResolvedValue(root);
      serveRequestsAsConsumerOrganization();

      expect(await pageSeenThrough(withActivePriceBook)).toEqual({
        reviewMode: "pdf",
        catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
      });
    },
  );
});
