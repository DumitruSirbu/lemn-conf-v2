import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type { OrganizationDirectory } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { vi } from "vitest";

import {
  CONTENT_SECURITY_POLICY_MODE,
  cspResponseHeaderName,
} from "../../src/lib/security-headers";
import { proxy } from "../../src/proxy";
import {
  ACME,
  BETA,
  LEMNARIA,
} from "../lib/server/organization/directory-for-tests";
import { useOrganizationDirectory } from "./request-world";
import {
  LEMNARIA_SETTINGS,
  seedSettings,
  SETTINGS_SLOT,
} from "./organization-settings-world";

/**
 * M23 W5-S2, the baseline of the plan's section 4.4: the requests that must answer the same before and after the
 * sign-up surface is wired, and the means to ask them. The expected answers are in the test files, written out; this
 * file only asks. A later slice replays every request here with a sign-up variable set or unset, on a host that is not
 * the sign-up host, by choosing a different `SignUpVariableSetting` for the same `HostScenario`.
 *
 * An exchange is recorded in three parts, because only two of them are invariants: what the browser is sent and what
 * the page is handed (`proxy`), which route answers what the proxy passed on (`downstream`), and how the proxy handed
 * the request on (`routing`: a pass-on, or a rewrite). The routing marker is internal to Next and is the one part the
 * sign-up host surface is expected to change, on the other hosts, for the three `/{locale}/signup*` pages.
 */

export const LEMNARIA_HOST = "lemnaria.example";
/** A provisioned tenant: one label under the tenant apex, mapped in the directory. */
export const TENANT_HOST = "acme.tenants.example";
/** A tenant that offers Romanian only, so its language rule answers a `/ru/...` path with a `307`. */
export const ROMANIAN_ONLY_HOST = "beta.tenants.example";

export const TENANT_APEX_VALUE = "tenants.example";
export const SIGNUP_HOST_VALUE = "signup.tenants.example";
/** Names the same database as `DATABASE_URL` below, so a later slice's provisioning check can pass; no host answers. */
export const APPLICATION_DATABASE_PLACEHOLDER =
  "postgres://application:placeholder@database.baseline.invalid/application";
export const PROVISIONING_DATABASE_PLACEHOLDER =
  "postgres://provisioning:placeholder@database.baseline.invalid/application";

const HOST_SOURCE_VARIABLE = "TRUSTED_HOST_SOURCE";
const NETWORK_SOURCE_VARIABLE = "CLIENT_NETWORK_SOURCE";
const APPLICATION_DATABASE_VARIABLE = "DATABASE_URL";

/** The three variables the sign-up surface reads, besides the host source. */
const SIGNUP_VARIABLES = {
  PLATFORM_SIGNUP_HOST: SIGNUP_HOST_VALUE,
  TENANT_APEX: TENANT_APEX_VALUE,
  PROVISIONING_DATABASE_URL: PROVISIONING_DATABASE_PLACEHOLDER,
} as const;

type SignUpVariableName = keyof typeof SIGNUP_VARIABLES;

export interface SignUpVariableSetting {
  readonly name: string;
  /** The variables that are set; every other one is removed from the environment. */
  readonly setVariables: readonly SignUpVariableName[];
}

const ALL_VARIABLE_NAMES = Object.keys(
  SIGNUP_VARIABLES,
) as SignUpVariableName[];

/** None set, all set, and all set with each one removed in turn (plan section 4.4, "how it is tested", 2). */
export const SIGNUP_VARIABLE_SETTINGS: readonly SignUpVariableSetting[] = [
  { name: "no sign-up variable set", setVariables: [] },
  { name: "every sign-up variable set", setVariables: ALL_VARIABLE_NAMES },
  ...ALL_VARIABLE_NAMES.map((missing) => ({
    name: `every sign-up variable set but ${missing}`,
    setVariables: ALL_VARIABLE_NAMES.filter((name) => name !== missing),
  })),
];

export interface HostScenario {
  readonly name: string;
  /** `TRUSTED_HOST_SOURCE`: absent, or `host`. */
  readonly hostSource: "host" | undefined;
  readonly host: string;
}

