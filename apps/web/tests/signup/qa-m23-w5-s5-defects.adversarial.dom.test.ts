// @vitest-environment happy-dom
import { act, createElement, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolutionOfConfirmation } from "@/signup/signup-confirmation-feedback";

import roMessages from "../../src/messages/ro.json";
import {
  APEX,
  installHeldNetwork,
  pressSubmit,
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
 * M23 W5-S5, adversarial QA: each test here FAILS against the code as built, and each names the defect.
 *
 *  D1 (medium; plan "Known limit, not this slice's"): the mail's link opened in the tab that already holds the page changes
 *     only the fragment. Nothing is read, the token stays in the address bar and the history entry, and the screen is
 *     unchanged. The "we do not know yet" screen's own words ("open the link from the mail again") ask for exactly this
 *     action, and the mail holds one link, so the token is the very one the page discarded. Mitigation: a new tab or a
 *     reload of the address reads it. Locus: apps/web/src/account/fragment-token.ts `useFragmentToken` (reads once, in a
 *     layout effect; no `hashchange`).
 *  D2 (low): the confirmation's answer `200 { outcome: "ready" }` is resolved as a read's `ready` and quietly brings the
 *     form back. A confirmation never answers `ready` (plan: the read only), and an answer the page cannot read is
 *     `unsettled` (D9). Locus: apps/web/src/signup/signup-confirmation-feedback.ts `resolutionOfConfirmation`, which calls
 *     the read's `resolutionOfOutcome`.
 */

const confirmation = roMessages.signUp.confirmation;
const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";
const NEW_TOKEN = "ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210-_ZYXWV";
const TERMS = "terms-1.0";
const PATH = "/ro/signup/verify";
const PASSWORD = "a long enough phrase 4471";
const SUMMARY = {
  outcome: "ready",
  displayName: "Acme Mobila SRL",
  email: "ana@exemplu.md",
  host: `acme.${APEX}`,
};

let page: MountedScreen | undefined;
let network: HeldNetwork;
let address: {
  hash: string;
  pathname: string;
  search: string;
  replace: ReturnType<typeof vi.fn>;
};

function arriveAt(hash: string): void {
  address = { hash, pathname: PATH, search: "", replace: vi.fn() };
  vi.stubGlobal("location", address);
  vi.spyOn(window.history, "replaceState").mockImplementation(() => {
    address.hash = "";
  });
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
const mounted = (): MountedScreen => {
  if (page === undefined) throw new Error("nothing is mounted");
  return page;
};
const requestsTo = (path: string): HeldRequest[] =>
  network.requests.filter((request) => request.path === path);

/** What a person does who pastes the mail's link into the tab that holds the page and presses Enter: the browser changes
 *  the fragment and fires `hashchange`; it loads nothing. */
async function openTheMailsLinkInThisTab(token: string): Promise<void> {
  address.hash = `#t=${token}`;
  act(() => {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await settle();
}

describe("D1: the mail's link opened again in the tab that holds the page", () => {
  it("from the 'link is not complete' screen reads the new token and takes it out of the address", async () => {
    await mountPage("");
    expect(root().textContent).toContain(confirmation.expiredBody);

    await openTheMailsLinkInThisTab(NEW_TOKEN);

    expect(requestsTo("/api/signup/verify/read")).toHaveLength(1);
    expect(requestsTo("/api/signup/verify/read")[0]?.body).toEqual({
      token: NEW_TOKEN,
    });
    expect(address.hash).toBe("");
  });

  it("from the 'we do not know yet' screen, which tells the person to do exactly this, reads the new token", async () => {
    await mountPage();
    requestsTo("/api/signup/verify/read")
      .at(-1)
      ?.reply({ status: 200, body: SUMMARY });
    await settle();
    typeInto(
      requireIn<HTMLInputElement>(root(), "input[name=password]"),
      PASSWORD,
    );
    click(requireIn<HTMLInputElement>(root(), "input[name=consent]"));
    pressSubmit(mounted());
    await settle();
    requestsTo("/api/signup/verify/confirm").at(-1)?.drop();
    await settle();
    expect(root().textContent).toContain(confirmation.unsettledBody);

    await openTheMailsLinkInThisTab(TOKEN);

    expect(requestsTo("/api/signup/verify/read")).toHaveLength(2);
    expect(requestsTo("/api/signup/verify/read")[1]?.body).toEqual({
      token: TOKEN,
    });
    expect(address.hash).toBe("");
  });
});

describe("D2: a confirmation answered 200 ready", () => {
  it("is not an answer the page can read, so it is unsettled and not a quiet return to the form", () => {
    const resolution = resolutionOfConfirmation(
      { status: 200, retryAfter: null, body: SUMMARY },
      { tenantApex: APEX, hasAttempted: false, nowMs: 0 },
    );

    expect(resolution).toEqual({ kind: "ended", ending: "unsettled" });
  });
});
