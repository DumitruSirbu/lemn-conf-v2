// @vitest-environment happy-dom
// M23 W5-S4b, the sign-up form (plan sections 5 and 10, SU-8, W5-1): what it draws, what it asks the server and when, and
// what it does with every answer. The Turnstile widget is a stand-in that hands the form a token, since Cloudflare's
// script cannot run here; the network is a stub that answers what the two routes answer.
import { createElement, useEffect, type ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PLATFORM_NAME } from "@/signup/platform-name";
import { SIGN_UP_TURNSTILE_ACTION } from "@/signup/signup-turnstile-action";

import roMessages from "../../src/messages/ro.json";
import { flushPromises } from "../support/render-hook";
import {
  allIn,
  mountInCatalogue,
  requireIn,
  submitFormIn,
  typeInto,
  type MountedScreen,
} from "../support/render-with-intl";

const challenge = vi.hoisted(() => ({
  actions: [] as string[],
  isUnavailable: false,
}));

vi.mock("@/account/turnstile-widget", () => ({
  TurnstileWidget: (props: {
    readonly action: string;
    readonly resetCount: number;
    readonly onTokenChange: (token: string | null) => void;
    readonly unavailableContent: ReactNode;
  }) => {
    const { action, resetCount, onTokenChange } = props;
    useEffect(() => {
      challenge.actions.push(action);
      if (!challenge.isUnavailable)
        onTokenChange(`token-${String(resetCount)}`);
    }, [action, resetCount, onTokenChange]);
    return challenge.isUnavailable ? props.unavailableContent : null;
  },
}));

const { SignUpForm } = await import("@/signup/signup-form");
const { AVAILABILITY_PAUSE_MS } = await import(
  "@/signup/signup-availability-state"
);

const copy = roMessages.signUp;
const errors = roMessages.accountFieldErrors;
const form = roMessages.accountForm;
const APEX = "tenants.example";

interface Sent {
  readonly path: string;
  readonly body: Record<string, unknown>;
}

interface Reply {
  readonly status: number;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
}

let screen: MountedScreen | undefined;
let sent: Sent[];
let replyTo: (path: string, body: Record<string, unknown>) => Promise<Reply>;
const fetchStub = vi.fn();

function reply({ status, body, headers = {} }: Reply): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

beforeEach(() => {
  sent = [];
  challenge.actions = [];
  challenge.isUnavailable = false;
  replyTo = (path) =>
    Promise.resolve(
      path.endsWith("availability")
        ? { status: 200, body: { status: "available" } }
        : { status: 202, body: { status: "check-inbox" } },
    );
  fetchStub.mockReset();
  fetchStub.mockImplementation(async (path: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    sent.push({ path, body });
    return reply(await replyTo(path, body));
  });
  vi.stubGlobal("fetch", fetchStub);
  vi.useFakeTimers();
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mountForm(): MountedScreen {
  screen = mountInCatalogue(
    createElement(SignUpForm, {
      siteKey: "site-key",
      nonce: "nonce",
      tenantApex: APEX,
    }),
  );
  return screen;
}

const input = (page: MountedScreen, name: string): HTMLInputElement =>
  requireIn<HTMLInputElement>(page.container, `input[name=${name}]`);
const status = (page: MountedScreen): HTMLElement =>
  requireIn(page.container, "[role=status]");
const alerts = (page: MountedScreen): string[] =>
  allIn(page.container, "[role=alert]").map((node) => node.textContent);
const submits = (): Sent[] =>
  sent.filter(({ path }) => path.endsWith("submit"));
const availabilityAsks = (): Sent[] =>
  sent.filter(({ path }) => path.endsWith("availability"));

async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  await flushPromises(5);
}

async function pause(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(AVAILABILITY_PAUSE_MS);
  });
  await flushPromises(5);
}