export const HOST_SCENARIOS: readonly HostScenario[] = [
  {
    name: "Lemnaria's host, no host source",
    hostSource: undefined,
    host: LEMNARIA_HOST,
  },
  {
    name: "Lemnaria's host, host source `host`",
    hostSource: "host",
    host: LEMNARIA_HOST,
  },
  {
    name: "another tenant's host, host source `host`",
    hostSource: "host",
    host: TENANT_HOST,
  },
];

/** The tenant of a request on `ROMANIAN_ONLY_HOST`: host source `host`, and the language rule the 307 comes from. */
export const ROMANIAN_ONLY_SCENARIO: HostScenario = {
  name: "a Romanian-only tenant's host, host source `host`",
  hostSource: "host",
  host: ROMANIAN_ONLY_HOST,
};

/** Lemnaria is the fallback and has its own host; the other tenants sit one label under the apex. */
export function baselineDirectory(): OrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [LEMNARIA, ACME, BETA],
    domains: [
      { host: LEMNARIA_HOST, organizationId: LEMNARIA.id },
      { host: TENANT_HOST, organizationId: ACME.id },
      { host: ROMANIAN_ONLY_HOST, organizationId: BETA.id },
    ],
  });
}

/**
 * The environment of one replay, as the production build would read it. Production policy (`upgrade-insecure-requests`),
 * no network source (so no page read is counted) and the shell's values never inherited. Both organizations offer both
 * languages, so the proxy's language rule is read and applied for each. Undone by `unstubAllEnvs`.
 */
export function useEnvironment(
  scenario: HostScenario,
  setting: SignUpVariableSetting,
): void {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv(HOST_SOURCE_VARIABLE, scenario.hostSource);
  vi.stubEnv(NETWORK_SOURCE_VARIABLE, undefined);
  vi.stubEnv(
    APPLICATION_DATABASE_VARIABLE,
    setting.setVariables.length === 0
      ? undefined
      : APPLICATION_DATABASE_PLACEHOLDER,
  );
  for (const name of ALL_VARIABLE_NAMES) {
    vi.stubEnv(
      name,
      setting.setVariables.includes(name) ? SIGNUP_VARIABLES[name] : undefined,
    );
  }
  useBaselineDirectoryAndSettings();
}

/** The directory and each tenant's language settings: Lemnaria and `TENANT_HOST` offer both, the third Romanian only. */
export function useBaselineDirectoryAndSettings(): void {
  useOrganizationDirectory(baselineDirectory());
  seedSettings(ACME.id, LEMNARIA_SETTINGS);
  seedSettings(BETA.id, {
    ...LEMNARIA_SETTINGS,
    locales: ["ro"],
    defaultLocale: "ro",
  });
  Reflect.deleteProperty(globalThis, SETTINGS_SLOT);
}

export interface BaselineRequest {
  readonly label: string;
  readonly method: "GET" | "POST";
  readonly path: string;
}

export const BASELINE_REQUESTS: readonly BaselineRequest[] = [
  get("/ro/signup"),
  get("/ro/signup/verify"),
  get("/ru/signup/x"),
  get("/api/signup/availability"),
  post("/api/signup/availability"),
  post("/api/signup/submit"),
  post("/api/signup/verify/confirm"),
  get("/ro/account/login"),
];

function get(path: string): BaselineRequest {
  return { label: `GET ${path}`, method: "GET", path };
}

function post(path: string): BaselineRequest {
  return { label: `POST ${path}`, method: "POST", path };
}

/** What a browser is sent and what the page is handed: every header but Next's own `x-middleware-*` routing ones. */
export interface RecordedProxyAnswer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  /** The request headers the proxy hands the page (`x-middleware-request-*`), or none when it answered itself. */
  readonly requestHeadersPassedOn: Readonly<Record<string, string>> | undefined;
}

/** How the proxy handed the request on: unchanged, rewritten to another path, or not at all (it answered itself). */
export type RecordedRouting =
  | { readonly kind: "pass-on" }
  | { readonly kind: "rewrite"; readonly pathname: string }
  | { readonly kind: "answered-by-proxy" };

