// The contact page rendered as a customer meets it, with real events. A test file that uses this declares the mocks
// for the scene probe, the locale menu and the editor's exit screen itself (`vi.mock` is per file); here is only what
// they share: the render, the typing, the leaving of a field and the press.
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";

import { ContactScreen } from "@/contact/contact-screen";
import { CONTACT_SUBMISSIONS_ENDPOINT } from "@/contact/send-contact-request";
import type { SentReferenceAnswer } from "@/done/result-to-show";
import type { OrganizationPresentation } from "@/organization/organization-presentation";
import {
  PriceBookProvider,
  type PriceDisplay,
} from "@/price/price-book-provider";
import { useConfiguratorStore } from "@/store/configurator-store";

import { SAMPLE_PRICE_ROOT } from "../support/sample-price-root";
import {
  SHOP_PHONE_SHOWN,
  underPresentation,
} from "../support/shop-phone-presentation";
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { DESIGN_ID, FIRST_REVISION } from "./contact-submission-harness";

export const MESSAGES = { ro: roMessages, ru: ruMessages } as const;
export type ScreenLocale = keyof typeof MESSAGES;

export interface MountedScreen {
  readonly container: HTMLElement;
  readonly unmount: () => void;
}

export interface ScreenOptions {
  readonly design?: Design;
  readonly locale?: ScreenLocale;
  readonly isSendable?: boolean;
  /** The server's answer for the page's revision; the page was loaded at `FIRST_REVISION`. */
  readonly sentReference?: SentReferenceAnswer;
  /** What the page's wrapper decides for the organization's kind; a manufacturer's page shows prices. */
  readonly display?: PriceDisplay;
  /** What the layout provides for the organization; by default one whose settings show the shop's phone, as today's
   *  pages do, so a test of the phone's absence says so. */
  readonly presentation?: OrganizationPresentation;
}

