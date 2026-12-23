// @vitest-environment happy-dom
//
// M23 W2 S6, adversarial: the WhatsApp link a customer of another organization is handed, with the organization's name
// in it. What `send-on-whatsapp.dom.test.ts` lacks: it mounts the screen with the files' own catalogue (so the name is
// always Lemnaria's) and `request-brand.test.ts` stops at the sentence. This mounts the real screen over the catalogue
// the request config would hand an organization with an awkward name and reads the address the customer's phone opens.
//
// A name with a lone surrogate is not here: `encodeURIComponent` throws on one, but a Postgres `text` column cannot hold
// one (UTF-8), so the directory can never answer it [inference].
import type { DesignId } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sharePort = vi.hoisted(() => ({
  issueShareLink: vi.fn(),
  shareLinkStatus: vi.fn(),
}));

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported" as const,
}));
vi.mock("@/scene/kitchen-canvas", () => ({
  default: () => null,
  ViewOnlyKitchenCanvas: () => null,
}));
vi.mock("@/app/configurator/configure/locale-menu", () => ({
  LocaleMenu: () => null,
}));
vi.mock("@/persistence/share-link-client", () => sharePort);

import { DoneScreen } from "@/done/done-screen";
import { forgetSentRequest } from "@/done/sent-request-memory";
import {
  withOrganizationBrand,
  type DeployedMessages,
} from "@/lib/server/translations/effective-messages";
import { SHOP_PHONE_E164, shopWhatsAppDigits } from "@/shop/shop-phone";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { withShopPhone } from "../support/shop-phone-presentation";

const FILES = { ro: roMessages, ru: ruMessages as DeployedMessages } as const;
const DESIGN_ID = "design0123456789abcde" as DesignId;
const ORIGIN = "https://acme.example";
const SHARE_PATH = "/s/AbCdEfGhIjKl";
const REFERENCE = "LM-2614";
const WHATSAPP_PREFIX = `https://wa.me/${shopWhatsAppDigits(SHOP_PHONE_E164)}?text=`;

const NAMES: readonly string[] = [
  "Acme",
  "Acme & Sons #1",
  "50% Kuhni?text=x&y=z",
  "A'{b}c",
  "A > B {x}",
  "<b>x</b>",
  "#1 {n, plural, other {#}}",
  "Line one\nLine two",
  String.raw`C:\Kitchens`,
  "مطبخ الأحلام",
  "Кухня 🍳🪵",
  "Я".repeat(120),
  "🍳".repeat(120),
  " ",
];

let container: HTMLDivElement;
let root: Root | undefined;

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mountDoneScreenOver(
  locale: "ro" | "ru",
  messages: DeployedMessages,
): Promise<void> {
  container = document.createElement("div");
  document.body.append(container);
  const mountedRoot = createRoot(container);
  root = mountedRoot;
  act(() => {
    mountedRoot.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        timeZone: "Europe/Chisinau",
        children: withShopPhone(
          createElement(DoneScreen, {
            designId: DESIGN_ID,
            revision: "4",
            sentReference: { kind: "sent", reference: REFERENCE },
          }),
        ),
      }),
    );
  });
  await flush();
}

function byTestId(testId: string): HTMLElement {
  const element = container.querySelector<HTMLElement>(
    `[data-testid="${testId}"]`,
  );
  if (element === null) throw new Error(`nothing is marked ${testId}`);
  return element;
}

async function press(testId: string): Promise<void> {
  act(() => {
    byTestId(testId).dispatchEvent(new Event("click", { bubbles: true }));
  });
  await flush();
}

beforeEach(() => {
  sharePort.issueShareLink.mockReset().mockResolvedValue(SHARE_PATH);
  sharePort.shareLinkStatus.mockReset().mockResolvedValue(false);
  vi.stubGlobal("location", { origin: ORIGIN });
  forgetSentRequest();
  useConfiguratorStore.setState(useConfiguratorStore.getInitialState());
  useConfiguratorStore.setState({
    canWrite: true,
    hasPersistedSuccessfully: true,
    designId: DESIGN_ID,
  });
});

afterEach(() => {
  if (root !== undefined) {
    act(() => {
      root?.unmount();
    });
    root = undefined;
  }
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetSentRequest();
  useConfiguratorStore.setState(useConfiguratorStore.getInitialState());
});

describe.each(["ro", "ru"] as const)(
  "the WhatsApp message to the shop of an organization with an awkward name, in %s",
  (locale) => {
    it.each(NAMES)(
      "is the file's sentence with %j handed in as the name, in the one `text` value of the address",
      async (name) => {
        const messages = withOrganizationBrand({
          messages: FILES[locale],
          fileBrand: FILES[locale].brand,
          displayName: name,
        });
        await mountDoneScreenOver(locale, messages);

        await press("done-whatsapp-send");

        const href = byTestId("done-whatsapp-open").getAttribute("href") ?? "";
        expect(href.startsWith(WHATSAPP_PREFIX)).toBe(true);
        const parsed = new URL(href);
        expect([...parsed.searchParams.keys()]).toEqual(["text"]);
        const expected = createTranslator({
          locale,
          messages: FILES[locale],
        })("submissionResult.whatsappMessageToShop", {
          reference: REFERENCE,
          link: `${ORIGIN}${SHARE_PATH}`,
          brand: name,
        });
        expect(parsed.searchParams.get("text")).toBe(expected);
        expect(expected).toContain(name);
        expect(expected).not.toContain("Lemnaria");
      },
    );
  },
);
