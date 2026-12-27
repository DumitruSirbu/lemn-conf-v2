import type { Browser, BrowserContextOptions } from "@playwright/test";

import {
  openWatchedContext,
  type ChallengeDouble,
} from "../../e2e-signup/support/fixtures";
import { LEMNARIA_HOST } from "../servers";

// The browsers of the journey: the sign-up and the visitor's are a phone (390 x 844, touch), the staff's a desktop, since
// the phone's price list has no inline price button. Every context is watched (no request to a host outside the run's,
// no page error, no violation of the page's own policy) and given a challenge double that builds the token the journey's
// siteverify reads: the page's host and the widget's action.

export const PHONE: BrowserContextOptions = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

export const DESKTOP: BrowserContextOptions = {
  viewport: { width: 1440, height: 900 },
};

const PAGE_BOUND_CHALLENGE: ChallengeDouble = {
  tokenExpression: `"v1|" + location.hostname + "|" + options.action`,
};

export function openJourneyContext(
  browser: Browser,
  contextOptions: BrowserContextOptions,
) {
  return openWatchedContext(browser, {
    challenge: PAGE_BOUND_CHALLENGE,
    ownHosts: [LEMNARIA_HOST],
    contextOptions,
  });
}
