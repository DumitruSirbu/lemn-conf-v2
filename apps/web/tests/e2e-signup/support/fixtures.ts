import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  expect,
  test as base,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
  type Request,
} from "@playwright/test";

import { E2E_CHALLENGE_TOKEN, loginUrlOfShop, TENANT_APEX } from "../servers";
import { countRequest } from "./budget";
import { markerOfThisRun } from "./run-environment";

// What every context of the run is given, and what every spec may look at afterwards.
//
// Turnstile is faked in the browser only: the widget's script is answered here, as the page's own policy allows its
// origin, so the page runs under its policy as served and nothing bypasses it (no `bypassCSP`, no forged
// `Sec-Fetch-Site`). The server's half (siteverify, and the breached-password range) is answered by the preload the
// server is started with (`outbound-stub.mjs`). The double builds its markup with the DOM's API and sets no `style`
// attribute, which the page's policy would refuse.

/**
 * What the widget's double hands out, as the source of a function of the widget's own `options`. The default is the one
 * fixed token the server's outbound stub accepts; a run whose siteverify double reads the host and the action from the
 * token names a challenge that builds one from the page (`location.hostname`) and the widget's `options.action`.
 */
export interface ChallengeDouble {
  readonly tokenExpression: string;
}

export const FIXED_CHALLENGE: ChallengeDouble = {
  tokenExpression: JSON.stringify(E2E_CHALLENGE_TOKEN),
};

function turnstileDoubleOf(challenge: ChallengeDouble): string {
  return `
window.turnstile = {
  _callbacks: new Map(),
  _options: new Map(),
  _next: 1,
  _tokenOf(options) {
    return ${challenge.tokenExpression};
  },
  render(container, options) {
    const id = "widget-" + this._next++;
    const mark = document.createElement("div");
    mark.textContent = "Turnstile (test double)";
    mark.style.height = "65px";
    container.appendChild(mark);
    this._callbacks.set(id, options.callback);
    this._options.set(id, options);
    setTimeout(() => options.callback(this._tokenOf(options)), 50);
    return id;
  },
  reset(id) {
    const callback = this._callbacks.get(id);
    if (callback) setTimeout(() => callback(this._tokenOf(this._options.get(id))), 50);
  },
  remove(id) {
    this._callbacks.delete(id);
    this._options.delete(id);
  },
};`;
}

const COUNTED_PATHS: readonly (readonly [
  RegExp,
  "submit" | "verify" | "availability",
])[] = [
  [/^\/api\/signup\/submit$/, "submit"],
  [/^\/api\/signup\/verify\/(?:read|confirm)$/, "verify"],
  [/^\/api\/signup\/availability$/, "availability"],
];

export interface RequestWatch {
  /** Every request URL the context made. A browser strips the fragment from a request's URL, so an assertion on these
   *  covers the path, the query and the `Referer`, and nothing of a fragment. */
  readonly urls: string[];
  readonly referers: string[];
  /** URLs to a host that is neither under the apex nor Cloudflare's script, which the double answers. */
  readonly foreign: string[];
  /** The login pages the browser was sent to, answered by a stand-in that serves nothing. */
  readonly loginHits: string[];
  /** The POSTs to the verify routes, in order: `read` or `confirm`. */
  readonly verifyPosts: string[];
  /** The path of every POST the context made, in order. */
  readonly posts: string[];
  /** What the page said to the console as an error, and its uncaught errors, and a violation of its own policy. */
  readonly pageFaults: string[];
}

const SERVER_FAULT_STATUS = 500;

/**
 * The browser logs every 4xx answer as a failed resource. The specs that provoke one (a name that is taken, a request the
 * form would not send) assert its status and body themselves; a 5xx is a fault whoever asked, and is caught above.
 */
function isARefusalTheSpecAsserts(text: string): boolean {
  return /^Failed to load resource: the server responded with a status of 4\d\d/.test(
    text,
  );
}

function isOurs(url: URL, ownHosts: readonly string[]): boolean {
  return (
    ownHosts.includes(url.hostname) ||
    url.hostname === TENANT_APEX ||
    url.hostname.endsWith(`.${TENANT_APEX}`) ||
    url.hostname === "challenges.cloudflare.com"
  );
}

