import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  CONSUMER,
  CONSUMER_HOST,
  directoryWithConsumer,
} from "../../../lib/server/organization/directory-for-tests";
import {
  aDesign,
  aDesignId,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  freshStaffActionsWorld,
  freshStaffActionsWorldOfOrganization,
  noteRequest,
  plantActionKitchenIn,
  signedInStaffNamed,
  statusRequest,
  unhideRequest,
  type StaffActionsWorld,
} from "../../../support/staff-actions-world";
import {
  freshSeenWorld,
  freshSeenWorldOfOrganization,
  plantSeenKitchenIn,
  seenRequest,
  type SeenWorld,
} from "../../../support/staff-seen-world";
import {
  SENT_AT,
  UPDATED_AT,
  freshStaffWorld,
  freshStaffWorldOfOrganization,
  type StaffWorld,
} from "../../../support/staff-world";

/** Every operation any route asked of a rate-limit store, with its arguments: a bucket's key is one of them. */
const bucketOperations = vi.hoisted(() => ({ asked: [] as string[] }));

vi.mock("@/lib/server/rate-limit/rate-limit-store-instance", () =>
  import("../../../support/request-world").then((world) => ({
    getRateLimitStore: (organization: never) => {
      const store = world.rateLimitStoreOf(organization);
      return new Proxy(store, {
        get(target, property, receiver) {
          const member = Reflect.get(target, property, receiver) as unknown;
          if (typeof member !== "function") return member;
          return (...args: unknown[]) => {
            bucketOperations.asked.push(
              `${String(property)}:${JSON.stringify(args)}`,
            );
            return (member as (...asked: unknown[]) => unknown).apply(
              target,
              args,
            );
          };
        },
      });
    },
  })),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-kitchen-reader-instance", () =>
  import("../../../support/staff-world").then((world) =>
    world.staffKitchenReaderModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../../../support/staff-world").then((world) =>
    world.staffAuditStoreModule(),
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

const { GET: LIST } = await import("@/app/api/staff/kitchens/route");
const { GET: ONE } = await import("@/app/api/staff/kitchens/[id]/route");
const { GET: ONE_IN_3D } = await import(
  "@/app/api/staff/kitchens/[id]/3d/route"
);
const { GET: CHANGED_COUNT } = await import(
  "@/app/api/staff/kitchens/changed-count/route"
);
const { GET: AUDIT } = await import("@/app/api/staff/audit/route");
const { POST: NOTES } = await import(
  "@/app/api/staff/kitchens/[id]/notes/route"
);
const { PUT: STATUS } = await import(
  "@/app/api/staff/kitchens/[id]/status/route"
);
const { POST: UNHIDE } = await import(
  "@/app/api/staff/kitchens/[id]/unhide/route"
);
const { POST: SEEN } = await import("@/app/api/staff/kitchens/[id]/seen/route");

/**
 * M20 Q5, W1 second slice, QA of claims (a) and (b), through the real routes over the fakes.
 *
 * For each route that reaches one kitchen, an unsent kitchen of the consumer organization is asked for beside an id no
 * kitchen has, in one world, and the two answers must be the same on the wire (status, every header, the body), in the
 * `[account]` log, in the buckets counted, in the port calls made, and in what the stores and the audit log hold
 * afterwards. Each such route also has a positive control, a sent kitchen of the same shape, because a world in which
 * every request fails for another reason (a session of another organization, an audit ledger that refuses its actor)
 * would make "unsent equals unknown" true of everything. A manufacturer is asked the same questions and answers them as
 * it always has.
 */

const NETWORK = { "x-forwarded-for": "192.0.2.10" };
const MANUFACTURER_HOST = "lemnaria-fallback.example";

type Shape = "owned" | "owned-hidden" | "visitor";
const UNSENT_SHAPES: readonly Shape[] = ["owned", "owned-hidden", "visitor"];

interface Worlds {
  readonly staff: StaffWorld;
  readonly actions: StaffActionsWorld;
  readonly seen: SeenWorld;
  readonly console: ReturnType<typeof captureConsole>;
  readonly cookie: string;
  readonly staffAccountId: string;
}

async function startWorlds(kind: "consumer" | "manufacturer"): Promise<Worlds> {
  freshAccountWorld();
  const lemnariaStaff = freshStaffWorld();
  const lemnariaActions = freshStaffActionsWorld();
  const lemnariaSeen = freshSeenWorld();
  const logged = captureConsole();
  useOrganizationDirectory(directoryWithConsumer());
  if (kind === "consumer") {
    serveRequestsFrom(CONSUMER_HOST);
  } else {
    serveRequestsFrom(MANUFACTURER_HOST);
  }
  const staff =
    kind === "consumer"
      ? freshStaffWorldOfOrganization(CONSUMER.id)
      : lemnariaStaff;
  const actions =
    kind === "consumer"
      ? freshStaffActionsWorldOfOrganization(CONSUMER.id)
      : lemnariaActions;
  const seen =
    kind === "consumer"
      ? freshSeenWorldOfOrganization(CONSUMER.id)
      : lemnariaSeen;
  const signedIn = await signedInStaffNamed(
    { role: "administrator" },
    "administrator@example.test",
  );
  return {
    staff,
    actions,
    seen,
    console: logged,
    cookie: signedIn.session.cookie,
    staffAccountId: signedIn.account.id,
  };
}

/** The kitchen of this id in each of the three stores a staff route can reach, as the shape says. */
function plantKitchen(
  worlds: Worlds,
  id: string,
  {
    shape,
    isSent,
    clientId = aDesignId(),
    hasChangedRequest = false,
  }: {
    readonly shape: Shape;
    readonly isSent: boolean;
    readonly clientId?: string;
    /** A request stored at a revision other than the kitchen's: a sent kitchen with one is changed after seen. */
    readonly hasChangedRequest?: boolean;
  },
): void {
  const accountId = shape === "visitor" ? null : clientId;
  if (accountId !== null) {
    worlds.staff.reader.plantAccount({
      id: accountId,
      email: `client-${accountId.slice(0, 6).toLowerCase()}@example.test`,
      name: "Ana Client",
      phone: null,
      address: null,
    });
  }
  worlds.staff.reader.plantKitchen({
    id,
    name: null,
    design: aDesign(id.slice(0, 4)),
    accountId,
    sentAt: isSent ? SENT_AT : null,
    updatedAt: UPDATED_AT,
    isHidden: shape === "owned-hidden",
    isDeletedByClient: false,
  });
  if (hasChangedRequest) {
    worlds.staff.reader.plantRequest({
      clientRequestId: aDesignId(),
      designId: id,
      reference: `LM-${id.slice(0, 6)}`,
      createdAt: SENT_AT,
      designRevision: "2",
    });
  }
  plantActionKitchenIn(worlds.actions, {
    id,
    accountId,
    isSent,
    isHidden: shape === "owned-hidden",
  } as never);
  plantSeenKitchenIn(worlds.seen, {
    designId: id,
    isSent,
    hasAccount: shape !== "visitor",
  });
}

interface Observation {
  readonly status: number;
  readonly headers: readonly (readonly [string, string])[];
  readonly body: string;
  readonly logLines: string;
  readonly bucketsCounted: readonly string[];
  readonly bucketOperations: readonly string[];
  readonly portCalls: readonly string[];
}

interface Route {
  readonly name: string;
  /** The status of the control: a sent kitchen of the shape this route needs. */
  readonly success: number;
  readonly needsHidden: boolean;
  /** Whether the route counts the account's own bucket before it asks for the kitchen. */
  readonly countsABucket: boolean;
  readonly ask: (id: string, cookie: string) => Promise<Response>;
}

function context(id: string) {
  return { params: Promise.resolve({ id }) };
}

function read(path: string, cookie: string) {
  return accountRequest(path, { cookie, headers: NETWORK });
}

const ROUTES: readonly Route[] = [
  {
    name: "kitchen detail",
    success: 200,
    needsHidden: false,
    countsABucket: true,
    ask: (id, cookie) =>
      ONE(read(`/api/staff/kitchens/${id}`, cookie), context(id)),
  },
  ...[undefined, "sent", "current"].map(
    (version): Route => ({
      name: `3D view, version ${version ?? "(none)"}`,
      success: 200,
      needsHidden: false,
      countsABucket: true,
      ask: (id, cookie) =>
        ONE_IN_3D(
          accountRequest(`/api/staff/kitchens/${id}/3d`, {
            cookie,
            headers: NETWORK,
            ...(version === undefined ? {} : { search: `?version=${version}` }),
          }),
          context(id),
        ),
    }),
  ),
  {
    name: "note",
    success: 201,
    needsHidden: false,
    countsABucket: false,
    ask: (id, cookie) =>
      NOTES(noteRequest(id, { cookie, json: { text: "A note" } }), context(id)),
  },
  {
    name: "status",
    success: 200,
    needsHidden: false,
    countsABucket: false,
    ask: (id, cookie) =>
      STATUS(
        statusRequest(id, {
          cookie,
          json: { status: "contacted", from: "new" },
        }),
        context(id),
      ),
  },
  {
    name: "unhide",
    success: 204,
    needsHidden: true,
    countsABucket: false,
    ask: (id, cookie) => UNHIDE(unhideRequest(id, { cookie }), context(id)),
  },
  {
    name: "seen mark",
    success: 200,
    needsHidden: false,
    countsABucket: false,
    ask: (id, cookie) =>
      SEEN(
        seenRequest(id, { cookie, json: { displayedRevision: "5" } }),
        context(id),
      ),
  },
];

async function observe(
  worlds: Worlds,
  route: Route,
  id: string,
  maskedIds: readonly string[],
): Promise<Observation> {
  const callsBefore = [
    ...worlds.staff.calls,
    ...worlds.actions.calls,
    ...worlds.seen.calls,
  ].length;
  const countedBefore = limiterLedger.counted.length;
  const operationsBefore = bucketOperations.asked.length;
  const linesBefore = worlds.console.accountLines().length;
  const answer = await route.ask(id, worlds.cookie);
  const mask = (text: string) =>
    maskedIds.reduce((masked, one) => masked.replaceAll(one, "<id>"), text);
  const calls = [
    ...worlds.staff.calls,
    ...worlds.actions.calls,
    ...worlds.seen.calls,
  ].slice(callsBefore);
  return {
    status: answer.status,
    headers: [...answer.headers]
      .map(([name, value]) => [name, mask(value)] as const)
      .sort(([first], [second]) => first.localeCompare(second)),
    body: mask(await answer.clone().text()),
    logLines: mask(
      JSON.stringify(worlds.console.accountLines().slice(linesBefore)),
    ),
    bucketsCounted: limiterLedger.counted.slice(countedBefore),
    bucketOperations: bucketOperations.asked.slice(operationsBefore),
    portCalls: calls,
  };
}

function heldOf(worlds: Worlds, id: string) {
  return {
    notes: worlds.actions.store.heldNotes(id),
    status: worlds.actions.store.heldStatus(id),
    isHidden: worlds.actions.store.heldKitchen(id)?.isHidden,
    seenRevision: worlds.seen.store.heldSeenRevision(id),
  };
}

function everyAuditRowOf(worlds: Worlds) {
  return [
    ...worlds.staff.audit.heldEvents(),
    ...worlds.seen.ledger.heldEvents(),
  ];
}

beforeEach(() => {
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("an unsent kitchen of the consumer organization, asked for beside an unknown id", () => {
  describe.each(ROUTES.map((route) => [route.name, route] as const))(
    "%s",
    (_name, route) => {
      it.each(UNSENT_SHAPES.map((shape) => [shape] as const))(
        "answers an unsent %s kitchen exactly as it answers an unknown id, and changes nothing",
        async (shape) => {
          const worlds = await startWorlds("consumer");
          const unsentId = aDesignId();
          const unknownId = aDesignId();
          plantKitchen(worlds, unsentId, { shape, isSent: false });
          const heldBefore = heldOf(worlds, unsentId);

          const onUnsent = await observe(worlds, route, unsentId, [
            unsentId,
            unknownId,
          ]);
          const onUnknown = await observe(worlds, route, unknownId, [
            unsentId,
            unknownId,
          ]);

          expect(onUnknown.status).toBe(404);
          expect(onUnsent).toEqual(onUnknown);
          if (route.countsABucket) {
            expect(onUnsent.bucketOperations.length).toBeGreaterThan(0);
          }
          expect(heldOf(worlds, unsentId)).toEqual(heldBefore);
          expect(everyAuditRowOf(worlds)).toEqual([]);
        },
      );

      it("answers a sent kitchen with its success, so the same world can tell a kitchen from none", async () => {
        const worlds = await startWorlds("consumer");
        const sentId = aDesignId();
        plantKitchen(worlds, sentId, {
          shape: route.needsHidden ? "owned-hidden" : "owned",
          isSent: true,
        });

        const answer = await route.ask(sentId, worlds.cookie);

        expect(answer.status).toBe(route.success);
      });
    },
  );

  it("changes nothing else about a sent kitchen's answers: a visitor's sent kitchen is read, noted and marked seen", async () => {
    const worlds = await startWorlds("consumer");
    const sentId = aDesignId();
    plantKitchen(worlds, sentId, { shape: "visitor", isSent: true });

    const answers = await Promise.all(
      ROUTES.filter((route) => !route.needsHidden).map(
        async (route) => (await route.ask(sentId, worlds.cookie)).status,
      ),
    );

    expect(answers.every((status) => status === 200 || status === 201)).toBe(
      true,
    );
  });
});

describe("the consumer organization's list and counters, beside the same world without its unsent kitchens", () => {
  const SEGMENTS = ["sent", "drafts", "all"] as const;
  const PATHS = [
    ...SEGMENTS.flatMap((segment) => [
      `/api/staff/kitchens?segment=${segment}`,
      `/api/staff/kitchens?segment=${segment}&q=client`,
      `/api/staff/kitchens?segment=${segment}&q=nobody-has-this`,
      `/api/staff/kitchens?segment=${segment}&onlyChanged=true`,
      `/api/staff/kitchens?segment=${segment}&page=2`,
      `/api/staff/kitchens?segment=${segment}&page=3`,
    ]),
    "/api/staff/kitchens?segment=sent&status=new",
    "/api/staff/kitchens?segment=sent&status=closed",
    "/api/staff/kitchens",
  ];
  const SENT_COUNT = 23;
  const UNSENT_COUNT = 30;
  const CHANGED_SENT_COUNT = 5;

  /** The rows of one scenario, made once so two worlds hold the same ids and the same clients. */
  const scenario = {
    clientId: aDesignId(),
    sentIds: Array.from({ length: SENT_COUNT }, () => aDesignId()),
    unsentIds: Array.from({ length: UNSENT_COUNT }, () => aDesignId()),
  };

  async function worldWith(includesUnsent: boolean) {
    const worlds = await startWorlds("consumer");
    scenario.sentIds.forEach((id, index) => {
      plantKitchen(worlds, id, {
        shape: "owned",
        isSent: true,
        clientId: scenario.clientId,
        hasChangedRequest: index < CHANGED_SENT_COUNT,
      });
    });
    if (includesUnsent) {
      scenario.unsentIds.forEach((id, index) => {
        plantKitchen(worlds, id, {
          shape: UNSENT_SHAPES[index % UNSENT_SHAPES.length] ?? "owned",
          isSent: false,
          clientId: scenario.clientId,
          hasChangedRequest: true,
        });
      });
    }
    return worlds;
  }

  async function wireOfEveryPath(worlds: Worlds): Promise<string[]> {
    const wires: string[] = [];
    for (const path of PATHS) {
      const answer = await LIST(read(path, worlds.cookie));
      wires.push(
        JSON.stringify([
          path,
          answer.status,
          [...answer.headers].sort(([first], [second]) =>
            first.localeCompare(second),
          ),
          await answer.text(),
        ]),
      );
    }
    return wires;
  }

  it("answers every segment, search, filter and page byte for byte as the world without the unsent kitchens does", async () => {
    const withUnsent = await wireOfEveryPath(await worldWith(true));
    const without = await wireOfEveryPath(await worldWith(false));

    expect(withUnsent).toEqual(without);
    expect(
      withUnsent.some((wire) => wire.includes(scenario.sentIds[0] ?? "?")),
    ).toBe(true);
    for (const wire of withUnsent) {
      for (const id of scenario.unsentIds) expect(wire).not.toContain(id);
    }
  });

  it("reports the same total and page size as a world with no unsent kitchen, and no draft under drafts", async () => {
    const worlds = await worldWith(true);

    const all = await LIST(
      read("/api/staff/kitchens?segment=all", worlds.cookie),
    );
    const drafts = await LIST(
      read("/api/staff/kitchens?segment=drafts", worlds.cookie),
    );

    const allBody = (await jsonOf(all)) as {
      total: number;
      kitchens: unknown[];
    };
    const draftsBody = (await jsonOf(drafts)) as {
      total: number;
      kitchens: unknown[];
    };
    expect([allBody.total, allBody.kitchens.length]).toEqual([SENT_COUNT, 20]);
    expect([draftsBody.total, draftsBody.kitchens]).toEqual([0, []]);
  });

  it("answers the changed count as the world without the unsent kitchens does", async () => {
    const withUnsent = await worldWith(true);
    const countWith = await CHANGED_COUNT(
      read("/api/staff/kitchens/changed-count", withUnsent.cookie),
    );
    const without = await worldWith(false);
    const countWithout = await CHANGED_COUNT(
      read("/api/staff/kitchens/changed-count", without.cookie),
    );

    expect(countWith.status).toBe(200);
    expect(await jsonOf(countWith)).toEqual({ count: CHANGED_SENT_COUNT });
    expect(await countWith.text()).toBe(await countWithout.text());
  });

  it("holds no unsent id in the audit list or the audit rows, after every route has been asked for each unsent kitchen", async () => {
    const worlds = await worldWith(true);
    await LIST(read("/api/staff/kitchens?segment=all", worlds.cookie));
    for (const id of scenario.unsentIds) {
      for (const route of ROUTES) await route.ask(id, worlds.cookie);
    }

    const audit = await AUDIT(read("/api/staff/audit", worlds.cookie));
    const text = await audit.text();

    expect(audit.status).toBe(200);
    expect(text).toContain("kitchens-listed");
    const everything = text + JSON.stringify(everyAuditRowOf(worlds));
    for (const id of scenario.unsentIds) expect(everything).not.toContain(id);
  });
});

describe("the consumer organization's audit list, over rows that already name a kitchen", () => {
  function plantOpened(worlds: Worlds, designId: string, minute: number) {
    worlds.staff.audit.plant({
      id: aDesignId(),
      occurredAt: new Date(Date.UTC(2026, 9, 20, 10, minute)),
      actorAccountId: worlds.staffAccountId,
      action: "kitchen-opened",
      designId,
      subjectAccountId: null,
      detail: null,
    });
  }

  it("shows a row naming a sent kitchen, which proves the route lists planted rows at all", async () => {
    const worlds = await startWorlds("consumer");
    const sentId = aDesignId();
    plantKitchen(worlds, sentId, { shape: "owned", isSent: true });
    plantOpened(worlds, sentId, 1);

    const answer = await AUDIT(read("/api/staff/audit", worlds.cookie));

    expect(answer.status).toBe(200);
    expect(await answer.text()).toContain(sentId);
  });

  it("names no unsent kitchen: a row that already names one is not listed with its id", async () => {
    const worlds = await startWorlds("consumer");
    const unsentId = aDesignId();
    plantKitchen(worlds, unsentId, { shape: "owned", isSent: false });
    plantOpened(worlds, unsentId, 1);

    const answer = await AUDIT(read("/api/staff/audit", worlds.cookie));

    expect(answer.status).toBe(200);
    expect(await answer.text()).not.toContain(unsentId);
  });
});

describe("a manufacturer's staff, beside the same questions", () => {
  it.each(ROUTES.map((route) => [route.name, route] as const))(
    "%s: an unsent owned kitchen is still reachable, and a visitor's draft still is not",
    async (_name, route) => {
      const worlds = await startWorlds("manufacturer");
      const ownedId = aDesignId();
      const visitorId = aDesignId();
      plantKitchen(worlds, ownedId, {
        shape: route.needsHidden ? "owned-hidden" : "owned",
        isSent: false,
      });
      plantKitchen(worlds, visitorId, {
        shape: route.needsHidden ? "owned-hidden" : "visitor",
        isSent: false,
      });
      const expectedOwned = route.name === "status" ? 409 : route.success;

      const onOwned = await route.ask(ownedId, worlds.cookie);

      expect(onOwned.status).toBe(expectedOwned);
      if (!route.needsHidden) {
        const onVisitors = await route.ask(visitorId, worlds.cookie);
        expect(onVisitors.status).toBe(404);
      }
    },
  );

  it("lists an unsent owned kitchen under drafts and all, and a sent kitchen under sent", async () => {
    const worlds = await startWorlds("manufacturer");
    const unsentId = aDesignId();
    const sentId = aDesignId();
    plantKitchen(worlds, unsentId, { shape: "owned", isSent: false });
    plantKitchen(worlds, sentId, { shape: "owned", isSent: true });

    const listed = async (segment: string) =>
      JSON.stringify(
        await jsonOf(
          await LIST(
            read(`/api/staff/kitchens?segment=${segment}`, worlds.cookie),
          ),
        ),
      );

    const [inSent, inDrafts, inAll] = [
      await listed("sent"),
      await listed("drafts"),
      await listed("all"),
    ];

    expect([
      inSent.includes(unsentId),
      inDrafts.includes(unsentId),
      inAll.includes(unsentId),
      inSent.includes(sentId),
      inDrafts.includes(sentId),
    ]).toEqual([false, true, true, true, false]);
  });
});
