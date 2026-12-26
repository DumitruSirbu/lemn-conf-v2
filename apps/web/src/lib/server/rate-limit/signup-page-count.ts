import "server-only";

import { NextResponse } from "next/server";

import type { AppLocale } from "@/i18n/routing";
import {
  longestWaitSecondsOf,
  SIGNUP_PAGE_BY_BLOCK_CEILING,
  type PlatformCeilingPurpose,
} from "@/lib/server/rate-limit/limit-policy";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";
import {
  localeOfPath,
  refusedPageHeaders,
  refusedPageHtml,
} from "@/lib/server/rate-limit/page-limit-page";
import { judgeBlockCeiling } from "@/lib/server/signup/signup-ceiling";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

// Page reads on the sign-up host, counted in the platform's own table and under no organization (M23 W5 plan, section 5,
// first row, and section 3a, A7). The request interceptor reaches this module by one dynamic import, as it reaches the
// tenants' page limiter, so nothing of the limiter loads where no network source is named.

/** The ceiling this count is made under. Its figure and window are the policy's (`SIGNUP_PAGE_BY_BLOCK_CEILING`); typed
 *  as a purpose, so a renamed or removed one stops compiling here. */
const PAGE_CEILING: PlatformCeilingPurpose = "signup-page-by-block";

const LIMIT_REACHED_STATUS = 429;
const SHORTEST_WAIT_SECONDS = 1;

const ACCOUNT_FORM_OF_LOCALE: Readonly<
  Record<
    AppLocale,
    { readonly rateLimitedFallback: string; readonly retry: string }
  >
> = {
  ro: roMessages.accountForm,
  ru: ruMessages.accountForm,
};

/** The two sentences of a refused page: the account forms' own, so no sentence is new. Their tags are dropped, since the
 *  page is plain text and escapes whatever it is given. */
function wordsOf(locale: AppLocale): { sentence: string; retryLabel: string } {
  const form = ACCOUNT_FORM_OF_LOCALE[locale];
  return {
    sentence: form.rateLimitedFallback.replace(/<\/?strong>/g, ""),
    retryLabel: form.retry,
  };
}

/**
 * The `429` that stops a sign-up page read, or nothing when it is served. A read that cannot be judged is served (a page
 * is worth more than its count; `judgeBlockCeiling` has already written the one line of the cause), and so is a refusal
 * whose wait cannot be told in whole seconds inside the ceiling's window. Never rejects for a store's failure.
 */
export async function refusalOfSignUpPageRead(
  headers: HeaderReader,
  pathname: string,
): Promise<NextResponse | undefined> {
  const decision = await judgeBlockCeiling(PAGE_CEILING, headers);
  if (decision.kind !== "refuse") return undefined;
  if (!isTellableWait(decision.retryAfterSeconds)) return undefined;
  const locale = localeOfPath(pathname);
  return new NextResponse(refusedPageHtml({ locale, ...wordsOf(locale) }), {
    status: LIMIT_REACHED_STATUS,
    headers: refusedPageHeaders(decision.retryAfterSeconds),
  });
}

function isTellableWait(seconds: number): boolean {
  return (
    Number.isInteger(seconds) &&
    seconds >= SHORTEST_WAIT_SECONDS &&
    seconds <= longestWaitSecondsOf(SIGNUP_PAGE_BY_BLOCK_CEILING.window)
  );
}
