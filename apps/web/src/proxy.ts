import { hasLocale } from "next-intl";
import { NextRequest, NextResponse } from "next/server";

import { routing } from "@/i18n/routing";
import { localeOfferOf, type LocaleOffer } from "@/i18n/locale-offer";
import {
  isLocaleNotOffered,
  localeMiddlewareOf,
  redirectToDefaultLocale,
} from "@/lib/server/organization/organization-locale-rule";
import { selectHostSource } from "@/lib/server/organization/host-source";
import { claimFirstLine } from "@/lib/server/organization/first-line-claim";
import { selectNetworkSource } from "@/lib/server/rate-limit/network-source";
import {
  ACCOUNT_PAGE_HEADERS,
  ACCOUNT_TOKEN_PAGE_HEADERS,
  buildContentSecurityPolicy,
  CONTENT_SECURITY_POLICY_MODE,
  CSP_ENFORCED_HEADER,
  cspResponseHeaderName,
  NONCE_HEADER,
  PRESET_IMAGE_CONTENT_SECURITY_POLICY,
  SHARE_VIEW_HEADERS,
  TURNSTILE_FRAME_SOURCES,
} from "@/lib/security-headers";
import {
  judgeSignUpRequest,
  listedSignUpPages,
  unmatchedPathOf,
} from "@/lib/server/signup/signup-surface";
import type {
  SignUpHostJudgement,
  SignUpPageKind,
} from "@/lib/server/signup/signup-surface";

/** The pages after a design's editor, in the order the customer meets them: `/d/{id}/review`, `/contact`, `/done`. */
const DESIGN_STEP_SEGMENTS: readonly string[] = ["review", "contact", "done"];

/** The account screens, `/{locale}/account/{page}`. Only the three challenge pages show a Turnstile challenge (ADR 0172
 *  D5: on register, login and the reset request). The token pages read a single-use token from the address fragment
 *  and the signed-in pages hold the person's own data; none of them loads a third-party script, frame or image at
 *  all, so their policy is the site's (L8 obligation, plan L13; Lot 2 plan, P3). */
const ACCOUNT_FAMILY_SEGMENT = "account";
const ACCOUNT_CHALLENGE_PAGES: readonly string[] = [
  "register",
  "login",
  "forgot-password",
];
const ACCOUNT_TOKEN_PAGES: readonly string[] = [
  "verify-email",
  "reset-password",
  "confirm-email",
  "revert-email",
];
const ACCOUNT_SIGNED_IN_PAGES: readonly string[] = [
  "kitchens",
  "profile",
  "password",
  "export",
  "delete",
  "credits",
  "test-payment",
];

/** The staff area, `/{locale}/staff/{page}`, `/{locale}/staff/kitchens/{id}` and `/{locale}/staff/kitchens/{id}/3d`. Every
 *  page holds clients' data, so each gets the account pages' headers; none loads a third-party script, frame or image. */
const STAFF_FAMILY_SEGMENT = "staff";
const STAFF_KITCHENS_PAGE = "kitchens";
const STAFF_KITCHEN_3D_SEGMENT = "3d";
const STAFF_SIGNED_IN_PAGES: readonly string[] = [
  STAFF_KITCHENS_PAGE,
  "team",
  "presets",
  "translations",
  "audit",
  "settings",
];

/** The price dashboard's family, `/{locale}/staff/catalog/{section}` and `/{locale}/staff/catalog/{section}/{id}`: the
 *  sections are a closed list (spelled again here because this file may not import the domain; a test holds the two
 *  lists equal) and the id is any non-empty segment, as a kitchen's is. Every page holds the manufacturer's prices, so
 *  each gets the staff pages' headers. */
const STAFF_CATALOG_SEGMENT = "catalog";
const STAFF_CATALOG_SECTIONS: readonly string[] = [
  "cabinets",
  "hardware",
  "materials",
  "accessories",
  "defaults",
  "publish",
];

/** The one status of a response the interceptor passes on to its page: not the locale's redirect and not a `404`. */
const PASSED_ON_STATUS = 200;

const UNMAPPED_HOST_STATUS = 404;
const MISCONFIGURED_HOST_STATUS = 503;
/** A suspended organization is away for a while, which a `404` would tell a search engine it is not. */
const SUSPENDED_HOST_STATUS = 503;
const SUSPENDED_HOST_ROBOTS_TAG = "noindex";
const HTML_CONTENT_TYPE = "text/html; charset=utf-8";
/** The sign-up host's Russian pages go to their Romanian twin until the owner approves Russian (plan D15). */
const SIGN_UP_REDIRECT_STATUS = 307;

interface LineSource {
  readonly label: string;
  readonly event: string;
}

/** Written here and not through the design log, whose module holds the limiter's chain: this file may import none of
 *  that statically, so a limiter that cannot load can still say so. */
const LIMITER_SOURCE: LineSource = {
  label: "[designs]",
  event: "design-read-limiter-unavailable",
};
const EXEMPTION_SOURCE: LineSource = {
  label: "[page-limit-exemption]",
  event: "page-read-exemption-unavailable",
};
const SETTINGS_SOURCE: LineSource = {
  label: "[organization]",
  event: "organization-settings-unavailable",
};
const HOST_LABEL_AND_EVENT = {
  label: "[organization]",
  event: "host-resolution-unavailable",
} as const;
const SUSPENDED_PAGE_SOURCE: LineSource = {
  label: "[organization]",
  event: "suspended-page-unavailable",
};
/** The sign-up host's own line, which names no organization: the host has none. */
const SIGN_UP_PAGE_COUNT_SOURCE: LineSource = {
  label: "[signup]",
  event: "page-count-unavailable",
};

