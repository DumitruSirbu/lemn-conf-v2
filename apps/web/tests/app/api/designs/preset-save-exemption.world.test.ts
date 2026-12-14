import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as savePreset } from "@/app/api/designs/[id]/preset/route";
import {
  PRESET_CREATION_POLICY,
  SAVE_BY_BLOCK_POLICY,
  SAVE_BY_CREDENTIAL_POLICY,
} from "@/lib/server/rate-limit/limit-policy";

import {
  currentAccountWorld,
  limiterLedger,
  seedSession,
  seedVerifiedAccount,
  wireOf,
} from "../../../support/account-world";
import {
  EXEMPTION_LOOKUP,
  OWNERSHIP_LOOKUP,
  exemptionLookups,
  sessionCalls,
} from "../../../support/design-routes-world";
import {
  endPresetWorld,
  failTheExemptionLookup,
  forgetWhatWasDone,
  presetWorld,
  saveParams,
  saveRequest,
  sendFrozen,
  sendWhileTheLookupHangs,
  sessionCookieOfRole,
  sessionCookieOfUnconfirmed,
  startPresetWorld,
  storedPresetCount,
  type SaveSent,
} from "../../../support/preset-exemption-world";

/**
 * `POST /api/designs/{id}/preset` under the limit exemption (ADR 0187 decisions 2 to 4). Only an administrator may
 * author a preset, so only an administrator can be exempt here; the preset-creation cap is one of the four that staff
 * keep, and it is asked of an exempt administrator as of anyone. The limiter's decision, the session lookup and the
 * capability table are the real ones; what is faked is the database.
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

const SAVE_BY_BLOCK = SAVE_BY_BLOCK_POLICY.name;
const SAVE_BY_CREDENTIAL = SAVE_BY_CREDENTIAL_POLICY.name;
const PRESET_CREATION = PRESET_CREATION_POLICY.name;

function save(sent: SaveSent): Promise<Response> {
  return savePreset(saveRequest(sent), saveParams());
}

beforeEach(startPresetWorld);

afterEach(endPresetWorld);

describe("an exempt administrator is never refused by the save limit and is not counted in it", () => {
  it("is served while the limit refuses everyone else, and only the day's creation cap is counted", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    limiterLedger.refusing.set(SAVE_BY_BLOCK, 1);
    limiterLedger.refusing.set(SAVE_BY_CREDENTIAL, 1);

    const answer = await save({ cookie });

    expect(answer.status).toBe(201);
    expect(limiterLedger.counted).toEqual([PRESET_CREATION]);
    expect(storedPresetCount()).toBe(1);
  });

  it("the same save by an administrator whose exemption lookup fails is counted in the save buckets as well", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    failTheExemptionLookup();

    const answer = await save({ cookie });

    expect(answer.status).toBe(201);
    expect(limiterLedger.counted).toEqual([
      SAVE_BY_BLOCK,
      SAVE_BY_CREDENTIAL,
      PRESET_CREATION,
    ]);
  });

  it("is answered, and reaches the store, exactly as the same session whose exemption lookup fails", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    const exempt = await wireOfIgnoringTheNewId(
      await sendFrozen(() => save({ cookie })),
    );
    const exemptLoads = presetWorld.authorizedLoads;
    presetWorld.authorizedLoads = 0;
    forgetWhatWasDone();
    failTheExemptionLookup();

    const judged = await wireOfIgnoringTheNewId(
      await sendFrozen(() => save({ cookie })),
    );

    expect(judged).toBe(exempt);
    expect(presetWorld.authorizedLoads).toBe(exemptLoads);
  });

  it("reads the session for the exemption once, after the authoring gate's own read", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    forgetWhatWasDone();

    await save({ cookie });

    expect(sessionCalls()).toEqual([OWNERSHIP_LOOKUP, EXEMPTION_LOOKUP]);
  });
});

describe("the day's creation cap still applies to an exempt administrator", () => {
  it("a save the cap refuses is a 429 PRESET_LIMIT_REACHED, stores nothing, and counts only the cap", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    limiterLedger.refusing.set(PRESET_CREATION, 1);

    const answer = await save({ cookie });

    expect(answer.status).toBe(429);
    expect(((await answer.json()) as { code: string }).code).toBe(
      "PRESET_LIMIT_REACHED",
    );
    expect(limiterLedger.counted).toEqual([PRESET_CREATION]);
    expect(storedPresetCount()).toBe(0);
  });

  it("a cap that cannot be counted is a 503 for an exempt administrator, and nothing is stored", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    limiterLedger.unavailable.add(PRESET_CREATION);

    const answer = await save({ cookie });

    expect(answer.status).toBe(503);
    expect(storedPresetCount()).toBe(0);
  });

  it("the cap's refusal is the same for an exempt administrator as for one the exemption failed to recognise", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    limiterLedger.refusing.set(PRESET_CREATION, 1);
    const exempt = await sendFrozen(() => save({ cookie }));
    failTheExemptionLookup();

    const judged = await sendFrozen(() => save({ cookie }));

    expect(await wireOf(judged)).toBe(await wireOf(exempt));
  });
});

describe("everyone else is judged by the save limit exactly as before", () => {
  it("an administrator whose exemption lookup hangs past its deadline is refused exactly as one whose exemption lookup throws is", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    limiterLedger.refusing.set(SAVE_BY_BLOCK, 1);
    failTheExemptionLookup();
    const thrown = await sendFrozen(() => save({ cookie }));
    forgetWhatWasDone();

    const hung = await sendWhileTheLookupHangs(() => save({ cookie }));

    expect(hung.status).toBe(429);
    expect(await wireOf(hung)).toBe(await wireOf(thrown));
    expect(limiterLedger.counted).toEqual([SAVE_BY_BLOCK]);
    expect(storedPresetCount()).toBe(0);
  });

  it("a demoted administrator is refused the moment its role is a client's, before any limiter, for it may not author", async () => {
    const account = await seedVerifiedAccount({
      email: "demoted@example.test",
      role: "administrator",
    });
    const { cookie } = await seedSession(account);
    limiterLedger.refusing.set(SAVE_BY_BLOCK, 1);
    expect((await save({ cookie })).status).toBe(201);
    forgetWhatWasDone();

    currentAccountWorld().accounts.setRoleOf(account.id, "client");

    expect((await save({ cookie })).status).toBe(404);
    expect(limiterLedger.counted).toEqual([]);
  });

  it("an administrator whose address is not confirmed holds no capability, so is refused as one who may not author", async () => {
    const cookie = await sessionCookieOfUnconfirmed("administrator");
    limiterLedger.refusing.set(SAVE_BY_BLOCK, 1);

    const answer = await save({ cookie });

    expect(answer.status).toBe(404);
    expect(limiterLedger.counted).toEqual([]);
    expect(exemptionLookups()).toEqual([]);
    expect(storedPresetCount()).toBe(0);
  });
});

describe("the exemption is asked only of a caller who may author, after the gate", () => {
  it.each(["client", "operator"] as const)(
    "a %s with the design's credentials is the design-not-found response, with no exemption lookup and no bucket counted",
    async (role) => {
      const cookie = await sessionCookieOfRole(role);
      limiterLedger.refusing.set(SAVE_BY_BLOCK, 1);
      forgetWhatWasDone();

      const answer = await save({ cookie });

      expect(answer.status).toBe(404);
      expect(exemptionLookups()).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      expect(storedPresetCount()).toBe(0);
    },
  );

  it("a caller without the design's credentials is the design-not-found response and no session is read", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    forgetWhatWasDone();

    const answer = await savePreset(
      saveRequest({ cookie, headers: { cookie } }),
      saveParams(),
    );

    expect(answer.status).toBe(404);
    expect(sessionCalls()).toEqual([]);
    expect(limiterLedger.counted).toEqual([]);
  });
});

describe("a request from another site is refused before any session is read, as before", () => {
  it.each([
    ["same-site", { secFetchSite: "same-site" }],
    ["cross-site", { secFetchSite: "cross-site" }],
    ["none", { secFetchSite: "none" }],
    [
      "no Sec-Fetch-Site and a foreign Origin",
      { secFetchSite: null, headers: { origin: "https://evil.example" } },
    ],
  ] satisfies [string, Partial<SaveSent>][])(
    "%s: an administrator's save is the design-not-found response, with no session lookup and no bucket counted",
    async (_name, variation) => {
      const cookie = await sessionCookieOfRole("administrator");
      limiterLedger.refusing.set(SAVE_BY_BLOCK, 1);
      forgetWhatWasDone();

      const answer = await save({ ...variation, cookie });

      expect(answer.status).toBe(404);
      expect(sessionCalls()).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      expect(storedPresetCount()).toBe(0);
    },
  );
});

/** A saved preset's id is new each time, so two saves differ in nothing else when it is left out. */
async function wireOfIgnoringTheNewId(answer: Response): Promise<string> {
  const wire = JSON.parse(await wireOf(answer)) as [number, unknown, string];
  const [status, headers, body] = wire;
  return JSON.stringify([
    status,
    headers,
    body.replace(/"id":"[^"]+"/, '"id":"-"'),
  ]);
}
