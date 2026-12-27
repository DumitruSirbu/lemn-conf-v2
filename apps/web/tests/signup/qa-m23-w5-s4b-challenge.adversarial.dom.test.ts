// @vitest-environment happy-dom
// M23 W5-S4b, adversarial QA: a form whose challenge cannot run. With no site key, a blank one, no nonce, a script that
// does not load, a policy that blocks the frame or a widget that errors, no request may leave and the person is told
// once, in the approved words, why the button is off (plan section 5, submit; section 10, "submit errors").
import { createElement, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roMessages from "../../src/messages/ro.json";
import {
  advance,
  dispatchSubmitEvent,
  APEX,
  field,
  fillTheForm,
  installFakeTurnstile,
  installHeldNetwork,
  leave,
  mountSignUpForm,
  pressSubmit,
  settle,
  uninstallFakeTurnstile,
  type FakeTurnstile,
  type HeldNetwork,
} from "../support/qa-signup-form-world";
import {
  allIn,
  mountInCatalogue,
  requireIn,
  typeInto,
  type MountedScreen,
} from "../support/render-with-intl";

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
  vi.restoreAllMocks();
});

const buttonOf = (screen: MountedScreen): HTMLButtonElement =>
  requireIn<HTMLButtonElement>(screen.container, "button[type=submit]");

describe("a challenge that cannot be drawn", () => {
  it.each([
    ["no site key", { siteKey: undefined }],
    ["an empty site key", { siteKey: "" }],
    ["a blank site key", { siteKey: "   " }],
    ["no nonce", { nonce: undefined }],
    ["an empty nonce", { nonce: "" }],
  ])(
    "says so and sends nothing, however the form is pressed, with %s",
    async (_label, options) => {
      page = await mountSignUpForm(options);
      fillTheForm(page);

      expect(pressSubmit(page)).toBe(false);
      dispatchSubmitEvent(page);
      await advance(30_000);

      expect(page.container.textContent).toContain(form.challengeUnavailable);
      expect(
        network.requests.filter(({ path }) => path.endsWith("submit")),
      ).toEqual([]);
      expect(turnstile.renders).toEqual([]);
      expect(buttonOf(page).getAttribute("aria-disabled")).toBe("true");
      expect(page.container.textContent).not.toContain(form.challengeWaiting);
    },
  );

  it("says it once: the unavailable notice is drawn once and no other part says the same", async () => {
    page = await mountSignUpForm({ siteKey: undefined });

    const sentences = allIn(page.container, "*").filter(
      (node) =>
        node.children.length === 0 &&
        node.textContent.includes(form.challengeUnavailable),
    );

    expect(sentences).toHaveLength(1);
  });

  it("says the challenge is unavailable when the script cannot be loaded (happy-dom refuses it at once), and sends nothing", async () => {
    Reflect.deleteProperty(window, "turnstile");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    page = await mountSignUpForm();
    fillTheForm(page);
    await advance(10_001);

    expect(page.container.textContent).toContain(form.challengeUnavailable);
    expect(pressSubmit(page)).toBe(false);
    expect(network.submits()).toEqual([]);
  });

  it("takes a token away when the policy blocks the challenge's frame, and says it is unavailable", async () => {
    page = await mountSignUpForm();
    turnstile.solve("token-1");
    fillTheForm(page);
    expect(buttonOf(page).getAttribute("aria-disabled")).toBeNull();

    act(() => {
      document.dispatchEvent(
        Object.assign(new Event("securitypolicyviolation"), {
          blockedURI:
            "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile",
        }),
      );
    });
    await settle();

    expect(page.container.textContent).toContain(form.challengeUnavailable);
    expect(pressSubmit(page)).toBe(false);
    expect(network.submits()).toEqual([]);
  });

  it("is not moved by a violation of another origin: the token stays and the form still sends", async () => {
    page = await mountSignUpForm();
    turnstile.solve("token-1");
    fillTheForm(page);

    act(() => {
      document.dispatchEvent(
        Object.assign(new Event("securitypolicyviolation"), {
          blockedURI: "https://example.invalid/x.js",
        }),
      );
    });
    await settle();

    expect(pressSubmit(page)).toBe(true);
    expect(network.submits()).toHaveLength(1);
  });

  it("does not send a token the widget took back by an error, and sends the next one it gives", async () => {
    page = await mountSignUpForm();
    turnstile.solve("token-1");
    fillTheForm(page);
    turnstile.fail();
    await settle();
    expect(pressSubmit(page)).toBe(false);

    turnstile.solve("token-2");
    expect(pressSubmit(page)).toBe(true);
    await settle();

    expect(
      network.submits().map((request) => request.body.turnstileToken),
    ).toEqual(["token-2"]);
  });

  it("draws one widget for one form, and takes it away when the form is gone", async () => {
    page = await mountSignUpForm();

    expect(turnstile.renders).toHaveLength(1);
    page.unmount();
    page = undefined;

    expect(turnstile.removes).toHaveLength(1);
  });
});

import { act } from "react";

describe("under React's strict mode, which mounts every effect twice", () => {
  async function mountStrict(): Promise<MountedScreen> {
    const { SignUpForm } = await import("@/signup/signup-form");
    page = mountInCatalogue(
      createElement(
        StrictMode,
        null,
        createElement(SignUpForm, {
          siteKey: "site-key",
          nonce: "a-nonce",
          tenantApex: APEX,
        }),
      ),
    );
    await settle();
    return page;
  }

  it("leaves exactly one live widget, and sends the token that widget gives, once", async () => {
    const screen = await mountStrict();
    turnstile.solve("token-strict");
    fillTheForm(screen);

    pressSubmit(screen);
    await settle();

    expect(turnstile.renders.length - turnstile.removes.length).toBe(1);
    expect(
      network.submits().map((request) => request.body.turnstileToken),
    ).toEqual(["token-strict"]);
  });

  it("still shows an availability answer: the form is mounted after its effects ran twice", async () => {
    const screen = await mountStrict();
    const subdomain = field(screen, "subdomain");
    typeInto(subdomain, "exemplumobila");
    leave(subdomain);
    await settle();

    network.asks()[0]?.reply({ status: 200, body: { status: "available" } });
    await settle();

    expect(requireIn(screen.container, "[role=status]").textContent).toBe(
      roMessages.signUp.availability.available,
    );
  });
});
