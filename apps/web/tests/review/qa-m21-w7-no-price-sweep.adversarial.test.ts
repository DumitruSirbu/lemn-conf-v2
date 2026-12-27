/* eslint-disable no-restricted-syntax -- the sweep's price-list book and its forbidden words are Romanian and Russian wording the page must NOT say: negative claims about wording */
// @vitest-environment happy-dom
//
// M21 W7 adversarial QA, C-4 and C-2 over the whole REAL screen: everything a person or a screen reader is told by the
// consumer review (its text, aria-labels, titles, alts and the address of every link) in ro and ru, in every state the
// button and the refusals can put it in, under three books: none, the sample, and one whose tiers are named like a price
// list. The page's words must hold no price word, no offer or quote word, no currency and no figure the book would print
// for the same kitchen, and must be the same under every book (nothing is read from it).
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  projectDesignForDisplay,
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  KITCHEN_L_DESIGN,
  SAMPLE_PRICE_BOOK,
  tierRef,
  type Design,
  type TierGroup,
  type TierIdentity,
} from "@lemnaria/configurator-domain";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface PendingBuild {
  readonly succeed: (isMissingPictures?: boolean) => void;
  readonly fail: () => void;
}

const world = vi.hoisted(() => ({
  builds: [] as PendingBuild[],
  support: "unsupported" as "probing" | "supported" | "unsupported",
}));

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => world.support,
}));
vi.mock("@/review/review-scene", () => ({ ReviewScene: () => null }));
vi.mock("@/app/configurator/configure/locale-menu", () => ({
  LocaleMenu: () => null,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: ReactNode;
    [key: string]: unknown;
  }) =>
    createElement(
      "a",
      { href: typeof href === "string" ? href : "#", ...rest },
      children,
    ),
}));
vi.mock("@/document/build-kitchen-pdf", () => ({
  buildKitchenPdf: () =>
    new Promise((resolve, reject) => {
      world.builds.push({
        succeed: (isMissingPictures = false) => {
          resolve({
            blob: new Blob(["%PDF-1.3"]),
            fileName: "bucatarie-2026-12-28.pdf",
            isMissingPictures,
          });
        },
        fail: () => {
          reject(new Error("the build failed"));
        },
      });
    }),
}));

import { describeKitchenDocument } from "@/document/kitchen-document-model";
import { resolveContent } from "@/i18n/content";
import { describeKitchenSpecification } from "@/review/kitchen-specification";
import { DocumentReviewScreen } from "@/app/d/[id]/review/document-review-screen";
import { PriceBookProvider } from "@/price/price-book-provider";
import {
  NO_PRICE_BOOK,
  type ActivePriceBook,
  type PriceBookRoot,
} from "@/price/price-book-root";
import {
  describeLineAmount,
  describeTotalAmount,
} from "@/price/starting-price";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { contentIn } from "../support/content-in-locale";
import { createFakeProbeFactory } from "../support/fake-body-probe";
import { AN_AMOUNT, everythingSaidIn } from "../support/figures-in-text";
import { priceAndProject } from "../support/generated-kitchens";
import { priceWordsIn } from "../support/price-words";
import { flushPromises } from "../support/render-hook";
import { emptied, pastTheWall } from "../support/review-edits";
import { SAMPLE_PRICE_ROOT } from "../support/sample-price-root";

type Locale = "ro" | "ru";
const MESSAGES = { ro: roMessages, ru: ruMessages as typeof roMessages };
const OFFER_OR_QUOTE_WORD =
  /(^|[^\p{L}])(ofert|предложени|коммерческ|devi[sz]|quot|offer|смет)/iu;
const CURRENCY_SYMBOL = /[₽€$]|\bMDL\b|\blei\b|\bлей\b|\bруб/iu;

function priceListNames<Tier extends TierIdentity>(
  group: TierGroup<Tier>,
): TierGroup<Tier> {
  return {
    ...group,
    tiers: group.tiers.map((tier, position) => ({
      ...tier,
      name: `Preț special ${String(9_990 + position)} MDL, oferta lunii`,
      description: `Цена ${String(7_770 + position)} лей, коммерческое предложение`,
      nameKey: undefined,
      descriptionKey: undefined,
    })),
  };
}

const PRICE_LIST_ROOT: ActivePriceBook = Object.freeze({
  kind: "active",
  versionId: "price-list-names",
  book: {
    ...SAMPLE_PRICE_BOOK,
    material: priceListNames(SAMPLE_PRICE_BOOK.material),
    hardware: priceListNames(SAMPLE_PRICE_BOOK.hardware),
  },
  availability: Object.freeze({
    revision: "1",
    disabled: [tierRef("material", "material.veneer")],
  }),
});

const BOOKS: readonly (readonly [string, PriceBookRoot])[] = [
  ["no book", NO_PRICE_BOOK],
  ["the sample book", SAMPLE_PRICE_ROOT],
  ["a book whose tiers are named like a price list", PRICE_LIST_ROOT],
];

