// @vitest-environment happy-dom
import { act, createElement, StrictMode } from "react";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONFIRM_TIMEOUT_MS,
  followableLoginUrl,
  READ_TIMEOUT_MS,
  resolutionOfConfirmation,
  resolutionOfRead,
} from "@/signup/signup-confirmation-feedback";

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
  allIn,
  click,
  mountInCatalogue,
  requireIn,
  typeInto,
  type MountedScreen,
} from "../support/render-with-intl";

/**
 * M23 W5-S5, adversarial pass over the confirmation page as a person meets it (plan D8, D9, section 10): the token never
 * outside the two bodies, a login address nobody could have meant, an answer nobody wrote, a press that comes twice, a
 * wait that is a second short or exact, a password at each edge of the rule, and no state the person cannot read.
 */

const confirmation = roMessages.signUp.confirmation;
const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";
const TERMS = "terms-1.0";
const PATH = "/ro/signup/verify";
const LOGIN_URL = `https://acme.${APEX}/ro/account/login`;
const PASSWORD = "a long enough phrase 4471";
const SUMMARY = {
  outcome: "ready",
  displayName: "Acme Mobila SRL",
  email: "ana@exemplu.md",
  host: `acme.${APEX}`,
};

let page: MountedScreen | undefined;
let network: HeldNetwork;
let replaced: string[];
let address: {
  hash: string;
  pathname: string;
  search: string;
  replace: ReturnType<typeof vi.fn>;
};
let consoleLines: string[];

function arriveAt(hash: string, search = ""): void {
  address = { hash, pathname: PATH, search, replace: vi.fn() };
  address.replace.mockImplementation((url: string) => replaced.push(url));
  vi.stubGlobal("location", address);
  vi.spyOn(window.history, "replaceState").mockImplementation(() => {
    address.hash = "";
  });
}

async function mountPage(hash: string | undefined = `#t=${TOKEN}`) {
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
  return page;
}

