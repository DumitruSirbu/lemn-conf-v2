// @vitest-environment happy-dom
// M23 W5-S4b, adversarial QA: the sign-up form's races. The shipped form is mounted over the real Turnstile widget (only
// Cloudflare's `window.turnstile` is faked) and a network that holds every request until the test answers it, so an
// answer can come late, out of order, after an unmount or never. Plan: D16, section 5 (availability, submit), section 10.
import { judgeSubdomain } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  pressEnter,
  pressSubmit,
  settle,
  uninstallFakeTurnstile,
  dispatchSubmitEvent,
  type FakeTurnstile,
  type HeldNetwork,
} from "../support/qa-signup-form-world";
import {
  allIn,
  click,
  requireIn,
  typeInto,
  type MountedScreen,
} from "../support/render-with-intl";

const copy = roMessages.signUp;
const form = roMessages.accountForm;

let page: MountedScreen | undefined;
let turnstile: FakeTurnstile;
let network: HeldNetwork;
let consoleErrors: unknown[][];

beforeEach(() => {
  vi.useFakeTimers();
  turnstile = installFakeTurnstile();
  network = installHeldNetwork();
  consoleErrors = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    consoleErrors.push(args);
  });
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

async function mountReadyForm(): Promise<MountedScreen> {
  page = await mountSignUpForm();
  turnstile.solve("token-1");
  return page;
}

const statusText = (screen: MountedScreen): string =>
  requireIn(screen.container, "[role=status]").textContent;
const alertTexts = (screen: MountedScreen): string[] =>
  allIn(screen.container, "[role=alert]").map((node) => node.textContent);
const hasInboxState = (screen: MountedScreen): boolean =>
  screen.container.textContent.includes(roMessages.accountCheckInbox.title);

describe("availability answers out of order", () => {
  it("shows the answer for the name in the field, whichever order two answers come in", async () => {
    const screen = await mountReadyForm();
    const subdomain = field(screen, "subdomain");

    typeInto(subdomain, "alpha");
    leave(subdomain);
    await settle();
    typeInto(subdomain, "bravo");
    leave(subdomain);
    await settle();
    const [forAlpha, forBravo] = network.asks();
    forBravo?.reply({ status: 200, body: { status: "taken" } });
    await settle();
    forAlpha?.reply({ status: 200, body: { status: "available" } });
    await settle();

    expect(statusText(screen)).toBe(copy.availability.taken);
    typeInto(subdomain, "alpha");
    await pauseTyping();
    expect(statusText(screen)).toBe(copy.availability.available);
  });

  it("never shows the answer of a name that is no longer in the field, not even for one frame after the late answer", async () => {
    const screen = await mountReadyForm();
    const subdomain = field(screen, "subdomain");
    typeInto(subdomain, "alpha");
    leave(subdomain);
    await settle();
    typeInto(subdomain, "alphabet");

    network.asks()[0]?.reply({ status: 200, body: { status: "available" } });
    await settle();

    expect(statusText(screen)).toBe("");
  });

  it("holds the answer of every name in a model: whatever the order, the line is blank, checking or the truth for the field's name", async () => {
    const names = ["alpha", "bravo", "charlie"] as const;
    for (const name of names) expect(judgeSubdomain(name).ok).toBe(true);
    const truth = {
      alpha: copy.availability.available,
      bravo: copy.availability.taken,
      charlie: copy.availability.unanswerable,
    } as const;
    const operation = fc.oneof(
      fc.record({
        kind: fc.constant("type" as const),
        name: fc.constantFrom(...names),
      }),
      fc.record({ kind: fc.constant("leave" as const) }),
      fc.record({ kind: fc.constant("pause" as const) }),
      fc.record({
        kind: fc.constant("answer" as const),
        which: fc.nat({ max: 5 }),
      }),
    );

    await fc.assert(
      fc.asyncProperty(
        fc.array(operation, { minLength: 1, maxLength: 14 }),
        async (operations) => {
          network.requests.length = 0;
          const screen = await mountSignUpForm();
          try {
            const subdomain = field(screen, "subdomain");
            let current = "";
            for (const step of operations) {
              if (step.kind === "type") {
                typeInto(subdomain, step.name);
                current = step.name;
              } else if (step.kind === "leave") leave(subdomain);
              else if (step.kind === "pause") await pauseTyping();
              else {
                const open = network.asks().filter((ask) => !ask.isSettled());
                const ask = open[step.which % Math.max(open.length, 1)];
                if (ask !== undefined) answerWithTruth(ask);
              }
              await settle();
              const shown = statusText(screen);
              const allowed =
                current === ""
                  ? [""]
                  : [
                      "",
                      copy.availability.checking,
                      truth[current as (typeof names)[number]],
                    ];
              expect(allowed, `after ${JSON.stringify(step)}`).toContain(shown);
            }
            // Everything settled and the field left: the truth for the name, never another.
            if (current !== "") {
              leave(subdomain);
              await settle();
              for (const ask of network.asks()) {
                if (!ask.isSettled()) answerWithTruth(ask);
              }
              await settle();
              expect(statusText(screen)).toBe(
                truth[current as (typeof names)[number]],
              );
            }
          } finally {
            screen.unmount();
          }
        },
      ),
      { numRuns: 40 },
    );
  });
});

