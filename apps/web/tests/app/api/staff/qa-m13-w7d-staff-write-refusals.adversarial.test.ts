import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  captureConsole,
  cookieOfValue,
  freshAccountWorld,
} from "../../../support/account-world";
import {
  freshSeenWorld,
  plantSeenKitchen,
  type SeenWorld,
} from "../../../support/staff-seen-world";
import {
  freshStaffActionsWorld,
  plantActionKitchen,
  signedInStaffNamed,
  type StaffActionsWorld,
} from "../../../support/staff-actions-world";
import {
  NOTES_ROUTE,
  SEEN_ROUTE,
  STATUS_ROUTE,
  UNHIDE_ROUTE,
  UNKNOWN_ID,
  type AskInit,
} from "../../../support/staff-write-routes";
import {
  freshStaffWorld,
  signedInAs,
  type StaffCaller,
  type StaffWorld,
} from "../../../support/staff-world";
import {
  REFUSAL_WIRE,
  WRITTEN_BODY,
  type RecordedWire,
  type RefusalRouteName,
} from "../../../support/staff-write-refusal-wire";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-kitchen-actions-store-instance", () =>
  import("../../../support/staff-actions-world").then((world) =>
    world.staffKitchenActionsStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/kitchen-change-store-instance", () =>
  import("../../../support/staff-seen-world").then((world) =>
    world.kitchenChangeStoreModule(),
  ),
);

/**
 * The note, status, unhide and seen routes refuse a hostile request as recorded in `REFUSAL_WIRE`, to the byte: the
 * status, the headers that carry meaning, the body text and the audit rows left behind. A served write is pinned by its
 * status and its one row.
 */

const OVER_THE_BODY_BOUND = 9 * 1024;

let staffWorld: StaffWorld;
let actions: StaffActionsWorld;
let seenWorld: SeenWorld;

