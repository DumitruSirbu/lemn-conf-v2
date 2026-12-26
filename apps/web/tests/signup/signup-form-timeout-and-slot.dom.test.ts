// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SUBMIT_TIMEOUT_MS } from "@/signup/signup-wire";

import roMessages from "../../src/messages/ro.json";
import {
  advance,
  field,
  fillTheForm,
  installFakeTurnstile,
  installHeldNetwork,
  leave,
  mountSignUpForm,
  pauseTyping,
  pressSubmit,
  settle,
  uninstallFakeTurnstile,
  type FakeTurnstile,
  type HeldNetwork,
} from "../support/qa-signup-form-world";
import {
  allIn,
  requireIn,
  typeInto,
  type MountedScreen,
} from "../support/render-with-intl";

/**
 * M23 W5-S4b, after the checks: the submit's own deadline, the address field's one note slot and the order of the
 * availability answers around a submit. The network is held, so every answer comes when the test says.
 */

const copy = roMessages.signUp;
const form = roMessages.accountForm;

let page: MountedScreen | undefined;
let turnstile: FakeTurnstile;
let network: HeldNetwork;

beforeEach(() => {
  vi.useFakeTimers();
  turnstile = installFakeTurnstile();
  network = installHeldNetwork();
});

afterEach(() => {
  page?.unmount();
  page = undefined;
  document.body.replaceChildren();
  uninstallFakeTurnstile();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const statusText = (screen: MountedScreen): string =>
  requireIn(screen.container, "[role=status]").textContent;

describe("the submit's own deadline", () => {
  async function submitAndWaitFor(ms: number): Promise<MountedScreen> {
    const screen = await mountSignUpForm();
    page = screen;
    turnstile.solve("token-1");
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();
    await advance(ms);
    return screen;
  }

  it("gives a request that is merely slow its whole time and ends no sooner than the deadline", async () => {
    const screen = await submitAndWaitFor(SUBMIT_TIMEOUT_MS - 1);

    expect(screen.container.textContent).not.toContain(form.requestFailedBody);
    expect(screen.container.textContent).not.toContain(
      copy.outcomeUnknown.title,
    );
    expect(network.submits()[0]?.isSettled()).toBe(false);
  });

  it("ends in the unknown-outcome notice, with focus on it and everything typed kept, once the deadline passes: the request may have arrived", async () => {
    const screen = await submitAndWaitFor(SUBMIT_TIMEOUT_MS);

    const notice = requireIn(screen.container, "[role=alert]").textContent;
    expect(notice).toContain(copy.outcomeUnknown.title);
    expect(notice).toContain(copy.outcomeUnknown.body);
    expect(notice).not.toContain(form.requestFailedBody);
    expect(document.activeElement).toBe(
      requireIn(screen.container, "[role=alert]"),
    );
    expect(field(screen, "subdomain").value).toBe("exemplumobila");
    expect(network.submits()[0]?.init.signal?.aborted).toBe(true);
  });

  it("is above the route's worst case of 32 seconds", () => {
    expect(SUBMIT_TIMEOUT_MS).toBeGreaterThan(32_000);
  });

  it("lets a reply that comes after the deadline change nothing", async () => {
    const screen = await submitAndWaitFor(SUBMIT_TIMEOUT_MS);

    network
      .submits()[0]
      ?.reply({ status: 202, body: { status: "check-inbox" } });
    await settle();

    expect(screen.container.querySelector("form")).not.toBeNull();
  });
});

describe("the address field's one note slot", () => {
  const hintOf = (screen: MountedScreen) =>
    requireIn(
      screen.container,
      `#${requireIn(screen.container, "input[name=subdomain]").getAttribute("aria-describedby")?.split(" ").pop() ?? ""}`,
    );

  it("shows the hint until there is an answer, which replaces it, and keeps the hint in the field's description", async () => {
    const screen = await mountSignUpForm();
    page = screen;
    const hint = hintOf(screen);
    expect(hint.getAttribute("data-replaced")).toBe("false");

    const subdomain = field(screen, "subdomain");
    typeInto(subdomain, "exemplu");
    leave(subdomain);
    await settle();
    expect(hint.getAttribute("data-replaced")).toBe("true");
    expect(statusText(screen)).toBe(copy.availability.checking);
    network.asks()[0]?.reply({ status: 200, body: { status: "available" } });
    await settle();

    expect(statusText(screen)).toBe(copy.availability.available);
    expect(subdomain.getAttribute("aria-describedby")).toContain(hint.id);
    expect(hint.textContent).toContain("3");
  });

  it("puts a refusal in the same slot, says nothing twice and brings the hint back when the name is edited", async () => {
    const screen = await mountSignUpForm();
    page = screen;
    turnstile.solve("token-1");
    fillTheForm(screen, "exemplumobila");
    const subdomain = field(screen, "subdomain");
    leave(subdomain);
    await settle();
    network.asks()[0]?.reply({ status: 200, body: { status: "available" } });
    await settle();
    pressSubmit(screen);
    await settle();
    network.submits()[0]?.reply({ status: 409, body: { status: "taken" } });
    await settle();

    const sentences = [
      ...allIn(screen.container, "[role=alert], [role=status]"),
    ]
      .map((node) => node.textContent)
      .filter((text) => text !== "");
    expect(sentences).toEqual([copy.availability.taken]);
    expect(hintOf(screen).getAttribute("data-replaced")).toBe("true");

    typeInto(subdomain, "");
    expect(hintOf(screen).getAttribute("data-replaced")).toBe("false");
  });
});

describe("the order of the availability answers around a submit", () => {
  it("replaces an older question's answer, landing after a newer one for the same name, with nothing", async () => {
    const screen = await mountSignUpForm();
    page = screen;
    turnstile.solve("token-1");
    fillTheForm(screen, "alpha");
    const subdomain = field(screen, "subdomain");
    leave(subdomain);
    await settle();
    pressSubmit(screen);
    await settle();
    network
      .submits()[0]
      ?.reply({ status: 503, body: { status: "unavailable" } });
    await settle();
    leave(subdomain);
    await settle();
    const [olderForAlpha, newerForAlpha] = network.asks();

    newerForAlpha?.reply({ status: 200, body: { status: "taken" } });
    await settle();
    olderForAlpha?.reply({ status: 200, body: { status: "available" } });
    await settle();

    expect(network.asks()).toHaveLength(2);
    expect(statusText(screen)).toBe(copy.availability.taken);
  });

  it("ignores a question still on its way when the submit starts, and asks about the name again afterwards", async () => {
    const screen = await mountSignUpForm();
    page = screen;
    turnstile.solve("token-1");
    fillTheForm(screen, "alpha");
    const subdomain = field(screen, "subdomain");
    leave(subdomain);
    await settle();
    pressSubmit(screen);
    await settle();

    network.asks()[0]?.reply({ status: 200, body: { status: "available" } });
    await settle();

    expect(statusText(screen)).toBe("");
    network
      .submits()[0]
      ?.reply({ status: 503, body: { status: "unavailable" } });
    await settle();
    leave(subdomain);
    await settle();
    expect(network.asks()).toHaveLength(2);
  });

  it("does not keep an answer it could not get: the name is asked about again on the next leaving", async () => {
    const screen = await mountSignUpForm();
    page = screen;
    const subdomain = field(screen, "subdomain");
    typeInto(subdomain, "alpha");
    leave(subdomain);
    await settle();
    network.asks()[0]?.drop();
    await settle();
    expect(statusText(screen)).toBe(copy.availability.unanswerable);

    leave(subdomain);
    await settle();

    expect(network.asks()).toHaveLength(2);
  });

  it("shows what it learned about a name again, without asking, when the person returns to it", async () => {
    const screen = await mountSignUpForm();
    page = screen;
    const subdomain = field(screen, "subdomain");
    typeInto(subdomain, "alpha");
    await pauseTyping();
    network.asks()[0]?.reply({ status: 200, body: { status: "taken" } });
    await settle();
    typeInto(subdomain, "bravo");
    await pauseTyping();
    network.asks()[1]?.reply({ status: 200, body: { status: "available" } });
    await settle();

    typeInto(subdomain, "alpha");
    await pauseTyping();

    expect(network.asks()).toHaveLength(2);
    expect(statusText(screen)).toBe(copy.availability.taken);
  });
});