/** No part of the application reads an organization from a request header (ADR 0197 decision 6), so every header with
 *  this prefix is removed, whatever its suffix. */
const ORGANIZATION_HEADER_PREFIX = "x-lemnaria-organization";

/** The address a client says it asked for. The trusted host is `Host` alone, and next-intl builds the `Link` alternates
 *  from this header ahead of `Host`, so a client's value would be written into a response. Its sibling
 *  `x-forwarded-proto` stays: it is what makes those links `https` behind a TLS proxy. */
const FORWARDED_HOST_HEADER = "x-forwarded-host";

/** What a request waits for the organization's resolution, and a counted page read for the limiter's judgement as well,
 *  after which the request goes on (ADR 0156 decision 4). Spelled again here because this file may import
 *  none of the limiter statically; a test holds it equal to `RATE_LIMIT_READ_DEADLINE_MS`. */
const COUNTED_READ_DEADLINE_MS = 300;

/** A failure is announced once per organization, event and error name for the life of the process, so one
 *  organization's first failure never hides another's. The host-resolver line is about no organization and is kept
 *  under `NO_ORGANIZATION_SCOPE`. */
const announcedFailures = new Set<string>();

const NO_ORGANIZATION_SCOPE = "no-organization";

/**
 * Everything except the immutable build output, the font folder's own files (`/fonts/<name>.ttf` and `.txt`, the PDF's font
 * and its licence, which reach no lookup; a deeper path under `/fonts/` is no file of it and does reach this file, since the
 * framework routes `/fonts/ro/d/abc/review` to a page) and static files, which carry no scripts and already receive the static
 * headers from `next.config.ts`; and, whatever their last segment ends in, the design and share families. The
 * framework routes `/ro/d/abc.png` to the design's page with the id `abc.png`, so an address of either family that
 * ends in a static extension must still reach this file, or its lookup runs uncounted. A staff kitchen's address is
 * the same, and so is a catalog item's: it must carry the staff headers whatever its id ends in. The patterns are literals:
 * the framework reads a matcher at build time.
 */
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|fonts/[^/]+\\.(?:ttf|txt)$|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|glb|gltf|hdr|bin|woff|woff2)$).*)",
    "/:locale/d/:id",
    "/:locale/s/:token",
    "/:locale/staff/kitchens/:id",
    "/:locale/staff/catalog/:section/:id",
  ],
};

/**
 * Answers the request, after the host's organization is resolved where the owner names a host source. Two skip that
 * resolution: a cron path, for which the header strip and the security headers still run, and every request on the
 * sign-up host, which belongs to no organization.
 */
export function proxy(
  request: NextRequest,
): NextResponse | Promise<NextResponse> {
  const hostSource = selectHostSource(process.env);
  if (hostSource.kind === "misconfigured") return refusalOfMisconfiguredHost();
  if (hostSource.kind === "none" || isCronPath(request.nextUrl.pathname)) {
    return answerRequest(request);
  }
  const signUp = judgeSignUpRequest({
    environment: process.env,
    headers: request.headers,
    pathname: request.nextUrl.pathname,
    listedPages: listedSignUpPages(),
  });
  if (signUp.kind === "not-the-sign-up-host") {
    return answerUnlessHostIsRefused(request);
  }
  return answerSignUpHostRequest(request, signUp);
}

/**
 * A request on the sign-up host is answered here and never handed to the resolver: the host maps no organization. What
 * the host does not list is an empty `404`, as an unmapped host's is.
 */
function answerSignUpHostRequest(
  request: NextRequest,
  signUp: Exclude<SignUpHostJudgement, { kind: "not-the-sign-up-host" }>,
): NextResponse | Promise<NextResponse> {
  if (signUp.kind === "refused") {
    return new NextResponse(null, { status: UNMAPPED_HOST_STATUS });
  }
  return answerRequest(request, { signUp });
}

/**
 * A cron route, `/api/cron/{name}`: the platform's scheduler calls it on the deployment's own host, which no
 * organization maps, so a host check would answer `404` once the fallback is off. `CRON_SECRET` is the route's only
 * gate (`cron-auth.ts`) and no cron route resolves by host. Read from the path as the framework normalises it and
 * never decoded or collapsed: `/API/cron/x`, `/api/%63ron/x`, `//api/cron/x`, `/api//cron/x`, `/ro/api/cron/x`,
 * `/api/cronx` and a bare `/api/cron` are not one, and keep the host check.
 */
function isCronPath(pathname: string): boolean {
  const [leading, api, cron, name] = pathname.split("/");
  return (
    leading === "" &&
    api === "api" &&
    cron === "cron" &&
    name !== undefined &&
    name !== ""
  );
}

/** The resolver runs ahead of the page limiter, so a refused host is answered before any page read is counted. */
async function answerUnlessHostIsRefused(
  request: NextRequest,
): Promise<NextResponse> {
  const judgement = await judgeHostOfRequest(request);
  if (judgement.kind === "refused") return judgement.refusal;
  return answerRequest(request, { offered: judgement.offered });
}

/** The owner's variable is wrong: `503`, as the limiter answers a misconfigured network source. */
function refusalOfMisconfiguredHost(): NextResponse {
  return new NextResponse(null, { status: MISCONFIGURED_HOST_STATUS });
}

/** What the host check decided: a refusal to answer in place of the page, or the page served, under the organization's
 *  language rule when its settings were read and under none when they were not. */
type HostJudgement =
  | { readonly kind: "refused"; readonly refusal: NextResponse }
  | { readonly kind: "served"; readonly offered?: LocaleOffer };

const SERVED_WITHOUT_LANGUAGE_RULE: HostJudgement = Object.freeze({
  kind: "served",
});