const FIRST_BODY_ID = KITCHEN_L_DESIGN.placements[0]?.id ?? "";
const CHOSEN: Design = {
  ...KITCHEN_L_DESIGN,
  settings: {
    ...KITCHEN_L_DESIGN.settings,
    materialTierId: "material.painted-mdf",
    hardwareTierId: "hardware.premium",
    finish: { kind: "free-colour", value: "#8d9a84" },
    handle: "black",
  },
};
const UNDECLARED: Design = {
  ...KITCHEN_L_DESIGN,
  settings: {
    ...KITCHEN_L_DESIGN.settings,
    materialTierId: "material.not-offered",
    hardwareTierId: "hardware.not-offered",
  },
};

interface State {
  readonly name: string;
  readonly design: Design;
  /** After the first render: what the customer does, then what the page shows. */
  readonly play?: () => Promise<void>;
  readonly support?: "supported" | "unsupported";
}

const STATES: readonly State[] = [
  { name: "a fitting kitchen", design: KITCHEN_L_DESIGN },
  { name: "a kitchen with chosen tiers, colour and handle", design: CHOSEN },
  {
    name: "a kitchen with tiers the catalogue does not declare",
    design: UNDECLARED,
  },
  {
    name: "a body past its wall",
    design: pastTheWall(KITCHEN_L_DESIGN, new Set([FIRST_BODY_ID])),
  },
  { name: "an empty kitchen", design: emptied(KITCHEN_L_DESIGN) },
  {
    name: "a premium-locked save",
    design: KITCHEN_L_DESIGN,
    play: () => {
      act(() => {
        useConfiguratorStore.getState().setSaveStatus("premium-locked");
      });
      return Promise.resolve();
    },
  },
  {
    name: "a build in progress",
    design: KITCHEN_L_DESIGN,
    play: async () => {
      press();
      await flushPromises();
    },
  },
  {
    name: "a build that failed",
    design: KITCHEN_L_DESIGN,
    play: async () => {
      press();
      await act(async () => {
        world.builds[0]?.fail();
        await Promise.resolve();
      });
      await flushPromises();
    },
  },
  {
    name: "a file that was made, lacking a picture",
    design: KITCHEN_L_DESIGN,
    support: "supported",
    play: async () => {
      press();
      await act(async () => {
        world.builds[0]?.succeed(true);
        await Promise.resolve();
      });
      await flushPromises();
    },
  },
  {
    name: "a file that was made",
    design: KITCHEN_L_DESIGN,
    play: async () => {
      press();
      await act(async () => {
        world.builds[0]?.succeed(false);
        await Promise.resolve();
      });
      await flushPromises();
    },
  },
];

let container: HTMLDivElement;
let root: Root;
let hydrations = 0;

function hydrate(design: Design): void {
  const store = useConfiguratorStore.getState();
  store.attachBodyProbe(createFakeProbeFactory());
  store.hydrate({
    design,
    designId: `qa-w7-sweep-${String((hydrations += 1))}`,
    revision: "1",
    canWrite: true,
  });
}

function press(): void {
  act(() => {
    container
      .querySelector<HTMLElement>('[data-testid="review-download-pdf"]')
      ?.click();
  });
}

function addressesIn(page: HTMLElement): string {
  return [...page.querySelectorAll<HTMLAnchorElement>("a[href]")]
    .map((anchor) => anchor.getAttribute("href") ?? "")
    .join(" ");
}

function consumerPage(book: PriceBookRoot, locale: Locale): ReactNode {
  return createElement(PriceBookProvider, {
    root: book,
    display: "hidden",
    reviewMode: "pdf",
    catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
    children: createElement(NextIntlClientProvider, {
      locale,
      messages: MESSAGES[locale],
      timeZone: "Europe/Chisinau",
      children: createElement(DocumentReviewScreen, {
        designId: "design-under-review",
      }),
    }),
  });
}

async function pageSaid(
  state: State,
  book: PriceBookRoot,
  locale: Locale,
): Promise<string> {
  world.builds.length = 0;
  world.support = state.support ?? "unsupported";
  act(() => {
    hydrate(state.design);
  });
  act(() => {
    root.render(consumerPage(book, locale));
  });
  await state.play?.();
  return `${everythingSaidIn(container)} || ${addressesIn(container)}`;
}

function withPlainSpaces(text: string): string {
  return text.replace(/[\u00a0\u202f]/gu, " ");
}