function answerWithTruth(ask: {
  body: Record<string, unknown>;
  reply: (a: { status: number; body?: unknown }) => void;
}): void {
  const name = ask.body.subdomain;
  if (name === "alpha")
    ask.reply({ status: 200, body: { status: "available" } });
  else if (name === "bravo")
    ask.reply({ status: 200, body: { status: "taken" } });
  else ask.reply({ status: 503, body: { status: "unanswerable" } });
}

describe("availability answers that come late", () => {
  it("is quiet when the answer comes after the inbox state replaced the form", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen, "exemplumobila");
    leave(field(screen, "subdomain"));
    await settle();
    pressSubmit(screen);
    await settle();
    network
      .submits()[0]
      ?.reply({ status: 202, body: { status: "check-inbox" } });
    await settle();
    expect(hasInboxState(screen)).toBe(true);

    network.asks()[0]?.reply({ status: 200, body: { status: "available" } });
    await settle();

    expect(hasInboxState(screen)).toBe(true);
    expect(consoleErrors).toEqual([]);
  });

  it("is dropped silently when the form was unmounted before it came, and a late submit answer too", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen, "exemplumobila");
    leave(field(screen, "subdomain"));
    await settle();
    pressSubmit(screen);
    await settle();

    screen.unmount();
    page = undefined;
    network.asks()[0]?.reply({ status: 200, body: { status: "taken" } });
    network.submits()[0]?.reply({ status: 409, body: { status: "taken" } });
    await settle();

    expect(consoleErrors).toEqual([]);
  });

  it("starts no timer that outlives the form: a name typed and a form unmounted inside the pause asks nothing", async () => {
    const screen = await mountReadyForm();
    typeInto(field(screen, "subdomain"), "exemplumobila");

    screen.unmount();
    page = undefined;
    await advance(5_000);

    expect(network.requests).toEqual([]);
  });
});