/**
 * The resolver loads by dynamic import, as the limiter does, so its persistence chain loads only under a host source.
 * A chain that cannot load or run, or does not answer within the read deadline, is announced once per error name and
 * the request goes on: the proxy is never the only check, so each route resolves the organization itself and fails
 * there.
 */
async function judgeHostOfRequest(
  request: NextRequest,
): Promise<HostJudgement> {
  try {
    await loadModulesOfHostCheck();
    return await judgedWithinReadDeadline(request);
  } catch (failure) {
    announceHostUnavailable(failure);
    return SERVED_WITHOUT_LANGUAGE_RULE;
  }
}

/** The reader's module fails alone: one that cannot load costs the language rule and never the host check. */
async function loadModulesOfHostCheck(): Promise<void> {
  const [resolver] = await Promise.allSettled([
    importedResolverModules(),
    importedSettingsReader(),
  ]);
  if (resolver.status === "rejected") throw resolver.reason;
}

/**
 * One deadline for the host and the settings together: the settings get what the resolution left. It
 * starts once the modules are loaded, which is once for a process and no wait on a directory or a store.
 */
async function judgedWithinReadDeadline(
  request: NextRequest,
): Promise<HostJudgement> {
  const deadline = startReadDeadline();
  try {
    const outcome = await organizationOfProxiedRequest(
      request,
      deadline.within,
    );
    if (outcome.status === "resolved") {
      return await servedUnderSettingsOf(
        outcome.organization.id,
        deadline.within,
      );
    }
    if (outcome.status === "suspended") {
      return {
        kind: "refused",
        refusal: await refusalOfSuspendedOrganization(request),
      };
    }
    // `proxy` refused a misconfigured source before this ran, so what is left is not-found.
    return {
      kind: "refused",
      refusal: new NextResponse(null, { status: UNMAPPED_HOST_STATUS }),
    };
  } finally {
    deadline.cancel();
  }
}

async function servedUnderSettingsOf(
  organization: OrganizationIdOfRead,
  within: Within,
): Promise<HostJudgement> {
  const offered = await offeredLocalesOf(organization, within);
  return offered === undefined
    ? SERVED_WITHOUT_LANGUAGE_RULE
    : { kind: "served", offered };
}

/**
 * The languages the organization offers, or nothing when they cannot be told: settings that were not read, were read
 * after the deadline, or name no language this platform serves enforce no rule. Nothing here can refuse the request or
 * fail it: a reader that cannot load or answer is one line for a process and an error's name, and the page is served.
 */
async function offeredLocalesOf(
  organization: OrganizationIdOfRead,
  within: Within,
): Promise<LocaleOffer | undefined> {
  try {
    const { readOrganizationSettings } = await importedSettingsReader();
    const reading = await within(readOrganizationSettings(organization));
    if (reading.status !== "read") return undefined;
    const answer = localeOfferOf(reading.settings);
    return "offer" in answer ? answer.offer : undefined;
  } catch (failure) {
    announceUnavailable(organization, SETTINGS_SOURCE, failure);
    return undefined;
  }
}

/**
 * No limiter hit, and never stored: the organization is paused, not gone. A page says so in words; a route under `/api`
 * and a picture, which no person reads, are answered empty.
 */
async function refusalOfSuspendedOrganization({
  nextUrl: { pathname },
}: NextRequest): Promise<NextResponse> {
  const html = isReadAsAPage(pathname)
    ? await suspendedPageOrNothing(pathname)
    : undefined;
  return new NextResponse(html ?? null, {
    status: SUSPENDED_HOST_STATUS,
    headers: {
      "Cache-Control": "no-store",
      "X-Robots-Tag": SUSPENDED_HOST_ROBOTS_TAG,
      ...(html === undefined ? {} : { "Content-Type": HTML_CONTENT_TYPE }),
    },
  });
}

function isReadAsAPage(pathname: string): boolean {
  return pathname.split("/")[1] !== "api" && !isPresetImagePath(pathname);
}

/** The words load by dynamic import, for this file may hold no message file. Without them the refusal still stands. */
async function suspendedPageOrNothing(
  pathname: string,
): Promise<string | undefined> {
  try {
    const { suspendedPageHtml } = await import(
      "@/lib/server/organization/suspended-page"
    );
    return suspendedPageHtml(pathname);
  } catch (failure) {
    announceWithoutOrganization(SUSPENDED_PAGE_SOURCE, failure);
    return undefined;
  }
}

/** The resolver's two modules, imported once per process: a request waits on the import already under way, and a
 *  failed import is forgotten so that the next request tries again. */
let resolverModules: ReturnType<typeof importResolverModules> | undefined;

function importResolverModules() {
  return Promise.all([
    import("@/lib/server/organization/organization-of-request"),
    import("@/lib/server/organization/organization-directory-instance"),
  ]);
}

function importedResolverModules() {
  resolverModules ??= importResolverModules().catch((failure: unknown) => {
    resolverModules = undefined;
    throw failure;
  });
  return resolverModules;
}

/** The settings reader's one module, imported once per process on the same terms as the resolver's, and kept apart from
 *  them so that a reader that cannot load never takes the host check with it. */
let settingsReaderModule: ReturnType<typeof importSettingsReader> | undefined;

function importSettingsReader() {
  return import("@/lib/server/organization/organization-settings-reader");
}

function importedSettingsReader() {
  settingsReaderModule ??= importSettingsReader().catch((failure: unknown) => {
    settingsReaderModule = undefined;
    throw failure;
  });
  return settingsReaderModule;
}

/** Bounds a wait by the deadline the caller holds. */
type Within = <Result>(work: Promise<Result>) => Promise<Result>;

/** The one ask of the resolver the proxy makes, under whatever source the owner names, `none` included. Only the ask is
 *  bounded: the resolver's own modules load outside it, and the miss path's limiter loads once inside it. */
