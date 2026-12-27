// @vitest-environment happy-dom
//
// The consumer organization's review hook: the same answer whatever book the page holds, and no pricing run to get it.
// The book of the second and third cases names and switches off its tiers differently from the catalogue, so a name,
// an availability or a row read from it would show.
import {
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  KITCHEN_L_DESIGN,
  type Design,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pricing = vi.hoisted(() => ({ runs: 0 }));

vi.mock("@/price/price-book-root", async (importActual) => {
  const actual = await importActual<typeof import("@/price/price-book-root")>();
  return {
    ...actual,
    priceAgainstBook: (...args: Parameters<typeof actual.priceAgainstBook>) => {
      pricing.runs += 1;
      return actual.priceAgainstBook(...args);
    },
  };
});
vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});

import { NO_PRICE_BOOK } from "@/price/price-book-root";
import { useConfiguratorStore } from "@/store/configurator-store";
import { MissingConsumerCatalogueError } from "@/price/price-book-provider";
import { useDocumentReview } from "@/review/use-document-review";

import { createFakeProbeFactory } from "../support/fake-body-probe";
import { renderHook } from "../support/render-hook";
import { RENAMED_TIER_ROOT } from "../support/renamed-tier-book-root";
import { pastTheWall } from "../support/review-edits";
import { SAMPLE_PRICE_ROOT } from "../support/sample-price-root";

const FIRST_BODY_ID = KITCHEN_L_DESIGN.placements[0]?.id ?? "";

const KITCHENS: readonly (readonly [string, Design])[] = [
  ["the seeded kitchen", KITCHEN_L_DESIGN],
  [
    "a kitchen carrying tiers the catalogue declares",
    {
      ...KITCHEN_L_DESIGN,
      settings: {
        ...KITCHEN_L_DESIGN.settings,
        materialTierId: "material.veneer",
        hardwareTierId: "hardware.soft-close",
      },
    },
  ],
  [
    "a kitchen carrying tiers nobody declares",
    {
      ...KITCHEN_L_DESIGN,
      settings: {
        ...KITCHEN_L_DESIGN.settings,
        materialTierId: "material.gone",
        hardwareTierId: "hardware.gone",
      },
    },
  ],
  [
    "a kitchen past its wall",
    pastTheWall(KITCHEN_L_DESIGN, new Set([FIRST_BODY_ID])),
  ],
];

// `hydrate` keeps what it holds for a design id it already has, so each mount names a design of its own.
let hydrations = 0;

function hydrate(design: Design): void {
  const store = useConfiguratorStore.getState();
  store.attachBodyProbe(createFakeProbeFactory());
  store.hydrate({
    design,
    designId: `document-review-${String((hydrations += 1))}`,
    revision: "1",
    canWrite: true,
  });
}

beforeEach(() => {
  pricing.runs = 0;
});

afterEach(() => {
  document.body.replaceChildren();
});

describe("useDocumentReview", () => {
  it.each(KITCHENS)(
    "answers the same for %s with no book, with the sample book and with a book that renames its tiers",
    (_name, design) => {
      const answers = [NO_PRICE_BOOK, SAMPLE_PRICE_ROOT, RENAMED_TIER_ROOT].map(
        (book) => {
          hydrate(design);
          const rendered = renderHook(
            useDocumentReview,
            (children) => children,
            book,
            CONSUMER_WHOLE_KITCHEN_CATALOGUE,
          );
          const answer = rendered.result.current;
          rendered.unmount();
          return answer;
        },
      );

      expect(answers[1]).toEqual(answers[0]);
      expect(answers[2]).toEqual(answers[0]);
      expect(answers[0]?.kind).toBe("available");
    },
  );

  it("never prices the design, with a book on the page", () => {
    hydrate(KITCHEN_L_DESIGN);

    const rendered = renderHook(
      useDocumentReview,
      (children) => children,
      SAMPLE_PRICE_ROOT,
      CONSUMER_WHOLE_KITCHEN_CATALOGUE,
    );
    rendered.unmount();

    expect(pricing.runs).toBe(0);
  });

  it("fails loudly where a page in this mode was given no catalogue", () => {
    hydrate(KITCHEN_L_DESIGN);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {
      // React reports the error it rethrows; the expectation below is what is under test.
    });

    expect(() => renderHook(useDocumentReview)).toThrow(
      MissingConsumerCatalogueError,
    );
    logged.mockRestore();
  });
});
