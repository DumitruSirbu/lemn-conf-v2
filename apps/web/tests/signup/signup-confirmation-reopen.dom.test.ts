// @vitest-environment happy-dom
import { act, createElement, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roMessages from "../../src/messages/ro.json";
import {
  APEX,
  installHeldNetwork,
  settle,
  type HeldNetwork,
  type HeldRequest,
} from "../support/qa-signup-form-world";
import {
  click,
  mountInCatalogue,
  requireIn,
  typeInto,
  type MountedScreen,
} from "../support/render-with-intl";

/**
 * M23 W5-S5 follow-up: the confirmation page's own answers to what a person does after it was shown. The mail's link
 * opened again in the tab that holds the page starts it over (and is held while a confirmation is out); an unsettled end
 * keeps the token and asks again; terms that changed are sent again at the version the server names; a confirmation never answers
 * `ready`; a read that failed does not say anything was typed.
 */

const copy = roMessages.signUp.confirmation;
const kit = roMessages.accountForm;
const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";
const NEW_TOKEN = "ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210-_ZYXWV";
const TERMS = "terms-1.0";
const PATH = "/ro/signup/verify";
const PASSWORD = "a long enough phrase 4471";
const LOGIN_URL = `https://acme.${APEX}/ro/account/login`;
const SUMMARY = {
  outcome: "ready",
  displayName: "Acme Mobila SRL",
  email: "ana@exemplu.md",
  host: `acme.${APEX}`,
};

let page: MountedScreen | undefined;
let network: HeldNetwork;
let events: string[];
let replaced: string[];
let address: { hash: string; pathname: string; search: string };

function arriveAt(hash: string): void {
  address = { hash, pathname: PATH, search: "" };
  vi.stubGlobal("location", {
    get hash() {
      return address.hash;
    },
    pathname: PATH,
    search: "",
    replace: (url: string) => replaced.push(url),
    reload: () => events.push("reload"),
  });
  vi.spyOn(window.history, "replaceState").mockImplementation(
    (_state, _unused, url) => {
      events.push(`replaceState:${String(url)}`);
      address.hash = String(url).includes("#") ? address.hash : "";
    },
  );
}

async function mountPage(hash = `#t=${TOKEN}`): Promise<void> {
  arriveAt(hash);
  const { SignUpConfirmation } = await import("@/signup/signup-confirmation");
  page = mountInCatalogue(
    createElement(
      StrictMode,
      null,
      createElement(SignUpConfirmation, {
        termsVersion: TERMS,
        tenantApex: APEX,
      }),
    ),
  );
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  events = [];
  replaced = [];
  network = installHeldNetwork();
});