async function organizationOfProxiedRequest(
  request: NextRequest,
  within: Within,
) {
  const [{ resolveOrganizationOfRequest }, { getOrganizationDirectory }] =
    await importedResolverModules();
  return within(
    resolveOrganizationOfRequest(request.headers, {
      environment: process.env,
      directory: getOrganizationDirectory(),
    }),
  );
}

/**
 * A request is handed back as the response itself, never as a promise, unless it is a counted page read under a named
 * network source: only that one waits, for the limiter's judgement. Everything else, every request under no source
 * included, answers as it did before pages were counted.
 */
function answerRequest(
  request: NextRequest,
  { offered, signUp }: AnswerContext = {},
): NextResponse | Promise<NextResponse> {
  const nonce = createNonce();
  const policy = buildContentSecurityPolicy({
    nonce,
    isDevelopment: process.env.NODE_ENV !== "production",
    frameSources: showsChallenge(request.nextUrl.pathname, signUp)
      ? TURNSTILE_FRAME_SOURCES
      : [],
    // The sign-up host has no organization to keep a report for, so no browser is told to post one (plan A8).
    ...(signUp === undefined ? {} : { reportPaths: [] }),
  });
  const requestHeaders = withNonce(
    withoutUntrustedHeaders(request.headers),
    nonce,
    policy,
  );
  const securedRequest = new NextRequest(request, { headers: requestHeaders });

  const response = responseOfPage({
    request,
    securedRequest,
    requestHeaders,
    offered,
    signUp,
  });

  const signUpPage = signUp?.kind === "page" ? signUp.page : undefined;
  applyPageHeaders(response, {
    pathname: request.nextUrl.pathname,
    policy,
    signUpPage,
  });
  if (signUpPage !== undefined) {
    return isCountedSignUpPageRead(response)
      ? answerCountedSignUpRead({ request, response, policy, signUpPage })
      : response;
  }
  if (!isCountedPageRead(request, response)) return response;
  return answerCountedRead({ request, response, policy });
}

/** What the caller knows of the request that the path does not say: the organization's languages, or that the host is
 *  the sign-up host and what it passes on. */
interface AnswerContext {
  readonly offered?: LocaleOffer | undefined;
  readonly signUp?: Exclude<
    SignUpHostJudgement,
    { kind: "not-the-sign-up-host" | "refused" }
  >;
}

/** A path that shows a Turnstile challenge: an account challenge page, or the sign-up form. */
function showsChallenge(
  pathname: string,
  signUp: AnswerContext["signUp"],
): boolean {
  return (
    isAccountChallengePath(pathname) ||
    (signUp?.kind === "page" && signUp.page === "form")
  );
}

interface PageRequest {
  readonly request: NextRequest;
  readonly securedRequest: NextRequest;
  readonly requestHeaders: Headers;
  readonly offered: LocaleOffer | undefined;
  readonly signUp: AnswerContext["signUp"];
}

/**
 * What the page's own path gets: a `404` for a misspelled locale, then the language rule (a `307` for a locale the
 * organization does not offer, for any path whose first segment is one), and only then the locale middleware, narrowed
 * to the organization's languages: narrowed first, it would not know a dropped prefix for one (`/ro/plain` would become
 * `/ru/ro/plain`).
 */
function responseOfPage({
  request,
  securedRequest,
  requestHeaders,
  offered,
  signUp,
}: PageRequest): NextResponse {
  const { pathname } = request.nextUrl;
  if (signUp !== undefined) {
    return responseOfSignUpHost(request, requestHeaders, signUp);
  }
  if (hasMisspelledLocalePrefix(pathname)) {
    return new NextResponse(null, { status: 404 });
  }
  if (offered !== undefined && isLocaleNotOffered(pathname, offered)) {
    return redirectToDefaultLocale(request, offered.defaultLocale);
  }
  if (!isCustomerPath(pathname)) {
    return responseOfNonCustomerPath(request, requestHeaders);
  }
  return localeMiddlewareOf(offered)(securedRequest);
}

/**
 * Passed on as it is, except a sign-up address: on every host that is not the sign-up host, `/{locale}/signup` and what
 * is under it are rewritten to a path no route names, so the tenant's own catch-all answers as it did before the sign-up
 * pages existed and the sign-up group's page is never reached (plan §3a, A3, A4). It comes after the misspelled-locale
 * `404` and the language rule's `307`, which keep answering what they answered.
 */
function responseOfNonCustomerPath(
  request: NextRequest,
  requestHeaders: Headers,
): NextResponse {
  const unmatchedPath = unmatchedPathOf(request.nextUrl.pathname);
  if (unmatchedPath === undefined) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }
  const target = request.nextUrl.clone();
  target.pathname = unmatchedPath;
  return NextResponse.rewrite(target, { request: { headers: requestHeaders } });
}

/** The sign-up host's own passes: a handler or a listed page is passed on, the Russian twin of a page is a `307`. */
function responseOfSignUpHost(
  request: NextRequest,
  requestHeaders: Headers,
  signUp: NonNullable<AnswerContext["signUp"]>,
): NextResponse {
  if (signUp.kind === "redirect-to-romanian") {
    const target = request.nextUrl.clone();
    target.pathname = signUp.pathname;
    return NextResponse.redirect(target, SIGN_UP_REDIRECT_STATUS);
  }
  return NextResponse.next({ request: { headers: requestHeaders } });
}

interface PageHeaders {
  readonly pathname: string;
  readonly policy: string;
  /** Set for a listed sign-up page, which the path alone cannot say. */
  readonly signUpPage?: SignUpPageKind | undefined;
}