function fillTheForm(page: MountedScreen): void {
  typeInto(input(page, "companyName"), "Exemplu Mobila SRL");
  typeInto(input(page, "subdomain"), "exemplumobila");
  typeInto(input(page, "email"), "ana@exemplu.md");
}

async function submit(page: MountedScreen): Promise<void> {
  submitFormIn(page.container);
  await settle();
}

describe("what the page draws", () => {
  it("ties a visible label to every field, and a legend to the languages", () => {
    const page = mountForm();

    for (const field of allIn(
      page.container,
      "input[name=companyName], input[name=subdomain], input[name=email], select",
    )) {
      const label = page.container.querySelector(`label[for="${field.id}"]`);
      expect(label, field.getAttribute("name") ?? "").not.toBeNull();
      expect(label?.textContent.trim()).not.toBe("");
    }
    expect(requireIn(page.container, "legend").textContent).toBe(
      copy.languages.legend,
    );
    const languageLabels = allIn(page.container, "label").filter((label) =>
      label.querySelector("input[type=checkbox]"),
    );
    expect(languageLabels.length).toBeGreaterThan(0);
  });

  it("draws the fields in the order the form's rules judge them, so the first refusal is the first one seen", () => {
    const page = mountForm();

    const names = allIn(page.container, "input, select")
      .map((field) => field.getAttribute("name"))
      .filter((name, index, all) => all.indexOf(name) === index);

    expect(names).toEqual([
      "companyName",
      "subdomain",
      "email",
      "languages",
      "defaultLanguage",
    ]);
  });

  it("speaks as the platform: its name, the approved heading, the address's apex, and nothing of a shop and no link", () => {
    const page = mountForm();

    expect(page.container.textContent).toContain(PLATFORM_NAME);
    expect(requireIn(page.container, "h1").textContent).toBe(copy.title);
    expect(page.container.textContent).toContain(`.${APEX}`);
    expect(page.container.textContent).not.toMatch(/lemnaria/i);
    expect(allIn(page.container, "a")).toEqual([]);
  });

  it("turns off auto-capitalisation of the address and keeps the status line mounted before, during and after an answer", async () => {
    const page = mountForm();
    const subdomain = input(page, "subdomain");
    const line = status(page);

    expect(subdomain.getAttribute("autocapitalize")).toBe("off");
    typeInto(subdomain, "exemplumobila");
    await pause();
    expect(status(page)).toBe(line);
    expect(line.textContent).toBe(copy.availability.available);
    expect(subdomain.getAttribute("aria-describedby")).toContain(line.id);
    expect(line.getAttribute("aria-live")).toBe("polite");
  });

  it("asks the challenge under the action the server demands, never a literal of its own", () => {
    mountForm();

    expect(challenge.actions).toEqual([SIGN_UP_TURNSTILE_ACTION]);
  });
});

