import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as readImage } from "@/app/api/presets/[id]/image/route";
import { GET as readListing } from "@/app/api/presets/route";

import { limiterLedger, wireOf } from "../../../support/account-world";
import { sessionCalls } from "../../../support/design-routes-world";
import {
  PRESET_READ_POLICY_NAME,
  endPresetWorld,
  forgetWhatWasDone,
  imageParams,
  imageRequest,
  listRequest,
  seedPublishedPreset,
  sendFrozen,
  sessionCookieOfRole,
  sessionCookieOfUnconfirmed,
  startPresetWorld,
  type ReadSent,
} from "../../../support/preset-exemption-world";

/**
 * The public preset listing and image give staff the customer limit (ADR 0187): an operator and an administrator are
 * judged and counted exactly as a client is, and no session is read to decide it. The limiter's decision is the real
 * one; what is faked is the database. Each case is asked of both routes.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoriesModule(),
  ),
);
vi.mock("@/lib/server/preset/preset-repository-instance", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoryInstanceModule(),
  ),
);

interface ReadRoute {
  readonly label: string;
  readonly send: (sent: ReadSent) => Promise<Response>;
}

let seededPresetId: string;

const READ_ROUTES: readonly ReadRoute[] = [
  {
    label: "GET the listing",
    send: (sent) => readListing(listRequest(sent)),
  },
  {
    label: "GET a preset's image",
    send: (sent) =>
      readImage(
        imageRequest(sent, seededPresetId),
        imageParams(seededPresetId),
      ),
  },
];

beforeEach(async () => {
  startPresetWorld();
  seededPresetId = await seedPublishedPreset();
});

afterEach(endPresetWorld);

describe.each(READ_ROUTES)("$label", (route) => {
  describe.each(["operator", "administrator"] as const)(
    "a confirmed %s",
    (role) => {
      it("is counted in the presets' own bucket when the limit allows it, and served", async () => {
        const cookie = await sessionCookieOfRole(role);

        const answer = await route.send({ cookie });

        expect(answer.status).toBe(200);
        expect(answer.headers.get("cache-control")).toBe("public, max-age=60");
        expect(limiterLedger.counted).toEqual([PRESET_READ_POLICY_NAME]);
      });

      it("is refused, counted and answered as a visitor is when the limit refuses", async () => {
        const cookie = await sessionCookieOfRole(role);
        limiterLedger.refusing.set(PRESET_READ_POLICY_NAME, 1);
        const visitor = await sendFrozen(() => route.send({}));
        forgetWhatWasDone();

        const answer = await sendFrozen(() => route.send({ cookie }));

        expect(answer.status).toBe(429);
        expect(await wireOf(answer)).toBe(await wireOf(visitor));
        expect(limiterLedger.counted).toEqual([PRESET_READ_POLICY_NAME]);
      });

      it("reads no session to be judged", async () => {
        const cookie = await sessionCookieOfRole(role);
        forgetWhatWasDone();

        await route.send({ cookie });

        expect(sessionCalls()).toEqual([]);
      });
    },
  );

  describe("everyone else is judged as before", () => {
    it("a client the limit allows is served, and counted in the presets' own bucket", async () => {
      const cookie = await sessionCookieOfRole("client");

      const answer = await route.send({ cookie });

      expect(answer.status).toBe(200);
      expect(limiterLedger.counted).toEqual([PRESET_READ_POLICY_NAME]);
    });

    it("a visitor with no session is counted and refused", async () => {
      limiterLedger.refusing.set(PRESET_READ_POLICY_NAME, 1);

      const answer = await route.send({});

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toEqual([PRESET_READ_POLICY_NAME]);
    });

    it("a 429 is the visitor's, byte for byte, whoever asked: a client, an operator, an administrator, an unconfirmed one", async () => {
      const cookies = [
        await sessionCookieOfRole("client"),
        await sessionCookieOfRole("operator"),
        await sessionCookieOfRole("administrator"),
        await sessionCookieOfUnconfirmed("operator"),
        await sessionCookieOfUnconfirmed("administrator"),
      ];
      limiterLedger.refusing.set(PRESET_READ_POLICY_NAME, 1);
      const visitor = await sendFrozen(() => route.send({}));

      for (const cookie of cookies) {
        const answer = await sendFrozen(() => route.send({ cookie }));

        expect(answer.status).toBe(429);
        expect(await wireOf(answer)).toBe(await wireOf(visitor));
      }
    });
  });
});

describe("GET the listing: the limiter is asked before the query is read, for staff as for a client", () => {
  const INVALID_QUERY = "shape=l";

  it.each(["client", "operator", "administrator"] as const)(
    "the %s's malformed query is refused by the limit first, and counted",
    async (role) => {
      const cookie = await sessionCookieOfRole(role);
      limiterLedger.refusing.set(PRESET_READ_POLICY_NAME, 1);

      const answer = await readListing(listRequest({ cookie }, INVALID_QUERY));

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toEqual([PRESET_READ_POLICY_NAME]);
    },
  );

  it("a staff member's malformed query is refused as malformed when the limit allows it", async () => {
    const cookie = await sessionCookieOfRole("operator");

    const answer = await readListing(listRequest({ cookie }, INVALID_QUERY));

    expect(answer.status).toBe(400);
  });
});