function withPageHeaders(
  response: NextResponse,
  pageHeaders: PageHeaders,
): NextResponse {
  applyPageHeaders(response, pageHeaders);
  return response;
}

/** The headers a page's answer gets, set on a served page and on a refused one alike. A stored preset's image is not a
 *  page: it gets the closed policy of `PRESET_IMAGE_CONTENT_SECURITY_POLICY`, enforced whatever the page policy's mode. */
function applyPageHeaders(
  response: NextResponse,
  { pathname, policy, signUpPage }: PageHeaders,
): void {
  if (isPresetImagePath(pathname)) {
    response.headers.set(
      CSP_ENFORCED_HEADER,
      PRESET_IMAGE_CONTENT_SECURITY_POLICY,
    );
    return;
  }
  response.headers.set(
    cspResponseHeaderName(CONTENT_SECURITY_POLICY_MODE),
    policy,
  );
  if (isSharePath(pathname)) applySharedViewHeaders(response);
  if (
    isAccountPath(pathname) ||
    isStaffPath(pathname) ||
    signUpPage !== undefined
  ) {
    applyAccountPageHeaders(response);
  }
  if (isAccountTokenPath(pathname) || signUpPage === "verify") {
    applyAccountTokenPageHeaders(response);
  }
}

/**
 * A page read the limiter is asked about: `/` of a locale, a design's page or one of its three steps, or a share's
 * view, which the interceptor would pass on (not the locale's redirect, not the `404` of a misspelled locale), and
 * only where the owner has named a network source. Nothing under `/api` is one, nor a static file; under none nothing
 * is asked and nothing of the limiter is loaded.
 */
function isCountedPageRead(
  request: NextRequest,
  response: NextResponse,
): boolean {
  if (response.status !== PASSED_ON_STATUS) return false;
  const { pathname } = request.nextUrl;
  const segments = localeStrippedSegments(pathname);
  const isCountedPath =
    segments.length === 0 || isDesignPath(segments) || isSharePath(pathname);
  return isCountedPath && selectNetworkSource(process.env).kind !== "none";
}

/**
 * A listed sign-up page that is served, where the owner has named a network source: the one read the sign-up host counts.
 * It is counted in the platform's table and under no organization, and the resolver is never asked. Under no source
 * nothing is asked and nothing of the limiter is loaded, so the answer stays the response itself.
 */
function isCountedSignUpPageRead(response: NextResponse): boolean {
  return (
    response.status === PASSED_ON_STATUS &&
    selectNetworkSource(process.env).kind !== "none"
  );
}

interface CountedSignUpRead {
  readonly request: NextRequest;
  readonly response: NextResponse;
  readonly policy: string;
  readonly signUpPage: SignUpPageKind;
}

/** The page's own response unless the platform's ceiling refuses the read. The refusal carries the page's own headers
 *  and policy, so it is no more cacheable or indexable than the page. */
async function answerCountedSignUpRead({
  request,
  response,
  policy,
  signUpPage,
}: CountedSignUpRead): Promise<NextResponse> {
  const refusal = await refusalOfSignUpPageReadOrNothing(request);
  if (refusal === undefined) return response;
  applyPageHeaders(refusal, {
    pathname: request.nextUrl.pathname,
    policy,
    signUpPage,
  });
  return refusal;
}

/**
 * The counter's module is imported once, and the import and the judgement together are bounded by the read deadline: a
 * chain that cannot load or run, or does not finish in time, is one line for the process, and the page is served, as a
 * tenant's page is.
 */
async function refusalOfSignUpPageReadOrNothing(
  request: NextRequest,
): Promise<NextResponse | undefined> {
  const deadline = startReadDeadline();
  try {
    return await deadline.within(judgedSignUpPageRead(request));
  } catch (failure) {
    announceSignUpPageCountUnavailable(failure);
    return undefined;
  } finally {
    deadline.cancel();
  }
}

async function judgedSignUpPageRead(
  request: NextRequest,
): Promise<NextResponse | undefined> {
  const { refusalOfSignUpPageRead } = await importedSignUpPageCountModule();
  return refusalOfSignUpPageRead(request.headers, request.nextUrl.pathname);
}

/** The sign-up page count's one module, imported only for a counted sign-up page, and forgotten when the import fails so
 *  that the next request tries again. */
let signUpPageCountModule:
  | ReturnType<typeof importSignUpPageCountModule>
  | undefined;

function importSignUpPageCountModule() {
  return import("@/lib/server/rate-limit/signup-page-count");
}

function importedSignUpPageCountModule() {
  signUpPageCountModule ??= importSignUpPageCountModule().catch(
    (failure: unknown) => {
      signUpPageCountModule = undefined;
      throw failure;
    },
  );
  return signUpPageCountModule;
}

interface CountedRead {
  readonly request: NextRequest;
  readonly response: NextResponse;
  readonly policy: string;
}

/**
 * The page's own response unless the host maps to no organization (`404`) or to a suspended one (`503`), both before
 * any limiter hit, or the limiter refuses the read; whatever goes wrong in the resolver or the limiter is the page's
 * own response. A refusal is the one moment the exemption is asked (ADR 0187 decision 4): an allowed page performs no
 * session lookup. The hit was already counted; an exempt session only has its refusal lifted.
 */
async function answerCountedRead({
  request,
  response,
  policy,
}: CountedRead): Promise<NextResponse> {
  const judgement = await judgeCountedRead(request);
  if (judgement.kind === "serve") return response;
  const pageHeaders = { pathname: request.nextUrl.pathname, policy };
  if (judgement.kind === "unmapped") {
    const unmapped = new NextResponse(null, { status: UNMAPPED_HOST_STATUS });
    return withPageHeaders(unmapped, pageHeaders);
  }
  if (judgement.kind === "suspended") {
    return withPageHeaders(
      await refusalOfSuspendedOrganization(request),
      pageHeaders,
    );
  }
  if (await isExemptFromThePageLimit(request, judgement.organization)) {
    return response;
  }
  applyPageHeaders(judgement.refusal, pageHeaders);
  return judgement.refusal;
}