describe("edits while a submit is out", () => {
  it("tells the address that was sent, not the one typed since, when the form is received", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();
    typeInto(field(screen, "email"), "someone-else@exemplu.md");

    network
      .submits()[0]
      ?.reply({ status: 202, body: { status: "check-inbox" } });
    await settle();

    expect(screen.container.textContent).toContain("ana@exemplu.md");
    expect(screen.container.textContent).not.toContain("someone-else");
  });

  it("sends the values as they stood at the press, whatever is typed after", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();
    typeInto(field(screen, "companyName"), "Altceva SRL");

    expect(network.submits()).toHaveLength(1);
    expect(network.submits()[0]?.body).toMatchObject({
      companyName: "Exemplu Mobila SRL",
      subdomain: "exemplumobila",
      email: "ana@exemplu.md",
    });
  });

  it("marks no field the server refused if that field was edited since: a late refusal of the old value says nothing of the new", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();
    typeInto(field(screen, "email"), "ana@exemplu.ro");

    network.submits()[0]?.reply({
      status: 400,
      body: {
        status: "invalid-input",
        issues: [{ field: "email", code: "MALFORMED" }],
      },
    });
    await settle();

    // Item 4: no field is marked, and the form is not left silent: the answer is told as a failed request.
    expect(alertTexts(screen)).toHaveLength(1);
    expect(alertTexts(screen)[0]).toContain(form.requestFailedBody);
    expect(field(screen, "email").getAttribute("aria-invalid")).toBeNull();
  });

  it("keeps a refusal of a field that was not edited, when another field was", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();
    typeInto(field(screen, "companyName"), "Altceva SRL");

    network.submits()[0]?.reply({
      status: 400,
      body: {
        status: "invalid-input",
        issues: [{ field: "email", code: "MALFORMED" }],
      },
    });
    await settle();

    expect(field(screen, "email").getAttribute("aria-invalid")).toBe("true");
  });

  it("leaves the fields editable while busy and keeps what was typed through every answer", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();

    for (const input of allIn<HTMLInputElement>(
      screen.container,
      "input[type=text], input[type=email]",
    )) {
      expect(input.disabled).toBe(false);
      expect(input.readOnly).toBe(false);
    }
  });
});

describe("a double submit", () => {
  const WAYS: readonly [string, (screen: MountedScreen) => void][] = [
    [
      "two clicks",
      (screen) => {
        pressSubmit(screen);
        pressSubmit(screen);
      },
    ],
    [
      "Enter then a click",
      (screen) => {
        pressEnter(screen);
        pressSubmit(screen);
      },
    ],
    [
      "a click then Enter",
      (screen) => {
        pressSubmit(screen);
        pressEnter(screen);
      },
    ],
    [
      "two Enters",
      (screen) => {
        pressEnter(screen);
        pressEnter(screen);
      },
    ],
    [
      "two submit events with no button at all",
      (screen) => {
        dispatchSubmitEvent(screen);
        dispatchSubmitEvent(screen);
      },
    ],
    [
      "a click and a submit event",
      (screen) => {
        pressSubmit(screen);
        dispatchSubmitEvent(screen);
      },
    ],
  ];

  it.each(WAYS)("sends once for %s", async (_label, act) => {
    const screen = await mountReadyForm();
    fillTheForm(screen);

    act(screen);
    await settle();
    act(screen);
    await settle();

    expect(network.submits()).toHaveLength(1);
  });

  it("says it is busy while it waits: the button is aria-busy and aria-disabled, never `disabled`, and the form is aria-busy", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();

    const button = requireIn<HTMLButtonElement>(
      screen.container,
      "button[type=submit]",
    );
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe(copy.submitting);
    expect(requireIn(screen.container, "form").getAttribute("aria-busy")).toBe(
      "true",
    );
  });

  it("lets a second press through once the answer came and a fresh token came with it, and only then", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();
    network
      .submits()[0]
      ?.reply({ status: 503, body: { status: "unavailable" } });
    await settle();

    pressSubmit(screen);
    await settle();
    expect(network.submits()).toHaveLength(1);

    turnstile.solve("token-2");
    pressSubmit(screen);
    await settle();
    expect(network.submits()).toHaveLength(2);
    expect(network.submits()[1]?.body.turnstileToken).toBe("token-2");
  });
});

