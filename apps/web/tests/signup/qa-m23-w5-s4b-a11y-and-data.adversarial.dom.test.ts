// @vitest-environment happy-dom
// M23 W5-S4b, adversarial QA: what the form says to assistive technology, where focus goes, and what of the person's
// typing leaves the form (plan D16, SU-8: nothing typed reaches a URL, storage, the console or the history). The real
// widget runs over a fake `window.turnstile`; every network answer is held and given by the test.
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
  pressSubmit,
  settle,
  uninstallFakeTurnstile,
  type FakeTurnstile,
  type HeldNetwork,
  type HeldRequest,
} from "../support/qa-signup-form-world";
import {
  allIn,
  click,
  requireIn,
  typeInto,
  type MountedScreen,
} from "../support/render-with-intl";

const copy = roMessages.signUp;
const errors = roMessages.accountFieldErrors;
const kit = roMessages.accountForm;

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

async function mountReady(): Promise<MountedScreen> {
  page = await mountSignUpForm();
  turnstile.solve("token-1");
  return page;
}

async function submitWith(
  screen: MountedScreen,
  answer: Parameters<HeldRequest["reply"]>[0] | "drop",
): Promise<void> {
  pressSubmit(screen);
  await settle();
  const request = network.submits().at(-1);
  if (answer === "drop") request?.drop();
  else request?.reply(answer);
  await settle();
}

const active = (): Element | null => document.activeElement;
const liveRegions = (screen: MountedScreen): HTMLElement[] =>
  allIn(screen.container, "[role=alert], [role=status], [aria-live]");
/** The form's notices: the live regions that are blocks, not the address's own status line or a field's one-line refusal. */
const noticesOf = (screen: MountedScreen): HTMLElement[] =>
  liveRegions(screen).filter((node) => node.tagName === "DIV");

/** What a screen reader would read: the text outside anything `aria-hidden`. */
function announcedTextOf(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof HTMLElement)) return "";
  if (node.getAttribute("aria-hidden") === "true") return "";
  return [...node.childNodes].map(announcedTextOf).join("");
}

describe("names and descriptions", () => {
  it("gives every control an accessible name by a real label, and the languages a fieldset with a legend", async () => {
    const screen = await mountReady();

    for (const control of allIn(
      screen.container,
      "input[type=text], input[type=email], select",
    )) {
      const label = screen.container.querySelector(
        `label[for="${control.id}"]`,
      );
      expect(
        label?.textContent.trim(),
        control.getAttribute("name") ?? "",
      ).not.toBe("");
    }
    const fieldset = requireIn(screen.container, "fieldset");
    expect(requireIn(fieldset, "legend").textContent).toBe(
      copy.languages.legend,
    );
    const boxes = allIn<HTMLInputElement>(fieldset, "input[type=checkbox]");
    expect(boxes.length).toBeGreaterThanOrEqual(2);
    for (const box of boxes) {
      expect(box.closest("label")?.textContent.trim()).not.toBe("");
    }
    expect(allIn(screen.container, "input[type=checkbox]")).toHaveLength(
      boxes.length,
    );
  });

  it("points every aria-describedby at an element that exists, in every state the form can be in", async () => {
    const screen = await mountReady();
    const check = (label: string) => {
      for (const node of allIn(screen.container, "[aria-describedby]")) {
        for (const id of node.getAttribute("aria-describedby")?.split(" ") ??
          []) {
          expect(document.getElementById(id), `${label}: ${id}`).not.toBeNull();
        }
      }
    };
    check("pristine");

    pressSubmit(screen);
    await settle();
    check("refused locally");

    fillTheForm(screen);
    typeInto(field(screen, "email"), "ana@exemplu.md");
    await submitWith(screen, { status: 409, body: { status: "taken" } });
    check("taken");
    turnstile.solve("token-2");
    await submitWith(screen, { status: 503, body: { status: "unavailable" } });
    check("unavailable");
  });

  it("marks exactly the refused fields invalid, and describes each by its own refusal first", async () => {
    const screen = await mountReady();

    pressSubmit(screen);
    await settle();

    const invalid = allIn(screen.container, "[aria-invalid=true]").map((node) =>
      node.getAttribute("name"),
    );
    expect(invalid).toEqual(["companyName", "subdomain", "email"]);
    for (const name of invalid) {
      const control = field(screen, name ?? "");
      const firstId =
        control.getAttribute("aria-describedby")?.split(" ")[0] ?? "";
      expect(document.getElementById(firstId)?.getAttribute("role")).toBe(
        "alert",
      );
    }
    typeInto(field(screen, "companyName"), "Exemplu");
    expect(
      field(screen, "companyName").getAttribute("aria-invalid"),
    ).toBeNull();
    expect(field(screen, "email").getAttribute("aria-invalid")).toBe("true");
  });

  it("offers as the default language only the languages chosen, and never an empty list", async () => {
    const screen = await mountReady();
    const select = requireIn<HTMLSelectElement>(screen.container, "select");
    const [first, second] = allIn<HTMLInputElement>(
      screen.container,
      "input[type=checkbox]",
    );

    click(second as HTMLElement);
    expect(allIn(select, "option")).toHaveLength(2);
    click(first as HTMLElement);
    expect(
      allIn(select, "option").map((option) => option.getAttribute("value")),
    ).toEqual(["ru"]);
    expect(select.value).toBe("ru");
    click(second as HTMLElement);
    expect(allIn(select, "option").length).toBeGreaterThan(0);
  });
});

