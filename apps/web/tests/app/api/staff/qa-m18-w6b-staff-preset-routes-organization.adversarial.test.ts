import { StaffPresetStoreError } from "@lemnaria/persistence";
import type { OrganizationId, StaffPresetStore } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  accountRequest,
  captureConsole,
  freshAccountWorld,
} from "../../../support/account-world";
import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  setRequestHeaders,
} from "../../../support/request-world";
import { signedInAs } from "../../../support/staff-world";

/**
 * M18 W6b-5, adversarially, for the staff preset routes the implementer's request-level arm does not reach (list, image,
 * visibility, position, delete, working copy): the staff preset store is asked for with the organization of the
 * request's `Host` and no other, whatever else the request says. The store answers every call with a database failure
 * (a `503`), so what is read is which organization each route asked for.
 */
const asked: OrganizationId[] = [];

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () => ({
  getStaffPresetStore: (organization: OrganizationId): StaffPresetStore => {
    asked.push(organization);
    return new Proxy({} as StaffPresetStore, {
      get: () => () =>
        Promise.reject(
          new StaffPresetStoreError("list live presets", "database"),
        ),
    });
  },
}));

const lists = await import("@/app/api/staff/presets/route");
const image = await import("@/app/api/staff/presets/[id]/image/route");
const visibility = await import(
  "@/app/api/staff/presets/[id]/visibility/route"
);
const position = await import("@/app/api/staff/presets/[id]/position/route");
const deletion = await import("@/app/api/staff/presets/[id]/delete/route");
const workingCopy = await import(
  "@/app/api/staff/presets/[id]/working-copy/route"
);

const PRESET_ID = "P".repeat(21);
const params = { params: Promise.resolve({ id: PRESET_ID }) };
const PATH = `/api/staff/presets/${PRESET_ID}`;

type Call = (
  cookie: string,
  headers: Record<string, string>,
) => Promise<Response>;

const ROUTES: readonly (readonly [string, Call])[] = [
  [
    "list",
    (cookie, headers) =>
      lists.GET(accountRequest("/api/staff/presets", { cookie, headers })),
  ],
  [
    "image",
    (cookie, headers) =>
      image.GET(accountRequest(`${PATH}/image`, { cookie, headers }), params),
  ],
  [
    "visibility",
    (cookie, headers) =>
      visibility.POST(
        accountRequest(`${PATH}/visibility`, {
          method: "POST",
          cookie,
          headers,
          json: { status: "hidden" },
        }),
        params,
      ),
  ],
  [
    "position",
    (cookie, headers) =>
      position.POST(
        accountRequest(`${PATH}/position`, {
          method: "POST",
          cookie,
          headers,
          json: { toPosition: 1, expectedOrder: [PRESET_ID] },
        }),
        params,
      ),
  ],
  [
    "delete",
    (cookie, headers) =>
      deletion.POST(
        accountRequest(`${PATH}/delete`, {
          method: "POST",
          cookie,
          headers,
          json: { expectedOrder: [PRESET_ID] },
        }),
        params,
      ),
  ],
  [
    "working copy",
    (cookie, headers) =>
      workingCopy.POST(
        accountRequest(`${PATH}/working-copy`, {
          method: "POST",
          cookie,
          headers,
          json: {},
        }),
        params,
      ),
  ],
];

const NAMES_BETA = {
  "x-forwarded-host": BETA_HOST,
  "x-lemnaria-organization": String(BETA.id),
  "x-organization-id": String(BETA.id),
  forwarded: `host=${BETA_HOST}`,
};

beforeEach(() => {
  asked.length = 0;
  freshAccountWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(ROUTES)("the staff %s route", (_name, call) => {
  it.each([
    ["Acme's host", ACME_HOST, {}, ACME.id],
    [
      "Acme's host naming Beta in other headers",
      ACME_HOST,
      NAMES_BETA,
      ACME.id,
    ],
    ["Beta's host", BETA_HOST, {}, BETA.id],
    [
      "Beta's host naming Acme in other headers",
      BETA_HOST,
      {
        "x-forwarded-host": ACME_HOST,
        "x-organization-id": String(ACME.id),
      },
      BETA.id,
    ],
  ])(
    "asks the staff preset store for the organization of %s only",
    async (_case, host, extra, expected) => {
      serveRequestsFrom(host);
      setRequestHeaders({ host, ...extra });
      const { session } = await signedInAs(
        { role: "administrator" },
        "administrator@example.test",
      );

      await call(session.cookie, {
        "x-forwarded-for": "192.0.2.10",
        ...extra,
      });

      expect(asked.length).toBeGreaterThan(0);
      expect(new Set(asked)).toEqual(new Set([expected]));
    },
  );
});
