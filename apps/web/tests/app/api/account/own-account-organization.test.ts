import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { designNotFoundResponse } from "@/lib/server/design-errors";

import { drainAfterTasks } from "../../../support/after-queue";
import {
  DEFAULT_PASSWORD,
  PUBLIC_ORIGIN,
  aDesignId,
  accountRequest,
  captureConsole,
  jsonOf,
  wireOf,
  type AccountRequestInit,
  type OrganizationAwareAccountWorld,
} from "../../../support/account-world";
import { serveRequestsFrom } from "../../../support/request-world";
import { useMailReadyOrganizations } from "../../../support/mail-ready-organizations";
import {
  HOST_OF_A,
  HOST_OF_B,
  ORGANIZATION_A,
  ORGANIZATION_B,
  accountRowsOf,
  emptyTheMailbox,
  kitchenRowOf,
  mailbox,
  plantClient,
  plantKitchen,
  worldOfAAndB,
  type PlantedClient,
} from "./two-organization-account-fixtures";

const flag = vi.hoisted(() => ({ on: false }));

vi.mock("@/account/profile/email-change-enabled", () => ({
  get EMAIL_CHANGE_ENABLED() {
    return flag.on;
  },
}));
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-kitchen-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountKitchenStoreModule(),
  ),
);
vi.mock("next/server", async (original) => {
  const queue = await import("../../../support/after-queue");
  return queue.nextServerModule(await original<typeof import("next/server")>());
});
vi.mock("@/lib/server/mail/create-customer-mail-sender", () =>
  import("./two-organization-account-fixtures").then((fixtures) =>
    fixtures.customerMailSenderOfMailbox(),
  ),
);
vi.mock("@/lib/server/account/breached-password", () => ({
  isBreachedPassword: () => Promise.resolve("not-breached" as const),
}));

const { POST: requestEmailChange } = await import(
  "@/app/api/account/email-change/route"
);
const { POST: changePassword } = await import(
  "@/app/api/account/password/route"
);
const { GET: readProfile, PATCH: saveProfile } = await import(
  "@/app/api/account/profile/route"
);
const { POST: exportAccount } = await import("@/app/api/account/export/route");
const { GET: listKitchens } = await import("@/app/api/account/kitchens/route");
const { PATCH: renameKitchen, DELETE: deleteKitchen } = await import(
  "@/app/api/account/kitchens/[id]/route"
);
const { POST: duplicateKitchen } = await import(
  "@/app/api/account/kitchens/[id]/duplicate/route"
);
const { POST: hideKitchen } = await import(
  "@/app/api/account/kitchens/[id]/hide/route"
);

/**
 * M18 W4b-10 and W4b-11 for the signed-in account routes: password, profile, export, e-mail change, and the kitchens
 * list and mutations. Each entry point is sent to A's host with A's session and to B's host with B's, and the getters
 * it reached must have been asked for that host's organization and no other. The world holds only A and B, so a getter
 * handed a literal organization (Lemnaria's `2`) throws and the route answers `503`, which a test below rules out.
 * The kitchens cases hand A B's real kitchen ids: A's ordinary answer, B's rows byte-identical.
 */

const A_ADDRESS = "a-client@example.test";
const B_ADDRESS = "b-client@example.test";
const NEW_PASSWORD = "a brand new passphrase 77";

let world: OrganizationAwareAccountWorld;
let clientOfA: PlantedClient;
let clientOfB: PlantedClient;

beforeEach(async () => {
  flag.on = true;
  world = worldOfAAndB();
  emptyTheMailbox();
  captureConsole();
  useMailReadyOrganizations();
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", PUBLIC_ORIGIN);
  clientOfA = await plantClient(world, ORGANIZATION_A.id, A_ADDRESS);
  clientOfB = await plantClient(world, ORGANIZATION_B.id, B_ADDRESS);
});