describe("what is announced, and how often", () => {
  it("tells a refused field once: in one alert beside the field, and the status line stays silent", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    await submitWith(screen, { status: 409, body: { status: "taken" } });

    const sentences = liveRegions(screen)
      .map((node) => announcedTextOf(node))
      .filter((text) => text !== "");
    expect(
      sentences.filter((text) => text === copy.availability.taken),
    ).toHaveLength(1);
    expect(requireIn(screen.container, "[role=status]").textContent).toBe("");
  });

  it("tells an unknown outcome once, as one notice, with no field marked and no duplicate in another live region", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    await submitWith(screen, { status: 500, rawBody: "<html>boom</html>" });

    const said = liveRegions(screen)
      .map((node) => announcedTextOf(node))
      .filter((text) => text !== "");
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(copy.outcomeUnknown.title);
    expect(said[0]).toContain(copy.outcomeUnknown.body);
    expect(allIn(screen.container, "[aria-invalid]")).toEqual([]);
  });

  it("announces a limit's countdown twice at most: when it starts and when it is over, however long it ticks", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    await submitWith(screen, {
      status: 429,
      body: { status: "rate-limited" },
      headers: { "retry-after": "20" },
    });

    const seen = new Set<string>();
    for (let second = 0; second < 25; second += 1) {
      for (const node of noticesOf(screen)) seen.add(announcedTextOf(node));
      await advance(1_000);
    }
    for (const node of noticesOf(screen)) seen.add(announcedTextOf(node));

    const told = [...seen].filter((text) => text.trim() !== "");
    expect(told.length).toBeLessThanOrEqual(2);
    expect(told.length).toBeGreaterThanOrEqual(1);
  });

  it("keeps the submit button off, not removed, for the whole of a stated wait, and on again after it", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    await submitWith(screen, {
      status: 429,
      body: { status: "rate-limited" },
      headers: { "retry-after": "20" },
    });
    turnstile.solve("token-2");
    const button = requireIn<HTMLButtonElement>(
      screen.container,
      "button[type=submit]",
    );

    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(pressSubmit(screen)).toBe(false);
    await advance(21_000);
    expect(button.getAttribute("aria-disabled")).toBeNull();
    expect(pressSubmit(screen)).toBe(true);
  });
});