/** The figures the book would print for this kitchen, bare and with their currency, as the app writes them. */
function figuresTheBookPrints(
  design: Design,
  locale: Locale,
): readonly string[] {
  const priced = priceAndProject(design).pricing;
  if (!priced.ok) return [];
  const figures = [
    describeTotalAmount(priced.priced.totalMinor),
    ...priced.priced.lines.map((line) => describeLineAmount(line.amountMinor)),
  ];
  const content = contentIn(locale);
  return [...new Set(figures)].flatMap((figure) => [
    withPlainSpaces(content.price.amountWithCurrency(figure)),
    // A bare figure can only be told from a size in millimetres when it is grouped: "3 960", never "600".
    ...(/\s/u.test(withPlainSpaces(figure)) ? [withPlainSpaces(figure)] : []),
  ]);
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  vi.stubGlobal("URL", {
    createObjectURL: () => "blob:qa-sweep",
    revokeObjectURL: () => undefined,
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
    () => undefined,
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each(["ro", "ru"] as const)(
  "the consumer review says nothing of a price, an offer or a book, in %s (C-4)",
  (locale) => {
    it.each(STATES)(
      "$name: no price word, no offer or quote word, no currency, no figure of the book, no way to a contact form",
      async (state) => {
        const findings: string[] = [];
        const said: string[] = [];
        for (const [bookName, book] of BOOKS) {
          const page = withPlainSpaces(await pageSaid(state, book, locale));
          said.push(page);
          findings.push(
            ...priceWordsIn(page, locale).map(
              (word) => `${bookName}: price word "${word}"`,
            ),
            ...(OFFER_OR_QUOTE_WORD.test(page)
              ? [`${bookName}: an offer or quote word in "${page}"`]
              : []),
            ...(CURRENCY_SYMBOL.test(page) ? [`${bookName}: a currency`] : []),
            ...(AN_AMOUNT.test(page)
              ? [`${bookName}: an amount with a currency`]
              : []),
            ...(/\/contact|\/done/u.test(page)
              ? [`${bookName}: a way to the contact or done page`]
              : []),
            ...figuresTheBookPrints(state.design, locale)
              .filter((figure) => page.includes(figure))
              .map((figure) => `${bookName}: the book's figure "${figure}"`),
            ...(/Preț special|9990|7770|oferta lunii|коммерческое/u.test(page)
              ? [`${bookName}: the book's own tier wording`]
              : []),
          );
        }

        expect(findings).toEqual([]);
        expect(new Set(said).size).toBe(1);
        expect(said[0]?.length).toBeGreaterThan(40);
      },
    );
  },
);

describe("the sweep can see what it is looking for", () => {
  it("finds a price word, an offer word and a figure in a page that holds them, so a clean run means something", () => {
    const dirty = "Cere oferta pentru 3 960 MDL, preț final";

    expect(priceWordsIn(dirty, "ro")).not.toEqual([]);
    expect(OFFER_OR_QUOTE_WORD.test(dirty)).toBe(true);
    expect(CURRENCY_SYMBOL.test(dirty)).toBe(true);
    expect(AN_AMOUNT.test(dirty)).toBe(true);
    expect(figuresTheBookPrints(KITCHEN_L_DESIGN, "ro").length).toBeGreaterThan(
      5,
    );
  });
});

describe("a translation override of a tier's name (ADR 0188's overlay)", () => {
  const overridden = {
    ...roMessages,
    priceBook: {
      ...roMessages.priceBook,
      material: {
        ...roMessages.priceBook.material,
        melamine: {
          ...roMessages.priceBook.material.melamine,
          name: "Preț 1 200 MDL, ofertă specială",
        },
      },
    },
  };

  function documentStringsUnder(messages: typeof roMessages): string {
    const content = resolveContent(
      createTranslator({ locale: "ro", messages }),
    );
    const catalog = buildKitchenLBodyCatalog(
      cabinetDepthMmOf(KITCHEN_L_DESIGN),
    );
    const document = describeKitchenDocument({
      content,
      specification: describeKitchenSpecification({
        content,
        design: KITCHEN_L_DESIGN,
        groups: projectDesignForDisplay(KITCHEN_L_DESIGN, catalog),
        catalog,
        catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
      }),
      expectedViews: ["overview"],
      capturedViews: [],
    });
    return JSON.stringify(document);
  }

  it("is the one way a price word can reach the document: the control, the shipped catalogue's tier names hold none", () => {
    expect(priceWordsIn(documentStringsUnder(roMessages), "ro")).toEqual([]);
    expect(documentStringsUnder(roMessages)).not.toMatch(OFFER_OR_QUOTE_WORD);
  });

  // The consumer path names a tier by its catalogue leaf, so a translator's override is printed as written, price and
  // offer wording included, and nothing between the leaf and the document refuses it. C-4 as the dispatch states it
  // ("a book with odd tier names and translation overrides") is not held by the code for an override; only the shipped
  // files are swept. Recorded as a contract gap and held by `it.fails`, which turns red when a guard is added.
  it.fails(
    "KNOWN GAP: an override whose tier name says a price and an offer does not reach the document",
    () => {
      const said = documentStringsUnder(overridden as typeof roMessages);

      expect(priceWordsIn(said, "ro")).toEqual([]);
      expect(said).not.toMatch(OFFER_OR_QUOTE_WORD);
      expect(said).not.toMatch(CURRENCY_SYMBOL);
    },
  );
});
