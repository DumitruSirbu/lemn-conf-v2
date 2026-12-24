import { createHash } from "node:crypto";

import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { NextRequest } from "next/server";
import { vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ORIGIN,
  currentAccountWorld,
  freshAccountWorld,
  limiterLedger,
} from "./account-world";
import { EXEMPTION_LOOKUP } from "./exemption-sessions";

/**
 * The design routes under test with their databases faked: the session and account stores (`account-world`), the
 * limiter's counters, and the repositories behind the routes. A test file registers the mocks, naming the factories
 * here, and builds its routes from `design-routes-table`. This module imports no route: a route is loaded while its
 * mock factory is being resolved, so a route imported here would wait on this module and this module on the route.
 */
export { EXEMPTION_LOOKUP };
export const OWNERSHIP_LOOKUP = "sessions.findLive";

export const DESIGN_ID = "V1StGXR8Z5jdHi6BmyT_a";
export const A_MINTED_ID = "b".repeat(21);
const WRITE_TOKEN = "write-token-of-the-design-under-test";
const WRITE_CREDENTIAL_HASH = createHash("sha256")
  .update(WRITE_TOKEN, "utf8")
  .digest("hex");
export const WRITE_COOKIE = `lemnaria_write_token_${DESIGN_ID}=${WRITE_TOKEN}`;
export const VISITOR_COOKIE = `__Host-lemnaria_visitor=${"a".repeat(43)}`;
const SOME_NETWORK = { "x-forwarded-for": "192.0.2.10" };

/** What the routes reached behind them, and how the repositories answer next. */
export const behind = {
  loaded: [] as unknown[],
  saved: [] as unknown[],
  shareCalls: [] as unknown[],
  noticeCalls: [] as unknown[],
  /** The organization each repository getter was asked for, in order. */
  organizationsAsked: [] as unknown[],
  saveFailure: undefined as Error | undefined,
  shareRefused: false,
  noticeOutcome: undefined as { kind: string } | undefined,
  /** Forgets what was reached. */
  forgetCalls(): void {
    this.loaded.length = 0;
    this.saved.length = 0;
    this.shareCalls.length = 0;
    this.noticeCalls.length = 0;
    this.organizationsAsked.length = 0;
  },
  /** What the repositories reached, as one value to compare between two sends. */
  reached(): string {
    return JSON.stringify([
      this.loaded,
      this.saved,
      this.shareCalls,
      this.noticeCalls,
    ]);
  },
  hasWritten(): boolean {
    return [this.saved, this.shareCalls, this.noticeCalls].some(
      (calls) => calls.length > 0,
    );
  },
  /** The names of the share-link operations asked, in order. */
  shareOperations(): string[] {
    return this.shareCalls.map((call) => (call as [string, unknown])[0]);
  },
  /** The names of the price-notice operations asked, in order. */
  noticeOperations(): string[] {
    return this.noticeCalls.map((call) => (call as [string, unknown])[0]);
  },
};

/** The factory of `vi.mock("@/lib/server/repository", …)`. */
export function repositoryModule() {
  const stores = {
    getRepository: () => ({
      loadOwned: (lookup: unknown) => {
        behind.loaded.push(lookup);
        return Promise.resolve({
          kind: "found",
          design: KITCHEN_L_DESIGN,
          revision: "1",
        });
      },
      saveAuthorized: (write: unknown) => {
        behind.saved.push(write);
        if (behind.saveFailure !== undefined) {
          return Promise.reject(behind.saveFailure);
        }
        return Promise.resolve({
          id: DESIGN_ID,
          revision: "2",
          ownsVisitor: true,
        });
      },
    }),
    getShareLinkRepository: () => ({
      issue: (call: unknown) => {
        behind.shareCalls.push(["issue", call]);
        return Promise.resolve(
          behind.shareRefused ? "refused" : { kind: "issued" },
        );
      },
      revoke: (call: unknown) => {
        behind.shareCalls.push(["revoke", call]);
        return Promise.resolve(behind.shareRefused ? "refused" : "revoked");
      },
      status: (call: unknown) => {
        behind.shareCalls.push(["status", call]);
        return Promise.resolve(
          behind.shareRefused ? "refused" : { active: false },
        );
      },
    }),
  };
  return {
    getRepository: (organization: unknown) => {
      behind.organizationsAsked.push(organization);
      return stores.getRepository();
    },
    getShareLinkRepository: (organization: unknown) => {
      behind.organizationsAsked.push(organization);
      return stores.getShareLinkRepository();
    },
  };
}