describe("where focus goes", () => {
  it("goes to the first refused field of a local refusal, in the order the fields are drawn", async () => {
    const screen = await mountReady();

    pressSubmit(screen);
    await settle();

    expect(active()).toBe(field(screen, "companyName"));
  });

  it.each([
    ["the address", [{ field: "subdomain", code: "INVALID" }], "subdomain"],
    ["the e-mail", [{ field: "email", code: "MALFORMED" }], "email"],
    [
      "the e-mail and the company, the company being first",
      [
        { field: "email", code: "MALFORMED" },
        { field: "companyName", code: "TOO_LONG" },
      ],
      "companyName",
    ],
  ])("goes to %s when the server refuses it", async (_label, issues, name) => {
    const screen = await mountReady();
    fillTheForm(screen);
    await submitWith(screen, {
      status: 400,
      body: { status: "invalid-input", issues },
    });

    expect(active()).toBe(field(screen, name));
  });

  it("goes to the first language box when the server refuses the languages, and to the select for the default", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    await submitWith(screen, {
      status: 400,
      body: {
        status: "invalid-input",
        issues: [{ field: "languages", code: "NOT_SERVED" }],
      },
    });
    expect(active()).toBe(requireIn(screen.container, "input[type=checkbox]"));

    turnstile.solve("token-2");
    await submitWith(screen, {
      status: 400,
      body: {
        status: "invalid-input",
        issues: [{ field: "defaultLanguage", code: "NOT_AMONG_LANGUAGES" }],
      },
    });
    expect(active()).toBe(requireIn(screen.container, "select"));
  });

  it.each([
    ["a 503", { status: 503, body: { status: "unavailable" } }],
    ["a 500", { status: 500, rawBody: "x" }],
    [
      "a 429",
      {
        status: 429,
        body: { status: "rate-limited" },
        headers: { "retry-after": "30" },
      },
    ],
    ["a dropped connection", "drop" as const],
  ])(
    "goes to the notice after %s, which can take focus",
    async (_label, answer) => {
      const screen = await mountReady();
      fillTheForm(screen);
      await submitWith(screen, answer);

      const notice = active();
      expect(notice).not.toBeNull();
      expect(notice?.getAttribute("tabindex")).toBe("-1");
      expect(notice?.closest("form")).not.toBeNull();
      expect(notice?.textContent.length).toBeGreaterThan(0);
    },
  );

  it("goes to the inbox state's heading when the form is received, and the person's typing is gone from the page", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    await submitWith(screen, { status: 202, body: { status: "check-inbox" } });

    expect(active()?.tagName).toBe("H1");
    expect(active()?.textContent).toBe(roMessages.accountCheckInbox.title);
    expect(allIn(screen.container, "input")).toEqual([]);
  });

  it("does not take focus from a field while the person types and an availability answer arrives", async () => {
    const screen = await mountReady();
    const subdomain = field(screen, "subdomain");
    subdomain.focus();
    typeInto(subdomain, "exemplumobila");
    await pauseTyping();

    network.asks()[0]?.reply({ status: 200, body: { status: "available" } });
    await settle();

    expect(active()).toBe(subdomain);
  });

  it("keeps focus on the button the person pressed while the request is out, and never disables a field", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    const button = requireIn<HTMLButtonElement>(
      screen.container,
      "button[type=submit]",
    );
    button.focus();

    pressSubmit(screen);
    await settle();

    expect(active()).toBe(button);
    expect(allIn(screen.container, "input:disabled, select:disabled")).toEqual(
      [],
    );
  });

  // Changed with the coordinator's item 4: when every refusal is dropped as stale the form says the request failed and
  // moves focus to that notice (silence was the defect), but never onto a field the answer did not name.
  it("moves focus to the failed-request notice, and to no field, when a late refusal is dropped because its field changed", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    pressSubmit(screen);
    await settle();
    const email = field(screen, "email");
    email.focus();
    typeInto(email, "ana@exemplu.ro");

    network.submits()[0]?.reply({
      status: 400,
      body: {
        status: "invalid-input",
        issues: [{ field: "email", code: "MALFORMED" }],
      },
    });
    await settle();

    expect(active()).not.toBe(email);
    expect(active()).toBe(requireIn(screen.container, "[role=alert]"));
  });
});