describe("the address's own check", () => {
  it("lower-cases what is typed where the person sees it", () => {
    const page = mountForm();

    typeInto(input(page, "subdomain"), "AcMe");

    expect(input(page, "subdomain").value).toBe("acme");
  });

  it("asks once after a pause in typing, not on every key, and sends the name alone", async () => {
    const page = mountForm();

    typeInto(input(page, "subdomain"), "exe");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AVAILABILITY_PAUSE_MS - 1);
    });
    typeInto(input(page, "subdomain"), "exemplu");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AVAILABILITY_PAUSE_MS - 1);
    });
    expect(sent).toEqual([]);

    await pause();

    expect(sent).toEqual([
      { path: "/api/signup/availability", body: { subdomain: "exemplu" } },
    ]);
  });

  it("asks at once on leaving the field, and never twice for the same name", async () => {
    const page = mountForm();
    const subdomain = input(page, "subdomain");

    typeInto(subdomain, "exemplu");
    act(() => {
      subdomain.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    await settle();
    act(() => {
      subdomain.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    await pause();

    expect(availabilityAsks()).toHaveLength(1);
  });

  it.each([
    ["available", copy.availability.available],
    ["taken", copy.availability.taken],
    ["reserved", copy.availability.reserved],
  ])("tells %s in the approved words", async (word, words) => {
    replyTo = () => Promise.resolve({ status: 200, body: { status: word } });
    const page = mountForm();

    typeInto(input(page, "subdomain"), "exemplu");
    await pause();

    expect(status(page).textContent).toBe(words);
  });

  it.each([
    ["a name the rules turn down as too short", "ab"],
    ["a name with a character the rules turn down", "a_b_c"],
  ])("answers %s itself and asks no one", async (_label, name) => {
    const page = mountForm();

    typeInto(input(page, "subdomain"), name);
    await pause();

    expect(sent).toEqual([]);
    expect(status(page).textContent).not.toBe("");
    expect(status(page).textContent).not.toBe(copy.availability.available);
  });

  it("answers a reserved word itself and asks no one", async () => {
    const page = mountForm();

    typeInto(input(page, "subdomain"), "admin");
    await pause();

    expect(sent).toEqual([]);
    expect(status(page).textContent).toBe(copy.availability.reserved);
  });

  it.each([
    ["a refused request", { status: 429, body: { status: "rate-limited" } }],
    ["an outage", { status: 503, body: { status: "unanswerable" } }],
    ["an unknown word", { status: 200, body: { status: "maybe" } }],
    ["no JSON", { status: 200 }],
  ])(
    "tells that it could not be checked after %s, and never that the name is free",
    async (_label, answer) => {
      replyTo = () => Promise.resolve(answer);
      const page = mountForm();

      typeInto(input(page, "subdomain"), "exemplu");
      await pause();

      expect(status(page).textContent).toBe(copy.availability.unanswerable);
    },
  );

  it("tells that it could not be checked when the request never gets an answer", async () => {
    fetchStub.mockImplementation(() => Promise.reject(new TypeError("down")));
    const page = mountForm();

    typeInto(input(page, "subdomain"), "exemplu");
    await pause();

    expect(status(page).textContent).toBe(copy.availability.unanswerable);
  });

  it("asks again for a name it could not check, on the next leaving of the field", async () => {
    replyTo = () => Promise.resolve({ status: 503, body: {} });
    const page = mountForm();
    const subdomain = input(page, "subdomain");

    typeInto(subdomain, "exemplu");
    await pause();
    replyTo = () =>
      Promise.resolve({ status: 200, body: { status: "available" } });
    act(() => {
      subdomain.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    await settle();

    expect(availabilityAsks()).toHaveLength(2);
    expect(status(page).textContent).toBe(copy.availability.available);
  });

  it("never lets a late answer for an older name replace what stands for the newer one", async () => {
    const pending = new Map<string, (answer: Reply) => void>();
    replyTo = (_path, body) =>
      new Promise<Reply>((resolve) => {
        pending.set(String(body.subdomain), resolve);
      });
    const page = mountForm();
    const subdomain = input(page, "subdomain");

    typeInto(subdomain, "first-name");
    await pause();
    typeInto(subdomain, "second-name");
    await pause();
    pending.get("second-name")?.({
      status: 200,
      body: { status: "taken" },
    });
    await settle();
    pending.get("first-name")?.({
      status: 200,
      body: { status: "available" },
    });
    await settle();

    expect(input(page, "subdomain").value).toBe("second-name");
    expect(status(page).textContent).toBe(copy.availability.taken);
  });

  it("shows nothing for a name whose answer is still on its way when the person has moved on", async () => {
    const pending = new Map<string, (answer: Reply) => void>();
    replyTo = (_path, body) =>
      new Promise<Reply>((resolve) => {
        pending.set(String(body.subdomain), resolve);
      });
    const page = mountForm();

    typeInto(input(page, "subdomain"), "first-name");
    await pause();
    typeInto(input(page, "subdomain"), "first-nam");
    pending.get("first-name")?.({
      status: 200,
      body: { status: "available" },
    });
    await settle();

    expect(status(page).textContent).toBe("");
  });
});

describe("a submit", () => {
  it("is judged by the form's own rules first, sends nothing, and moves focus to the first refused field", async () => {
    const page = mountForm();
    typeInto(input(page, "companyName"), "Exemplu Mobila SRL");

    await submit(page);

    expect(sent).toEqual([]);
    expect(document.activeElement).toBe(input(page, "subdomain"));
    expect(alerts(page)).toEqual(
      expect.arrayContaining([
        copy.errors.subdomainRequired,
        errors.emailRequired,
      ]),
    );
    expect(input(page, "companyName").value).toBe("Exemplu Mobila SRL");
  });

  it("puts focus on the company's name when that is the first refusal of several", async () => {
    const page = mountForm();

    await submit(page);

    expect(document.activeElement).toBe(input(page, "companyName"));
    expect(alerts(page)).toContain(copy.errors.companyNameRequired);
  });

  it("sends the accepted values and the challenge's token, to the submit route", async () => {
    const page = mountForm();
    fillTheForm(page);

    await submit(page);

    expect(submits()).toEqual([
      {
        path: "/api/signup/submit",
        body: {
          companyName: "Exemplu Mobila SRL",
          subdomain: "exemplumobila",
          email: "ana@exemplu.md",
          languages: ["ro"],
          defaultLanguage: "ro",
          turnstileToken: "token-0",
        },
      },
    ]);
  });

  it("holds no token and does not say one is awaited when the challenge cannot load, and keeps its widget slot from remounting", async () => {
    challenge.isUnavailable = true;
    challenge.actions.length = 0;
    const page = mountForm();
    fillTheForm(page);
    await settle();

    expect(page.container.textContent).not.toContain(form.challengeWaiting);
    expect(
      requireIn(page.container, "button[type=submit]").getAttribute(
        "aria-disabled",
      ),
    ).toBe("true");
    expect(challenge.actions).toHaveLength(1);
    await submit(page);
    expect(submits()).toEqual([]);
  });

  it("sends once when it is submitted twice before the answer comes", async () => {
    let answer: (reply: Reply) => void = () => undefined;
    replyTo = (path) =>
      path.endsWith("availability")
        ? Promise.resolve({ status: 200, body: { status: "available" } })
        : new Promise<Reply>((resolve) => {
            answer = resolve;
          });
    const page = mountForm();
    fillTheForm(page);

    act(() => {
      const target = requireIn<HTMLFormElement>(page.container, "form");
      target.dispatchEvent(new Event("submit", { bubbles: true }));
      target.dispatchEvent(new Event("submit", { bubbles: true }));
    });
    await settle();
    submitFormIn(page.container);
    await settle();
    answer({ status: 202, body: { status: "check-inbox" } });
    await settle();

    expect(submits()).toHaveLength(1);
  });

  it("asks the challenge again after every answer, because the server spends the token", async () => {
    replyTo = (path) =>
      Promise.resolve(
        path.endsWith("availability")
          ? { status: 200, body: { status: "available" } }
          : { status: 503, body: { status: "unavailable" } },
      );
    const page = mountForm();
    fillTheForm(page);

    await submit(page);
    await submit(page);

    expect(submits().map(({ body }) => body.turnstileToken)).toEqual([
      "token-0",
      "token-1",
    ]);
  });
});

describe("the answers", () => {
  async function submitted(answer: Reply): Promise<MountedScreen> {
    replyTo = (path) =>
      Promise.resolve(
        path.endsWith("availability")
          ? { status: 200, body: { status: "available" } }
          : answer,
      );
    const page = mountForm();
    fillTheForm(page);
    await submit(page);
    return page;
  }

  function expectEverythingTypedKept(page: MountedScreen): void {
    expect(input(page, "companyName").value).toBe("Exemplu Mobila SRL");
    expect(input(page, "subdomain").value).toBe("exemplumobila");
    expect(input(page, "email").value).toBe("ana@exemplu.md");
  }

  it("shows the inbox state for 202, with the address the person typed and the same words for every address", async () => {
    const page = await submitted({
      status: 202,
      body: { status: "check-inbox" },
    });

    expect(requireIn(page.container, "h1").textContent).toBe(
      roMessages.accountCheckInbox.title,
    );
    expect(requireIn(page.container, "strong").textContent).toBe(
      "ana@exemplu.md",
    );
    expect(page.container.textContent).toContain(
      roMessages.accountCheckInbox.validity,
    );
    expect(page.container.textContent).toContain(form.checkInboxSpam);
    expect(page.container.textContent).not.toContain(form.checkInboxNewest);
    expect(page.container.textContent).not.toMatch(/lemnaria/i);
    expect(allIn(page.container, "a")).toEqual([]);
    expect(page.container.querySelector("form")).toBeNull();
    expect(document.activeElement).toBe(requireIn(page.container, "h1"));
  });

  it("puts a name that was taken between the check and the hold beside the address, and keeps everything typed", async () => {
    const page = await submitted({ status: 409, body: { status: "taken" } });

    expect(alerts(page)).toEqual([copy.availability.taken]);
    expect(document.activeElement).toBe(input(page, "subdomain"));
    expectEverythingTypedKept(page);
    expect(status(page).textContent).toBe("");
  });

  it("tells a refusal only against a field that still holds what was sent: a late 409 for an older name marks no newer one", async () => {
    let answer: (reply: Reply) => void = () => undefined;
    replyTo = (path) =>
      path.endsWith("availability")
        ? Promise.resolve({ status: 200, body: { status: "available" } })
        : new Promise<Reply>((resolve) => {
            answer = resolve;
          });
    const page = mountForm();
    fillTheForm(page);
    await submit(page);

    typeInto(input(page, "subdomain"), "exemplumobila2");
    answer({ status: 409, body: { status: "taken" } });
    await settle();

    expect(alerts(page).join(" ")).not.toContain(copy.availability.taken);
    expect(page.container.textContent).toContain(form.requestFailedBody);
    expect(document.activeElement).toBe(
      requireIn(page.container, "[role=alert]"),
    );
    expect(input(page, "subdomain").value).toBe("exemplumobila2");
  });

  it("places the server's own refusals beside their fields and moves focus to the first", async () => {
    const page = await submitted({
      status: 400,
      body: {
        status: "invalid-input",
        issues: [
          { field: "email", code: "MALFORMED" },
          { field: "subdomain", code: "RESERVED" },
        ],
      },
    });

    expect(alerts(page)).toEqual(
      expect.arrayContaining([
        copy.errors.subdomainReserved,
        errors.emailMalformed,
      ]),
    );
    expect(document.activeElement).toBe(input(page, "subdomain"));
    expectEverythingTypedKept(page);
  });

  it.each([
    ["a field it does not know", [{ field: "password", code: "TOO_SHORT" }]],
    ["a code it does not know", [{ field: "subdomain", code: "WEIRD" }]],
    ["an e-mail code it does not know", [{ field: "email", code: "WEIRD" }]],
    ["no issue at all", []],
  ])(
    "tells the failed request, not a field, for 400 with %s",
    async (_label, issues) => {
      const page = await submitted({
        status: 400,
        body: { status: "invalid-input", issues },
      });

      expect(page.container.textContent).toContain(form.requestFailedBody);
      expectEverythingTypedKept(page);
    },
  );

  it("tells a refused challenge under the challenge", async () => {
    const page = await submitted({
      status: 403,
      body: { status: "challenge-failed" },
    });

    expect(alerts(page)).toEqual([form.challengeFailed]);
    expect(document.activeElement).toBe(
      requireIn(page.container, "[tabindex='-1']:has([role=alert])"),
    );
    expectEverythingTypedKept(page);
  });

  it("tells a limit with the wait the answer states, and keeps everything typed", async () => {
    const page = await submitted({
      status: 429,
      body: { status: "rate-limited" },
      headers: { "retry-after": "1800" },
    });

    expect(page.container.textContent).toContain(
      form.rateLimitedMinutes
        .replace("{minutes, number}", "30")
        .replace(/<\/?strong>/g, ""),
    );
    expect(document.activeElement).toBe(
      requireIn(page.container, "[role=alert], [role=status]:not([aria-live])"),
    );
    expectEverythingTypedKept(page);
  });

  it("says the service was not there only for an exact 503 `unavailable`, and offers the retry", async () => {
    const page = await submitted({
      status: 503,
      body: { status: "unavailable" },
    });

    expect(page.container.textContent).toContain(form.unavailableBody);
    expect(requireIn(page.container, "button[type=submit]").textContent).toBe(
      form.retry,
    );
    expectEverythingTypedKept(page);
  });

  it.each([
    ["a 500", { status: 500, body: { status: "oops" } }],
    ["a 502 with no JSON", { status: 502 }],
    [
      "a 503 with another word",
      { status: 503, body: { status: "maintenance" } },
    ],
  ])(
    "tells the unknown outcome for %s, in its own words: it may have taken the sign-up",
    async (_label, answer) => {
      const page = await submitted(answer);

      expect(page.container.textContent).toContain(copy.outcomeUnknown.title);
      expect(page.container.textContent).toContain(copy.outcomeUnknown.body);
      expect(page.container.textContent).not.toContain(form.requestFailedBody);
      expect(page.container.textContent).not.toContain(form.unavailableBody);
      expectEverythingTypedKept(page);
    },
  );

  it("tells the failed request for a 413, a refusal that took nothing, and not the unknown outcome", async () => {
    const page = await submitted({
      status: 413,
      body: { status: "body-too-large" },
    });

    expect(page.container.textContent).toContain(form.requestFailedBody);
    expect(page.container.textContent).not.toContain(copy.outcomeUnknown.title);
    expect(page.container.textContent).not.toContain(form.unavailableBody);
    expectEverythingTypedKept(page);
  });

  it("tells the lost connection when the request never gets an answer", async () => {
    const page = mountForm();
    fillTheForm(page);
    fetchStub.mockImplementation((path: string) =>
      path.endsWith("availability")
        ? Promise.resolve(reply({ status: 200, body: { status: "available" } }))
        : Promise.reject(new TypeError("offline")),
    );

    await submit(page);

    expect(page.container.textContent).toContain(form.offlineBody);
    expectEverythingTypedKept(page);
  });

  it("keeps the failed request inside the form, with its fields, so a retry needs no retyping", async () => {
    const page = await submitted({ status: 500 });

    expect(page.container.querySelector("form")).not.toBeNull();
    expect(allIn(page.container, "a")).toEqual([]);
    expect(
      allIn(page.container, "button").map((button) => button.textContent),
    ).not.toContain(form.reloadPage);
  });
});

describe("the languages", () => {
  it("keeps the default among those chosen, and refuses to send none", async () => {
    const page = mountForm();
    fillTheForm(page);
    const [first, second] = allIn<HTMLInputElement>(
      page.container,
      "input[name=languages]",
    );
    if (first === undefined || second === undefined) {
      throw new Error("the form offers fewer than two languages");
    }

    act(() => {
      second.click();
    });
    act(() => {
      first.click();
    });

    expect(requireIn<HTMLSelectElement>(page.container, "select").value).toBe(
      "ru",
    );
    act(() => {
      second.click();
    });
    await submit(page);
    expect(sent.filter(({ path }) => path.endsWith("submit"))).toEqual([]);
    expect(alerts(page)).toContain(copy.errors.languagesNoneChosen);
    expect(document.activeElement).toBe(first);
  });
});