type CountedReadJudgement =
  | { readonly kind: "serve" }
  | { readonly kind: "unmapped" }
  | { readonly kind: "suspended" }
  | {
      readonly kind: "refuse";
      readonly refusal: NextResponse;
      readonly organization: OrganizationIdOfRead;
    };

const SERVE: CountedReadJudgement = Object.freeze({ kind: "serve" });
const UNMAPPED: CountedReadJudgement = Object.freeze({ kind: "unmapped" });
const SUSPENDED: CountedReadJudgement = Object.freeze({ kind: "suspended" });

/**
 * One deadline for the resolution and the limiter together: the limiter gets what the resolution left. A read that is
 * not judged in time is served uncounted, as a resolver or a limiter that fails is. The deadline starts once the
 * modules are loaded: loading is once for a process and no wait on a store, so a cold start is not a late judgement.
 */
async function judgeCountedRead(
  request: NextRequest,
): Promise<CountedReadJudgement> {
  await loadModulesOfCountedRead();
  const deadline = startReadDeadline();
  try {
    const organization = await organizationOfCountedRead(
      request,
      deadline.within,
    );
    if (organization.kind === "unavailable") return SERVE;
    if (organization.kind === "not-found") return UNMAPPED;
    if (organization.kind === "suspended") return SUSPENDED;
    const refusal = await refusalOfPageReadOrNothing(
      { request, organization: organization.id },
      deadline.within,
    );
    return refusal === undefined
      ? SERVE
      : { kind: "refuse", refusal, organization: organization.id };
  } finally {
    deadline.cancel();
  }
}

/** A module that fails to load is left to the step that needs it, which asks again and announces the failure. */
async function loadModulesOfCountedRead(): Promise<void> {
  await Promise.allSettled([
    importedResolverModules(),
    importedLimiterModule(),
  ]);
}

/** Named by what it is in a log line, which carries only an error's name: no host, no message. Both checks of a request
 *  raise this one, so a directory that never answers is one line for a process and not two. */
class ReadDeadlinePassedError extends Error {
  constructor() {
    super("The read deadline passed.");
    this.name = "ReadDeadlinePassedError";
  }
}

interface ReadDeadline {
  readonly within: Within;
  readonly cancel: () => void;
}

/** One timer, started before the first wait and cleared when the judgement ends, so a wait is raced against the time
 *  that remains and not against a figure computed from a clock. */
function startReadDeadline(): ReadDeadline {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const passed = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new ReadDeadlinePassedError());
    }, COUNTED_READ_DEADLINE_MS);
  });
  // Handled here, so a deadline that passes while nothing is raced against it is not an unhandled rejection.
  passed.catch(() => undefined);
  return {
    within: (work) => Promise.race([work, passed]),
    cancel: () => {
      clearTimeout(timer);
    },
  };
}

/** The organization's id, named through the resolver's own answer: this file imports no type of the persistence package
 *  either, so what it reaches statically stays what a test holds it to. */
type OrganizationIdOfRead = Extract<
  Awaited<ReturnType<typeof organizationOfProxiedRequest>>,
  { status: "resolved" }
>["organization"]["id"];

type CountedReadOrganization =
  | { readonly kind: "resolved"; readonly id: OrganizationIdOfRead }
  | { readonly kind: "not-found" }
  | { readonly kind: "suspended" }
  | { readonly kind: "unavailable" };

/**
 * The organization a counted read belongs to, resolved ahead of the limiter under any source (absent: the fallback), so
 * the limiter counts under it, and an unmapped host with no fallback or a suspended organization is answered before a
 * hit is written (W1b T-6). A resolver that cannot answer, or not in time, is one line for a process and an error's
 * name, and the page is served, as the limiter's own failure is. A misconfigured source was refused by `proxy` before
 * this ran.
 */
async function organizationOfCountedRead(
  request: NextRequest,
  within: Within,
): Promise<CountedReadOrganization> {
  try {
    const outcome = await organizationOfProxiedRequest(request, within);
    if (outcome.status === "resolved") {
      return { kind: "resolved", id: outcome.organization.id };
    }
    if (outcome.status === "not-found") return { kind: "not-found" };
    if (outcome.status === "suspended") return { kind: "suspended" };
    return { kind: "unavailable" };
  } catch (failure) {
    announceHostUnavailable(failure);
    return { kind: "unavailable" };
  }
}

/** The limiter's one module, imported only for a counted read, so nothing of it loads under no network source. */
function importedLimiterModule() {
  return import("@/lib/server/rate-limit/page-limit-response");
}

/**
 * The limiter is reached by one dynamic import, and only for a counted read, so its store, its digest, its
 * `server-only` chain and the message files it reads for a refusal load when a source is named and not before. A chain
 * that cannot load or run, or does not judge in the time that remains, is one line for a process and an error's name,
 * and the page is served. Nothing thrown is kept but its name.
 */
async function refusalOfPageReadOrNothing(
  {
    request,
    organization,
  }: { request: NextRequest; organization: OrganizationIdOfRead },
  within: Within,
): Promise<NextResponse | undefined> {
  try {
    const { refusalOfPageRead: judge } = await importedLimiterModule();
    return await within(
      judge(organization, request.headers, request.nextUrl.pathname),
    );
  } catch (failure) {
    announceUnavailable(organization, LIMITER_SOURCE, failure);
    return undefined;
  }
}