afterEach(() => {
  flag.on = false;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Getter = "accounts" | "sessions" | "kitchens";

interface EntryPoint {
  readonly label: string;
  /** The status of a request that got all the way through: a refusal on the way would skip the getters behind it. */
  readonly status: number;
  /** Whether the client's kitchen is planted sent. Hiding needs it; deleting refuses it. */
  readonly isKitchenSent?: boolean;
  /** What only a request that ran to its end has done, beyond its status. */
  readonly proofOfCompletion?: (answer: Response) => void;
  /** The getters the entry point must have reached for a signed-in client. */
  readonly reaches: readonly Getter[];
  readonly send: (
    host: string,
    client: PlantedClient,
    kitchenId: string,
  ) => Promise<Response>;
}

function sendTo(host: string, path: string, init: AccountRequestInit) {
  serveRequestsFrom(host);
  return accountRequest(path, init);
}

function routeParams(id: string) {
  return { params: Promise.resolve({ id }) };
}

const ENTRY_POINTS: readonly EntryPoint[] = [
  {
    label: "POST /api/account/email-change (and its after() job)",
    status: 202,
    proofOfCompletion: () => {
      // The link and the notice to the requester are queued by `sendChangeMail`, which runs after the response.
      expect(mailbox.sender.sent).toHaveLength(2);
    },
    reaches: ["sessions", "accounts"],
    send: async (host, client) => {
      const answer = await requestEmailChange(
        sendTo(host, "/api/account/email-change", {
          method: "POST",
          cookie: client.cookie,
          json: {
            currentPassword: DEFAULT_PASSWORD,
            newEmail: "moving-to@example.test",
          },
        }),
      );
      await drainAfterTasks();
      return answer;
    },
  },
  {
    label: "POST /api/account/password",
    status: 200,
    proofOfCompletion: (answer) => {
      // `startSession` ran: the success response carries the replacing session's cookie.
      expect(answer.headers.getSetCookie()).toHaveLength(1);
    },
    reaches: ["sessions", "accounts"],
    send: (host, client) =>
      changePassword(
        sendTo(host, "/api/account/password", {
          method: "POST",
          cookie: client.cookie,
          json: {
            currentPassword: DEFAULT_PASSWORD,
            newPassword: NEW_PASSWORD,
          },
        }),
      ),
  },
  {
    label: "GET /api/account/profile",
    status: 200,
    reaches: ["sessions", "accounts"],
    send: (host, client) =>
      readProfile(
        sendTo(host, "/api/account/profile", { cookie: client.cookie }),
      ),
  },
  {
    label: "PATCH /api/account/profile",
    status: 200,
    reaches: ["sessions", "accounts"],
    send: (host, client) =>
      saveProfile(
        sendTo(host, "/api/account/profile", {
          method: "PATCH",
          cookie: client.cookie,
          json: { name: "Ana Popescu" },
        }),
      ),
  },
  {
    label: "POST /api/account/export",
    status: 200,
    reaches: ["sessions", "accounts", "kitchens"],
    send: (host, client) =>
      exportAccount(
        sendTo(host, "/api/account/export", {
          method: "POST",
          cookie: client.cookie,
          json: {},
        }),
      ),
  },
  {
    label: "GET /api/account/kitchens",
    status: 200,
    reaches: ["sessions", "kitchens"],
    send: (host, client) =>
      listKitchens(
        sendTo(host, "/api/account/kitchens", { cookie: client.cookie }),
      ),
  },
  {
    label: "PATCH /api/account/kitchens/[id]",
    status: 200,
    reaches: ["sessions", "kitchens"],
    send: (host, client, kitchenId) =>
      renameKitchen(
        sendTo(host, `/api/account/kitchens/${kitchenId}`, {
          method: "PATCH",
          cookie: client.cookie,
          json: { name: "Renamed" },
        }),
        routeParams(kitchenId),
      ),
  },
  {
    label: "DELETE /api/account/kitchens/[id]",
    status: 204,
    isKitchenSent: false,
    reaches: ["sessions", "kitchens"],
    send: (host, client, kitchenId) =>
      deleteKitchen(
        sendTo(host, `/api/account/kitchens/${kitchenId}`, {
          method: "DELETE",
          cookie: client.cookie,
        }),
        routeParams(kitchenId),
      ),
  },
  {
    label: "POST /api/account/kitchens/[id]/duplicate",
    status: 201,
    reaches: ["sessions", "kitchens"],
    send: (host, client, kitchenId) =>
      duplicateKitchen(
        sendTo(host, `/api/account/kitchens/${kitchenId}/duplicate`, {
          method: "POST",
          cookie: client.cookie,
          json: { name: "A copy" },
        }),
        routeParams(kitchenId),
      ),
  },
  {
    label: "POST /api/account/kitchens/[id]/hide",
    status: 204,
    reaches: ["sessions", "kitchens"],
    send: (host, client, kitchenId) =>
      hideKitchen(
        sendTo(host, `/api/account/kitchens/${kitchenId}/hide`, {
          method: "POST",
          cookie: client.cookie,
          json: {},
        }),
        routeParams(kitchenId),
      ),
  },
];

const ALL_GETTERS: readonly Getter[] = ["accounts", "sessions", "kitchens"];

function organizationsAsked(getter: Getter): Set<OrganizationId> {
  return new Set(world.asked[getter]);
}

/** Every organization the getter was asked for besides `expected`: a literal or a wrong one shows up here. */
function askedOtherThan(
  getter: Getter,
  expected: OrganizationId,
): readonly OrganizationId[] {
  return world.asked[getter].filter((asked) => asked !== expected);
}

describe.each(ENTRY_POINTS)(
  "$label",
  ({ status, isKitchenSent = true, proofOfCompletion, reaches, send }) => {
    it.each([
      ["A's host and A's client", HOST_OF_A, () => clientOfA, ORGANIZATION_A],
      ["B's host and B's client", HOST_OF_B, () => clientOfB, ORGANIZATION_B],
    ])(
      "asks only the organization of the request's host, for %s",
      async (_case, host, client, organization) => {
        const kitchenId = plantKitchen(
          world.storesOf(organization.id),
          client(),
          { isSent: isKitchenSent },
        );

        const answer = await send(host, client(), kitchenId);

        expect(answer.status).toBe(status);
        proofOfCompletion?.(answer);
        for (const getter of reaches) {
          expect(organizationsAsked(getter)).toEqual(
            new Set([organization.id]),
          );
        }
        for (const getter of ALL_GETTERS) {
          expect(askedOtherThan(getter, organization.id)).toEqual([]);
        }
      },
    );
  },
);

describe("a password change whose acknowledgement was lost", () => {
  it.each([
    ["A's host and A's client", HOST_OF_A, () => clientOfA, ORGANIZATION_A],
    ["B's host and B's client", HOST_OF_B, () => clientOfB, ORGANIZATION_B],
  ])(
    "is recovered by reading the host's own account store again, for %s",
    async (_case, host, client, organization) => {
      const { accounts } = world.storesOf(organization.id);
      const changeInStore = accounts.changePassword.bind(accounts);
      vi.spyOn(accounts, "changePassword").mockImplementation(
        async (change) => {
          await changeInStore(change);
          throw new Error("the acknowledgement was lost");
        },
      );

      const answer = await changePassword(
        sendTo(host, "/api/account/password", {
          method: "POST",
          cookie: client().cookie,
          json: {
            currentPassword: DEFAULT_PASSWORD,
            newPassword: NEW_PASSWORD,
          },
        }),
      );

      expect(answer.status).toBe(200);
      expect(askedOtherThan("accounts", organization.id)).toEqual([]);
      expect(askedOtherThan("sessions", organization.id)).toEqual([]);
    },
  );
});

describe("B's session cookie on A's host", () => {
  it.each(ENTRY_POINTS)(
    "is no session for $label: A's ordinary 401, no account or kitchen store reached, B's rows unchanged",
    async ({ send }) => {
      const rowsOfBBefore = accountRowsOf(world.storesOf(ORGANIZATION_B.id));

      const answer = await send(HOST_OF_A, clientOfB, "no-such-kitchen");

      expect(answer.status).toBe(401);
      expect(await jsonOf(answer)).toEqual({ status: "unauthenticated" });
      expect(world.asked.accounts).toEqual([]);
      expect(world.asked.kitchens).toEqual([]);
      expect(accountRowsOf(world.storesOf(ORGANIZATION_B.id))).toBe(
        rowsOfBBefore,
      );
    },
  );
});

describe("B's kitchen ids, handed to A's signed-in client on A's host", () => {
  const MUTATIONS: readonly [
    string,
    (id: string) => Promise<Response>,
    { readonly isSent: boolean },
  ][] = [
    [
      "rename",
      (id) =>
        renameKitchen(
          sendTo(HOST_OF_A, `/api/account/kitchens/${id}`, {
            method: "PATCH",
            cookie: clientOfA.cookie,
            json: { name: "Taken over" },
          }),
          routeParams(id),
        ),
      { isSent: false },
    ],
    [
      "delete",
      (id) =>
        deleteKitchen(
          sendTo(HOST_OF_A, `/api/account/kitchens/${id}`, {
            method: "DELETE",
            cookie: clientOfA.cookie,
          }),
          routeParams(id),
        ),
      { isSent: false },
    ],
    [
      "duplicate",
      (id) =>
        duplicateKitchen(
          sendTo(HOST_OF_A, `/api/account/kitchens/${id}/duplicate`, {
            method: "POST",
            cookie: clientOfA.cookie,
            json: { name: "A copy of B's" },
          }),
          routeParams(id),
        ),
      { isSent: false },
    ],
    [
      "hide",
      (id) =>
        hideKitchen(
          sendTo(HOST_OF_A, `/api/account/kitchens/${id}/hide`, {
            method: "POST",
            cookie: clientOfA.cookie,
            json: {},
          }),
          routeParams(id),
        ),
      { isSent: true },
    ],
  ];

  it.each(MUTATIONS)(
    "%s answers the not-found of a kitchen no one holds, and leaves B's kitchen byte-identical",
    async (_mutation, mutate, { isSent }) => {
      const kitchenOfB = plantKitchen(
        world.storesOf(ORGANIZATION_B.id),
        clientOfB,
        { isSent },
      );
      const rowOfBBefore = kitchenRowOf(
        world.storesOf(ORGANIZATION_B.id),
        kitchenOfB,
      );

      const answer = await mutate(kitchenOfB);

      expect(answer.status).toBe(404);
      expect(await jsonOf(answer)).toEqual(
        await jsonOf(designNotFoundResponse(kitchenOfB)),
      );
      expect(kitchenRowOf(world.storesOf(ORGANIZATION_B.id), kitchenOfB)).toBe(
        rowOfBBefore,
      );
      expect(organizationsAsked("kitchens")).toEqual(
        new Set([ORGANIZATION_A.id]),
      );
    },
  );

  it.each(MUTATIONS)(
    "%s gives the very answer an unknown id of the same shape gets",
    async (_mutation, mutate) => {
      const unknownId = aDesignId();
      const kitchenOfB = plantKitchen(
        world.storesOf(ORGANIZATION_B.id),
        clientOfB,
        { isSent: true },
      );

      const answerForB = await mutate(kitchenOfB);
      const answerForUnknown = await mutate(unknownId);
      expect([answerForB.status, answerForUnknown.status]).toEqual([404, 404]);
      const forB = await wireOf(answerForB);
      const forUnknown = await wireOf(answerForUnknown);

      expect(forB.replaceAll(kitchenOfB, "<id>")).toBe(
        forUnknown.replaceAll(unknownId, "<id>"),
      );
    },
  );

  it("lists none of B's kitchens, and exports none of B's kitchens or B's address", async () => {
    const kitchenOfB = plantKitchen(
      world.storesOf(ORGANIZATION_B.id),
      clientOfB,
      { isSent: true },
    );

    const listed = await listKitchens(
      sendTo(HOST_OF_A, "/api/account/kitchens", { cookie: clientOfA.cookie }),
    );
    const exported = await exportAccount(
      sendTo(HOST_OF_A, "/api/account/export", {
        method: "POST",
        cookie: clientOfA.cookie,
        json: {},
      }),
    );

    expect(await jsonOf(listed)).toMatchObject({ total: 0, kitchens: [] });
    expect(await exported.clone().text()).not.toContain(kitchenOfB);
    expect(await exported.clone().text()).not.toContain(B_ADDRESS);
    expect(await jsonOf(exported)).toMatchObject({
      account: { email: A_ADDRESS },
      kitchens: [],
    });
  });

  it("changes B's own kitchen on B's host, with B's client (the positive control)", async () => {
    const kitchenOfB = plantKitchen(
      world.storesOf(ORGANIZATION_B.id),
      clientOfB,
      { isSent: false },
    );
    const rowOfBBefore = kitchenRowOf(
      world.storesOf(ORGANIZATION_B.id),
      kitchenOfB,
    );

    const answer = await renameKitchen(
      sendTo(HOST_OF_B, `/api/account/kitchens/${kitchenOfB}`, {
        method: "PATCH",
        cookie: clientOfB.cookie,
        json: { name: "B's own rename" },
      }),
      routeParams(kitchenOfB),
    );

    expect(answer.status).toBe(200);
    expect(
      kitchenRowOf(world.storesOf(ORGANIZATION_B.id), kitchenOfB),
    ).not.toBe(rowOfBBefore);
    expect(organizationsAsked("kitchens")).toEqual(
      new Set([ORGANIZATION_B.id]),
    );
  });
});