/** The factory of `vi.mock("@/lib/server/price-notice", …)`. */
export function priceNoticeModule() {
  return {
    readPriceNotice: (call: unknown) => {
      behind.noticeCalls.push(["read", call]);
      return Promise.resolve(
        behind.noticeOutcome ?? {
          kind: "notice",
          notice: { kind: "no-active-version", isSent: false },
        },
      );
    },
    acknowledgePrices: (call: { pair: unknown }) => {
      behind.noticeCalls.push(["acknowledge", call]);
      return Promise.resolve(
        behind.noticeOutcome ?? { kind: "acknowledged", pair: call.pair },
      );
    },
  };
}

/** The factory of `vi.mock("@/lib/server/share-token", …)`: two issued links compare equal byte for byte. */
export function fixedShareTokenModule() {
  return {
    createShareToken: () => ({
      token: "token-of-the-issued-link",
      hash: "hash-of-the-issued-link",
    }),
  };
}

/** A fresh account world and limiter, the network named, the console silenced. Pair it with `endDesignRoutesWorld`. */
export function startDesignRoutesWorld(): void {
  freshAccountWorld();
  behind.forgetCalls();
  behind.saveFailure = undefined;
  behind.shareRefused = false;
  behind.noticeOutcome = undefined;
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  limiterLedger.subjects.push({
    kind: "write-credential",
    subject: WRITE_CREDENTIAL_HASH,
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
}

export function endDesignRoutesWorld(): void {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
}

/** The session-store calls made so far, by `store.method`. */
export function sessionCalls(): string[] {
  return currentAccountWorld().calls.filter((call) =>
    call.startsWith("sessions."),
  );
}

export function exemptionLookups(): string[] {
  return sessionCalls().filter((call) => call === EXEMPTION_LOOKUP);
}

/** What a request to a design route carries. */
export interface Sent {
  readonly cookies: readonly string[];
  readonly headers?: Record<string, string>;
  /** `null` leaves the header out. */
  readonly secFetchSite?: string | null;
  readonly search?: string;
  readonly body?: string;
  /** Members a forgery adds to the body of a route that has one. */
  readonly bodyExtras?: Record<string, unknown>;
  /** `null` leaves the revision header out (PUT and PATCH). */
  readonly revision?: string | null;
  /** `null` leaves the media type out (acknowledge). */
  readonly contentType?: string | null;
  readonly id?: string;
}

export function requestTo(
  path: string,
  method: string,
  {
    cookies,
    headers = {},
    secFetchSite = "same-origin",
    search = "",
    body,
    id = DESIGN_ID,
  }: Sent,
  extraHeaders: Record<string, string> = {},
): NextRequest {
  return new NextRequest(`${ORIGIN}/api/designs/${id}${path}${search}`, {
    method,
    headers: {
      ...SOME_NETWORK,
      ...(secFetchSite === null ? {} : { "sec-fetch-site": secFetchSite }),
      ...(cookies.length === 0 ? {} : { cookie: cookies.join("; ") }),
      ...extraHeaders,
      ...headers,
    },
    ...(body === undefined ? {} : { body }),
  });
}

export function saveRequest(method: "PUT" | "PATCH", sent: Sent): NextRequest {
  const revision = sent.revision === undefined ? "1" : sent.revision;
  return requestTo(
    "",
    method,
    {
      ...sent,
      body:
        sent.body ??
        JSON.stringify({ ...KITCHEN_L_DESIGN, ...sent.bodyExtras }),
    },
    revision === null ? {} : { "x-expected-revision": revision },
  );
}

export function acknowledgeRequest(sent: Sent): NextRequest {
  const contentType =
    sent.contentType === undefined ? "application/json" : sent.contentType;
  return requestTo(
    "/price-notice/acknowledge",
    "POST",
    {
      ...sent,
      body:
        sent.body ??
        JSON.stringify({
          versionId: A_MINTED_ID,
          availabilityRevision: "1",
          ...sent.bodyExtras,
        }),
    },
    contentType === null ? {} : { "content-type": contentType },
  );
}

export function paramsOf(sent: Sent): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id: sent.id ?? DESIGN_ID }) };
}