/**
 * A failure here keeps the `429`, unlike `refusalOfPageReadOrNothing`, which serves the page (ADR 0187 decision 4).
 */
async function isExemptFromThePageLimit(
  request: NextRequest,
  organization: OrganizationIdOfRead,
): Promise<boolean> {
  try {
    const { isExemptFromTheCustomerLimits } = await import(
      "@/lib/server/rate-limit/limits-unless-exempt"
    );
    return await isExemptFromTheCustomerLimits(organization, request);
  } catch (failure) {
    announceUnavailable(organization, EXEMPTION_SOURCE, failure);
    return false;
  }
}

/**
 * The host resolver failed, so no organization is held and the line names none: it is one of the three lines of this file
 * the log census lists as a line of no organization (the others are the suspended page's and the sign-up page count's).
 */
function announceHostUnavailable(failure: unknown): void {
  announceWithoutOrganization(HOST_LABEL_AND_EVENT, failure);
}

function announceWithoutOrganization(
  { label, event }: LineSource,
  failure: unknown,
): void {
  const errorName = errorNameOf(failure);
  if (
    !claimFirstLine(
      announcedFailures,
      NO_ORGANIZATION_SCOPE,
      `${event}:${errorName}`,
    )
  ) {
    return;
  }
  console.warn(label, { event, errorName });
}

/** The sign-up page count failed and the page was served: one line for the process, whatever the failure, naming no
 *  organization, since the sign-up host has none. */
function announceSignUpPageCountUnavailable(failure: unknown): void {
  const { label, event } = SIGN_UP_PAGE_COUNT_SOURCE;
  if (!claimFirstLine(announcedFailures, NO_ORGANIZATION_SCOPE, event)) {
    return;
  }
  console.warn(label, { event, errorType: errorNameOf(failure) });
}

/** A failure of a step that runs for an organization already held, written with that organization's id. */
function announceUnavailable(
  organizationId: OrganizationIdOfRead,
  { label, event }: LineSource,
  failure: unknown,
): void {
  const errorName = errorNameOf(failure);
  if (
    !claimFirstLine(announcedFailures, organizationId, `${event}:${errorName}`)
  ) {
    return;
  }
  console.warn(label, { event, organizationId, errorName });
}

function errorNameOf(failure: unknown): string {
  return failure instanceof Error ? failure.name : "unknown";
}

/**
 * Every response this path family produces, the unprefixed 307 and the localized page alike, carries
 * `SHARE_VIEW_HEADERS`, set here so the redirect gets them too. Applied after the CSP is set, on the response
 * `handleLocaleRouting` already returned, so it never races the locale redirect it decorates.
 */
function applySharedViewHeaders(response: NextResponse): void {
  for (const { key, value } of SHARE_VIEW_HEADERS) {
    response.headers.set(key, value);
  }
}

function applyAccountPageHeaders(response: NextResponse): void {
  for (const { key, value } of ACCOUNT_PAGE_HEADERS) {
    response.headers.set(key, value);
  }
}

function applyAccountTokenPageHeaders(response: NextResponse): void {
  for (const { key, value } of ACCOUNT_TOKEN_PAGE_HEADERS) {
    response.headers.set(key, value);
  }
}

/**
 * A locale is written one way, and anything else that reads as one is refused as a case variant always was: a first
 * segment that is not itself a locale but is one once decoded and lowered (`RO`, `%72o`, `r%6F`). The framework matches
 * a locale decoded, so such a path would be served a page that every rule keyed on the written path misses: its count
 * and a share view's headers. Only the first segment is decoded, once; a segment that cannot be decoded is the
 * framework's to answer.
 */
function hasMisspelledLocalePrefix(pathname: string): boolean {
  const [firstSegment] = pathname.split("/").filter(Boolean);
  if (firstSegment === undefined) return false;
  if (hasLocale(routing.locales, firstSegment)) return false;

  const decoded = decodedOrUndefined(firstSegment);
  return (
    decoded !== undefined && hasLocale(routing.locales, decoded.toLowerCase())
  );
}