export interface RecordedHandlerAnswer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** Which route answered what the proxy passed on, and what it answered where a unit test can reach it. */
export type RecordedDownstream =
  | { readonly kind: "not-reached" }
  | { readonly kind: "catch-all-page-ends-in-not-found" }
  | {
      readonly kind: "unmatched-api-handler";
      readonly answer: RecordedHandlerAnswer;
    }
  | { readonly kind: "page-body-not-reachable" };

export interface RecordedExchange {
  readonly proxy: RecordedProxyAnswer;
  readonly routing: RecordedRouting;
  readonly downstream: RecordedDownstream;
}

/** The policy's name on a response, whichever mode the site is in; and on the request the proxy hands Next, which is the
 *  enforcing name whatever the mode (Next reads the nonce from it). Neither is spelled out, so a rollback touches no test. */
export const LIVE_POLICY_HEADER = cspResponseHeaderName(
  CONTENT_SECURITY_POLICY_MODE,
).toLowerCase();
export const REQUEST_POLICY_HEADER =
  cspResponseHeaderName("enforce").toLowerCase();

const NONCE_NORMAL_FORM = "NONCE";
const NONCE_REQUEST_HEADER = "x-middleware-request-x-nonce";
const ROUTING_HEADER_PREFIX = "x-middleware-";
const REQUEST_HEADER_PREFIX = "x-middleware-request-";
const OVERRIDE_LIST_HEADER = "x-middleware-override-headers";
const NEXT_HEADER = "x-middleware-next";
const REWRITE_HEADER = "x-middleware-rewrite";
const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";

export function requestOf(
  { method, path }: BaselineRequest,
  host: string,
): NextRequest {
  const isWrite = method === "POST";
  return new NextRequest(new URL(path, `https://${host}`), {
    method,
    headers: isWrite ? { host, "content-type": "application/json" } : { host },
    ...(isWrite ? { body: "{}" } : {}),
  });
}

/**
 * The request as the proxy answers it, then, when the proxy passed it on, as the route tree answers it at the path the
 * proxy chose: the rewrite's target when there is one, the request's own path otherwise.
 */
export async function exchangeOf(
  baseline: BaselineRequest,
  host: string,
): Promise<RecordedExchange> {
  const answer = await proxy(requestOf(baseline, host));
  const routing = routingOf(answer);
  return {
    proxy: await recordedProxyAnswerOf(answer),
    routing,
    downstream: await downstreamOf(baseline, host, routing),
  };
}

/** The proxy alone, for a test that compares what the raw answer holds with what the recording keeps. */
export async function rawProxyAnswerOf(
  baseline: BaselineRequest,
  host: string,
): Promise<Response> {
  return proxy(requestOf(baseline, host));
}

export function routingOf(answer: Response): RecordedRouting {
  const rewrite = answer.headers.get(REWRITE_HEADER);
  if (rewrite !== null) {
    return { kind: "rewrite", pathname: new URL(rewrite).pathname };
  }
  return answer.headers.get(NEXT_HEADER) === "1"
    ? { kind: "pass-on" }
    : { kind: "answered-by-proxy" };
}

async function downstreamOf(
  baseline: BaselineRequest,
  host: string,
  routing: RecordedRouting,
): Promise<RecordedDownstream> {
  if (routing.kind === "answered-by-proxy") return { kind: "not-reached" };
  const pathname =
    routing.kind === "rewrite" ? routing.pathname : baseline.path;
  if (pathname.startsWith(API_PREFIX)) {
    return {
      kind: "unmatched-api-handler",
      answer: await recordedHandlerAnswerOf(
        await answeredByRouteTree(baseline, host, pathname),
      ),
    };
  }
  if (ACCOUNT_LOGIN_PATH.test(pathname)) {
    return { kind: "page-body-not-reachable" };
  }
  await expectNotFoundFromUnmatchedPage();
  return { kind: "catch-all-page-ends-in-not-found" };
}

/** At HEAD no route is named under `/api/signup` or `/{locale}/signup`, so those fall to the two catch-alls. Since W5-S3
 *  the availability address has a route of its own, and since W5-S4a the submit address (`SIGN_UP_ROUTES`): each answers
 *  every request on a host that is not the sign-up host as the catch-all does, and the baseline calls it. */