function watch(
  context: BrowserContext,
  ownHosts: readonly string[] = [],
): RequestWatch {
  const watched: RequestWatch = {
    urls: [],
    referers: [],
    foreign: [],
    loginHits: [],
    verifyPosts: [],
    posts: [],
    pageFaults: [],
  };
  context.on("request", (request: Request) => {
    const url = new URL(request.url());
    watched.urls.push(request.url());
    const referer = request.headers().referer;
    if (referer !== undefined) watched.referers.push(referer);
    if (!isOurs(url, ownHosts)) watched.foreign.push(request.url());
    if (request.method() === "POST") {
      watched.posts.push(url.pathname);
      tallyOf(url, watched);
    }
  });
  context.on("console", (message) => {
    if (
      message.type() === "error" &&
      !isARefusalTheSpecAsserts(message.text())
    ) {
      watched.pageFaults.push(message.text());
    }
  });
  context.on("weberror", (error) => {
    watched.pageFaults.push(error.error().message);
  });
  context.on("response", (response) => {
    if (response.status() >= SERVER_FAULT_STATUS) {
      watched.pageFaults.push(
        `${String(response.status())} ${new URL(response.url()).pathname}`,
      );
    }
  });
  return watched;
}

function tallyOf(url: URL, watched: RequestWatch): void {
  for (const [pattern, kind] of COUNTED_PATHS) {
    if (!pattern.test(url.pathname)) continue;
    countRequest(kind);
    if (kind === "verify")
      watched.verifyPosts.push(url.pathname.split("/").at(-1) ?? "");
  }
}

export async function installDoubles(
  context: BrowserContext,
  challenge: ChallengeDouble = FIXED_CHALLENGE,
): Promise<void> {
  const body = turnstileDoubleOf(challenge);
  await context.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({ contentType: "application/javascript", body }),
  );
}

/**
 * Answers the login address of a new organization, which has no port and so is not the front's, with an empty page: the
 * suite asserts where the browser was sent and does not follow it (signing in is W6's).
 */
export async function standInForLoginOf(
  context: BrowserContext,
  slug: string,
  watched: RequestWatch,
): Promise<void> {
  const login = new URL(loginUrlOfShop(slug));
  await context.route(`${login.origin}/**`, (route) => {
    watched.loginHits.push(route.request().url());
    return route.fulfill({
      contentType: "text/html",
      body: "<title>login</title>",
    });
  });
}

export const test = base.extend<{ watched: RequestWatch }>({
  context: async ({ context }, use) => {
    await installDoubles(context);
    await use(context);
  },
  // Automatic: a spec that never names it is watched all the same, so that every counted request is counted.
  watched: [
    async ({ context }, use) => {
      const watched = watch(context);
      await use(watched);
      expectCleanContext(watched);
    },
    { auto: true },
  ],
});

/** Nothing reached a host outside the run's, and the page reported no error and no violation of its own policy. */
export function expectCleanContext(watched: RequestWatch): void {
  expect(watched.foreign, "no request leaves the run's hosts").toEqual([]);
  expect(
    watched.pageFaults,
    "the page reported no error or policy violation",
  ).toEqual([]);
}

export { expect };

export interface WatchedContextOptions {
  readonly challenge?: ChallengeDouble;
  /** Hosts besides the apex's and Cloudflare's that a request may name without being counted as foreign. */
  readonly ownHosts?: readonly string[];
  /** What the context is made with, beyond this project's options: a viewport, touch. */
  readonly contextOptions?: BrowserContextOptions;
}

/** A new browser context of this project's options, watched and given the doubles, for a spec that needs a second one. */
export async function openWatchedContext(
  browser: import("@playwright/test").Browser,
  { challenge, ownHosts, contextOptions }: WatchedContextOptions = {},
): Promise<{ context: BrowserContext; watched: RequestWatch }> {
  const context = await browser.newContext(contextOptions);
  await installDoubles(context, challenge);
  return { context, watched: watch(context, ownHosts) };
}

const CAPTURE_VARIABLE = "E2E_SIGNUP_CAPTURES";

/** Where the 390 x 844 captures go: a directory outside the tree, named by the variable or made under the system's. */
export function captureDirectory(): string {
  const named = process.env[CAPTURE_VARIABLE]?.trim();
  const directory =
    named === undefined || named === ""
      ? join(tmpdir(), `${markerOfThisRun()}-captures`)
      : named;
  mkdirSync(directory, { recursive: true });
  return directory;
}

/** A capture of the page as it is, written outside the repository, named by what it shows. */
export async function capture(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(captureDirectory(), `${name}.png`) });
}