beforeEach(() => {
  vi.useFakeTimers();
  replaced = [];
  consoleLines = [];
  network = installHeldNetwork();
  for (const method of ["error", "warn", "info", "log", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      consoleLines.push(args.map((arg) => String(arg)).join(" "));
    });
  }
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
const screen = (): MountedScreen => {
  if (page === undefined) throw new Error("nothing is mounted");
  return page;
};
const textOf = (): string => root().textContent;
const requestsTo = (path: string): HeldRequest[] =>
  network.requests.filter((request) => request.path === path);
const readRequests = () => requestsTo("/api/signup/verify/read");
const confirmRequests = () => requestsTo("/api/signup/verify/confirm");
const input = (name: string): HTMLInputElement =>
  requireIn<HTMLInputElement>(root(), `input[name=${name}]`);

async function answerRead(
  status: number,
  body?: unknown,
  headers?: Record<string, string>,
): Promise<void> {
  readRequests()
    .at(-1)
    ?.reply({
      status,
      ...(body === undefined ? {} : { body }),
      ...(headers === undefined ? {} : { headers }),
    });
  await settle();
}

async function answerConfirm(
  status: number,
  body?: unknown,
  headers?: Record<string, string>,
): Promise<void> {
  confirmRequests()
    .at(-1)
    ?.reply({
      status,
      ...(body === undefined ? {} : { body }),
      ...(headers === undefined ? {} : { headers }),
    });
  await settle();
}

async function mountReady(): Promise<void> {
  await mountPage();
  await answerRead(200, SUMMARY);
}

async function fillAndSubmit({
  password = PASSWORD,
  consents = true,
} = {}): Promise<void> {
  typeInto(input("password"), password);
  if (consents && !input("consent").checked) click(input("consent"));
  pressSubmit(screen());
  await settle();
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await settle();
}

function storedTextOf(storage: Storage): string {
  return Array.from({ length: storage.length }, (_unused, index) => {
    const key = storage.key(index) ?? "";
    return `${key}=${storage.getItem(key) ?? ""}`;
  }).join("\n");
}

const submitButton = (): HTMLButtonElement =>
  requireIn<HTMLButtonElement>(root(), "button[type=submit]");
// The unsettled screen is itself a form (one button, to read the link again), so "the form" is the one with the password.
const isFormShown = (): boolean =>
  root().querySelector("input[name=password]") !== null;

describe("the token", () => {
  it("is in no address, header, cookie, storage, link, title or console line over a whole visit that fails twice and succeeds", async () => {
    await mountReady();
    await fillAndSubmit();
    await answerConfirm(503, { status: "unavailable" });
    await fillAndSubmit({ consents: false });
    await answerConfirm(200, { outcome: "go-to-login", loginUrl: LOGIN_URL });

    for (const request of network.requests) {
      expect(request.path).not.toContain(TOKEN);
      expect(request.path).not.toMatch(/[?#]/);
      expect(JSON.stringify(request.init.headers ?? {})).not.toContain(TOKEN);
      expect(request.init.method).toBe("POST");
      expect(request.init.referrerPolicy).toBe("same-origin");
      expect(request.init.credentials ?? "same-origin").toBe("same-origin");
    }
    expect(JSON.stringify(replaced)).not.toContain(TOKEN);
    expect(replaced).toEqual([LOGIN_URL]);
    expect(document.cookie).not.toContain(TOKEN);
    expect(storedTextOf(window.localStorage)).not.toContain(TOKEN);
    expect(storedTextOf(window.sessionStorage)).not.toContain(TOKEN);
    expect(document.documentElement.outerHTML).not.toContain(TOKEN);
    expect(consoleLines.join("\n")).not.toContain(TOKEN);
    expect(consoleLines.join("\n")).not.toContain(PASSWORD);
    for (const anchor of allIn<HTMLAnchorElement>(document, "a")) {
      expect(anchor.getAttribute("href")).not.toContain(TOKEN);
    }
  });

  it("is not read from the query, from a longer fragment, from another key or from a fragment the page cannot parse, and the address is cleaned anyway", async () => {
    for (const hash of [
      `#t=${TOKEN}x`,
      `#t=${TOKEN.slice(1)}`,
      `#T=${TOKEN}`,
      `#token=${TOKEN}`,
      `#t=${TOKEN}&t=${TOKEN}`,
      `# t=${TOKEN}`,
      `#/t=${TOKEN}`,
      `#t=${TOKEN}%0a`,
      `#t=${TOKEN.replace("A", "%41")}`,
    ]) {
      network = installHeldNetwork();
      await mountPage(hash);
      expect(network.requests, hash).toEqual([]);
      expect(address.hash, hash).toBe("");
      expect(textOf(), hash).toContain(confirmation.expiredBody);
      expect(textOf(), hash).not.toContain(confirmation.reopenBody);
      page?.unmount();
      page = undefined;
      document.body.replaceChildren();
    }
  });

  it("is gone from the page's memory for a retry once the link has ended: an ended page never sends it again", async () => {
    await mountReady();
    await fillAndSubmit();
    await answerConfirm(200, { outcome: "address-taken" });

    expect(isFormShown()).toBe(false);
    expect(root().querySelector("input")).toBeNull();
    await advance(60_000);
    expect(network.requests).toHaveLength(2);
  });
});

describe("a login address nobody could have meant", () => {
  const HOSTILE = [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "//acme.tenants.example/ro/account/login",
    "/ro/account/login",
    "http://acme.tenants.example/ro/account/login",
    "https://evil.example/ro/account/login",
    "https://acme.tenants.example.evil.example/ro/account/login",
    "https://tenants.example/ro/account/login",
    "https://.tenants.example/ro/account/login",
    "https://acme.tenants.example@evil.example/ro/account/login",
    "https://evil.example@acme.tenants.example/ro/account/login",
    "https://user:pass@acme.tenants.example/ro/account/login",
    "https://:secret@acme.tenants.example/ro/account/login",
    "https://user@acme.tenants.example/ro/account/login",
    "https://acme.tenants.example:444/ro/account/login",
    "https://acme.tenants.example/ro/account/login?next=https://evil.example",
    "https://acme.tenants.example/ro/account/login#x",
    "https://acme.tenants.example/ro/account/login/",
    "https://acme.tenants.example/ro/account/login%2f..",
    "https://acme.tenants.example/RO/account/login",
    "https://acme.tenants.example/ro/account/register",
    "https://acme.tenants.example/ro/../../evil",
    "https://acme.tenants.example\\@evil.example/ro/account/login",
    "https://evil.example\\.tenants.example/ro/account/login",
    "https://acme.tenants.example./ro/account/login",
    "",
    "not a url",
  ];

  it.each(HOSTILE.map((url) => [JSON.stringify(url), url] as const))(
    "%s from the confirmation is never followed: unsettled, the form gone, the password cleared",
    async (_name, loginUrl) => {
      await mountReady();
      await fillAndSubmit();

      await answerConfirm(200, { outcome: "go-to-login", loginUrl });

      expect(replaced).toEqual([]);
      expect(isFormShown()).toBe(false);
      expect(textOf()).toContain(confirmation.unsettledBody);
      expect(textOf()).not.toContain(PASSWORD);
    },
  );

  it.each(HOSTILE.map((url) => [JSON.stringify(url), url] as const))(
    "%s from the read is never followed either",
    async (_name, loginUrl) => {
      await mountPage();

      await answerRead(200, { outcome: "go-to-login", loginUrl });

      expect(replaced).toEqual([]);
    },
  );

  it.each([
    undefined,
    null,
    7,
    true,
    [],
    {},
    ["https://acme.tenants.example/ro/account/login"],
  ])(
    "a go-to-login whose address is %j is unsettled, not a blank page",
    async (loginUrl) => {
      await mountReady();
      await fillAndSubmit();
      await answerConfirm(200, { outcome: "go-to-login", loginUrl });
      expect(replaced).toEqual([]);
      expect(textOf()).toContain(confirmation.unsettledBody);
    },
  );

  it("follows an address of the one shape exactly once, and holds the form busy and still while it goes", async () => {
    await mountReady();
    await fillAndSubmit();

    await answerConfirm(200, { outcome: "go-to-login", loginUrl: LOGIN_URL });

    expect(replaced).toEqual([LOGIN_URL]);
    expect(root().querySelector("form")?.getAttribute("aria-busy")).toBe(
      "true",
    );
    pressSubmit(screen());
    await settle();
    expect(confirmRequests()).toHaveLength(1);
  });
});

describe("an answer nobody wrote", () => {
  const UNREADABLE: readonly [string, number, unknown, string?][] = [
    ["a 200 with no body", 200, undefined],
    ["a 200 that is an array", 200, []],
    ["a 200 that is a string", 200, "go-to-login"],
    ["a 200 with an outcome of another kind", 200, { outcome: "weird" }],
    ["a 200 with an outcome that is not text", 200, { outcome: 7 }],
    ["a 200 with no outcome", 200, {}],
    ["a 200 that is not JSON", 200, undefined, "<html>proxy</html>"],
    ["a 500", 500, { status: "x" }],
    ["a 502 page", 502, undefined, "<html>bad gateway</html>"],
    ["a 504", 504, undefined],
    ["a 503 with another word", 503, { status: "x" }],
    ["a 503 that is a platform page", 503, undefined, "<html>down</html>"],
  ];

  it.each(UNREADABLE)(
    "%s to a confirmation ends in unsettled, with no navigation and no form",
    async (_name, status, body, rawBody) => {
      await mountReady();
      await fillAndSubmit();

      confirmRequests()
        .at(-1)
        ?.reply({
          status,
          ...(body === undefined ? {} : { body }),
          ...(rawBody === undefined ? {} : { rawBody }),
        });
      await settle();

      expect(isFormShown()).toBe(false);
      expect(textOf()).toContain(confirmation.unsettledBody);
      expect(replaced).toEqual([]);
    },
  );

  const REFUSALS_BELOW_500 = [
    301, 400, 401, 403, 404, 405, 408, 413, 415, 422, 429, 451,
  ];

  it.each(REFUSALS_BELOW_500)(
    "a bare %i to a confirmation leaves the form, the link and the password in place, and says that the request failed",
    async (status) => {
      await mountReady();
      await fillAndSubmit();

      await answerConfirm(status);

      expect(isFormShown()).toBe(true);
      expect(input("password").value).toBe(PASSWORD);
      expect(submitButton().getAttribute("aria-busy")).toBeNull();
      expect(
        requireIn(root(), "[role=alert], [role=status]").textContent.length,
      ).toBeGreaterThan(0);
      expect(document.activeElement).not.toBe(document.body);
    },
  );

  it.each([
    [
      "a 400 with an unknown field",
      {
        status: "invalid-input",
        issues: [{ field: "hasConsented", code: "NOT_GIVEN" }],
      },
    ],
    ["a 400 with no issues", { status: "invalid-input", issues: [] }],
    [
      "a 400 whose issues is not a list",
      { status: "invalid-input", issues: "password" },
    ],
    [
      "a 400 whose issue is not an object",
      { status: "invalid-input", issues: [null, 7, "x"] },
    ],
    [
      "a 400 with a code of another field",
      {
        status: "invalid-input",
        issues: [{ field: "password", code: "NOT_GIVEN" }],
      },
    ],
  ])("%s says the request failed and loses nothing", async (_name, body) => {
    await mountReady();
    await fillAndSubmit();

    await answerConfirm(400, body);

    expect(isFormShown()).toBe(true);
    expect(input("password").value).toBe(PASSWORD);
    expect(submitButton().getAttribute("aria-busy")).toBeNull();
    expect(textOf()).toContain(roMessages.accountForm.requestFailedTitle);
  });

  const FAILED_READS: readonly [string, number, unknown, string?][] = [
    ["a 200 that is not JSON", 200, undefined, "<html></html>"],
    ["a 200 with the wrong outcome", 200, { outcome: "weird" }],
    ["a 500", 500, undefined],
    ["a 429 with another word", 429, { status: "x" }],
    ["a 301", 301, undefined],
  ];

  it.each(FAILED_READS)(
    "%s to the read is a request that failed, never an end: the link is kept and a retry is offered",
    async (_name, status, body, rawBody) => {
      await mountPage();

      readRequests()
        .at(-1)
        ?.reply({
          status,
          ...(body === undefined ? {} : { body }),
          ...(rawBody === undefined ? {} : { rawBody }),
        });
      await settle();
      expect(textOf()).toContain(roMessages.accountForm.requestFailedTitle);
      click(submitButton());
      await settle();

      expect(readRequests()).toHaveLength(2);
      expect(readRequests()[1]?.body).toEqual({ token: TOKEN });
    },
  );
});

describe("a limit with a Retry-After nobody should have sent", () => {
  it.each([
    "NaN",
    "-1",
    "0",
    "1e999",
    "9".repeat(400),
    "",
    " ",
    "Wed, 21 Oct 2015 07:28:00 GMT",
    "1.5",
    "0x10",
    "\u0661\u0662",
    "Infinity",
    "-Infinity",
  ])(
    "a 429 of %j to a confirmation leaves a page that can be read and pressed, never one that is busy for good",
    async (retryAfter) => {
      await mountReady();
      await fillAndSubmit();

      await answerConfirm(
        429,
        { status: "rate-limited" },
        { "retry-after": retryAfter },
      );

      expect(
        consoleLines.filter((line) => /error|unhandled/i.test(line)),
      ).toEqual([]);
      expect(isFormShown()).toBe(true);
      expect(submitButton().getAttribute("aria-busy")).toBeNull();
      expect(
        root().querySelector("form")?.getAttribute("aria-busy"),
      ).toBeNull();
      expect(
        requireIn(root(), "[role=alert], [role=status]").textContent.length,
      ).toBeGreaterThan(0);
      expect(input("password").value).toBe(PASSWORD);
    },
  );

  it.each([
    "NaN",
    "-1",
    "1e999",
    "9".repeat(400),
    "Wed, 21 Oct 2015 07:28:00 GMT",
  ])(
    "a 429 of %j to the read is a notice with a retry, not a blank page",
    async (retryAfter) => {
      await mountPage();

      await answerRead(
        429,
        { status: "rate-limited" },
        { "retry-after": retryAfter },
      );

      expect(
        requireIn(root(), "[role=alert], [role=status]").textContent.length,
      ).toBeGreaterThan(0);
      expect(root().querySelector("button[type=submit]")).not.toBeNull();
    },
  );
});

describe("a press that comes twice, and answers that come late", () => {
  it("sends one confirmation for two presses in one breath, and for a press while one is out", async () => {
    await mountReady();
    typeInto(input("password"), PASSWORD);
    click(input("consent"));

    pressSubmit(screen());
    pressSubmit(screen());
    await settle();
    pressSubmit(screen());
    await settle();

    expect(confirmRequests()).toHaveLength(1);
  });

  it("sends one confirmation when the form's own submit event comes twice (a script, or assistive technology)", async () => {
    await mountReady();
    typeInto(input("password"), PASSWORD);
    click(input("consent"));
    const form = requireIn<HTMLFormElement>(root(), "form");

    act(() => {
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
    await settle();

    expect(confirmRequests()).toHaveLength(1);
  });

  it("does not change the fields while a confirmation is out, so the answer is about what was sent", async () => {
    await mountReady();
    await fillAndSubmit();

    typeInto(input("password"), `${PASSWORD} changed`);
    click(input("consent"));

    expect(confirmRequests()[0]?.body.password).toBe(PASSWORD);
    expect(input("password").value).toBe(PASSWORD);
    expect(input("consent").checked).toBe(true);
  });

  it("shows nothing of an answer to the first of two reads once the second has been asked", async () => {
    await mountPage();
    await answerRead(500);
    click(submitButton());
    await settle();
    readRequests()[1]?.reply({ status: 200, body: SUMMARY });
    await settle();
    readRequests()[0]?.reply({
      status: 200,
      body: { outcome: "link-expired" },
    });
    await settle();

    expect(isFormShown()).toBe(true);
    expect(textOf()).toContain(SUMMARY.displayName);
  });

  it("a read that answers after the confirmation was pressed replaces nothing (the older read is dropped)", async () => {
    await mountReady();
    const [firstRead] = readRequests();
    await fillAndSubmit();

    firstRead?.reply({ status: 200, body: { outcome: "link-expired" } });
    await settle();
    expect(isFormShown()).toBe(true);
    await answerConfirm(200, { outcome: "go-to-login", loginUrl: LOGIN_URL });

    expect(replaced).toEqual([LOGIN_URL]);
  });
});

describe("the waits are above the routes' own worst cases and below a person's patience", () => {
  it("holds the read's limit above the read route's 8 s and the confirmation's above its function limit", async () => {
    const confirmRoute = await import("@/app/api/signup/verify/confirm/route");
    expect(READ_TIMEOUT_MS).toBeGreaterThan(8_000);
    expect(READ_TIMEOUT_MS).toBeLessThanOrEqual(30_000);
    expect(CONFIRM_TIMEOUT_MS).toBeGreaterThan(confirmRoute.maxDuration * 1000);
    expect(CONFIRM_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
  });

  it("is still waiting for the read at 14 s and for the confirmation at 34 s, in the page's own terms", async () => {
    await mountReady();
    await fillAndSubmit();

    await advance(34_000);

    expect(isFormShown()).toBe(true);
    expect(submitButton().getAttribute("aria-busy")).toBe("true");
  });
});

describe("what the hook keeps once the page is over", () => {
  async function mountHook() {
    const { useSignUpConfirmation } = await import(
      "@/signup/use-sign-up-confirmation"
    );
    const seen: {
      current: ReturnType<typeof useSignUpConfirmation> | undefined;
    } = { current: undefined };
    function Probe() {
      seen.current = useSignUpConfirmation({
        tenantApex: APEX,
        termsVersion: TERMS,
      });
      return null;
    }
    arriveAt(`#t=${TOKEN}`);
    page = mountInCatalogue(createElement(Probe));
    await settle();
    return seen;
  }
  const hook = (seen: { current: unknown }) =>
    seen.current as Awaited<ReturnType<typeof mountHook>>["current"] & object;

  it.each([
    ["the link has ended", { status: 200, body: { outcome: "link-expired" } }],
    [
      "the address went to someone else",
      { status: 200, body: { outcome: "address-taken" } },
    ],
    [
      "the person is sent to the login",
      { status: 200, body: { outcome: "go-to-login", loginUrl: LOGIN_URL } },
    ],
  ] as const)(
    "when %s, the password is gone and the token is never sent again",
    async (_name, answer) => {
      const seen = await mountHook();
      await answerRead(200, SUMMARY);
      act(() => {
        hook(seen).editPassword(PASSWORD);
      });
      act(() => {
        hook(seen).toggleConsent();
      });
      act(() => {
        hook(seen).submit();
      });
      await settle();
      expect(confirmRequests()).toHaveLength(1);

      await answerConfirm(
        answer.status,
        "body" in answer ? answer.body : undefined,
      );

      expect(hook(seen).password).toBe("");
      const asked = network.requests.length;
      act(() => {
        hook(seen).retryRead();
      });
      act(() => {
        hook(seen).submit();
      });
      await settle();
      expect(network.requests).toHaveLength(asked);
    },
  );

  it("keeps the password for an answer that leaves the link usable, so a retry needs no retyping", async () => {
    const seen = await mountHook();
    await answerRead(200, SUMMARY);
    act(() => {
      hook(seen).editPassword(PASSWORD);
    });
    act(() => {
      hook(seen).toggleConsent();
    });
    act(() => {
      hook(seen).submit();
    });
    await settle();

    await answerConfirm(503, { status: "unavailable" });

    expect(hook(seen).password).toBe(PASSWORD);
    expect(hook(seen).isBusy).toBe(false);
  });
});

describe("the waits, to the millisecond", () => {
  it("gives up on the read at exactly the read's limit, and a millisecond earlier does not", async () => {
    await mountPage();

    await advance(READ_TIMEOUT_MS - 1);
    expect(textOf()).toContain(confirmation.reading);
    await advance(1);

    expect(textOf()).not.toContain(confirmation.reading);
    expect(textOf()).toContain(roMessages.accountForm.requestFailedTitle);
    expect(readRequests()[0]?.init.signal?.aborted).toBe(true);
  });

  it("gives up on the confirmation at exactly its limit as unsettled and a millisecond earlier waits on", async () => {
    await mountReady();
    await fillAndSubmit();

    await advance(CONFIRM_TIMEOUT_MS - 1);
    expect(submitButton().getAttribute("aria-busy")).toBe("true");
    await advance(1);

    expect(isFormShown()).toBe(false);
    expect(textOf()).toContain(confirmation.unsettledBody);
    expect(confirmRequests()[0]?.init.signal?.aborted).toBe(true);
  });

  it("is not moved by a connection that answers the very tick after the limit", async () => {
    await mountReady();
    await fillAndSubmit();
    await advance(CONFIRM_TIMEOUT_MS);

    await answerConfirm(200, { outcome: "go-to-login", loginUrl: LOGIN_URL });

    expect(replaced).toEqual([]);
    expect(textOf()).toContain(confirmation.unsettledBody);
  });

  it("is unsettled, not a failure that changed nothing, for a connection that drops after the press", async () => {
    await mountReady();
    await fillAndSubmit();

    confirmRequests().at(-1)?.drop();
    await settle();

    expect(textOf()).toContain(confirmation.unsettledBody);
    expect(textOf()).not.toContain(roMessages.accountForm.requestFailedTitle);
  });

  it("after a try-again, a 503 unavailable is unsettled: the first batch may still commit", async () => {
    await mountReady();
    await fillAndSubmit();
    await answerConfirm(200, { outcome: "try-again" });
    expect(textOf()).toContain(confirmation.tryAgainTitle);

    pressSubmit(screen());
    await settle();
    await answerConfirm(503, { status: "unavailable" });

    expect(isFormShown()).toBe(false);
    expect(textOf()).toContain(confirmation.unsettledBody);
  });
});

describe("the password at the edges of the rule", () => {
  const sendsFor = async (password: string): Promise<boolean> => {
    typeInto(input("password"), password);
    if (!input("consent").checked) click(input("consent"));
    const before = confirmRequests().length;
    pressSubmit(screen());
    await settle();
    return confirmRequests().length > before;
  };

  it.each([
    ["eleven characters", "a".repeat(11), false],
    ["twelve characters", "a".repeat(12), true],
    ["twelve spaces", " ".repeat(12), true],
    ["the maximum, 128 characters", "a".repeat(128), true],
    ["129 characters", "a".repeat(129), false],
    ["twelve astral characters (24 units)", "\u{1f600}".repeat(12), true],
    ["eleven astral characters", "\u{1f600}".repeat(11), false],
    ["128 astral characters", "\u{1f600}".repeat(128), true],
    ["129 astral characters", "\u{1f600}".repeat(129), false],
    ["a short run that NFKC makes long (one U+FDFA)", "\ufdfa", true],
    [
      "a long run that NFKC makes longer than the maximum",
      "\ufdfa".repeat(8),
      false,
    ],
    ["twelve combining sequences", "e\u0301".repeat(12), true],
    ["fullwidth letters that fold to twelve", "\uff41".repeat(12), true],
  ])(
    "%s is sent exactly when the rule accepts it",
    async (_name, password, isSent) => {
      await mountReady();

      expect(await sendsFor(password)).toBe(isSent);
      if (isSent) expect(confirmRequests()[0]?.body.password).toBe(password);
    },
  );

  it("sends the password as typed: with its spaces, unfolded, and never trimmed", async () => {
    await mountReady();
    const typed = "  \u212b spaced pass  ";

    await sendsFor(typed);

    expect(confirmRequests()[0]?.body.password).toBe(typed);
  });

  it("holds the field's own word for each refusal, takes it back on the next keystroke, and sends nothing for any of them", async () => {
    await mountReady();

    await sendsFor("");
    expect(requireIn(root(), "[role=alert]").textContent).toContain(
      roMessages.accountFieldErrors.passwordRequired,
    );
    typeInto(input("password"), "short");
    expect(root().querySelector("[role=alert]")).toBeNull();
    await sendsFor("short");
    expect(textOf()).toContain(
      roMessages.accountFieldErrors.passwordTooShort.replace(
        "{min, number}",
        "12",
      ),
    );

    expect(confirmRequests()).toHaveLength(0);
    expect(document.activeElement).toBe(input("password"));
  });

  it("does not show the password in the page text, in a title, or beside a 'saved' sentence, and is a password field", async () => {
    await mountReady();
    expect(input("password").type).toBe("password");
    expect(input("password").getAttribute("autocomplete")).toBe("new-password");
    await fillAndSubmit();
    await answerConfirm(400, {
      status: "invalid-input",
      issues: [{ field: "password", code: "PASSWORD_BREACHED" }],
    });

    expect(document.body.textContent).not.toContain(PASSWORD);
    expect(document.title).not.toContain(PASSWORD);
    expect(textOf()).toContain(roMessages.accountFieldErrors.passwordBreached);
    expect(document.activeElement).toBe(input("password"));
  });
});

describe("the password's visibility control and a pasted password", () => {
  const toggleNamed = (name: string): HTMLButtonElement =>
    requireIn<HTMLButtonElement>(root(), `button[aria-label="${name}"]`);
  const toggle = (): HTMLButtonElement =>
    toggleNamed(roMessages.accountForm.showPasswordName);

  it("shows and hides the typed text without sending anything, losing the value or moving the answer's focus", async () => {
    await mountReady();
    typeInto(input("password"), PASSWORD);
    click(toggle());

    expect(input("password").type).toBe("text");
    expect(input("password").value).toBe(PASSWORD);
    expect(
      toggleNamed(roMessages.accountForm.hidePasswordName).getAttribute("type"),
    ).toBe("button");
    click(toggleNamed(roMessages.accountForm.hidePasswordName));
    expect(input("password").type).toBe("password");
    expect(input("password").value).toBe(PASSWORD);
    expect(confirmRequests()).toHaveLength(0);
  });

  it("keeps its state across a refused answer, and the control still does not submit", async () => {
    await mountReady();
    click(toggle());
    await fillAndSubmit();
    await answerConfirm(400, {
      status: "invalid-input",
      issues: [{ field: "password", code: "PASSWORD_BREACHED" }],
    });

    click(toggleNamed(roMessages.accountForm.hidePasswordName));

    expect(input("password").value).toBe(PASSWORD);
    expect(confirmRequests()).toHaveLength(1);
  });

  it("sends a pasted value exactly as pasted: with a trailing newline stripped by the field, an inner tab kept, and no trim", async () => {
    await mountReady();
    const pasted = "\tpasted phrase\twith tabs and  spaces ";
    const field = input("password");

    act(() => {
      field.dispatchEvent(
        new ClipboardEvent("paste", { bubbles: true, cancelable: true }),
      );
    });
    typeInto(field, pasted);
    click(input("consent"));
    pressSubmit(screen());
    await settle();

    expect(confirmRequests()[0]?.body.password).toBe(pasted);
  });

  it("does not hold the password in the page after a go-to-login, in the field or in the document", async () => {
    await mountReady();
    await fillAndSubmit();

    await answerConfirm(200, { outcome: "go-to-login", loginUrl: LOGIN_URL });

    expect(document.documentElement.outerHTML).not.toContain(PASSWORD);
  });
});

describe("no state the person cannot read, and where focus is", () => {
  it.each([
    ["the read is out", () => Promise.resolve()],
    ["the read was a failure", async () => answerRead(500)],
    [
      "the read said the link is gone",
      async () => answerRead(200, { outcome: "link-expired" }),
    ],
    [
      "the read said the address was taken",
      async () => answerRead(200, { outcome: "address-taken" }),
    ],
  ])(
    "when %s, the page says something in words and offers a way on or a way out",
    async (_name, arrange) => {
      await mountPage();
      await arrange();

      expect(textOf().trim().length).toBeGreaterThan(20);
      const hasWayOn =
        root().querySelector("button[type=submit], a[href]") !== null;
      const isReading =
        textOf().includes(confirmation.reading) &&
        root().querySelector("[role=status]") !== null;
      expect(hasWayOn || isReading).toBe(true);
    },
  );

  it.each([
    [429, { status: "rate-limited" }],
    [503, { status: "unavailable" }],
    [409, { status: "terms-changed", consentVersion: "terms-2.0" }],
    [200, { outcome: "try-again" }],
    [
      400,
      {
        status: "invalid-input",
        issues: [{ field: "password", code: "PASSWORD_BREACHED" }],
      },
    ],
    [
      400,
      {
        status: "invalid-input",
        issues: [{ field: "consent", code: "NOT_GIVEN" }],
      },
    ],
  ] as const)(
    "after a %i answer %j, focus is on something inside the form and the button is not busy",
    async (status, body) => {
      await mountReady();
      await fillAndSubmit();

      await answerConfirm(
        status,
        body,
        status === 429 ? { "retry-after": "30" } : undefined,
      );

      expect(root().contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(requireIn(root(), "form"));
      expect(submitButton().getAttribute("aria-busy")).toBeNull();
    },
  );

  it("moves focus to the heading of an ended page, and does so again for each ending", async () => {
    await mountReady();
    await fillAndSubmit();
    await answerConfirm(200, { outcome: "link-expired" });

    expect(document.activeElement?.tagName).toBe("H1");
    expect(document.activeElement?.textContent).toBe(
      roMessages.accountReset.linkInvalidTitle,
    );
  });

  it("does not move focus while the person types, whatever came before", async () => {
    await mountReady();
    await fillAndSubmit();
    await answerConfirm(503, { status: "unavailable" });
    const noticeFocus = document.activeElement;

    typeInto(input("password"), `${PASSWORD}!`);

    expect(document.activeElement).toBe(noticeFocus);
  });

  it("asks at once to open the mail's link again for an address that holds no fragment, with the way to begin again, and no request", async () => {
    await mountPage("");

    expect(network.requests).toEqual([]);
    const begin = requireIn<HTMLAnchorElement>(root(), "a[href]");
    expect(begin.getAttribute("href")).toBe("/ro/signup");
    expect(document.activeElement?.tagName).toBe("H1");
  });

  it("is the same after a reload as for an address that never held a link: the token left the address, so the page asks for the mail's link to be opened again", async () => {
    await mountReady();
    expect(address.hash).toBe("");
    page?.unmount();
    page = undefined;
    document.body.replaceChildren();
    network = installHeldNetwork();

    await mountPage(address.hash);

    expect(network.requests).toEqual([]);
    expect(textOf()).toContain(confirmation.reopenBody);
    expect(textOf()).not.toContain(confirmation.expiredBody);
  });
});

describe("the address the page may follow, over generated text", () => {
  const SHAPE = new RegExp(
    `^https://[a-z0-9-]+(\\.[a-z0-9-]+)*\\.${APEX.replaceAll(".", "\\.")}/[a-z]{2}/account/login$`,
  );
  const pieces = fc.constantFrom(
    "https://",
    "http://",
    "//",
    "acme",
    "evil",
    ".",
    "@",
    ":",
    "443",
    "/",
    "\\",
    "?",
    "#",
    "%2e",
    "%2f",
    "%40",
    "ro",
    "ru",
    "account",
    "login",
    APEX,
    `.${APEX}`,
    " ",
    "\t",
    "\u0000",
    "\u3002",
    "\uff0e",
    "\u2024",
    "[::1]",
    "..",
    "x",
    "-",
  );

  it("is followed only when it is https, under the apex, plain, and the account login's path, and is then exactly the parsed address", () => {
    fc.assert(
      fc.property(
        fc
          .array(pieces, { minLength: 1, maxLength: 12 })
          .map((parts) => parts.join("")),
        (raw) => {
          const followed = followableLoginUrl(raw, APEX);
          if (followed === undefined) return;
          const url = new URL(followed);
          expect(followed).toBe(url.href);
          expect(followed).toMatch(SHAPE);
          expect(url.hostname.endsWith(`.${APEX}`)).toBe(true);
          expect([
            url.port,
            url.username,
            url.password,
            url.search,
            url.hash,
          ]).toEqual(["", "", "", "", ""]);
        },
      ),
      { numRuns: 3000 },
    );
  });

  it("is never a navigation for any status and body, for a confirmation or a read, unless the address passes the same test", () => {
    const body = fc.oneof(
      fc.constant(undefined),
      fc.jsonValue(),
      fc.record({
        outcome: fc.string(),
        loginUrl: fc.string(),
        status: fc.string(),
      }),
    );
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 599 }),
        body,
        fc.option(fc.string(), { nil: null }),
        (status, answerBody, retryAfter) => {
          for (const resolve of [resolutionOfConfirmation, resolutionOfRead]) {
            const resolution = resolve(
              { status, retryAfter, body: answerBody },
              { tenantApex: APEX, hasAttempted: false, nowMs: 0 },
            );
            if (resolution.kind === "go-to-login") {
              expect(followableLoginUrl(resolution.loginUrl, APEX)).toBe(
                resolution.loginUrl,
              );
              expect(status).toBe(200);
            }
          }
        },
      ),
      { numRuns: 2000 },
    );
  });
});