const API_PREFIX = "/api/";
const ACCOUNT_LOGIN_PATH = /^\/(ro|ru)\/account\/login$/;

/** The catch-all page takes no props: what it answers does not depend on the address that reached it. */
async function expectNotFoundFromUnmatchedPage(): Promise<void> {
  const { default: UnmatchedAddressPage } = await import(
    "@/app/[locale]/[...unmatched]/page"
  );
  const outcome = await UnmatchedAddressPage().then(
    () => "returned",
    (failure: unknown) => digestOf(failure),
  );
  if (outcome !== NOT_FOUND_DIGEST) {
    throw new Error(
      `the unmatched page ended in "${outcome}", not in notFound()`,
    );
  }
}

function digestOf(failure: unknown): string {
  return failure instanceof Error && "digest" in failure
    ? String(failure.digest)
    : "an error with no digest";
}

type SignUpRouteHandlers = Pick<
  typeof import("@/app/api/signup/availability/route"),
  "GET" | "POST"
>;

/** The routes named under `/api/signup`, loaded when called. */
const SIGN_UP_ROUTES: Readonly<
  Record<string, () => Promise<SignUpRouteHandlers>>
> = {
  "/api/signup/availability": () =>
    import("@/app/api/signup/availability/route"),
  "/api/signup/submit": () => import("@/app/api/signup/submit/route"),
};

/** The route that answers `pathname`, called as the framework calls it: a named sign-up route for its own address, with
 *  the request itself, and the catch-all for every other address under `/api/`. */
async function answeredByRouteTree(
  baseline: BaselineRequest,
  host: string,
  pathname: string,
): Promise<Response> {
  const named = SIGN_UP_ROUTES[pathname];
  if (named !== undefined) {
    const handlers = await named();
    const request = requestOf(baseline, host);
    return baseline.method === "GET" ? handlers.GET() : handlers.POST(request);
  }
  const handlers = await import("@/app/api/[...unmatched]/route");
  return baseline.method === "GET" ? handlers.GET() : handlers.POST();
}

async function recordedProxyAnswerOf(
  answer: Response,
): Promise<RecordedProxyAnswer> {
  const nonce = nonceOf(answer);
  const entries = [...answer.headers].map(([name, value]): [string, string] => [
    name,
    withoutNonce(value, nonce),
  ]);
  const passedOn = entries.filter(([name]) =>
    name.startsWith(REQUEST_HEADER_PREFIX),
  );
  return {
    status: answer.status,
    headers: sortedRecordOf(
      entries.filter(([name]) => !name.startsWith(ROUTING_HEADER_PREFIX)),
    ),
    body: await answer.text(),
    requestHeadersPassedOn: isPassedOn(answer)
      ? sortedRecordOf(
          passedOn.map(([name, value]) => [
            name.slice(REQUEST_HEADER_PREFIX.length),
            value,
          ]),
        )
      : undefined,
  };
}

/** The override list is what Next reads to tell which request headers the proxy replaced. */
function isPassedOn(answer: Response): boolean {
  return answer.headers.has(OVERRIDE_LIST_HEADER);
}

async function recordedHandlerAnswerOf(
  answer: Response,
): Promise<RecordedHandlerAnswer> {
  return {
    status: answer.status,
    headers: sortedRecordOf([...answer.headers]),
    body: await answer.text(),
  };
}

function sortedRecordOf(
  entries: readonly (readonly [string, string])[],
): Record<string, string> {
  return Object.fromEntries(
    [...entries].sort(([left], [right]) => left.localeCompare(right)),
  );
}

/** The request header the proxy hands the page, else the one the policy names: a redirect hands nothing on. */
function nonceOf(answer: Response): string | null {
  return (
    answer.headers.get(NONCE_REQUEST_HEADER) ??
    POLICY_NONCE.exec(answer.headers.get(LIVE_POLICY_HEADER) ?? "")?.[1] ??
    null
  );
}

const POLICY_NONCE = /'nonce-([^']+)'/;

function withoutNonce(value: string, nonce: string | null): string {
  return nonce === null ? value : value.replaceAll(nonce, NONCE_NORMAL_FORM);
}
