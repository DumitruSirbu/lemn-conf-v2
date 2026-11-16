import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { designNotFoundResponse } from "@/lib/server/design-errors";
import { STAFF_PRESET_UPDATE_BY_ACCOUNT_POLICY } from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  captureConsole,
  freshAccountWorld,
  limiterLedger,
  wireOf,
} from "../../../support/account-world";
import {
  EDITED_DESIGN,
  STORED_REVISION,
  VISITOR_COOKIE,
  type WorkingCopy,
  cookieOf,
  designCalls,
  freshDesignTable,
  plantDesign,
  plantPresetOf,
  plantWorkingCopyOf,
  updateRequestFor,
  validUpdateBody,
} from "../../../support/preset-update-world";
import {
  freshStaffPresetWorld,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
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
vi.mock("@/lib/server/repository", () =>
  import("../../../support/preset-update-world").then((world) =>
    world.presetUpdateRepositoryModule(),
  ),
);

const { PUT } = await import("@/app/api/designs/[id]/preset/route");

// The six gates of `PUT /api/designs/{id}/preset`, in their order, one refusal each. Every refusal answers the
// design-not-found response byte for byte, writes no row and stops the later gates from running. A refusal that did not
// stop the next gate would show here as a store call it must not have made.

const POLICY_NAME = STAFF_PRESET_UPDATE_BY_ACCOUNT_POLICY.name;

let presetWorld: StaffPresetWorld;

beforeEach(() => {
  freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  freshDesignTable();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

let signedInCount = 0;

type Session = Awaited<ReturnType<typeof signedInAs>>["session"];

async function signedIn(
  role: "client" | "operator" | "administrator",
  isVerified = true,
): Promise<Session> {
  signedInCount += 1;
  const email = `${role}-${String(signedInCount)}@example.test`;
  return (
    await signedInAs(isVerified ? { role } : { role, isVerified: false }, email)
  ).session;
}

function put(id: string, init: Parameters<typeof updateRequestFor>[1]) {
  return PUT(updateRequestFor(id, init), { params: Promise.resolve({ id }) });
}

/** What a refusal must be: the design-not-found response of this id, in status, headers and body. */
async function expectNotFoundAndNothingWritten(
  answer: Response,
  id: string,
): Promise<void> {
  expect(await wireOf(answer)).toBe(await wireOf(designNotFoundResponse(id)));
  expect(presetWorld.calls).not.toContain("store.replaceContent");
  expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  expect(
    presetWorld.fake
      .heldPresets()
      .every(({ contentRevision }) => contentRevision === 1),
  ).toBe(true);
}

/** A preset and a working copy of it, the copy bound by an administrator, and a request's valid cookies. */
async function boundPair() {
  const administrator = await signedIn("administrator");
  const preset = plantPresetOf();
  const copy = await plantWorkingCopyOf(preset.id, administrator);
  return { administrator, preset, copy };
}

describe("the first gate: the cross-site guard", () => {
  it("refuses a cross-site request before any credential, session, bucket or store is read", async () => {
    const { administrator, copy } = await boundPair();
    presetWorld.calls.length = 0;
    designCalls.length = 0;
    limiterLedger.counted.length = 0;

    const answer = await put(copy.id, {
      cookie: cookieOf(copy, administrator),
      secFetchSite: "cross-site",
    });

    await expectNotFoundAndNothingWritten(answer, copy.id);
    expect(presetWorld.calls).toEqual([]);
    expect(designCalls).toEqual([]);
    expect(limiterLedger.counted).toEqual([]);
  });
});

describe("the second gate: the write token and the visitor", () => {
  it.each([
    ["no write token", () => VISITOR_COOKIE],
    ["no visitor cookie", (copy: WorkingCopy) => copy.writeTokenCookie],
  ])(
    "refuses a request with %s before the session, the bucket or the store is asked",
    async (_name, credentialsOf) => {
      const { administrator, copy } = await boundPair();
      presetWorld.calls.length = 0;
      limiterLedger.counted.length = 0;

      const answer = await put(copy.id, {
        cookie: `${credentialsOf(copy)}; ${administrator.cookie}`,
      });

      await expectNotFoundAndNothingWritten(answer, copy.id);
      expect(presetWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
    },
  );

  it("refuses a write token that is not the design's own, in SQL's own proof, before any binding is read", async () => {
    const { administrator, copy } = await boundPair();
    presetWorld.calls.length = 0;
    const forged = `${copy.writeTokenCookie}-forged; ${VISITOR_COOKIE}`;

    const answer = await put(copy.id, {
      cookie: `${forged}; ${administrator.cookie}`,
    });

    await expectNotFoundAndNothingWritten(answer, copy.id);
    expect(presetWorld.calls).not.toContain("store.bindingOf");
  });
});

describe("the third gate: preset.manage on a confirmed address", () => {
  it.each([
    ["a client", () => signedIn("client")],
    ["an operator", () => signedIn("operator")],
    [
      "an administrator whose address is not confirmed",
      () => signedIn("administrator", false),
    ],
  ])(
    "refuses %s before the bucket, the design or the binding is read",
    async (_name, signIn) => {
      const { copy } = await boundPair();
      const session = await signIn();
      presetWorld.calls.length = 0;
      designCalls.length = 0;
      limiterLedger.counted.length = 0;

      const answer = await put(copy.id, { cookie: cookieOf(copy, session) });

      await expectNotFoundAndNothingWritten(answer, copy.id);
      expect(presetWorld.calls).toEqual([]);
      expect(designCalls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
    },
  );

  it("refuses a request with no session", async () => {
    const { copy } = await boundPair();
    presetWorld.calls.length = 0;

    const answer = await put(copy.id, { cookie: copy.credentialsCookie });

    await expectNotFoundAndNothingWritten(answer, copy.id);
    expect(presetWorld.calls).toEqual([]);
  });

  it("refuses when the session store cannot be asked: a doubt is never an administrator", async () => {
    const { administrator, copy } = await boundPair();
    const { sessions } = (
      await import("../../../support/account-world")
    ).currentAccountWorld();
    vi.spyOn(sessions, "findLive").mockRejectedValue(
      new Error("session store is down"),
    );
    presetWorld.calls.length = 0;

    const answer = await put(copy.id, {
      cookie: cookieOf(copy, administrator),
    });

    await expectNotFoundAndNothingWritten(answer, copy.id);
    expect(presetWorld.calls).toEqual([]);
  });
});

describe("the fourth gate: a live binding", () => {
  it("refuses a design that no binding names, even when its own presetId names a real preset", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = plantDesign({ ...EDITED_DESIGN, presetId: preset.id });

    const answer = await put(copy.id, {
      cookie: cookieOf(copy, administrator),
    });

    await expectNotFoundAndNothingWritten(answer, copy.id);
    expect(presetWorld.calls).not.toContain("store.loadLiveContent");
  });

  it("refuses a design bound to a preset that was deleted", async () => {
    const { administrator, preset, copy } = await boundPair();
    presetWorld.fake.unplant(preset.id);

    const answer = await put(copy.id, {
      cookie: cookieOf(copy, administrator),
    });

    await expectNotFoundAndNothingWritten(answer, copy.id);
    expect(presetWorld.calls).not.toContain("store.loadLiveContent");
  });

  it("is never told the target by the body: a body naming a real preset does not make an unbound design bound", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = plantDesign(EDITED_DESIGN);

    const answer = await put(copy.id, {
      cookie: cookieOf(copy, administrator),
      json: validUpdateBody({ presetId: preset.id }),
    });

    await expectNotFoundAndNothingWritten(answer, copy.id);
  });
});

describe("the fifth gate: the stored design's revision against the body's", () => {
  it("refuses a body naming another revision, before the preset's content is read", async () => {
    const { administrator, copy } = await boundPair();

    const answer = await put(copy.id, {
      cookie: cookieOf(copy, administrator),
      json: validUpdateBody({ revision: String(Number(STORED_REVISION) - 1) }),
    });

    await expectNotFoundAndNothingWritten(answer, copy.id);
    expect(presetWorld.calls).not.toContain("store.loadLiveContent");
  });
});

describe("the sixth gate: an equal whole room", () => {
  const { room } = EDITED_DESIGN;
  it.each([
    ["wall A", { ...room, widthMm: room.widthMm + 1 }],
    ["wall B", { ...room, depthMm: room.depthMm + 1 }],
    ["the height", { ...room, heightMm: room.heightMm + 1 }],
    ["the corner direction", { ...room, cornerDirection: "right" as const }],
  ])(
    "refuses a stored design whose %s differs from the preset's",
    async (_name, differingRoom) => {
      const administrator = await signedIn("administrator");
      const preset = plantPresetOf();
      const copy = await plantWorkingCopyOf(preset.id, administrator, {
        ...EDITED_DESIGN,
        room: differingRoom,
      });

      const answer = await put(copy.id, {
        cookie: cookieOf(copy, administrator),
      });

      await expectNotFoundAndNothingWritten(answer, copy.id);
      expect(presetWorld.calls).toContain("store.loadLiveContent");
    },
  );
});

describe("the account's bucket", () => {
  it("is asked after the third gate and counted for every request that passes it, even one the fourth gate refuses", async () => {
    const administrator = await signedIn("administrator");
    const copy = plantDesign(EDITED_DESIGN);

    await put(copy.id, { cookie: cookieOf(copy, administrator) });

    expect(limiterLedger.counted).toEqual([POLICY_NAME]);
  });
});
