import {
  KITCHEN_L_DESIGN,
  PRESET_THUMBNAIL_HEIGHT_PX,
  PRESET_THUMBNAIL_WIDTH_PX,
  SAMPLE_PRICE_BOOK,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  CONSUMER,
  CONSUMER_HOST,
  directoryWithConsumer,
} from "../../../lib/server/organization/directory-for-tests";
import {
  aDesignId,
  accountRequest,
  captureConsole,
  limiterLedger,
  wireOf,
} from "../../../support/account-world";
import { freshPriceDashboardWorld } from "../../../support/price-dashboard-world";
import { base64Of, pngOf } from "../../../support/png-fixture";
import {
  endPresetWorld,
  presetWorld,
  startPresetWorld,
  storedPresetCount,
} from "../../../support/preset-exemption-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  SENT_AT,
  freshStaffWorld,
  freshStaffWorldOfOrganization,
  signedInAs,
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
vi.mock("@/lib/server/price-stores", () =>
  import("../../../support/price-dashboard-world").then((world) =>
    world.priceStoresModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoriesModule(),
  ),
);

const { POST } = await import("@/app/api/staff/kitchens/[id]/preset/route");

/**
 * M20 Q5, W1 second slice, QA of claim (a) for `POST /api/staff/kitchens/{id}/preset`: for the consumer organization an
 * unsent kitchen (an owned one, a hidden one, a visitor's) answers as an unknown id does, makes no preset and writes no
 * audit row, with the same buckets counted and the same log; a sent kitchen of the same shape makes its preset (the
 * control that the world can make one). A manufacturer's staff can still make a preset of an unsent owned kitchen.
 */

let staffWorld: StaffWorld;

beforeEach(async () => {
  startPresetWorld();
  staffWorld = freshStaffWorld();
  await freshPriceDashboardWorld({ book: SAMPLE_PRICE_BOOK });
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  endPresetWorld();
});

function askToMakePreset(id: string, cookie: string) {
  const request = accountRequest(`/api/staff/kitchens/${id}/preset`, {
    method: "POST",
    cookie,
    headers: { "x-forwarded-for": "192.0.2.10" },
    json: JSON.stringify({
      imageType: "image/png",
      image: base64Of(
        pngOf(PRESET_THUMBNAIL_WIDTH_PX, PRESET_THUMBNAIL_HEIGHT_PX),
      ),
      version: "current",
    }),
  });
  return POST(request, { params: Promise.resolve({ id }) });
}

type Shape = "owned" | "owned-hidden" | "visitor";

function plantKitchenOf(
  world: StaffWorld,
  id: string,
  { shape, isSent }: { readonly shape: Shape; readonly isSent: boolean },
): void {
  const accountId = shape === "visitor" ? null : aDesignId();
  if (accountId !== null) {
    world.reader.plantAccount({
      id: accountId,
      email: `client-${accountId.slice(0, 6).toLowerCase()}@example.test`,
      name: "Ana Client",
      phone: null,
      address: null,
    });
  }
  world.reader.plantKitchen({
    id,
    name: null,
    design: KITCHEN_L_DESIGN,
    accountId,
    sentAt: isSent ? SENT_AT : null,
    updatedAt: SENT_AT,
    isHidden: shape === "owned-hidden",
    isDeletedByClient: false,
  });
}

async function administratorCookie(): Promise<string> {
  const { session } = await signedInAs({ role: "administrator" });
  return session.cookie;
}

describe("a preset made from an unsent kitchen of the consumer organization", () => {
  let consumerStaff: StaffWorld;
  let logged: ReturnType<typeof captureConsole>;

  beforeEach(() => {
    logged = captureConsole();
    useOrganizationDirectory(directoryWithConsumer());
    serveRequestsFrom(CONSUMER_HOST);
    consumerStaff = freshStaffWorldOfOrganization(CONSUMER.id);
  });

  it.each(["owned", "owned-hidden", "visitor"] as const)(
    "answers an unsent %s kitchen as an unknown id, makes no preset, and counts the same bucket",
    async (shape) => {
      const cookie = await administratorCookie();
      const unsentId = aDesignId();
      const unknownId = aDesignId();
      plantKitchenOf(consumerStaff, unsentId, { shape, isSent: false });
      const masked = (text: string) =>
        text.replaceAll(unsentId, "<id>").replaceAll(unknownId, "<id>");
      const asked = async (id: string) => {
        const countedBefore = limiterLedger.counted.length;
        const operationsBefore = bucketOperations.asked.length;
        const linesBefore = logged.accountLines().length;
        const answer = await askToMakePreset(id, cookie);
        return {
          wire: masked(await wireOf(answer)),
          counted: limiterLedger.counted.slice(countedBefore),
          bucketOperations: bucketOperations.asked.slice(operationsBefore),
          logLines: masked(
            JSON.stringify(logged.accountLines().slice(linesBefore)),
          ),
        };
      };

      const onUnsent = await asked(unsentId);
      const onUnknown = await asked(unknownId);

      expect(onUnknown.wire).toContain("404");
      expect(onUnsent).toEqual(onUnknown);
      expect(onUnsent.bucketOperations.length).toBeGreaterThan(0);
      expect(JSON.parse(onUnsent.logLines)).toEqual([
        expect.objectContaining({ outcome: "refused" }),
      ]);
      expect(storedPresetCount()).toBe(0);
      expect(presetWorld.presets.heldPresets()).toEqual([]);
      expect(consumerStaff.audit.heldEvents()).toEqual([]);
      expect(staffWorld.audit.heldEvents()).toEqual([]);
    },
  );

  it.each(["owned", "visitor"] as const)(
    "makes a preset of a sent %s kitchen, so the world can make one",
    async (shape) => {
      const cookie = await administratorCookie();
      const sentId = aDesignId();
      plantKitchenOf(consumerStaff, sentId, { shape, isSent: true });

      const answer = await askToMakePreset(sentId, cookie);

      expect(answer.status).toBe(201);
      expect(storedPresetCount()).toBe(1);
    },
  );
});

describe("a preset made from an unsent kitchen of a manufacturer", () => {
  it("is still made of an unsent kitchen an account owns, and refused for a visitor's", async () => {
    captureConsole();
    const cookie = await administratorCookie();
    const ownedId = aDesignId();
    const visitorsId = aDesignId();
    plantKitchenOf(staffWorld, ownedId, { shape: "owned", isSent: false });
    plantKitchenOf(staffWorld, visitorsId, { shape: "visitor", isSent: false });

    const onOwned = await askToMakePreset(ownedId, cookie);
    const onVisitors = await askToMakePreset(visitorsId, cookie);

    expect([onOwned.status, onVisitors.status]).toEqual([201, 404]);
  });
});