describe("no language chosen, and a guard released by a lost connection", () => {
  it("refuses locally with one alert beside the languages, describes the group by it, and puts focus on the first box", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    const boxes = allIn<HTMLInputElement>(
      screen.container,
      "input[type=checkbox]",
    );
    for (const box of boxes) if (box.checked) click(box);

    pressSubmit(screen);
    await settle();

    expect(network.submits()).toEqual([]);
    const fieldset = requireIn(screen.container, "fieldset");
    const alertId = fieldset.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(alertId)?.textContent).toBe(
      copy.errors.languagesNoneChosen,
    );
    expect(active()).toBe(boxes[0]);
    expect(
      allIn(screen.container, "[role=alert]").map((node) => node.textContent),
    ).toContain(copy.errors.languagesNoneChosen);
  });

  it("lets the person send again once a new token is given after the connection dropped, and sends the new token", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    await submitWith(screen, "drop");
    turnstile.solve("token-after-drop");

    pressSubmit(screen);
    await settle();

    expect(
      network.submits().map((request) => request.body.turnstileToken),
    ).toEqual(["token-1", "token-after-drop"]);
  });
});

describe("the answers the form cannot place", () => {
  it.each([
    ["a field no form has", [{ field: "password", code: "PASSWORD_BREACHED" }]],
    ["no issues at all", []],
    [
      "a company code nobody sent",
      [{ field: "companyName", code: "WHATEVER" }],
    ],
    [
      "a known issue beside an unknown one",
      [
        { field: "email", code: "MALFORMED" },
        { field: "nope", code: "X" },
      ],
    ],
    ["issues that are not objects", ["email", 3, null]],
    ["issues that are not a list", { field: "email", code: "MALFORMED" }],
  ])(
    "tells a 400 with %s as a failed request, never as a refusal of nothing and never as success",
    async (_label, issues) => {
      const screen = await mountReady();
      fillTheForm(screen);
      await submitWith(screen, {
        status: 400,
        body: { status: "invalid-input", issues },
      });

      expect(screen.container.textContent).toContain(kit.requestFailedTitle);
      expect(screen.container.textContent).not.toContain(
        roMessages.accountCheckInbox.title,
      );
      expect(screen.container.textContent).not.toContain(kit.unavailableBody);
      expect(allIn(screen.container, "[aria-invalid=true]")).toEqual([]);
    },
  );

  it.each([
    ["HTML", { status: 200, rawBody: "<html></html>" }],
    ["a 202 with HTML", { status: 202, rawBody: "<html></html>" }],
    ["a 202 with an unknown word", { status: 202, body: { status: "queued" } }],
    ["an empty 200", { status: 200 }],
    ["a 500", { status: 500, rawBody: "<html>boom</html>" }],
    ["a 502", { status: 502, rawBody: "bad gateway" }],
    ["a 504", { status: 504, rawBody: "" }],
    [
      "a 503 whose body is HTML",
      { status: 503, rawBody: "<html>maintenance</html>" },
    ],
    [
      "a 503 with another word",
      { status: 503, body: { status: "maintenance" } },
    ],
  ])(
    "tells %s as an unknown outcome, in its own words: never as received, never as a failure and never that nothing was changed",
    async (_label, answer) => {
      const screen = await mountReady();
      fillTheForm(screen);
      await submitWith(screen, answer);

      expect(screen.container.textContent).toContain(copy.outcomeUnknown.title);
      expect(screen.container.textContent).toContain(copy.outcomeUnknown.body);
      expect(screen.container.textContent).not.toContain(
        kit.requestFailedTitle,
      );
      expect(screen.container.textContent).not.toContain(kit.unavailableBody);
      // The inbox state replaces the form (signup-form.dom.test.ts holds that for a 202 check-inbox); the form is still here.
      expect(screen.container.querySelector("form")).not.toBeNull();
    },
  );

  it.each([
    ["a 404 with a gateway's page", { status: 404, rawBody: "<html></html>" }],
    ["a 403 with an unknown word", { status: 403, body: { status: "nope" } }],
    ["a 409 with no body", { status: 409 }],
    ["a 499", { status: 499, rawBody: "" }],
  ])(
    "tells %s, a refusal nobody can place, as a failed request and not as an unknown outcome",
    async (_label, answer) => {
      const screen = await mountReady();
      fillTheForm(screen);
      await submitWith(screen, answer);

      expect(screen.container.textContent).toContain(kit.requestFailedTitle);
      expect(screen.container.textContent).not.toContain(
        copy.outcomeUnknown.title,
      );
    },
  );

  it("tells a 429 with no Retry-After as a limit with no wait, never as an outage or a success, and does not hold the button", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    await submitWith(screen, { status: 429, body: { status: "rate-limited" } });
    turnstile.solve("token-2");

    expect(screen.container.textContent).toContain(
      kit.rateLimitedFallback.replace(/<\/?strong>/g, ""),
    );
    expect(screen.container.textContent).not.toContain(kit.unavailableBody);
    expect(
      requireIn<HTMLButtonElement>(
        screen.container,
        "button[type=submit]",
      ).getAttribute("aria-disabled"),
    ).toBeNull();
  });

  it.each([["600"], ["1800"], ["3600"], ["12600"]])(
    "does not hold the button for the wait of %s seconds an address's own ceiling tells, so a corrected address can be sent at once",
    async (wait) => {
      const screen = await mountReady();
      fillTheForm(screen);
      await submitWith(screen, {
        status: 429,
        body: { status: "rate-limited" },
        headers: { "retry-after": wait },
      });
      typeInto(field(screen, "email"), "ana2@exemplu.md");
      turnstile.solve("token-2");

      expect(
        requireIn<HTMLButtonElement>(
          screen.container,
          "button[type=submit]",
        ).getAttribute("aria-disabled"),
      ).toBeNull();
      expect(pressSubmit(screen)).toBe(true);
    },
  );

  it("tells a 503 unavailable, and only that, as the service not being there", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    await submitWith(screen, { status: 503, body: { status: "unavailable" } });

    expect(screen.container.textContent).toContain(kit.unavailableBody);
    expect(
      requireIn<HTMLButtonElement>(screen.container, "button[type=submit]")
        .textContent,
    ).toBe(kit.retry);
  });

  it("tells a dropped connection as a connection lost that says what is kept (what was typed), nothing of the server", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    await submitWith(screen, "drop");

    expect(screen.container.textContent).toContain(kit.offlineTitle);
    expect(screen.container.textContent).not.toContain(kit.unavailableBody);
    expect(field(screen, "email").value).toBe("ana@exemplu.md");
  });

  it("keeps everything typed through every kind of answer but a received form", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    const answers = [
      {
        status: 400,
        body: {
          status: "invalid-input",
          issues: [{ field: "email", code: "MALFORMED" }],
        },
      },
      { status: 403, body: { status: "challenge-failed" } },
      { status: 409, body: { status: "taken" } },
      {
        status: 429,
        body: { status: "rate-limited" },
        headers: { "retry-after": "1" },
      },
      { status: 503, body: { status: "unavailable" } },
      { status: 500, rawBody: "x" },
    ];
    for (const answer of answers) {
      turnstile.solve(`token-${String(answer.status)}`);
      await advance(2_000);
      await submitWith(screen, answer);
      expect(field(screen, "companyName").value).toBe("Exemplu Mobila SRL");
      expect(field(screen, "subdomain").value).toBe("exemplumobila");
      expect(field(screen, "email").value).toBe("ana@exemplu.md");
    }
    expect(errors.emailMalformed).toBeTruthy();
  });
});

