import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isDesignId } from "@lemnaria/configurator-domain";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  DRIVER_FAILURE_MARKER,
  captureConsole,
  freshAccountWorld,
  hashOf,
  jsonOf,
  limiterLedger,
  seedSession,
  type AccountWorld,
} from "../../../support/account-world";
import {
  freshStaffPresetWorld,
  plantStaffPreset,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import {
  MAX_WRITE_BODY_BYTES,
  PRESET_WRITE_ROUTES,
  expectNothingReached,
  chunksOf,
  paddedJsonOfLength,
  pulledStreamOf,
} from "../../../support/staff-preset-write-routes";
import { signedInAs } from "../../../support/staff-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () =>
  import("../../../support/staff-preset-world").then((world) =>
    world.staffPresetStoreModule(),
  ),
);

// What stands before the store on the two preset writes, in order (M13 P-16; ADR 0187 decision 5).

let world: AccountWorld;
let presetWorld: StaffPresetWorld;
let presetId = "";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(Date.UTC(2026, 10, 16, 10, 30, 0)));
  world = freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  presetId = plantStaffPreset().id;
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(PRESET_WRITE_ROUTES)(
  "the $name write: a cross-site request",
  (route) => {
    it.each([
      ["Sec-Fetch-Site: same-site", { secFetchSite: "same-site" }],
      ["Sec-Fetch-Site: cross-site", { secFetchSite: "cross-site" }],
      ["Sec-Fetch-Site: none", { secFetchSite: "none" }],
      [
        "a foreign Origin and no Sec-Fetch-Site",
        { secFetchSite: null, headers: { origin: "https://evil.example" } },
      ],
      [
        "Sec-Fetch-Site: cross-site that an Origin of ours cannot overrule",
        {
          secFetchSite: "cross-site",
          headers: { origin: "https://lemnaria.test" },
        },
      ],
    ] as const)(
      "with %s is refused with 403 before any session is read, for a signed-in administrator and for nobody",
      async (_case, kind) => {
        const { session } = await signedInAs({ role: "administrator" });
        world.calls.length = 0;

        const signedIn = await route.ask(presetId, {
          cookie: session.cookie,
          json: route.validBodyFor(presetId),
          ...kind,
        });
        const anonymous = await route.ask(presetId, {
          json: route.validBodyFor(presetId),
          ...kind,
        });

        expect([signedIn.status, anonymous.status]).toEqual([403, 403]);
        expect(await jsonOf(signedIn)).toEqual({ status: "cross-site" });
        expectNothingReached();
      },
    );

    it("is judged before the media type and the body: a cross-site form post with a huge body is 403, not 415 or 413", async () => {
      const answer = await route.ask(presetId, {
        json: "x".repeat(MAX_WRITE_BODY_BYTES * 2),
        contentType: "text/plain",
        secFetchSite: "cross-site",
      });

      expect(answer.status).toBe(403);
      expectNothingReached();
    });

    it("serves an administrator with no Sec-Fetch-Site and no Origin, as every same-origin caller", async () => {
      const { session } = await signedInAs({ role: "administrator" });

      const answer = await route.ask(presetId, {
        cookie: session.cookie,
        json: route.validBodyFor(presetId),
        secFetchSite: null,
      });

      expect(answer.status).toBe(200);
    });
  },
);