beforeEach(() => {
  freshAccountWorld();
  staffWorld = freshStaffWorld();
  actions = freshStaffActionsWorld();
  seenWorld = freshSeenWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function wireOfAnswer(
  answer: Response,
  plantedId: string,
): Promise<RecordedWire> {
  return {
    status: answer.status,
    body:
      answer.status < 300
        ? WRITTEN_BODY
        : (await answer.text()).replaceAll(plantedId, "<planted-id>"),
    retryAfter: answer.headers.get("retry-after"),
    cacheControl: answer.headers.get("cache-control"),
    contentType: answer.headers.get("content-type"),
    setCookie: answer.headers.get("set-cookie"),
    auditRows: rowsWritten(),
  };
}

const ROUTES = {
  notes: NOTES_ROUTE,
  status: STATUS_ROUTE,
  unhide: UNHIDE_ROUTE,
  seen: SEEN_ROUTE,
};

type Kitchen =
  | "ready"
  | "unsent"
  | "deleted-by-client"
  | "unknown"
  | "malformed";

interface Attack {
  readonly name: string;
  readonly caller: StaffCaller | "anonymous" | "malformed-cookie";
  readonly kitchen?: Kitchen;
  /** The body as JSON or text; left out, the route's valid body. */
  readonly body?: unknown;
  readonly init?: Pick<AskInit, "contentType" | "secFetchSite">;
}

const OPERATOR: StaffCaller = { role: "operator" };

const COMMON_ATTACKS: readonly Attack[] = [
  {
    name: "cross-site",
    caller: OPERATOR,
    init: { secFetchSite: "cross-site" },
  },
  {
    name: "cross-site and anonymous",
    caller: "anonymous",
    init: { secFetchSite: "cross-site" },
  },
  {
    name: "same-site is not same-origin",
    caller: OPERATOR,
    init: { secFetchSite: "same-site" },
  },
  { name: "text/plain", caller: OPERATOR, init: { contentType: "text/plain" } },
  { name: "no media type", caller: OPERATOR, init: { contentType: null } },
  {
    name: "json with a charset",
    caller: OPERATOR,
    init: { contentType: "application/json; charset=utf-8" },
  },
  {
    name: "oversized body",
    caller: OPERATOR,
    body: { pad: "x".repeat(OVER_THE_BODY_BOUND) },
  },
  { name: "anonymous", caller: "anonymous" },
  { name: "malformed cookie", caller: "malformed-cookie" },
  { name: "client", caller: { role: "client" } },
  {
    name: "client with an unconfirmed address",
    caller: { role: "client", isVerified: false },
  },
  {
    name: "operator with an unconfirmed address",
    caller: { role: "operator", isVerified: false },
  },
  {
    name: "administrator with an unconfirmed address",
    caller: { role: "administrator", isVerified: false },
  },
  {
    name: "client and a malformed id",
    caller: { role: "client" },
    kitchen: "malformed",
  },
  { name: "malformed id", caller: OPERATOR, kitchen: "malformed" },
  { name: "unknown kitchen", caller: OPERATOR, kitchen: "unknown" },
  { name: "unsent kitchen", caller: OPERATOR, kitchen: "unsent" },
  {
    name: "kitchen deleted by its client",
    caller: OPERATOR,
    kitchen: "deleted-by-client",
  },
  { name: "body that is not JSON", caller: OPERATOR, body: "{not json" },
  { name: "body that is an array", caller: OPERATOR, body: "[]" },
  { name: "body that is null", caller: OPERATOR, body: "null" },
  {
    name: "an inherited member name",
    caller: OPERATOR,
    body: '{"__proto__":{}}',
  },
];

const BODY_ATTACKS: Readonly<Record<RefusalRouteName, readonly Attack[]>> = {
  notes: [
    { name: "no members", caller: OPERATOR, body: {} },
    { name: "empty text", caller: OPERATOR, body: { text: "" } },
    { name: "blank text", caller: OPERATOR, body: { text: "   \n\t " } },
    { name: "text that is a number", caller: OPERATOR, body: { text: 5 } },
    {
      name: "text over the note bound",
      caller: OPERATOR,
      body: { text: "n".repeat(2001) },
    },
    {
      name: "an extra member",
      caller: OPERATOR,
      body: { text: "ok", extra: 1 },
    },
  ],
  status: [
    { name: "no members", caller: OPERATOR, body: {} },
    {
      name: "a status that does not exist",
      caller: OPERATOR,
      body: { status: "bogus", from: "new" },
    },
    {
      name: "a stale from",
      caller: OPERATOR,
      body: { status: "contacted", from: "closed" },
    },
    {
      name: "the same status",
      caller: OPERATOR,
      body: { status: "new", from: "new" },
    },
    {
      name: "both members wrong",
      caller: OPERATOR,
      body: { status: 1, from: 2 },
    },
    {
      name: "an extra member",
      caller: OPERATOR,
      body: { status: "contacted", from: "new", x: 1 },
    },
  ],
  unhide: [],
  seen: [
    { name: "no members", caller: OPERATOR, body: {} },
    {
      name: "a revision with a leading zero",
      caller: OPERATOR,
      body: { displayedRevision: "05" },
    },
    {
      name: "a revision that is a number",
      caller: OPERATOR,
      body: { displayedRevision: 5 },
    },
    {
      name: "a negative revision",
      caller: OPERATOR,
      body: { displayedRevision: "-1" },
    },
    {
      name: "a revision past the widest",
      caller: OPERATOR,
      body: { displayedRevision: "9223372036854775808" },
    },
    {
      name: "an extra member",
      caller: OPERATOR,
      body: { displayedRevision: "5", x: 1 },
    },
  ],
};

function plantedKitchenFor(route: RefusalRouteName, kitchen: Kitchen): string {
  if (kitchen === "malformed") return "abc";
  if (kitchen === "unknown") return UNKNOWN_ID;
  if (route === "seen") {
    return plantSeenKitchen({
      ...(kitchen === "unsent" ? { isSent: false } : {}),
      ...(kitchen === "deleted-by-client" ? { isDeletedByClient: true } : {}),
    }).designId;
  }
  return plantActionKitchen({
    ...(route === "unhide" ? { isHidden: true } : {}),
    ...(kitchen === "unsent" ? { isSent: false } : {}),
    ...(kitchen === "deleted-by-client" ? { isDeletedByClient: true } : {}),
  }).id;
}

async function cookieOf(
  caller: Attack["caller"],
  email: string,
): Promise<string | undefined> {
  if (caller === "anonymous") return undefined;
  if (caller === "malformed-cookie") return cookieOfValue("short");
  const { session } = await signedInStaffNamed(caller, email);
  return session.cookie;
}

function askRoute(
  route: RefusalRouteName,
  id: string,
  attack: Attack,
  cookie: string | undefined,
): Promise<Response> {
  const { body, init = {} } = attack;
  return ROUTES[route].ask(id, {
    ...(cookie === undefined ? {} : { cookie }),
    ...(body === undefined ? {} : { json: body }),
    ...init,
  });
}

function rowsWritten(): number {
  return (
    staffWorld.audit.heldEvents().length + seenWorld.ledger.heldEvents().length
  );
}

describe.each(["notes", "status", "unhide", "seen"] as const)(
  "the %s route's refusals",
  (route) => {
    it.each([...COMMON_ATTACKS, ...BODY_ATTACKS[route]])(
      "$name is answered with the recorded status, headers and body, and leaves the recorded audit rows",
      async (attack) => {
        const kitchen = attack.kitchen ?? "ready";
        const cookie = await cookieOf(attack.caller, "caller@example.test");
        const id = plantedKitchenFor(route, kitchen);

        const answer = await askRoute(route, id, attack, cookie);

        const key = `${route} / ${attack.name}`;
        expect(await wireOfAnswer(answer, id), key).toEqual(REFUSAL_WIRE[key]);
      },
    );
  },
);

describe("the refusals keep their order", () => {
  it.each(["notes", "status", "unhide", "seen"] as const)(
    "%s: a cross-site request from a client is cross-site, and a client with a malformed id is forbidden",
    async (route) => {
      const client = await signedInAs({ role: "client" });
      const id = plantedKitchenFor(route, "ready");

      const crossSite = await askRoute(
        route,
        id,
        {
          name: "x",
          caller: { role: "client" },
          init: { secFetchSite: "cross-site" },
        },
        client.session.cookie,
      );
      const clientAtMalformedId = await askRoute(
        route,
        "abc",
        { name: "y", caller: { role: "client" } },
        client.session.cookie,
      );

      expect([crossSite.status, clientAtMalformedId.status]).toEqual([
        REFUSAL_WIRE[`${route} / cross-site`]?.status,
        403,
      ]);
      expect(actions.calls).toEqual([]);
      expect(seenWorld.calls).toEqual([]);
    },
  );
});
