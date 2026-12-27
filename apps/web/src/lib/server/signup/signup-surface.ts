// Pure and free of `server-only`: `proxy.ts` imports it statically, so it imports only the three pure readers of the
// host the owner names, and no package.
import { hostNormalForm } from "@/lib/server/organization/host-normal-form";
import { selectHostSource } from "@/lib/server/organization/host-source";
import {
  readPlatformSignupHost,
  readTenantApex,
} from "@/lib/server/organization/platform-host-variables";
import type { PlatformHostEnvironment } from "@/lib/server/organization/platform-host-variables";

/** The sign-up pages differ in what their response carries (M23 W5 plan, D3). */
export type SignUpPageKind = "form" | "verify";

/** A page of the sign-up surface: the segments after the locale, `["signup"]` for `/ro/signup`. */
export interface ListedSignUpPage {
  readonly segments: readonly string[];
  readonly kind: SignUpPageKind;
}

const LISTED_PAGES: readonly ListedSignUpPage[] = Object.freeze([
  Object.freeze({ segments: Object.freeze(["signup"]), kind: "form" as const }),
  Object.freeze({
    segments: Object.freeze(["signup", "verify"]),
    kind: "verify" as const,
  }),
]);

/**
 * The pages the sign-up host serves. A page joins this list in the commit that adds its `page.tsx` and not before, so the
 * host answers `404` for every path it has no page for (plan §3a, A2); a test holds each entry to a file.
 */
export function listedSignUpPages(): readonly ListedSignUpPage[] {
  return LISTED_PAGES;
}

/** The four handlers, exact: until one is built `api/[...unmatched]` answers an empty `404` and resolves nothing. */
export const SIGNUP_HANDLER_PATHS: readonly string[] = [
  "/api/signup/availability",
  "/api/signup/submit",
  "/api/signup/verify/read",
  "/api/signup/verify/confirm",
];

/** The one language the sign-up pages are served in until the owner approves Russian (plan D15). A page asks it too, as
 *  the proxy's `307` is not its only check. */
export const SIGN_UP_SERVED_LOCALE = "ro";
const REDIRECTED_LOCALE = "ru";

export interface SignUpRequestFacts {
  readonly environment: PlatformHostEnvironment;
  readonly headers: { get(name: string): string | null };
  readonly pathname: string;
  readonly listedPages: readonly ListedSignUpPage[];
}

/** What the sign-up host does with a request: nothing (it is another host), refuse it, or pass it on. */
export type SignUpHostJudgement =
  | { readonly kind: "not-the-sign-up-host" }
  | { readonly kind: "refused" }
  | { readonly kind: "handler" }
  | { readonly kind: "page"; readonly page: SignUpPageKind }
  | { readonly kind: "redirect-to-romanian"; readonly pathname: string };

const NOT_THE_SIGN_UP_HOST: SignUpHostJudgement = {
  kind: "not-the-sign-up-host",
};
const REFUSED: SignUpHostJudgement = { kind: "refused" };
const HANDLER: SignUpHostJudgement = { kind: "handler" };

/**
 * Whether a request is the sign-up host's, and if so what it gets (plan D3, §3a A2). A host is recognised only when the
 * owner names `Host` as the trusted source and `PLATFORM_SIGNUP_HOST` is configured (malformed counts as absent), and
 * the request's host, in the form the resolver compares, is that host whole. Every other request, with no header read
 * at all when there is no source, is `not-the-sign-up-host`. On the host, nothing is passed on unless `TENANT_APEX` is
 * configured too, and then only the exact paths of the list and the handlers. Reads no store and no directory.
 */
export function judgeSignUpRequest(
  facts: SignUpRequestFacts,
): SignUpHostJudgement {
  if (!isSignUpHost(facts)) return NOT_THE_SIGN_UP_HOST;
  if (readTenantApex(facts.environment).kind !== "configured") return REFUSED;
  return judgedPath(facts.pathname, facts.listedPages);
}

