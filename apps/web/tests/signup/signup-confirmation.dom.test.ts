// @vitest-environment happy-dom
import { act, createElement, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as confirmRoute from "@/app/api/signup/verify/confirm/route";
import {
  CONFIRM_TIMEOUT_MS,
  READ_TIMEOUT_MS,
} from "@/signup/signup-confirmation-feedback";

import roMessages from "../../src/messages/ro.json";
import {
  advance,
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
 * M23 W5-S5, plan D8, D9 and section 10: the confirmation page as a person meets it. The token leaves the address at
 * once and travels only in the body of the two requests; every state says something; every notice takes focus; a
 * confirmation whose outcome nobody can tell is never told as a failure that changed nothing; a late answer replaces
 * nothing newer. The network is held, so every answer comes when the test says.
 */

const copy = roMessages.signUp;
const confirmation = copy.confirmation;
const form = roMessages.accountForm;

/** The bold lead of the limit sentence, as the catalogue words it. */
const RATE_LIMITED_LEAD =
  /^<strong>(.*?)<\/strong>/.exec(
    roMessages.accountForm.rateLimitedFallback,
  )?.[1] ?? "";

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
let replaceState: ReturnType<typeof vi.spyOn>;

function arriveAt(hash: string): void {
  const address = { hash, pathname: PATH, search: "", replace: vi.fn() };
  address.replace.mockImplementation((url: string) => replaced.push(url));
  vi.stubGlobal("location", address);
  replaceState = vi
    .spyOn(window.history, "replaceState")
    .mockImplementation(() => {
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

const textOf = (): string => page?.container.textContent ?? "";
const requestsTo = (path: string): HeldRequest[] =>
  network.requests.filter((request) => request.path === path);
const readRequests = () => requestsTo("/api/signup/verify/read");
const confirmRequests = () => requestsTo("/api/signup/verify/confirm");

async function answerRead(
  status: number,
  body?: unknown,
  index = readRequests().length - 1,
): Promise<void> {
  readRequests()[index]?.reply({
    status,
    ...(body === undefined ? {} : { body }),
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

async function mountReady(): Promise<MountedScreen> {
  const screen = await mountPage();
  await answerRead(200, SUMMARY);
  return screen;
}

const input = (name: string): HTMLInputElement =>
  requireIn<HTMLInputElement>(requireOnPage(), `input[name=${name}]`);
function requireOnPage(): HTMLElement {
  if (page === undefined) throw new Error("nothing is mounted");
  return page.container;
}

async function fillAndSubmit({
  password = PASSWORD,
  consents = true,
} = {}): Promise<void> {
  typeInto(input("password"), password);
  if (consents && !input("consent").checked) click(input("consent"));
  pressSubmit(requireOnPageScreen());
  await settle();
}
function requireOnPageScreen(): MountedScreen {
  if (page === undefined) throw new Error("nothing is mounted");
  return page;
}

describe("the token", () => {
  it("leaves the address before any request, once, and travels only in the two bodies", async () => {
    await mountPage();

    expect(replaceState).toHaveBeenCalledWith(null, "", PATH);
    expect(readRequests()).toHaveLength(1);
    expect(readRequests()[0]?.body).toEqual({ token: TOKEN });
    expect(readRequests()[0]?.init.referrerPolicy).toBe("same-origin");
    expect(JSON.stringify(replaceState.mock.calls)).not.toContain(TOKEN);
    expect(document.documentElement.outerHTML).not.toContain(TOKEN);
    expect(document.title).not.toContain(TOKEN);
  });

  it("asks nothing when the address held no token, and says to open the mail's link again, under the page's own title", async () => {
    await mountPage("");

    expect(network.requests).toEqual([]);
    expect(document.querySelector("h1")?.textContent).toBe(confirmation.title);
    expect(textOf()).toContain(confirmation.reopenBody);
    expect(textOf()).toContain(copy.startAgain);
    expect(textOf()).not.toContain(confirmation.expiredBody);
    expect(textOf()).not.toContain(roMessages.accountReset.linkInvalidTitle);
  });

  it("asks nothing when the fragment is not a token, and says the link is not complete: opening it again mends nothing", async () => {
    await mountPage("#t=short");

    expect(network.requests).toEqual([]);
    expect(textOf()).toContain(confirmation.expiredBody);
    expect(textOf()).not.toContain(confirmation.reopenBody);
  });

  it("changes its words when a damaged link is opened in the tab that held none", async () => {
    await mountPage("");
    expect(textOf()).toContain(confirmation.reopenBody);

    await act(async () => {
      window.location.hash = "#t=short";
      window.dispatchEvent(new Event("hashchange"));
      await Promise.resolve();
    });

    expect(textOf()).toContain(confirmation.expiredBody);
    expect(textOf()).not.toContain(confirmation.reopenBody);
    expect(network.requests).toEqual([]);
  });

  it("is sent with the confirmation, and never again once the link has ended", async () => {
    await mountReady();
    await fillAndSubmit();

    expect(confirmRequests()[0]?.body).toEqual({
      token: TOKEN,
      password: PASSWORD,
      hasConsented: true,
      consentVersion: TERMS,
    });
    await answerConfirm(200, { outcome: "link-expired" });

    expect(requireOnPage().querySelector("form")).toBeNull();
    expect(network.requests).toHaveLength(2);
  });
});

describe("while the link is being read", () => {
  it("says so in a live region, and shows no form", async () => {
    await mountPage();

    expect(requireIn(requireOnPage(), "[role=status]").textContent).toBe(
      confirmation.reading,
    );
    expect(requireOnPage().querySelector("input")).toBeNull();
  });

  it("shows the company, the address the mail went to and the host, under the approved labels", async () => {
    await mountReady();

    const text = textOf();
    for (const shown of [
      copy.companyName.label,
      SUMMARY.displayName,
      copy.email.label,
      SUMMARY.email,
      copy.subdomain.label,
      SUMMARY.host,
      confirmation.title,
      confirmation.lead,
      confirmation.consent.label,
      confirmation.submit,
    ]) {
      expect(text).toContain(shown);
    }
    expect(input("password").autocomplete).toBe("new-password");
    expect(document.body.textContent).not.toMatch(/lemnaria/i);
  });
});

describe("what the read can come to", () => {
  it.each([
    [
      "an expired link",
      { outcome: "link-expired" },
      roMessages.accountReset.linkInvalidTitle,
      confirmation.expiredBody,
    ],
    [
      "an address that was taken",
      { outcome: "address-taken" },
      confirmation.takenTitle,
      confirmation.takenBody,
    ],
  ])(
    "%s ends the page, with the way to begin again",
    async (_name, body, title, sentence) => {
      await mountPage();
      await answerRead(200, body);

      expect(textOf()).toContain(title);
      expect(textOf()).toContain(sentence);
      const again = requireIn<HTMLAnchorElement>(requireOnPage(), "a");
      expect(again.textContent).toBe(copy.startAgain);
      expect(again.getAttribute("href")).toBe("/ro/signup");
      expect(document.activeElement?.tagName).toBe("H1");
    },
  );

  it("a consumed link goes to its login address at once, with no screen of its own", async () => {
    await mountPage();
    await answerRead(200, { outcome: "go-to-login", loginUrl: LOGIN_URL });

    expect(replaced).toEqual([LOGIN_URL]);
    expect(textOf()).toContain(confirmation.reading);
  });

  it.each([
    ["http", `http://acme.${APEX}/ro/account/login`],
    ["another host", "https://evil.example/ro/account/login"],
    ["the apex itself", `https://${APEX}/ro/account/login`],
    [
      "a host that only ends like the apex",
      `https://acme.x${APEX}/ro/account/login`,
    ],
    ["a port", `https://acme.${APEX}:8443/ro/account/login`],
    ["credentials", `https://u:p@acme.${APEX}/ro/account/login`],
    ["a query", `https://acme.${APEX}/ro/account/login?next=/x`],
    ["another path", `https://acme.${APEX}/ro/staff`],
    ["something that is no address", "not an address"],
  ])("never follows an address with %s", async (_name, loginUrl) => {
    await mountPage();
    await answerRead(200, { outcome: "go-to-login", loginUrl });

    expect(replaced).toEqual([]);
    expect(textOf()).toContain(confirmation.unsettledTitle);
  });

  it.each([
    [
      429,
      { status: "rate-limited" },
      { "retry-after": "1800" },
      RATE_LIMITED_LEAD,
    ],
    [503, { status: "unavailable" }, undefined, form.unavailableTitle],
    [200, { outcome: "something-new" }, undefined, form.requestFailedTitle],
    [400, { status: "invalid-request" }, undefined, form.requestFailedTitle],
    [500, undefined, undefined, form.requestFailedTitle],
  ] as const)(
    "a %i answer is a notice that takes focus, with a way to ask again that keeps the token",
    async (status, body, headers, words) => {
      await mountPage();
      readRequests()[0]?.reply({
        status,
        ...(body === undefined ? {} : { body }),
        ...(headers === undefined ? {} : { headers }),
      });
      await settle();

      expect(textOf()).toContain(words);
      expect(document.activeElement?.getAttribute("role")).toMatch(
        /alert|status/,
      );
      expect(requireOnPage().contains(document.activeElement)).toBe(true);
      const retry = requireIn<HTMLButtonElement>(
        requireOnPage(),
        "button[type=submit]",
      );
      expect(retry.textContent).toBe(form.retry);

      click(retry);
      await settle();
      expect(readRequests()).toHaveLength(2);
      expect(readRequests()[1]?.body).toEqual({ token: TOKEN });
    },
  );

  it("a read that does not come back is a connection that dropped, and asks again on request", async () => {
    await mountPage();
    readRequests()[0]?.drop();
    await settle();

    expect(textOf()).toContain(form.offlineTitle);
    expect(document.activeElement?.textContent).toContain(form.offlineTitle);
  });

  it("gives up on a read past the route's own worst case, and does not say the connection dropped", async () => {
    await mountPage();
    await advance(READ_TIMEOUT_MS);

    expect(textOf()).toContain(form.requestFailedTitle);
    expect(textOf()).not.toContain(form.offlineTitle);
    expect(requireIn(requireOnPage(), "button[type=submit]").textContent).toBe(
      form.retry,
    );
  });

  it("shows only the newer answer when the retry is pressed twice before the page has drawn the first", async () => {
    await mountPage();
    await answerRead(500);
    const retry = requireIn<HTMLButtonElement>(
      requireOnPage(),
      "button[type=submit]",
    );

    act(() => {
      retry.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
      retry.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    });
    await settle();
    expect(readRequests()).toHaveLength(3);

    await answerRead(200, SUMMARY, 2);
    await answerRead(200, { outcome: "link-expired" }, 1);

    expect(textOf()).toContain(SUMMARY.displayName);
    expect(textOf()).not.toContain(confirmation.expiredBody);
  });

  it("is not replaced by a late answer: one that came after the page gave up, or after a newer read", async () => {
    await mountPage();
    await advance(READ_TIMEOUT_MS);
    click(requireIn(requireOnPage(), "button[type=submit]"));
    await settle();
    await answerRead(200, SUMMARY, 1);
    expect(textOf()).toContain(SUMMARY.displayName);

    await answerRead(200, { outcome: "link-expired" }, 0);

    expect(textOf()).toContain(SUMMARY.displayName);
    expect(textOf()).not.toContain(confirmation.expiredBody);
  });
});

describe("where focus is when the form appears", () => {
  it("is in the password, on the first load and again after a retry", async () => {
    await mountReady();
    expect(document.activeElement).toBe(input("password"));

    page?.unmount();
    document.body.replaceChildren();
    await mountPage();
    await answerRead(500);
    click(requireIn(requireOnPage(), "button[type=submit]"));
    await settle();
    await answerRead(200, SUMMARY);

    expect(document.activeElement).toBe(input("password"));
  });
});

describe("the fields while a confirmation is out", () => {
  it("hold what was sent, so that an answer is never shown beside something else", async () => {
    await mountReady();
    await fillAndSubmit();

    typeInto(input("password"), "another phrase entirely 9082");
    click(input("consent"));
    await settle();

    expect(input("password").value).toBe(PASSWORD);
    expect(input("consent").checked).toBe(true);

    await answerConfirm(400, {
      status: "invalid-input",
      issues: [{ field: "password", code: "PASSWORD_BREACHED" }],
    });
    expect(input("password").value).toBe(PASSWORD);
    typeInto(input("password"), "another phrase entirely 9082");
    expect(input("password").value).toBe("another phrase entirely 9082");
  });
});

describe("what the page asks before it sends", () => {
  it("refuses an empty password beside the field, sends nothing, and moves focus there", async () => {
    await mountReady();

    await fillAndSubmit({ password: "" });

    expect(confirmRequests()).toEqual([]);
    expect(textOf()).toContain(roMessages.accountFieldErrors.passwordRequired);
    expect(document.activeElement).toBe(input("password"));
  });

  it("refuses terms that were not accepted beside the box, sends nothing, and moves focus there", async () => {
    await mountReady();

    await fillAndSubmit({ consents: false });

    expect(confirmRequests()).toEqual([]);
    expect(textOf()).toContain(confirmation.errors.consentNotGiven);
    expect(document.activeElement).toBe(input("consent"));
  });

  it("takes the refusal back when the person mends what it was about", async () => {
    await mountReady();
    await fillAndSubmit({ consents: false });

    click(input("consent"));

    expect(textOf()).not.toContain(confirmation.errors.consentNotGiven);
  });
});

describe("the confirmation", () => {
  it("is busy while it is out, then follows the login address and stays busy until the page is gone", async () => {
    await mountReady();
    await fillAndSubmit();

    const button = requireIn<HTMLButtonElement>(
      requireOnPage(),
      "button[type=submit]",
    );
    expect(button.textContent).toBe(confirmation.submitting);
    expect(button.getAttribute("aria-busy")).toBe("true");

    await answerConfirm(200, { outcome: "go-to-login", loginUrl: LOGIN_URL });

    expect(replaced).toEqual([LOGIN_URL]);
    expect(button.textContent).toBe(confirmation.submitting);
    expect(textOf()).not.toMatch(/salvat|saved/i);
  });

  it("sends once however often the button is pressed while it is out", async () => {
    await mountReady();
    await fillAndSubmit();

    pressSubmit(requireOnPageScreen());
    pressSubmit(requireOnPageScreen());
    await settle();

    expect(confirmRequests()).toHaveLength(1);
  });

  it.each([
    [
      "a breached password",
      400,
      {
        status: "invalid-input",
        issues: [{ field: "password", code: "PASSWORD_BREACHED" }],
      },
      roMessages.accountFieldErrors.passwordBreached,
      "password",
    ],
    [
      "a password that is the address",
      400,
      {
        status: "invalid-input",
        issues: [{ field: "password", code: "PASSWORD_IS_EMAIL" }],
      },
      roMessages.accountFieldErrors.passwordIsEmail,
      "password",
    ],
    [
      "terms refused by the server",
      400,
      {
        status: "invalid-input",
        issues: [{ field: "consent", code: "NOT_GIVEN" }],
      },
      confirmation.errors.consentNotGiven,
      "consent",
    ],
  ])(
    "%s is said beside its field, keeps the token and the form, and takes focus",
    async (_name, status, body, sentence, fieldName) => {
      await mountReady();
      await fillAndSubmit();
      await answerConfirm(status, body);

      expect(textOf()).toContain(sentence);
      expect(document.activeElement).toBe(input(fieldName));
      expect(input("password").value).toBe(PASSWORD);

      await fillAndSubmit();
      expect(confirmRequests()).toHaveLength(2);
      expect(confirmRequests()[1]?.body.token).toBe(TOKEN);
    },
  );

  it("a limit is a notice that takes focus and keeps what was typed", async () => {
    await mountReady();
    await fillAndSubmit();
    await answerConfirm(
      429,
      { status: "rate-limited" },
      { "retry-after": "1800" },
    );

    expect(textOf()).toContain(RATE_LIMITED_LEAD);
    expect(document.activeElement?.getAttribute("role")).toMatch(
      /status|alert/,
    );
    expect(input("password").value).toBe(PASSWORD);
  });

  it("a service that was not there says nothing was changed, and offers the same button again", async () => {
    await mountReady();
    await fillAndSubmit();
    await answerConfirm(503, { status: "unavailable" });

    expect(textOf()).toContain(form.unavailableBody);
    expect(requireIn(requireOnPage(), "button[type=submit]").textContent).toBe(
      form.retry,
    );
  });

  it("try-again keeps the form and the token, and never says that nothing was made", async () => {
    await mountReady();
    await fillAndSubmit();
    await answerConfirm(200, { outcome: "try-again" });

    expect(textOf()).toContain(confirmation.tryAgainTitle);
    expect(textOf()).toContain(confirmation.tryAgainBody);
    expect(textOf()).not.toContain(form.unavailableBody);
    expect(document.activeElement?.textContent).toContain(
      confirmation.tryAgainTitle,
    );
  });

  it("after a try-again, a service that was not there is told as unsettled, never as nothing changed", async () => {
    await mountReady();
    await fillAndSubmit();
    await answerConfirm(200, { outcome: "try-again" });

    await fillAndSubmit();
    await answerConfirm(503, { status: "unavailable" });

    expect(textOf()).toContain(confirmation.unsettledTitle);
    expect(textOf()).not.toContain(form.unavailableBody);
  });

  it.each([
    [
      "an address taken in the meantime",
      { outcome: "address-taken" },
      confirmation.takenTitle,
    ],
    [
      "a link that ended in the meantime",
      { outcome: "link-expired" },
      roMessages.accountReset.linkInvalidTitle,
    ],
  ])(
    "%s ends the page with the way to begin again",
    async (_name, body, title) => {
      await mountReady();
      await fillAndSubmit();
      await answerConfirm(200, body);

      expect(textOf()).toContain(title);
      expect(
        requireIn<HTMLAnchorElement>(requireOnPage(), "a").getAttribute("href"),
      ).toBe("/ro/signup");
      expect(requireOnPage().querySelector("input")).toBeNull();
    },
  );
});

describe("an outcome nobody can tell is unsettled, and never a failure that changed nothing", () => {
  const UNKNOWN: readonly [string, () => Promise<void>][] = [
    ["a 503 unsettled", () => answerConfirm(503, { status: "unsettled" })],
    ["a 500", () => answerConfirm(500)],
    ["a 502 that is no JSON", () => answerConfirm(502)],
    [
      "a 200 of no word the page knows",
      () => answerConfirm(200, { outcome: "new" }),
    ],
    [
      "a 200 that names an address the page will not follow",
      () =>
        answerConfirm(200, {
          outcome: "go-to-login",
          loginUrl: "https://evil.example/ro/account/login",
        }),
    ],
    [
      "a connection that dropped",
      async () => {
        confirmRequests().at(-1)?.drop();
        await settle();
      },
    ],
    [
      "no answer within the route's worst case",
      async () => {
        await advance(CONFIRM_TIMEOUT_MS);
      },
    ],
  ];

  it.each(UNKNOWN)("%s", async (_name, arrange) => {
    await mountReady();
    await fillAndSubmit();
    await arrange();

    expect(textOf()).toContain(confirmation.unsettledTitle);
    expect(textOf()).toContain(confirmation.unsettledBody);
    for (const never of [
      form.unavailableBody,
      form.offlineBody,
      form.requestFailedBody,
      confirmation.tryAgainBody,
    ]) {
      expect(textOf()).not.toContain(never);
    }
    expect(requireOnPage().querySelector("input")).toBeNull();
    expect(replaced).toEqual([]);
    expect(document.activeElement?.tagName).toBe("H1");
  });

  it("is not undone by an answer that comes after the page gave up", async () => {
    await mountReady();
    await fillAndSubmit();
    await advance(CONFIRM_TIMEOUT_MS);

    await answerConfirm(200, { outcome: "go-to-login", loginUrl: LOGIN_URL });

    expect(textOf()).toContain(confirmation.unsettledTitle);
    expect(replaced).toEqual([]);
  });

  it("a refused request that no word explains is a notice that asks for the link again, keeping the form", async () => {
    await mountReady();
    await fillAndSubmit();
    await answerConfirm(403, { status: "cross-site" });

    expect(textOf()).toContain(form.requestFailedTitle);
    expect(textOf()).toContain(form.requestFailedTokenBody);
    expect(textOf()).not.toContain(confirmation.unsettledTitle);
    expect(requireOnPage().querySelector("form")).not.toBeNull();
  });
});

describe("the deadlines the page waits for", () => {
  it("lie above what the routes can take, so a request that is merely slow is never abandoned", () => {
    expect(CONFIRM_TIMEOUT_MS).toBeGreaterThan(confirmRoute.maxDuration * 1000);
    expect(READ_TIMEOUT_MS).toBeGreaterThan(8_000);
  });
});
