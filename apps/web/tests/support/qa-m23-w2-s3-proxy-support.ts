import { NextRequest } from "next/server";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../lib/server/organization/directory-for-tests";
import {
  LEMNARIA_SETTINGS,
  replaceSettingsStore,
} from "./organization-settings-world";

const SETTINGS_SLOT = Symbol.for("lemnaria.organizationSettingsSnapshot");

/** The address every request of the adversarial proxy tests is made on; a real request's `Host` header is set apart. */
export const ORIGIN = "https://lemnaria.test";

export const PLATFORM_LOCALES = ["ro", "ru"] as const;

export interface Offer {
  readonly locales: readonly string[];
  readonly defaultLocale: string;
}

/** Every offer an organization's row can hold that the proxy can enforce, with its default among its languages. */
export const ENFORCEABLE_OFFERS: readonly Offer[] = [
  { locales: ["ro"], defaultLocale: "ro" },
  { locales: ["ru"], defaultLocale: "ru" },
  { locales: ["ro", "ru"], defaultLocale: "ro" },
  { locales: ["ro", "ru"], defaultLocale: "ru" },
];

export function offerName({ locales, defaultLocale }: Offer): string {
  return `{${locales.join(",")}} default ${defaultLocale}`;
}

/** A request to `path`, which begins with a slash and is given to the URL parser exactly as written. */
export function requestOn(
  path: string,
  headers: Record<string, string> = {},
  method = "GET",
): NextRequest {
  return new NextRequest(`${ORIGIN}${path}`, { headers, method });
}

/**
 * Makes an organization's store answer `offer`, as often as a test changes its mind (the fake database refuses a second
 * row), forgets every reading the reader holds so the next request asks, and answers the `Host` that reaches it.
 */
export function offering(
  organization: "acme" | "beta",
  { locales, defaultLocale }: Offer,
): { host: string } {
  const { id, host } =
    organization === "beta"
      ? { id: BETA.id, host: BETA_HOST }
      : { id: ACME.id, host: ACME_HOST };
  const settings = { ...LEMNARIA_SETTINGS, locales, defaultLocale };
  replaceSettingsStore(id, { read: () => Promise.resolve(settings) });
  Reflect.deleteProperty(globalThis, SETTINGS_SLOT);
  return { host };
}

export function locationOf(answer: Response): URL | undefined {
  const location = answer.headers.get("location");
  return location === null ? undefined : new URL(location);
}

type Proxy = (request: NextRequest) => Response | Promise<Response>;

export interface Chain {
  readonly statuses: readonly number[];
  readonly locations: readonly URL[];
  readonly final: Response;
}

/**
 * What a browser does with the redirects it is given: asks again at each `Location` with the same headers and the
 * cookie the answer set, until a page answers or `limit` redirects have been followed.
 */
export async function followRedirects(
  proxy: Proxy,
  firstPath: string,
  headers: Record<string, string>,
  limit = 6,
): Promise<Chain> {
  const jar = new Map(cookiesOf(headers.cookie));
  const statuses: number[] = [];
  const locations: URL[] = [];
  let path = firstPath;
  for (;;) {
    const answer = await proxy(
      requestOn(path, { ...headers, cookie: serialised(jar) }),
    );
    statuses.push(answer.status);
    const next = locationOf(answer);
    if (next === undefined || locations.length >= limit) {
      return { statuses, locations, final: answer };
    }
    locations.push(next);
    for (const [name, value] of cookiesOf(setCookieOf(answer))) {
      jar.set(name, value);
    }
    path = `${next.pathname}${next.search}`;
  }
}

function setCookieOf(answer: Response): string | undefined {
  return answer.headers.get("set-cookie") ?? undefined;
}

function cookiesOf(header: string | undefined): [string, string][] {
  if (header === undefined) return [];
  const [pair = ""] = header.split(";");
  const separator = pair.indexOf("=");
  return separator < 0
    ? []
    : [[pair.slice(0, separator).trim(), pair.slice(separator + 1).trim()]];
}

function serialised(jar: Map<string, string>): string {
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}

/** Headers of an answer that carry the nonce the proxy makes fresh for each request, so two answers can be compared. */
const PER_REQUEST_HEADERS =
  /^(content-security-policy.*|x-nonce|x-middleware-request-(x-nonce|content-security-policy))$/;

export function comparableHeadersOf(answer: Response): [string, string][] {
  return [...answer.headers]
    .filter(([name]) => !PER_REQUEST_HEADERS.test(name))
    .sort(([left], [right]) => left.localeCompare(right));
}

/** The unhandled rejections of the process while a test runs, so a test can say there were none. */
export function watchUnhandledRejections(): {
  readonly seen: unknown[];
  readonly stop: () => void;
} {
  const seen: unknown[] = [];
  const listener = (reason: unknown): void => {
    seen.push(reason);
  };
  process.on("unhandledRejection", listener);
  return {
    seen,
    stop: () => {
      process.off("unhandledRejection", listener);
    },
  };
}

/** Lets the work already under way run to its next wait on something outside the process, `turns` times over. */
export async function untilIdle(turns = 5): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

/** Waits, on the real clock, until `isTrue` holds, for the work a request starts after it loads its modules. */
export async function untilTrue(isTrue: () => boolean): Promise<void> {
  for (let turn = 0; turn < 2_000 && !isTrue(); turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  if (!isTrue()) throw new Error("the work the test waits for never began");
}

/** An element a test knows is there, or a failure that says it was not. */
export function theOf<Item>(item: Item | undefined): Item {
  if (item === undefined) {
    throw new Error("the test's fixture has no such element");
  }
  return item;
}