afterEach(() => {
  page?.unmount();
  page = undefined;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const root = (): HTMLElement => {
  if (page === undefined) throw new Error("nothing is mounted");
  return page.container;
};
const textOf = (): string => root().textContent;
const requestsTo = (path: string): HeldRequest[] =>
  network.requests.filter((request) => request.path === path);
const reads = () => requestsTo("/api/signup/verify/read");
const confirms = () => requestsTo("/api/signup/verify/confirm");
const input = (name: string): HTMLInputElement =>
  requireIn<HTMLInputElement>(root(), `input[name=${name}]`);
function pressTheButton(): void {
  click(requireIn<HTMLButtonElement>(root(), "button[type=submit]"));
}

async function answer(
  request: HeldRequest | undefined,
  status: number,
  body?: unknown,
): Promise<void> {
  request?.reply({ status, ...(body === undefined ? {} : { body }) });
  await settle();
}

async function mountReady(): Promise<void> {
  await mountPage();
  await answer(reads().at(-1), 200, SUMMARY);
}

async function submitWithPassword(): Promise<void> {
  typeInto(input("password"), PASSWORD);
  if (!input("consent").checked) click(input("consent"));
  pressTheButton();
  await settle();
}

async function openTheLinkInThisTab(fragment: string): Promise<void> {
  address.hash = fragment;
  act(() => {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await settle();
}

describe("the mail's link opened again in the tab that holds the page", () => {
  it("starts over: the password and the terms are gone, the token leaves the address, and the older read is ignored", async () => {
    await mountReady();
    typeInto(input("password"), PASSWORD);
    click(input("consent"));

    await openTheLinkInThisTab(`#t=${NEW_TOKEN}`);

    expect(address.hash).toBe("");
    expect(reads()).toHaveLength(2);
    expect(reads()[1]?.body).toEqual({ token: NEW_TOKEN });
    expect(textOf()).toContain(copy.reading);
    await answer(reads()[1], 200, SUMMARY);
    expect(input("password").value).toBe("");
    expect(input("consent").checked).toBe(false);
  });

  it("ignores the answer of the read it replaced", async () => {
    await mountPage();

    await openTheLinkInThisTab(`#t=${NEW_TOKEN}`);
    await answer(reads()[0], 200, SUMMARY);

    expect(root().querySelector("input[name=password]")).toBeNull();
    expect(textOf()).toContain(copy.reading);
    await answer(reads()[1], 200, { outcome: "link-expired" });
    expect(textOf()).toContain(copy.expiredBody);
  });

  it("takes the token out of the address at once, holds it while a confirmation is out, and reads it after the answer", async () => {
    await mountReady();
    await submitWithPassword();

    await openTheLinkInThisTab(`#t=${NEW_TOKEN}`);

    expect(address.hash).toBe("");
    expect(reads()).toHaveLength(1);
    await answer(confirms()[0], 400, {
      status: "invalid-input",
      issues: [{ field: "password", code: "PASSWORD_BREACHED" }],
    });
    expect(reads()).toHaveLength(2);
    expect(reads()[1]?.body).toEqual({ token: NEW_TOKEN });
    expect(confirms()).toHaveLength(1);
  });

  it("does not read the held token when the answer sent the person to the login", async () => {
    await mountReady();
    await submitWithPassword();
    await openTheLinkInThisTab(`#t=${NEW_TOKEN}`);

    await answer(confirms()[0], 200, {
      outcome: "go-to-login",
      loginUrl: LOGIN_URL,
    });
    await openTheLinkInThisTab(`#t=${NEW_TOKEN}`);

    expect(replaced).toEqual([LOGIN_URL]);
    expect(reads()).toHaveLength(1);
  });

  it("takes a fragment that is no token out of the address and changes nothing while a good token is held", async () => {
    await mountReady();
    typeInto(input("password"), PASSWORD);

    await openTheLinkInThisTab("#t=short");

    expect(address.hash).toBe("");
    expect(reads()).toHaveLength(1);
    expect(input("password").value).toBe(PASSWORD);
  });

  it("says the link is not complete for a fragment that is no token when no good token is held", async () => {
    await mountReady();
    await submitWithPassword();
    await answer(confirms()[0], 200, { outcome: "address-taken" });
    expect(textOf()).toContain(copy.takenTitle);

    await openTheLinkInThisTab("#oops");

    expect(address.hash).toBe("");
    expect(textOf()).toContain(copy.expiredBody);
    expect(textOf()).not.toContain(copy.reopenBody);
    expect(reads()).toHaveLength(1);
  });

  it("does nothing when the fragment is only emptied", async () => {
    await mountReady();
    const replacedBefore = events.length;

    await openTheLinkInThisTab("");

    expect(events).toHaveLength(replacedBefore);
    expect(reads()).toHaveLength(1);
  });
});

describe("a confirmation nobody can settle", () => {
  async function reachUnsettled(): Promise<void> {
    await mountReady();
    await submitWithPassword();
    await answer(confirms()[0], 503, { status: "unsettled" });
  }

  it("keeps the token and offers the retry word, under a mark with a sign that no one is told", async () => {
    await reachUnsettled();

    const hero = requireIn(root(), "section[data-glyph]");
    expect(hero.getAttribute("data-glyph")).toBe("question");
    expect(requireIn(hero, "span").getAttribute("aria-hidden")).toBe("true");
    expect(requireIn(root(), "button[type=submit]").textContent).toContain(
      kit.retry,
    );
  });

  it("reads the link again with the same token: the login if it was made", async () => {
    await reachUnsettled();

    pressTheButton();
    await settle();

    expect(reads()).toHaveLength(2);
    expect(reads()[1]?.body).toEqual({ token: TOKEN });
    await answer(reads()[1], 200, {
      outcome: "go-to-login",
      loginUrl: LOGIN_URL,
    });
    expect(replaced).toEqual([LOGIN_URL]);
  });

  it("reads the link again with the same token: the form if it is still live, and a later 503 is still not 'nothing changed'", async () => {
    await reachUnsettled();
    pressTheButton();
    await settle();
    await answer(reads()[1], 200, SUMMARY);
    expect(input("password").value).toBe("");
    expect(input("consent").checked).toBe(false);

    await submitWithPassword();
    await answer(confirms()[1], 503, { status: "unavailable" });

    expect(textOf()).toContain(copy.unsettledTitle);
    expect(textOf()).not.toContain(kit.unavailableBody);
  });

  it("does not send the confirmation from the unsettled screen: only the read goes out", async () => {
    await reachUnsettled();

    pressTheButton();
    await settle();

    expect(confirms()).toHaveLength(1);
  });
});

describe("terms that changed while the page was open", () => {
  const NEW_TERMS = "terms-2.0";

  async function reachTermsChanged(body: unknown = termsBody()): Promise<void> {
    await mountReady();
    await submitWithPassword();
    await answer(confirms()[0], 409, body);
  }
  const termsBody = (consentVersion: unknown = NEW_TERMS) => ({
    status: "terms-changed",
    consentVersion,
  });

  it("says its sentence beside the box, which is unticked, and keeps the typed password and the usual button", async () => {
    await reachTermsChanged();

    expect(textOf()).toContain(copy.errors.termsChanged);
    expect(input("consent").checked).toBe(false);
    expect(input("password").value).toBe(PASSWORD);
    expect(requireIn(root(), "button[type=submit]").textContent).toContain(
      copy.submit,
    );
  });

  it("sends the version the server named with the next confirmation, and never puts the token back into the address", async () => {
    await reachTermsChanged();
    events.length = 0;

    click(input("consent"));
    pressTheButton();
    await settle();

    expect(confirms()).toHaveLength(2);
    expect(confirms()[1]?.body).toEqual({
      token: TOKEN,
      password: PASSWORD,
      hasConsented: true,
      consentVersion: NEW_TERMS,
    });
    expect(events).toEqual([]);
    expect(address.hash).toBe("");
  });

  it("clears its sentence when the box is ticked again", async () => {
    await reachTermsChanged();

    click(input("consent"));

    expect(textOf()).not.toContain(copy.errors.termsChanged);
  });

  it.each([
    ["no version", { status: "terms-changed" }],
    ["an empty version", termsBody("")],
    ["a version that is not text", termsBody(2)],
    ["a version of no sane length", termsBody("x".repeat(33))],
  ])(
    "is a failed request, with the form kept, when the answer names %s",
    async (_name, body) => {
      await reachTermsChanged(body);

      expect(textOf()).toContain(kit.requestFailedTitle);
      expect(textOf()).not.toContain(copy.errors.termsChanged);
      expect(input("password").value).toBe(PASSWORD);
      pressTheButton();
      await settle();
      expect(confirms()[1]?.body).toMatchObject({ consentVersion: TERMS });
    },
  );
});

describe("an attempt belongs to the link it was sent for", () => {
  async function reachUnsettled(): Promise<void> {
    await mountReady();
    await submitWithPassword();
    await answer(confirms()[0], 503, { status: "unsettled" });
  }

  it("makes a read's 503 unavailable unsettled, since 'nothing changed' may be false", async () => {
    await reachUnsettled();

    pressTheButton();
    await settle();
    await answer(reads()[1], 503, { status: "unavailable" });

    expect(textOf()).toContain(copy.unsettledTitle);
    expect(textOf()).not.toContain(kit.unavailableBody);
  });

  it("is kept when the same link is opened again in the tab", async () => {
    await reachUnsettled();

    await openTheLinkInThisTab(`#t=${TOKEN}`);
    await answer(reads()[1], 503, { status: "unavailable" });

    expect(textOf()).toContain(copy.unsettledTitle);
  });

  it("is not carried to a different link opened in the tab, which starts clean", async () => {
    await reachUnsettled();

    await openTheLinkInThisTab(`#t=${NEW_TOKEN}`);
    await answer(reads()[1], 503, { status: "unavailable" });

    expect(textOf()).toContain(kit.unavailableBody);
    expect(textOf()).not.toContain(copy.unsettledTitle);
  });
});

describe("what a confirmation cannot answer", () => {
  it("a 200 that says ready is unsettled, never the form without the typed password", async () => {
    await mountReady();
    await submitWithPassword();

    await answer(confirms()[0], 200, SUMMARY);

    expect(textOf()).toContain(copy.unsettledTitle);
    expect(root().querySelector("input[name=password]")).toBeNull();
  });
});

describe("a read that failed", () => {
  it("does not say that anything typed was kept, since nothing was typed", async () => {
    await mountPage();

    reads()[0]?.drop();
    await settle();

    expect(textOf()).toContain(kit.offlineTitle);
    expect(textOf()).not.toContain(kit.offlineBody);
    expect(textOf()).toContain(kit.requestFailedTokenBody);
  });
});
