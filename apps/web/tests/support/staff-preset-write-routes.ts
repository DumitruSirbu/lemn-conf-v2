import { NextRequest } from "next/server";
import { expect } from "vitest";

import * as deleteModule from "@/app/api/staff/presets/[id]/delete/route";
import * as positionModule from "@/app/api/staff/presets/[id]/position/route";
import * as visibilityModule from "@/app/api/staff/presets/[id]/visibility/route";
import {
  STAFF_PRESET_DELETE_BY_ACCOUNT_DAY_POLICY,
  STAFF_PRESET_DELETE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY,
  type LimitPolicy,
} from "@/lib/server/rate-limit/limit-policy";

import {
  ORIGIN,
  accountRequest,
  currentAccountWorld,
  limiterLedger,
} from "./account-world";
import { currentStaffPresetWorld } from "./staff-preset-world";

// The staff preset write routes as one table; a file using it mocks the session store and the preset store instance.

export type PresetWriteRouteName = "visibility" | "move" | "delete";

type FrameworkHandler = (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => Response | Promise<Response>;

export type PresetWriteRequestInit = Parameters<typeof accountRequest>[1];

export interface RawPresetWriteInit {
  readonly cookie?: string;
  readonly body: BodyInit | ReadableStream<Uint8Array>;
  readonly contentType?: string;
}

export interface PresetWriteRoute {
  readonly name: PresetWriteRouteName;
  /** The hourly bucket of the route: the one a test preloads to spend it. */
  readonly policy: LimitPolicy;
  /** The names of every bucket one admitted request counts, in the order they are counted. */
  readonly countedPolicyNames: readonly string[];
  /** Whether a body the route refuses has already counted the account's bucket (the delete) or counted nothing. */
  readonly bodyRefusalSpendsBucket: boolean;
  /** Whether the same valid body answers 200 as often as the figure allows (a delete answers 404 the second time). */
  readonly isRepeatable: boolean;
  readonly path: (presetId: string) => string;
  /** A body the route answers 200 to when `presetId` is the only live preset. */
  readonly validBodyFor: (
    presetId: string,
  ) => Readonly<Record<string, unknown>>;
  readonly post: FrameworkHandler;
  /** Declared with no parameters; the framework hands every handler the request and its context, and so does this. */
  readonly head: FrameworkHandler;
  /** Every name the route module exports. */
  readonly exportedNames: readonly string[];
  readonly ask: (
    presetId: string,
    init: PresetWriteRequestInit,
  ) => Promise<Response>;
  readonly askRaw: (
    presetId: string,
    init: RawPresetWriteInit,
  ) => Promise<Response>;
}

function routeOf(
  definition: Omit<PresetWriteRoute, "ask" | "askRaw">,
): PresetWriteRoute {
  const { post, path } = definition;
  const context = (id: string) => ({ params: Promise.resolve({ id }) });
  return {
    ...definition,
    ask: async (presetId, init) =>
      post(
        accountRequest(path(presetId), {
          method: "POST",
          headers: { "x-forwarded-for": "192.0.2.10" },
          ...init,
        }),
        context(presetId),
      ),
    askRaw: async (presetId, { cookie, body, contentType }) => {
      const headers: Record<string, string> = {
        "sec-fetch-site": "same-origin",
        "x-forwarded-for": "192.0.2.10",
      };
      if (cookie !== undefined) headers.cookie = cookie;
      if (contentType !== undefined) headers["content-type"] = contentType;
      const init = { method: "POST", headers, body, duplex: "half" };
      return post(
        new NextRequest(
          `${ORIGIN}${path(presetId)}`,
          init as ConstructorParameters<typeof NextRequest>[1],
        ),
        context(presetId),
      );
    },
  };
}

export const VISIBILITY_WRITE_ROUTE = routeOf({
  name: "visibility",
  policy: STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY,
  countedPolicyNames: [STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY.name],
  bodyRefusalSpendsBucket: false,
  isRepeatable: true,
  path: (presetId) => `/api/staff/presets/${presetId}/visibility`,
  validBodyFor: () => ({ status: "hidden" }),
  post: visibilityModule.POST,
  head: visibilityModule.HEAD,
  exportedNames: Object.keys(visibilityModule),
});

export const MOVE_WRITE_ROUTE = routeOf({
  name: "move",
  policy: STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY,
  countedPolicyNames: [STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY.name],
  bodyRefusalSpendsBucket: false,
  isRepeatable: true,
  path: (presetId) => `/api/staff/presets/${presetId}/position`,
  validBodyFor: (presetId) => ({ toPosition: 1, expectedOrder: [presetId] }),
  post: positionModule.POST,
  head: positionModule.HEAD,
  exportedNames: Object.keys(positionModule),
});

export const DELETE_WRITE_ROUTE = routeOf({
  name: "delete",
  policy: STAFF_PRESET_DELETE_BY_ACCOUNT_POLICY,
  countedPolicyNames: [
    STAFF_PRESET_DELETE_BY_ACCOUNT_DAY_POLICY.name,
    STAFF_PRESET_DELETE_BY_ACCOUNT_POLICY.name,
  ],
  bodyRefusalSpendsBucket: true,
  isRepeatable: false,
  path: (presetId) => `/api/staff/presets/${presetId}/delete`,
  validBodyFor: (presetId) => ({ expectedOrder: [presetId] }),
  post: deleteModule.POST,
  head: deleteModule.HEAD,
  exportedNames: Object.keys(deleteModule),
});

export const PRESET_WRITE_ROUTES: readonly PresetWriteRoute[] = [
  VISIBILITY_WRITE_ROUTE,
  MOVE_WRITE_ROUTE,
  DELETE_WRITE_ROUTE,
];

/** The request reached no session, no bucket and no store: no session read, no port call, no count, no audit row. */
export function expectNothingReached(): void {
  expect(currentAccountWorld().calls).toEqual([]);
  expect(currentStaffPresetWorld().calls).toEqual([]);
  expect(limiterLedger.counted).toEqual([]);
  expect(currentStaffPresetWorld().fake.heldAuditEvents()).toEqual([]);
}

export const MAX_WRITE_BODY_BYTES = 8 * 1024;

/** The JSON text padded with spaces (which JSON ignores) to exactly `byteLength` bytes. */
export function paddedJsonOfLength(json: unknown, byteLength: number): string {
  const text = JSON.stringify(json);
  const spare = byteLength - new TextEncoder().encode(text).length;
  if (spare < 0) throw new Error("the JSON is longer than the length asked");
  return text + " ".repeat(spare);
}

/** A stream of `chunks`, made one at a time as the reader asks, so a test can count how many were pulled. */
export function pulledStreamOf(
  chunks: readonly Uint8Array[],
  onPull: () => void,
): ReadableStream<Uint8Array> {
  let next = 0;
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        onPull();
        const chunk = chunks[next];
        next += 1;
        if (chunk === undefined) controller.close();
        else controller.enqueue(chunk);
      },
    },
    { highWaterMark: 0 },
  );
}

export function chunksOf(
  bytes: Uint8Array,
  size: number,
): readonly Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let start = 0; start < bytes.length; start += size) {
    chunks.push(bytes.slice(start, start + size));
  }
  return chunks;
}

/** One delete of `presetId` as the administrator whose session cookie is `cookie`. */
export function deletion(
  presetId: string,
  cookie: string,
  json: unknown,
): Promise<Response> {
  return DELETE_WRITE_ROUTE.ask(presetId, { cookie, json });
}