/** Whether the deployment's environment can recognise a sign-up host at all: a header names the host, and
 *  `PLATFORM_SIGNUP_HOST` is well-formed. It reads no request, so a caller asks it before it reads a header. */
export function isSignUpHostRecognisable(
  environment: PlatformHostEnvironment,
): boolean {
  return recognisedSignUpHost(environment) !== undefined;
}

/** Whether the request's host is the sign-up host, complete surface or not. The resolver asks it too: a path the proxy's
 *  matcher skips still belongs to no organization on this host. */
export function isSignUpHost({
  environment,
  headers,
}: Pick<SignUpRequestFacts, "environment" | "headers">): boolean {
  const recognised = recognisedSignUpHost(environment);
  if (recognised === undefined) return false;
  const requested = headers.get(recognised.header);
  return requested !== null && hostNormalForm(requested) === recognised.host;
}

function recognisedSignUpHost(
  environment: PlatformHostEnvironment,
): { readonly header: string; readonly host: string } | undefined {
  const source = selectHostSource(environment);
  const signUpHost = readPlatformSignupHost(environment);
  if (source.kind !== "header" || signUpHost.kind !== "configured") {
    return undefined;
  }
  return { header: source.header, host: signUpHost.host };
}

function judgedPath(
  pathname: string,
  listedPages: readonly ListedSignUpPage[],
): SignUpHostJudgement {
  if (SIGNUP_HANDLER_PATHS.includes(pathname)) return HANDLER;
  const [leading, locale, ...rest] = pathname.split("/");
  if (leading !== "" || locale === undefined) return REFUSED;
  const page = listedPages.find((listed) => isSameSegments(listed, rest));
  if (page === undefined) return REFUSED;
  if (locale === SIGN_UP_SERVED_LOCALE)
    return { kind: "page", page: page.kind };
  return locale === REDIRECTED_LOCALE
    ? {
        kind: "redirect-to-romanian",
        pathname: `/${[SIGN_UP_SERVED_LOCALE, ...rest].join("/")}`,
      }
    : REFUSED;
}

function isSameSegments(
  { segments }: ListedSignUpPage,
  candidate: readonly string[],
): boolean {
  return (
    segments.length === candidate.length &&
    segments.every((segment, index) => segment === candidate[index])
  );
}

/** The segment a sign-up address is rewritten to on every other host: no route has this name, and a `_` folder is
 *  private in Next, so the address falls to `[locale]/[...unmatched]` as it did before the sign-up pages existed. */
export const UNMATCHED_SEGMENT = "_unmatched";

const SIGNUP_SEGMENT = "signup";

/** The two top-level folders that carry a catch-all of their own, which no rewrite may enter; a test holds the pair to
 *  the listing of `app/`. */
export const FOLDERS_WITH_THEIR_OWN_CATCH_ALL: readonly string[] = [
  "api",
  "internal",
];

/**
 * The path a sign-up address is rewritten to, or nothing when it is no sign-up address (plan §3a, A3 and A4): the same
 * path with only its second segment replaced, `/ro/signup/verify` to `/ro/_unmatched/verify`. Decided from the path
 * alone, so it needs no host: the second segment, decoded once as the locale prefix is (a malformed escape is no
 * match), is exactly `signup`, and the first is neither `api` nor `internal`.
 */
export function unmatchedPathOf(pathname: string): string | undefined {
  const segments = pathname.split("/");
  const [leading, first, second] = segments;
  if (leading !== "" || first === undefined || first === "") return undefined;
  if (FOLDERS_WITH_THEIR_OWN_CATCH_ALL.includes(first)) return undefined;
  if (second === undefined || decodedOrUndefined(second) !== SIGNUP_SEGMENT) {
    return undefined;
  }
  return [leading, first, UNMATCHED_SEGMENT, ...segments.slice(3)].join("/");
}

function decodedOrUndefined(segment: string): string | undefined {
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}
