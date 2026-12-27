// @vitest-environment happy-dom
// M23 W5-S4b, adversarial QA: DEFECTS. Every test in this file is expected to FAIL against the code under review, and
// each names the production location it demonstrates. They sit apart from the green files so that a mutant run has a
// clean baseline. When a defect is fixed the test here is the regression test.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AVAILABILITY_PAUSE_MS } from "@/signup/signup-availability-state";
import { feedbackOfSubmit } from "@/signup/signup-feedback";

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
  requireIn,
  typeInto,
  type MountedScreen,
} from "../support/render-with-intl";

const copy = roMessages.signUp;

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

const statusText = (screen: MountedScreen): string =>
  requireIn(screen.container, "[role=status]").textContent;

describe("DEFECT use-availability.ts `ask`: a late answer overwrites what a 409 taught the form", () => {
  it("still says the name is taken after the name was refused as taken, when an older `available` answer lands afterwards", async () => {
    page = await mountSignUpForm();
    turnstile.solve("token-1");
    fillTheForm(page, "exemplumobila");
    leave(field(page, "subdomain"));
    await settle();
    // The check for the name is still on its way when the person presses the button.
    pressSubmit(page);
    await settle();
    network.submits()[0]?.reply({ status: 409, body: { status: "taken" } });
    await settle();
    expect(requireIn(page.container, "[role=alert]").textContent).toBe(
      copy.availability.taken,
    );

    network.asks()[0]?.reply({ status: 200, body: { status: "available" } });
    await settle();
    // The person edits the address and puts it back: what the form knows of that name is now what it asks.
    typeInto(field(page, "subdomain"), "exemplumobila2");
    typeInto(field(page, "subdomain"), "exemplumobila");
    await pauseTyping();

    expect(statusText(page)).toBe(copy.availability.taken);
  });
});

// REWRITTEN when the defects were fixed (the coordinator's item 2, "a name is asked about once", which the last test of
// this file also demands): the original three-ask sequence (alpha, bravo, alpha) can no longer have a third ask, so it
// could never say which of two answers for one name is newer. Two questions about one name still exist across a submit
// (the first is on its way when the form is sent, the second is asked after), and there the older must lose.
describe("DEFECT use-availability.ts `ask` (same root): the older of two answers for one name replaces the newer", () => {
  it("keeps saying a name is taken after its newer answer said so, when the older answer for it, `available`, lands last", async () => {
    page = await mountSignUpForm();
    turnstile.solve("token-1");
    fillTheForm(page, "alpha");
    const subdomain = field(page, "subdomain");
    leave(subdomain);
    await settle();
    pressSubmit(page);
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
    expect(statusText(page)).toBe(copy.availability.taken);
    olderForAlpha?.reply({ status: 200, body: { status: "available" } });
    await settle();

    expect(network.asks()).toHaveLength(2);
    expect(statusText(page)).toBe(copy.availability.taken);
  });
});

describe("DEFECT signup-refusals.ts `refusalOfWire`: an e-mail refusal with a code the form does not know is placed beside the field", () => {
  it("is a failed request, as the function's own comment says of a code it does not know, and not a sentence beside the e-mail", () => {
    const feedback = feedbackOfSubmit(
      {
        status: 400,
        retryAfter: null,
        body: {
          status: "invalid-input",
          issues: [{ field: "email", code: "SOMETHING_NEW" }],
        },
      },
      "a@b.co",
      0,
    );

    expect(feedback.kind).toBe("request-failed");
  });
});

describe("DEFECT use-availability.ts `noteTyped`: the pause timer survives a submit", () => {
  it("asks no availability question after the form was received", async () => {
    page = await mountSignUpForm();
    turnstile.solve("token-1");
    fillTheForm(page, "exemplumobila");
    // Pressed inside the pause: the 400 ms timer of the address is still running.
    pressSubmit(page);
    await settle();
    network
      .submits()[0]
      ?.reply({ status: 202, body: { status: "check-inbox" } });
    await settle();

    await advance(AVAILABILITY_PAUSE_MS * 2);

    expect(network.asks()).toEqual([]);
  });
});

describe("DEFECT use-availability.ts `askedNow`: it remembers one name, so a name is asked about more than once", () => {
  it("asks about one name once, though the person went to another name and came back while the first was on its way", async () => {
    page = await mountSignUpForm();
    const subdomain = field(page, "subdomain");

    typeInto(subdomain, "alpha");
    leave(subdomain);
    await settle();
    typeInto(subdomain, "bravo");
    leave(subdomain);
    await settle();
    typeInto(subdomain, "alpha");
    leave(subdomain);
    await settle();

    const askedAboutAlpha = network
      .asks()
      .filter((ask) => ask.body.subdomain === "alpha");
    expect(askedAboutAlpha).toHaveLength(1);
  });
});