export function mountContactScreen(options: ScreenOptions = {}): MountedScreen {
  const {
    design = KITCHEN_L_DESIGN,
    locale = "ro",
    isSendable = true,
    sentReference = { kind: "none" },
    display = "shown",
    presentation = SHOP_PHONE_SHOWN,
  } = options;
  useConfiguratorStore.setState(useConfiguratorStore.getInitialState());
  useConfiguratorStore.getState().hydrate({
    design,
    designId: DESIGN_ID,
    revision: FIRST_REVISION,
    canWrite: true,
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(
      createElement(PriceBookProvider, {
        reviewMode: "quote",
        catalogue: undefined,
        root: SAMPLE_PRICE_ROOT,
        display,
        children: createElement(NextIntlClientProvider, {
          locale,
          messages: MESSAGES[locale] as typeof roMessages,
          timeZone: "Europe/Chisinau",
          children: underPresentation(
            presentation,
            createElement(ContactScreen, {
              designId: DESIGN_ID,
              loadedRevision: FIRST_REVISION,
              isSendable,
              sentReference,
            }),
          ),
        }),
      }),
    );
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

export type ServerAnswer =
  | {
      readonly status: number;
      readonly body: unknown;
      readonly headers?: Record<string, string>;
    }
  | "network-failure";

/** What the account's two read routes answer. They are answered at once and kept out of the queue the test answers
 *  from, so a read made on mount never takes the place of the send a test is waiting to answer. */
export interface AccountScript {
  session: ServerAnswer;
  profile: ServerAnswer;
}

export const SESSION_URL = "/api/account/session";
export const PROFILE_URL = "/api/account/profile";

const ANONYMOUS_SESSION: ServerAnswer = {
  status: 200,
  body: { state: "anonymous" },
};
const NO_PROFILE_FOR_VISITOR: ServerAnswer = {
  status: 401,
  body: { status: "unauthenticated" },
};

export function signedInSession(
  email: string,
  capabilities: readonly string[],
): ServerAnswer {
  return {
    status: 200,
    body: { state: "signed-in", email, capabilities },
  };
}

/** What the page sent to the contact endpoint, as parsed JSON, and every other request it made. */
export interface RecordedTraffic {
  readonly contactBodies: Record<string, unknown>[];
  readonly otherUrls: string[];
  /** The account routes read, in order. */
  readonly accountReads: string[];
  /** What the account routes answer from now on. */
  readonly account: AccountScript;
  /** Answers the oldest request still out, as the server would; a request not answered stays outstanding. */
  readonly answerOldest: (answer: ServerAnswer) => Promise<void>;
}

interface Pending {
  readonly resolve: (response: Response) => void;
  readonly reject: (reason: unknown) => void;
}

/** Reading a response body takes more than the microtasks one `await` flushes. */
function nextMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** Lets the reads the page made on mount, and the state they set, settle. */
export async function settleAccountReads(): Promise<void> {
  await act(async () => {
    await nextMacrotask();
  });
}

/** A `fetch` that records, and answers only when the test says: a request stays outstanding, as it does while the
 *  server is working. */
export function recordTraffic(
  account: Partial<AccountScript> = {},
): RecordedTraffic {
  const pending: Pending[] = [];
  const traffic: RecordedTraffic = {
    contactBodies: [],
    otherUrls: [],
    accountReads: [],
    account: {
      session: ANONYMOUS_SESSION,
      profile: NO_PROFILE_FOR_VISITOR,
      ...account,
    },
    answerOldest: async (answer) => {
      const oldest = pending.shift();
      if (oldest === undefined) throw new Error("no request is outstanding");
      await act(async () => {
        if (answer === "network-failure") {
          oldest.reject(new TypeError("Failed to fetch"));
        } else {
          oldest.resolve(
            responseOf(
              answer.status,
              JSON.stringify(answer.body),
              answer.headers,
            ),
          );
        }
        await nextMacrotask();
      });
    },
  };
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if (url === SESSION_URL || url === PROFILE_URL) {
      traffic.accountReads.push(url);
      return answerNow(
        url === SESSION_URL ? traffic.account.session : traffic.account.profile,
      );
    }
    if (
      url === CONTACT_SUBMISSIONS_ENDPOINT &&
      typeof init?.body === "string"
    ) {
      traffic.contactBodies.push(
        JSON.parse(init.body) as Record<string, unknown>,
      );
    } else {
      traffic.otherUrls.push(url);
    }
    return new Promise<Response>((resolve, reject) => {
      pending.push({ resolve, reject });
    });
  });
  return traffic;
}

function answerNow(answer: ServerAnswer): Promise<Response> {
  if (answer === "network-failure") {
    return Promise.reject(new TypeError("Failed to fetch"));
  }
  return Promise.resolve(
    responseOf(answer.status, JSON.stringify(answer.body), answer.headers),
  );
}

/** A response as the routes send one: JSON by its declared type, whatever the text is. */
export function responseOf(
  status: number,
  text: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(text, {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

type ElementKind<T extends HTMLElement> = abstract new (
  ...constructorArguments: never[]
) => T;

/** The one element a selector names, of the kind the caller needs; a page that draws none or another is a failure. */
export function elementIn(container: ParentNode, selector: string): HTMLElement;
export function elementIn<T extends HTMLElement>(
  container: ParentNode,
  selector: string,
  kind: ElementKind<T>,
): T;
export function elementIn(
  container: ParentNode,
  selector: string,
  kind: ElementKind<HTMLElement> = HTMLElement,
): HTMLElement {
  const element = container.querySelector(selector);
  if (element === null) throw new Error(`nothing matches ${selector}`);
  if (!(element instanceof kind)) {
    throw new Error(`${selector} is not a ${kind.name}`);
  }
  return element;
}

export function inputNamed(
  container: ParentNode,
  name: string,
): HTMLInputElement {
  return elementIn(container, `input[name="${name}"]`, HTMLInputElement);
}

/** What a keyboard does to a controlled input: the value changes and the page is told. */
export function typeInto(input: HTMLInputElement, text: string): void {
  act(() => {
    // The prototype's setter, so that React's own record of the value does not hide the change from it.
    Reflect.set(HTMLInputElement.prototype, "value", text, input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** The customer moves on from a field: focus is in it, then goes elsewhere. */
export function leave(input: HTMLInputElement): void {
  act(() => {
    input.focus();
  });
  act(() => {
    input.blur();
  });
}

export function typeAndLeave(input: HTMLInputElement, text: string): void {
  typeInto(input, text);
  leave(input);
}

export function tickConsent(container: ParentNode): void {
  act(() => {
    inputNamed(container, "consent").click();
  });
}

export const VALID_NAME = "Ana Popescu";
export const VALID_PHONE = "069 123 456";
export const VALID_LOCALITY = "Chisinau";

export function fillNameAndLocality(container: ParentNode): void {
  typeInto(inputNamed(container, "name"), VALID_NAME);
  typeInto(inputNamed(container, "locality"), VALID_LOCALITY);
}

export function fillWholeForm(container: ParentNode): void {
  fillNameAndLocality(container);
  typeInto(inputNamed(container, "phone"), VALID_PHONE);
  tickConsent(container);
}

/** A press as a finger does it: a click on the call to action, which submits the form it is in. */
export function pressCallToAction(container: ParentNode): void {
  act(() => {
    elementIn(
      container,
      '[data-testid="contact-cta"]',
      HTMLButtonElement,
    ).click();
  });
}

/** The sentences announced now, in document order: a field's error without the mark that stands before it, and an
 *  answer's sentence, which has none. */
export function sentencesShown(container: ParentNode): string[] {
  return [...container.querySelectorAll('[role="alert"]')].map(
    (alert) => (alert.lastElementChild ?? alert).textContent,
  );
}