function decodedOrUndefined(segment: string): string | undefined {
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

/** The path with any locale prefix stripped, as segments: `isCustomerPath` and `isSharePath` read the allow-list
 *  through it, so a locale in front of either family is recognised the same way. */
function localeStrippedSegments(pathname: string): string[] {
  const segments = pathname.split("/").filter(Boolean);
  return hasLocale(routing.locales, segments[0]) ? segments.slice(1) : segments;
}

/**
 * Only the customer route families participate in locale routing. The configurator family is an exact allow-list
 * (`configure`, `contact`, `room`); a nested room path is not a customer route. A locale in front of `/api` or
 * `/internal` stays an ordinary Next.js 404 candidate.
 */
function isCustomerPath(pathname: string): boolean {
  const routeSegments = localeStrippedSegments(pathname);

  if (routeSegments.length === 0) return true;
  if (
    routeSegments.length === 2 &&
    routeSegments[0] === "configurator" &&
    (routeSegments[1] === "configure" ||
      routeSegments[1] === "contact" ||
      routeSegments[1] === "room")
  )
    return true;
  if (isDesignPath(routeSegments)) return true;

  return isSharePath(pathname);
}

/** The design family's allow-list entry: `d/{id}`, or `d/{id}/{step}` for exactly the steps `DESIGN_STEP_SEGMENTS`
 *  names. The id is a non-empty segment; nothing longer and no other step name is admitted. */
function isDesignPath(routeSegments: string[]): boolean {
  const [family, id, step] = routeSegments;
  if (family !== "d" || id === undefined || id === "") return false;
  if (routeSegments.length === 2) return true;
  return (
    routeSegments.length === 3 &&
    step !== undefined &&
    DESIGN_STEP_SEGMENTS.includes(step)
  );
}

/** The share view's allow-list entry: `s/{token}`, two segments with a non-empty second, gated like `d/{id}`. Its
 *  own predicate because `proxy()` also needs it alone to decide `SHARE_VIEW_HEADERS`. */
function isSharePath(pathname: string): boolean {
  const routeSegments = localeStrippedSegments(pathname);
  return (
    routeSegments.length === 2 &&
    routeSegments[0] === "s" &&
    routeSegments[1] !== ""
  );
}

/** An account screen: a real locale first, then exactly `account/{page}` for a page named above. A path written any
 *  other way (no locale, a case variant, a longer path) is not one and gets the site's policy. */
function isAccountPath(pathname: string): boolean {
  return isAccountPageIn(pathname, [
    ...ACCOUNT_CHALLENGE_PAGES,
    ...ACCOUNT_TOKEN_PAGES,
    ...ACCOUNT_SIGNED_IN_PAGES,
  ]);
}

/** A staff page: a real locale, then `staff/{page}` for a page named above, `staff/kitchens/{id}` with a non-empty id,
 *  `staff/kitchens/{id}/3d`, or a page of the price dashboard's family. A path written any other way (no locale, a case
 *  variant, an escaped segment, a longer path, another fifth segment) is not one. */
function isStaffPath(pathname: string): boolean {
  const segments = pathname.split("/").filter(Boolean);
  const [locale, family, page] = segments;
  if (!hasLocale(routing.locales, locale) || family !== STAFF_FAMILY_SEGMENT) {
    return false;
  }
  if (page === STAFF_CATALOG_SEGMENT) return isStaffCatalogPath(segments);
  if (page === undefined || !STAFF_SIGNED_IN_PAGES.includes(page)) return false;
  return segments.length === 3 || isStaffKitchenPath(segments);
}

/** `kitchens/{id}` or `kitchens/{id}/3d`, the locale, the family and the page already checked. */
function isStaffKitchenPath(segments: readonly string[]): boolean {
  if (segments[2] !== STAFF_KITCHENS_PAGE) return false;
  return (
    segments.length === 4 ||
    (segments.length === 5 && segments[4] === STAFF_KITCHEN_3D_SEGMENT)
  );
}

/** `catalog/{section}` or `catalog/{section}/{id}`, the locale and the family already checked. */
function isStaffCatalogPath(segments: readonly string[]): boolean {
  const [, , , section] = segments;
  const isKnownSection =
    section !== undefined && STAFF_CATALOG_SECTIONS.includes(section);
  return isKnownSection && (segments.length === 4 || segments.length === 5);
}

/** The account screens that read a single-use token: the only ones that answer `Referrer-Policy: no-referrer`. */
function isAccountTokenPath(pathname: string): boolean {
  return isAccountPageIn(pathname, ACCOUNT_TOKEN_PAGES);
}

/** The account screens that show a Turnstile challenge, and the only paths whose policy names its frame. */
function isAccountChallengePath(pathname: string): boolean {
  return isAccountPageIn(pathname, ACCOUNT_CHALLENGE_PAGES);
}

function isAccountPageIn(pathname: string, pages: readonly string[]): boolean {
  const segments = pathname.split("/").filter(Boolean);
  const [locale, family, page] = segments;
  return (
    segments.length === 3 &&
    hasLocale(routing.locales, locale) &&
    family === ACCOUNT_FAMILY_SEGMENT &&
    page !== undefined &&
    pages.includes(page)
  );
}

/** `/api/presets/{id}/image` and the staff route's `/api/staff/presets/{id}/image`, unprefixed: the only two addresses a
 *  preset image is answered on (M13 P-18). A locale in front of `/api` is an ordinary framework 404, which gets the page
 *  policy like any other. */
function isPresetImagePath(pathname: string): boolean {
  const segments = pathname.split("/").filter(Boolean);
  const [api, ...route] = segments;
  if (api !== "api") return false;
  return (
    isImageRouteBelow(route, "presets") ||
    isImageRouteBelow(route, "staff", "presets")
  );
}

/** `{...prefix}/{id}/image`, nothing before or after: the one shape each preset image route has. */
function isImageRouteBelow(
  segments: readonly string[],
  ...prefix: readonly string[]
): boolean {
  const [id, image, ...rest] = segments.slice(prefix.length);
  const isUnderPrefix = prefix.every((word, index) => segments[index] === word);
  return (
    isUnderPrefix && id !== undefined && image === "image" && rest.length === 0
  );
}

/**
 * Next reads the request `Content-Security-Policy` to learn the nonce for its own bootstrap scripts, so it must be
 * the enforcing header name even while the response only reports: otherwise Next would emit unnonced scripts and the
 * report-only rollout would report every one of them.
 */
function withNonce(
  requestHeaders: Headers,
  nonce: string,
  policy: string,
): Headers {
  const headers = new Headers(requestHeaders);
  headers.set(NONCE_HEADER, nonce);
  headers.set(CSP_ENFORCED_HEADER, policy);
  return headers;
}

/** A copy without any `x-lemnaria-organization*` header and without `x-forwarded-host`. This copy is what next-intl and
 *  the page receive, and Next drops from the forwarded request every header the override list lacks, so nothing
 *  downstream sees what the client sent. */
function withoutUntrustedHeaders(requestHeaders: Headers): Headers {
  const headers = new Headers(requestHeaders);
  for (const name of [...headers.keys()]) {
    if (name.toLowerCase().startsWith(ORGANIZATION_HEADER_PREFIX)) {
      headers.delete(name);
    }
  }
  headers.delete(FORWARDED_HOST_HEADER);
  return headers;
}

function createNonce(): string {
  return btoa(crypto.randomUUID());
}