describe.each(PRESET_WRITE_ROUTES)(
  "the $name write: the media type",
  (route) => {
    it.each([
      "application/merge-patch+json",
      "application/problem+json",
      "application/vnd.api+json",
      "text/json",
      "application/jsonp",
      "application/jsonx",
      "application/json, text/plain",
      "text/plain; application/json",
      "multipart/form-data; boundary=application/json",
      "application/",
      "json",
    ])(
      "refuses %s with 415 before the session is read",
      async (contentType) => {
        const { session } = await signedInAs({ role: "administrator" });
        world.calls.length = 0;

        const answer = await route.ask(presetId, {
          cookie: session.cookie,
          json: JSON.stringify(route.validBodyFor(presetId)),
          contentType,
        });

        expect(answer.status).toBe(415);
        expect(await jsonOf(answer)).toEqual({
          status: "unsupported-media-type",
        });
        expectNothingReached();
      },
    );

    it.each([
      "application/json",
      "APPLICATION/JSON",
      "Application/Json; charset=utf-8",
      "application/json;charset=UTF-8",
      "  application/json  ",
      "application/json ; charset=utf-8",
      "application/json;",
      "application/json; boundary=x; q=0.5",
    ])("accepts %s", async (contentType) => {
      const { session } = await signedInAs({ role: "administrator" });

      const answer = await route.ask(presetId, {
        cookie: session.cookie,
        json: JSON.stringify(route.validBodyFor(presetId)),
        contentType,
      });

      expect(answer.status).toBe(200);
    });

    it("answers a JSON request with an empty body as 400, never as a store call", async () => {
      const { session } = await signedInAs({ role: "administrator" });

      const answer = await route.askRaw(presetId, {
        cookie: session.cookie,
        contentType: "application/json",
        body: "",
      });

      expect(answer.status).toBe(400);
      expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
      expect(presetWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual(
        route.bodyRefusalSpendsBucket ? route.countedPolicyNames : [],
      );
    });
  },
);

describe.each(PRESET_WRITE_ROUTES)(
  "the $name write: the 8 KiB bound",
  (route) => {
    it("reads a body of exactly 8192 bytes and answers it", async () => {
      const { session } = await signedInAs({ role: "administrator" });

      const answer = await route.ask(presetId, {
        cookie: session.cookie,
        json: paddedJsonOfLength(
          route.validBodyFor(presetId),
          MAX_WRITE_BODY_BYTES,
        ),
      });

      expect(answer.status).toBe(200);
    });

    it("refuses a body of 8193 bytes with 413 and reads no session", async () => {
      const { session } = await signedInAs({ role: "administrator" });
      world.calls.length = 0;

      const answer = await route.ask(presetId, {
        cookie: session.cookie,
        json: paddedJsonOfLength(
          route.validBodyFor(presetId),
          MAX_WRITE_BODY_BYTES + 1,
        ),
      });

      expect(answer.status).toBe(413);
      expect(await jsonOf(answer)).toEqual({ status: "body-too-large" });
      expectNothingReached();
    });

    it("counts bytes, not characters: 4100 two-byte characters (8200 bytes) are 413, and 4000 of them (8000 bytes) reach the body's own judgement", async () => {
      const { session } = await signedInAs({ role: "administrator" });
      const withText = (count: number) =>
        JSON.stringify({
          ...route.validBodyFor(presetId),
          note: "é".repeat(count),
        });

      const over = await route.ask(presetId, {
        cookie: session.cookie,
        json: withText(4100),
      });
      const under = await route.ask(presetId, {
        cookie: session.cookie,
        json: withText(4000),
      });

      expect(over.status).toBe(413);
      expect(under.status).toBe(400);
      expect(await jsonOf(under)).toEqual({ status: "invalid-request" });
    });

    it("reads a body that arrives in many chunks with no length declared, and answers it", async () => {
      const { session } = await signedInAs({ role: "administrator" });
      const bytes = new TextEncoder().encode(
        paddedJsonOfLength(route.validBodyFor(presetId), MAX_WRITE_BODY_BYTES),
      );

      const answer = await route.askRaw(presetId, {
        cookie: session.cookie,
        contentType: "application/json",
        body: pulledStreamOf(chunksOf(bytes, 97), () => undefined),
      });

      expect(answer.status).toBe(200);
    });

    it("stops reading a body with no length declared soon after the bound, and answers 413 before any session is read", async () => {
      const { session } = await signedInAs({ role: "administrator" });
      world.calls.length = 0;
      const oneKiB = new TextEncoder().encode(" ".repeat(1024));
      const chunks = Array.from({ length: 5000 }, () => oneKiB);
      let pulled = 0;

      const answer = await route.askRaw(presetId, {
        cookie: session.cookie,
        contentType: "application/json",
        body: pulledStreamOf(chunks, () => {
          pulled += 1;
        }),
      });

      expect(answer.status).toBe(413);
      expect(pulled).toBeLessThan(MAX_WRITE_BODY_BYTES / 1024 + 5);
      expectNothingReached();
    });

    it.each([
      ["a lone continuation byte", [0x80]],
      ["an overlong lead byte", [0xc0, 0xaf]],
      ["a truncated three-byte sequence", [0xe2, 0x82]],
      ["a byte that is never UTF-8", [0xff, 0xfe]],
    ])(
      "answers a body of %s with 400, counting no bucket and asking no store",
      async (_title, bytes) => {
        const { session } = await signedInAs({ role: "administrator" });

        const answer = await route.askRaw(presetId, {
          cookie: session.cookie,
          contentType: "application/json",
          body: Uint8Array.from(bytes),
        });

        expect(answer.status).toBe(400);
        expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
        expect(presetWorld.calls).toEqual([]);
        expect(limiterLedger.counted).toEqual(
          route.bodyRefusalSpendsBucket ? route.countedPolicyNames : [],
        );
        expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
      },
    );

    it("does not let bytes that are not UTF-8 stand in for an id: the replacement character is no id character", async () => {
      const { session } = await signedInAs({ role: "administrator" });
      const bytes = Uint8Array.from([
        ...new TextEncoder().encode(
          `{"toPosition":1,"expectedOrder":["${"A".repeat(20)}`,
        ),
        0xff,
        ...new TextEncoder().encode('"]}'),
      ]);

      const answer = await route.askRaw(presetId, {
        cookie: session.cookie,
        contentType: "application/json",
        body: bytes,
      });

      expect(answer.status).toBe(400);
      expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
    });
  },
);

describe.each(PRESET_WRITE_ROUTES)(
  "the $name write: admission comes before the id's shape, the body and every bucket",
  (route) => {
    it.each([
      [undefined, 401, "unauthenticated"],
      ["operator", 403, "forbidden"],
      ["client", 403, "forbidden"],
    ] as const)(
      "answers %s with %i, never the 404 of a malformed id or the 400 of a bad body, asking and counting nothing",
      async (role, status, text) => {
        const cookie =
          role === undefined
            ? undefined
            : (await signedInAs({ role })).session.cookie;

        const malformedId = await route.ask("not-an-id", {
          ...(cookie === undefined ? {} : { cookie }),
          json: route.validBodyFor("not-an-id"),
        });
        const badBody = await route.ask(presetId, {
          ...(cookie === undefined ? {} : { cookie }),
          json: { nonsense: true },
        });

        expect([malformedId.status, badBody.status]).toEqual([status, status]);
        expect(await jsonOf(malformedId)).toEqual({ status: text });
        expect(presetWorld.calls).toEqual([]);
        expect(limiterLedger.counted).toEqual([]);
      },
    );

    it("answers a request whose id is well formed but unknown to an operator with 403, the same as a known one", async () => {
      const { session } = await signedInAs({ role: "operator" });

      const unknown = await route.ask("A".repeat(21), {
        cookie: session.cookie,
        json: route.validBodyFor("A".repeat(21)),
      });
      const known = await route.ask(presetId, {
        cookie: session.cookie,
        json: route.validBodyFor(presetId),
      });

      expect([unknown.status, known.status]).toEqual([403, 403]);
      expect(await jsonOf(unknown)).toEqual(await jsonOf(known));
    });

    it("answers a session store that fails with 503 and no detail: not a 401 and not an anonymous reading", async () => {
      const { session } = await signedInAs({ role: "administrator" });
      const console_ = captureConsole();
      world.failOn("sessions.findLive");
      world.failOn("sessions.findLiveWithoutRetry");
      limiterLedger.counted.length = 0;

      const answer = await route.ask(presetId, {
        cookie: session.cookie,
        json: route.validBodyFor(presetId),
      });

      expect(answer.status).toBe(503);
      expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
      expect(presetWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
    });

    it("ends with a password change: the old session is 401 and writes nothing, a session made after it writes", async () => {
      const { account, session } = await signedInAs({ role: "administrator" });
      const changed = await world.accounts.changePassword({
        accountId: account.id,
        expectedPasswordHash: account.passwordHash,
        passwordHash: await hashOf("another long passphrase 17"),
      });
      expect(changed.kind).toBe("changed");

      const old = await route.ask(presetId, {
        cookie: session.cookie,
        json: route.validBodyFor(presetId),
      });

      expect(old.status).toBe(401);
      expect(await jsonOf(old)).toEqual({ status: "unauthenticated" });
      expect(presetWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      const fresh = await seedSession(account);
      const again = await route.ask(presetId, {
        cookie: fresh.cookie,
        json: route.validBodyFor(presetId),
      });
      expect(again.status).toBe(200);
    });

    it("is demoted with the account: an administrator made an operator mid-session is 403 from the next request on, and nothing is written", async () => {
      const { account, session } = await signedInAs({ role: "administrator" });
      world.accounts.setRoleOf(account.id, "operator");

      const demoted = await route.ask(presetId, {
        cookie: session.cookie,
        json: route.validBodyFor(presetId),
      });

      expect(demoted.status).toBe(403);
      expect(presetWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
    });
  },
);

describe.each(PRESET_WRITE_ROUTES)(
  "the $name write: an id that is not a design id's shape",
  (route) => {
    it("is a 404 with the one not-found body, counts no bucket and asks no store, for every string that is not 21 URL-safe characters", async () => {
      const { session } = await signedInAs({ role: "administrator" });
      limiterLedger.counted.length = 0;
      presetWorld.calls.length = 0;

      await fc.assert(
        fc.asyncProperty(
          fc.oneof(
            fc.string({ maxLength: 40 }),
            fc.constant(`${"A".repeat(21)}\n`),
            fc.constant("A".repeat(20)),
            fc.constant("A".repeat(22)),
            fc.constant(`${"A".repeat(20)}é`),
            fc.constant(`${"A".repeat(20)}\u0000`),
            fc.constant("../".repeat(7)),
          ),
          async (id) => {
            fc.pre(!isDesignId(id));
            const answer = await route.ask(id, {
              cookie: session.cookie,
              json: route.validBodyFor(id),
            });
            const sideEffects = [
              limiterLedger.counted.length,
              presetWorld.calls.length,
            ];
            return (
              answer.status === 404 &&
              JSON.stringify(await jsonOf(answer)) ===
                JSON.stringify({ status: "not-found" }) &&
              sideEffects[0] === 0 &&
              sideEffects[1] === 0
            );
          },
        ),
        { numRuns: 150 },
      );
    });
  },
);