describe("personal data", () => {
  const TYPED = ["Exemplu Mobila SRL", "exemplumobila", "ana@exemplu.md"];

  const leaks: { where: string; value: string }[] = [];

  function noteIfTyped(where: string, ...values: unknown[]): void {
    const text = values
      .map((value) => {
        try {
          return typeof value === "string" ? value : JSON.stringify(value);
        } catch {
          return String(value);
        }
      })
      .join(" ");
    for (const typed of TYPED)
      if (text.includes(typed)) leaks.push({ where, value: typed });
  }

  beforeEach(() => {
    leaks.length = 0;
    vi.spyOn(window.history, "pushState").mockImplementation((...args) => {
      noteIfTyped("pushState", ...args);
    });
    vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
      noteIfTyped("replaceState", ...args);
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation((...args) => {
      noteIfTyped("storage", ...args);
    });
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        noteIfTyped(`console.${method}`, ...args);
      });
    }
    vi.spyOn(window, "open").mockImplementation((...args) => {
      noteIfTyped("window.open", ...args);
      return null;
    });
  });

  it("puts nothing typed in a URL, the history, storage, the console or a cookie, whatever the server answers", async () => {
    const answers: Parameters<typeof submitWith>[1][] = [
      {
        status: 400,
        body: {
          status: "invalid-input",
          issues: [{ field: "email", code: "MALFORMED" }],
        },
      },
      { status: 409, body: { status: "taken" } },
      {
        status: 429,
        body: { status: "rate-limited" },
        headers: { "retry-after": "1" },
      },
      { status: 503, body: { status: "unavailable" } },
      { status: 500, rawBody: "x" },
      "drop",
      { status: 202, body: { status: "check-inbox" } },
    ];
    const screen = await mountReady();
    const startedAt = window.location.href;
    fillTheForm(screen);
    leave(field(screen, "subdomain"));
    await settle();
    for (const answer of answers) {
      turnstile.solve(`token-${String(JSON.stringify(answer).length)}`);
      await advance(2_000);
      await submitWith(screen, answer);
    }

    expect(leaks).toEqual([]);
    expect(window.location.href).toBe(startedAt);
    expect(document.cookie).toBe("");
    expect(window.location.hash).toBe("");
    for (const request of network.requests) {
      expect(request.path).toMatch(/^\/api\/signup\/(availability|submit)$/);
      expect(request.init.method).toBe("POST");
      expect(request.init.referrerPolicy).toBe("same-origin");
    }
  });

  it("asks the availability route for the name alone, never the e-mail or the company", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    leave(field(screen, "subdomain"));
    await settle();

    expect(network.asks().map((ask) => Object.keys(ask.body))).toEqual([
      ["subdomain"],
    ]);
  });

  it("keeps what was typed in no attribute but the fields' own value, and the address in the inbox state's one element", async () => {
    const screen = await mountReady();
    fillTheForm(screen);
    await submitWith(screen, {
      status: 400,
      body: {
        status: "invalid-input",
        issues: [{ field: "email", code: "MALFORMED" }],
      },
    });

    for (const node of allIn(screen.container, "*")) {
      for (const attribute of node.getAttributeNames()) {
        if (attribute === "value") continue;
        expect(
          node.getAttribute(attribute),
          `${node.tagName} ${attribute}`,
        ).not.toContain("ana@exemplu.md");
        expect(node.getAttribute(attribute)).not.toContain("exemplumobila");
      }
    }
    expect(document.title).not.toContain("Exemplu");

    turnstile.solve("token-x");
    await submitWith(screen, { status: 202, body: { status: "check-inbox" } });
    expect(
      allIn(screen.container, "strong").map((node) => node.textContent),
    ).toEqual(["ana@exemplu.md"]);
    expect(screen.container.textContent).not.toContain("exemplumobila");
    expect(screen.container.textContent).not.toContain("Exemplu Mobila SRL");
  });

  it("is a post form with no action, so a press before the page woke up could not put a value in the address", async () => {
    const screen = await mountReady();

    const form = requireIn<HTMLFormElement>(screen.container, "form");

    expect(form.getAttribute("method")?.toLowerCase()).toBe("post");
    expect(form.getAttribute("action")).toBeNull();
    for (const control of allIn(form, "input, select")) {
      expect(control.getAttribute("name"), control.outerHTML).not.toBeNull();
    }
    expect(allIn(form, "input[type=password], input[type=hidden]")).toEqual([]);
  });
});