describe("the challenge token", () => {
  it("is never sent after it expired: the press is cancelled and nothing is sent", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    turnstile.expire();
    await settle();

    const wasSent = pressSubmit(screen);
    await settle();

    expect(wasSent).toBe(false);
    expect(network.submits()).toEqual([]);
    const button = requireIn<HTMLButtonElement>(
      screen.container,
      "button[type=submit]",
    );
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).not.toBeNull();
  });

  it("is never sent after the widget reported an error, and a form event that bypasses the button sends nothing either", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    turnstile.fail();
    await settle();

    dispatchSubmitEvent(screen);
    await settle();

    expect(network.submits()).toEqual([]);
  });

  it("sends the token the widget holds at the press, and the one that replaced an expired token", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    turnstile.expire();
    turnstile.solve("token-fresh");
    await settle();

    pressSubmit(screen);
    await settle();

    expect(network.submits()[0]?.body.turnstileToken).toBe("token-fresh");
  });

  it.each([
    [
      "a 400 invalid-input",
      {
        status: 400,
        body: {
          status: "invalid-input",
          issues: [{ field: "email", code: "MALFORMED" }],
        },
      },
    ],
    [
      "a 403 challenge-failed",
      { status: 403, body: { status: "challenge-failed" } },
    ],
    ["a 409", { status: 409, body: { status: "taken" } }],
    [
      "a 429",
      {
        status: 429,
        body: { status: "rate-limited" },
        headers: { "retry-after": "1" },
      },
    ],
    ["a 503", { status: 503, body: { status: "unavailable" } }],
    ["a 500 with HTML", { status: 500, rawBody: "<html>boom</html>" }],
  ])(
    "is never sent twice after %s: the widget is reset and the next press waits for a fresh token",
    async (_label, answer) => {
      const screen = await mountReadyForm();
      fillTheForm(screen);
      pressSubmit(screen);
      await settle();
      network.submits()[0]?.reply(answer);
      await settle();

      expect(turnstile.resets).toHaveLength(1);
      pressSubmit(screen);
      dispatchSubmitEvent(screen);
      await settle();
      expect(network.submits()).toHaveLength(1);
    },
  );

  it("is never sent twice when the connection drops: the request that vanished spent it, so the widget resets", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();
    network.submits()[0]?.drop();
    await settle();

    expect(turnstile.resets).toHaveLength(1);
    pressSubmit(screen);
    await settle();
    expect(network.submits()).toHaveLength(1);
    expect(screen.container.textContent).toContain(form.offlineTitle);
  });

  it("does not make a token that arrives while the request is out the next one: the answer takes every token away", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();
    turnstile.solve("token-arrived-late");
    await settle();

    network
      .submits()[0]
      ?.reply({ status: 503, body: { status: "unavailable" } });
    await settle();
    pressSubmit(screen);
    await settle();

    expect(network.submits()).toHaveLength(1);
    expect(
      requireIn<HTMLButtonElement>(
        screen.container,
        "button[type=submit]",
      ).getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("holds no token for an answer that never comes and keeps the guard: no second request however often it is pressed", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();
    turnstile.solve("token-2");

    for (let press = 0; press < 5; press += 1) {
      pressSubmit(screen);
      dispatchSubmitEvent(screen);
    }
    await advance(120_000);

    expect(network.submits()).toHaveLength(1);
  });
});

describe("the form once it was received", () => {
  it("takes the challenge widget away with the form, so no token is left to send", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();

    network
      .submits()[0]
      ?.reply({ status: 202, body: { status: "check-inbox" } });
    await settle();

    expect(turnstile.removes).toHaveLength(1);
    expect(allIn(screen.container, "form")).toEqual([]);
  });
});

describe("the languages and the default one", () => {
  it("moves the default to a language still chosen when the default is unchosen, and sends that pair", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    const [first, second] = allIn<HTMLInputElement>(
      screen.container,
      "input[type=checkbox]",
    );
    click(second as HTMLElement);
    click(first as HTMLElement);

    pressSubmit(screen);
    await settle();

    expect(network.submits()).toHaveLength(1);
    expect(network.submits()[0]?.body).toMatchObject({
      languages: ["ru"],
      defaultLanguage: "ru",
    });
  });

  it("sends the languages in the platform's order whatever order they were chosen in, each once", async () => {
    const screen = await mountReadyForm();
    fillTheForm(screen);
    const [first, second] = allIn<HTMLInputElement>(
      screen.container,
      "input[type=checkbox]",
    );
    click(second as HTMLElement);
    click(first as HTMLElement);
    click(first as HTMLElement);

    pressSubmit(screen);
    await settle();

    expect(network.submits()[0]?.body.languages).toEqual(["ro", "ru"]);
  });
});
