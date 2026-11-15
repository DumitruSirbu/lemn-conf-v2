import {
  KITCHEN_L_DESIGN,
  PRESET_THUMBNAIL_HEIGHT_PX,
  PRESET_THUMBNAIL_WIDTH_PX,
  presetRoomOf,
  type Design,
} from "@lemnaria/configurator-domain";
import {
  FakePresetRepository,
  type LoadOwnedOutcome,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { vi } from "vitest";

import { LIMIT_EXEMPTION_DEADLINE_MS } from "@/lib/server/rate-limit/limit-exemption";
import { PRESET_READ_POLICY } from "@/lib/server/rate-limit/limit-policy";

import {
  ORIGIN,
  currentAccountWorld,
  limiterLedger,
  seedSession,
  seedUnverifiedAccount,
  seedVerifiedAccount,
} from "./account-world";
import {
  DESIGN_ID,
  EXEMPTION_LOOKUP,
  VISITOR_COOKIE,
  WRITE_COOKIE,
  endDesignRoutesWorld,
  startDesignRoutesWorld,
} from "./design-routes-world";
import { base64Of, pngOf } from "./png-fixture";

/**
 * The three preset routes under test with their databases faked: the session and account stores (`account-world`), the
 * limiter's counters and the preset repository (the persistence package's fake). A test file registers the mocks, naming
 * the factories here, and imports the routes after them. This module imports no route, for the reason
 * `design-routes-world` gives.
 */

const STORED_REVISION = "1";
const FROZEN_INSTANT = new Date("2026-11-15T10:00:00.000Z");

/** What the preset routes reached behind them. */
export const presetWorld = {
  presets: new FakePresetRepository(),
  /** How many times the design's own credentials were checked against the store. */
  authorizedLoads: 0,
};

/** The factory of `vi.mock("@/lib/server/repository", …)`. */
export function presetRepositoriesModule() {
  return {
    getPresetRepository: () => presetWorld.presets,
    getAuthorizedDesignRepository: () => ({
      loadAuthorized: (): Promise<LoadOwnedOutcome> => {
        presetWorld.authorizedLoads += 1;
        return Promise.resolve({
          kind: "found",
          design: KITCHEN_L_DESIGN,
          revision: STORED_REVISION,
        });
      },
    }),
  };
}

/** A fresh account world and limiter, an empty preset store and the network named. Pair it with `endPresetWorld`. */
export function startPresetWorld(): void {
  startDesignRoutesWorld();
  presetWorld.presets = new FakePresetRepository();
  presetWorld.authorizedLoads = 0;
}

export function endPresetWorld(): void {
  endDesignRoutesWorld();
}

export type Staffer = "operator" | "administrator";

/** The `Cookie` pair of a live session of a verified account with this role. */
export async function sessionCookieOfRole(
  role: "client" | Staffer,
): Promise<string> {
  const account = await seedVerifiedAccount({
    email: `${role}@example.test`,
    role,
  });
  return (await seedSession(account)).cookie;
}

/** The session of a staff account whose address is not confirmed: it holds no capability, so it is never exempt. */
export async function sessionCookieOfUnconfirmed(
  role: Staffer,
): Promise<string> {
  const account = await seedUnverifiedAccount(
    `unconfirmed-${role}@example.test`,
  );
  currentAccountWorld().accounts.setRoleOf(account.id, role);
  return (await seedSession(account)).cookie;
}

export function failTheExemptionLookup(): void {
  currentAccountWorld().failOn(EXEMPTION_LOOKUP);
}

export function hangTheExemptionLookup(): void {
  currentAccountWorld().intercept(
    EXEMPTION_LOOKUP,
    () => new Promise<never>(() => undefined),
  );
}

export function forgetWhatWasDone(): void {
  limiterLedger.counted.length = 0;
  currentAccountWorld().calls.length = 0;
}

/** Sends with the clock frozen, so a `Retry-After` cannot differ by a tick between two sends. */
export async function sendFrozen<Answer>(
  send: () => Promise<Answer>,
): Promise<Answer> {
  vi.useFakeTimers({ now: FROZEN_INSTANT });
  try {
    return await send();
  } finally {
    vi.useRealTimers();
  }
}

/** Sends while the exemption's lookup hangs; the clock advances to the deadline and no further. */
export async function sendWhileTheLookupHangs<Answer>(
  send: () => Promise<Answer>,
): Promise<Answer> {
  hangTheExemptionLookup();
  vi.useFakeTimers({ now: FROZEN_INSTANT });
  try {
    const pending = send();
    await vi.advanceTimersByTimeAsync(LIMIT_EXEMPTION_DEADLINE_MS);
    return await pending;
  } finally {
    vi.useRealTimers();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The public reads

/** What a request to a preset read route carries. */
export interface ReadSent {
  /** `undefined` is a visitor with no session. */
  readonly cookie?: string | undefined;
  /** `null` leaves the header out. */
  readonly secFetchSite?: string | null;
  readonly headers?: Record<string, string>;
}

const SOME_NETWORK = { "x-forwarded-for": "192.0.2.10" };

function readHeaders({
  cookie,
  secFetchSite = "same-origin",
  headers = {},
}: ReadSent): Record<string, string> {
  return {
    ...SOME_NETWORK,
    ...(secFetchSite === null ? {} : { "sec-fetch-site": secFetchSite }),
    ...(cookie === undefined ? {} : { cookie }),
    ...headers,
  };
}

export const PRESET_READ_POLICY_NAME = PRESET_READ_POLICY.name;

/** The query naming the room of `KITCHEN_L_DESIGN`, the room the seeded preset is in. */
export function seededRoomQuery(): string {
  const { shape, walls } = presetRoomOf(KITCHEN_L_DESIGN);
  const parameters = new URLSearchParams({ shape, a: String(walls.aMm) });
  if (walls.bMm !== undefined) parameters.set("b", String(walls.bMm));
  if (walls.cMm !== undefined) parameters.set("c", String(walls.cMm));
  return parameters.toString();
}

export function listRequest(sent: ReadSent, query = seededRoomQuery()) {
  return new NextRequest(`${ORIGIN}/api/presets?${query}`, {
    headers: readHeaders(sent),
  });
}

/** The id is encoded into the URL; the framework hands the route its own copy, which `imageParams` is. */
export function imageRequest(sent: ReadSent, id: string) {
  return new NextRequest(
    `${ORIGIN}/api/presets/${encodeURIComponent(id)}/image`,
    { headers: readHeaders(sent) },
  );
}

export function imageParams(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

/** Stores one published preset and answers its id, so the image route has a 200 to give. */
export async function seedPublishedPreset(
  design: Design = KITCHEN_L_DESIGN,
): Promise<string> {
  const { shape, walls, heightMm } = presetRoomOf(design);
  const recorded = await presetWorld.presets.record({
    shape,
    walls,
    heightMm,
    design,
    typedName: "Kitchen in L",
    thumbnail: validPng(),
    thumbnailType: "image/png",
  });
  return recorded.id;
}

// ---------------------------------------------------------------------------------------------------------------------
// The save

/** What a request to `POST /api/designs/{id}/preset` carries. */
export interface SaveSent {
  /** The session's `Cookie` pair; the design's own credentials are always sent beside it. */
  readonly cookie?: string | undefined;
  readonly secFetchSite?: string | null;
  /** Added last, so a header named here replaces the one the request would carry. */
  readonly headers?: Record<string, string>;
  /** The whole body as sent, in place of the valid one. */
  readonly body?: string;
  /** Members laid over the valid body's; one that is `undefined` leaves that member out. */
  readonly fields?: Record<string, unknown>;
}

export function saveRequest({
  cookie,
  secFetchSite = "same-origin",
  headers = {},
  body,
  fields = {},
}: SaveSent): NextRequest {
  const cookies = [WRITE_COOKIE, VISITOR_COOKIE, ...(cookie ? [cookie] : [])];
  return new NextRequest(`${ORIGIN}/api/designs/${DESIGN_ID}/preset`, {
    method: "POST",
    headers: {
      ...SOME_NETWORK,
      ...(secFetchSite === null ? {} : { "sec-fetch-site": secFetchSite }),
      cookie: cookies.join("; "),
      ...headers,
    },
    body:
      body ??
      JSON.stringify({
        revision: STORED_REVISION,
        name: "Kitchen in L",
        imageType: "image/png",
        image: base64Of(validPng()),
        ...fields,
      }),
  });
}

export function storedPresetCount(): number {
  return presetWorld.presets.heldPresets().length;
}

export function saveParams(): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id: DESIGN_ID }) };
}

function validPng(): Uint8Array {
  return pngOf(PRESET_THUMBNAIL_WIDTH_PX, PRESET_THUMBNAIL_HEIGHT_PX);
}
