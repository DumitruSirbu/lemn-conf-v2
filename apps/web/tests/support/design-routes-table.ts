import { type NextResponse } from "next/server";

import {
  READ_POLICY,
  SAVE_BY_BLOCK_POLICY,
  SAVE_BY_CREDENTIAL_POLICY,
  SHARE_WRITE_POLICY,
} from "@/lib/server/rate-limit/limit-policy";

import { GET as readNotice } from "@/app/api/designs/[id]/price-notice/route";
import { POST as acknowledgeNotice } from "@/app/api/designs/[id]/price-notice/acknowledge/route";
import {
  DELETE as revokeShare,
  GET as readShareStatus,
  POST as issueShare,
} from "@/app/api/designs/[id]/share/route";
import {
  GET as loadDesign,
  PATCH as saveByPatch,
  PUT as saveByPut,
} from "@/app/api/designs/[id]/route";
import {
  VISITOR_COOKIE,
  WRITE_COOKIE,
  acknowledgeRequest,
  paramsOf,
  requestTo,
  saveRequest,
  type Sent,
} from "./design-routes-world";

/**
 * The design handlers that sit behind the customer limits, one entry each. Import this module after the
 * test's `vi.mock` calls for the stores and repositories: it loads the routes.
 */
export interface RouteUnderTest {
  readonly label: string;
  /** The bucket a refusing limiter is told to refuse, and the one a refused request is counted in. */
  readonly policy: string;
  /** Every bucket a request this route allows is counted in, in order. */
  readonly countedWhenJudged: readonly string[];
  readonly succeeds: number;
  readonly isRead: boolean;
  /** The cookies that make the request the design's owner, besides a session. */
  readonly ownerCookies: readonly string[];
  /** The status a cross-site request with the owner's cookies and a refusing limiter is answered with. */
  readonly crossSiteWithOwnerStatus: number;
  /** Whether a cross-site request is answered before the limiter is reached. */
  readonly crossSiteIsRefusedBeforeTheLimiter: boolean;
  readonly send: (sent: Sent) => Promise<NextResponse>;
}

const SAVE_POLICIES = [
  SAVE_BY_BLOCK_POLICY.name,
  SAVE_BY_CREDENTIAL_POLICY.name,
];

function saveRoute(method: "PUT" | "PATCH"): RouteUnderTest {
  const save = method === "PUT" ? saveByPut : saveByPatch;
  return {
    label: `${method} the design`,
    policy: SAVE_BY_BLOCK_POLICY.name,
    countedWhenJudged: SAVE_POLICIES,
    succeeds: 200,
    isRead: false,
    ownerCookies: [WRITE_COOKIE, VISITOR_COOKIE],
    crossSiteWithOwnerStatus: 429,
    crossSiteIsRefusedBeforeTheLimiter: false,
    send: (sent) => save(saveRequest(method, sent), paramsOf(sent)),
  };
}

export const ROUTES: readonly RouteUnderTest[] = [
  {
    label: "GET the design",
    policy: READ_POLICY.name,
    countedWhenJudged: [READ_POLICY.name],
    succeeds: 200,
    isRead: true,
    ownerCookies: [VISITOR_COOKIE],
    crossSiteWithOwnerStatus: 429,
    crossSiteIsRefusedBeforeTheLimiter: false,
    send: (sent) => loadDesign(requestTo("", "GET", sent), paramsOf(sent)),
  },
  saveRoute("PUT"),
  saveRoute("PATCH"),
  {
    label: "POST the share link",
    policy: SHARE_WRITE_POLICY.name,
    countedWhenJudged: [SHARE_WRITE_POLICY.name],
    succeeds: 201,
    isRead: false,
    ownerCookies: [WRITE_COOKIE, VISITOR_COOKIE],
    crossSiteWithOwnerStatus: 404,
    crossSiteIsRefusedBeforeTheLimiter: true,
    send: (sent) =>
      issueShare(requestTo("/share", "POST", sent), paramsOf(sent)),
  },
  {
    label: "DELETE the share link",
    policy: SHARE_WRITE_POLICY.name,
    countedWhenJudged: [SHARE_WRITE_POLICY.name],
    succeeds: 204,
    isRead: false,
    ownerCookies: [WRITE_COOKIE, VISITOR_COOKIE],
    crossSiteWithOwnerStatus: 404,
    crossSiteIsRefusedBeforeTheLimiter: true,
    send: (sent) =>
      revokeShare(requestTo("/share", "DELETE", sent), paramsOf(sent)),
  },
  {
    label: "GET the share link's status",
    policy: READ_POLICY.name,
    countedWhenJudged: [READ_POLICY.name],
    succeeds: 200,
    isRead: true,
    ownerCookies: [WRITE_COOKIE, VISITOR_COOKIE],
    crossSiteWithOwnerStatus: 404,
    crossSiteIsRefusedBeforeTheLimiter: true,
    send: (sent) =>
      readShareStatus(requestTo("/share", "GET", sent), paramsOf(sent)),
  },
  {
    label: "GET the price notice",
    policy: READ_POLICY.name,
    countedWhenJudged: [READ_POLICY.name],
    succeeds: 200,
    isRead: true,
    ownerCookies: [WRITE_COOKIE],
    crossSiteWithOwnerStatus: 429,
    crossSiteIsRefusedBeforeTheLimiter: false,
    send: (sent) =>
      readNotice(requestTo("/price-notice", "GET", sent), paramsOf(sent)),
  },
  {
    label: "POST the price notice's acknowledgement",
    policy: SAVE_BY_BLOCK_POLICY.name,
    countedWhenJudged: SAVE_POLICIES,
    succeeds: 200,
    isRead: false,
    ownerCookies: [WRITE_COOKIE],
    crossSiteWithOwnerStatus: 404,
    crossSiteIsRefusedBeforeTheLimiter: true,
    send: (sent) => acknowledgeNotice(acknowledgeRequest(sent), paramsOf(sent)),
  },
];

export const WRITE_ROUTES = ROUTES.filter(({ isRead }) => !isRead);
export const READ_ROUTES = ROUTES.filter(({ isRead }) => isRead);
export const SAVE_ROUTES = ROUTES.filter(({ label }) =>
  /^(PUT|PATCH) /.test(label),
);

export function routeLabelled(label: string): RouteUnderTest {
  const route = ROUTES.find((candidate) => candidate.label === label);
  if (route === undefined) throw new Error(`No route is labelled "${label}".`);
  return route;
}
