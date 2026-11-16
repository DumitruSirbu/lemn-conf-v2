import { existsSync } from "node:fs";
import { join } from "node:path";

import { hasCapability, presetRoomOf } from "@lemnaria/configurator-domain";
import {
  StaffPresetStoreError,
  type BindWorkingCopyRequest,
  type BindWorkingCopyResult,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  E2E_MINT_POLICY_NAME,
  MINT_POLICY_NAME,
  STAFF_PRESET_WORKING_COPY_BY_ACCOUNT_POLICY,
  STAFF_PRESET_WORKING_COPY_PER_ACCOUNT_HOUR_FIGURE,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  DRIVER_FAILURE_MARKER,
  ORIGIN,
  aDesign,
  aDesignId,
  captureConsole,
  currentAccountWorld,
  expectAWaitWithinTheWindowOf,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
  setCookieLinesOf,
  sha256Hex,
} from "../../../support/account-world";
import {
  SOURCE_ROOT,
  sourceUnderSrc,
} from "../../../support/route-source-scan";
import { plantPresetOf } from "../../../support/preset-update-world";
import {
  freshStaffPresetWorld,
  plantStaffPreset,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import { signedInAs, type StaffCaller } from "../../../support/staff-world";
import {
  freshMintWorld,
  isOwnedBy,
  type MintedRecord,
  mintWorld,
  plantDesignOwnedBy,
  mintedDesigns,
} from "../../../support/working-copy-mint-world";
import {
  VISITOR_COOKIE_NAME,
  WELL_FORMED_VISITOR,
  WORKING_COPY_POLICY_NAME,
  WRITE_TOKEN_COOKIE_PREFIX,
  administrator,
  expectNoCookieSet,
  expectNothingMintedOrBound,
  startWorkingCopy,
  type WorkingCopyAsk,
} from "../../../support/working-copy-route-world";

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
  import("../../../support/working-copy-mint-world").then((world) =>
    world.mintRepositoryModule(),
  ),
);

const exemptionAsked = vi.hoisted(() => ({ count: 0 }));

vi.mock("@/lib/server/rate-limit/limit-exemption", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@/lib/server/rate-limit/limit-exemption")
    >();
  return {
    ...original,
    limitExemptionOf: (
      ...args: Parameters<typeof original.limitExemptionOf>
    ) => {
      exemptionAsked.count += 1;
      return original.limitExemptionOf(...args);
    },
  };
});

// `POST /api/staff/presets/{id}/working-copy` through the real route and limiter, the fake staff preset store and a
// fake mint. The SQL is the store's own tests'; this file holds what the route makes of the answers.

let presetWorld: StaffPresetWorld;

beforeEach(() => {
  freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  freshMintWorld();
  exemptionAsked.count = 0;
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function theMint(): MintedRecord {
  const [minted] = mintWorld.minted;
  if (minted === undefined) throw new Error("the route minted nothing");
  return minted;
}

/** The visitor value the answer hands to the browser, if it does. */
function visitorValueOf(answer: Response): string | undefined {
  const line = setCookieNamed(answer, VISITOR_COOKIE_NAME);
  return /^[^=]+=([^;]+)/.exec(line ?? "")?.[1];
}

function setCookieNamed(answer: Response, name: string): string | undefined {
  return setCookieLinesOf(answer).find((line) => line.startsWith(`${name}=`));
}

describe("a working copy of a live preset (A5d-1)", () => {
  it("mints the preset's own document and room with no account, binds the minted id, and answers 200 with it", async () => {
    const { account, session } = await administrator();
    const document = aDesign("kept-as-stored");
    const preset = plantPresetOf(document);

    const answer = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    expect(answer.status).toBe(200);
    const minted = theMint();
    expect(await jsonOf(answer)).toEqual({ id: minted.id });
    expect(mintedDesigns()).toEqual([document]);
    expect(presetRoomOf(minted.request.design)).toEqual({
      shape: preset.shape,
      walls: preset.walls,
      heightMm: preset.heightMm,
    });
    expect(minted.request).not.toHaveProperty("accountId");
    expect(presetWorld.fake.heldWorkingCopies()).toMatchObject([
      {
        designId: minted.id,
        presetId: preset.id,
        createdByAccountId: account.id,
      },
    ]);
  });

  it("sets the design's write-token cookie, which hashes to what the mint stored, and a fresh visitor cookie", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();

    const answer = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    const minted = theMint();
    const tokenLine = setCookieNamed(
      answer,
      `${WRITE_TOKEN_COOKIE_PREFIX}${minted.id}`,
    );
    const tokenValue = /^[^=]+=([^;]+)/.exec(tokenLine ?? "")?.[1];
    expect(sha256Hex(tokenValue ?? "")).toBe(minted.request.writeTokenHash);
    expect(tokenLine).toContain(`Path=/api/designs/${minted.id}`);
    expect(tokenLine).toContain("HttpOnly");
    const visitorLine = setCookieNamed(answer, VISITOR_COOKIE_NAME);
    expect(visitorLine).toContain("Secure");
    const visitorValue = /^[^=]+=([^;]+)/.exec(visitorLine ?? "")?.[1];
    expect(sha256Hex(visitorValue ?? "")).toBe(
      minted.request.visitor.visitorHash,
    );
    expect(answer.headers.get("cache-control")).toBe("private, no-store");
  });

  it("rotates a visitor value the browser already carried, as the mint does", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();

    const answer = await startWorkingCopy(preset.id, {
      cookie: `${session.cookie}; ${VISITOR_COOKIE_NAME}=${WELL_FORMED_VISITOR}`,
    });

    expect(mintWorld.minted[0]?.request.visitor).toMatchObject({
      kind: "rotate",
      fromVisitorHash: sha256Hex(WELL_FORMED_VISITOR),
    });
    expect(setCookieNamed(answer, VISITOR_COOKIE_NAME)).not.toContain(
      WELL_FORMED_VISITOR,
    );
  });

  it("serves a hidden preset too", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf(undefined, { status: "hidden" });

    const answer = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    expect(answer.status).toBe(200);
    expect(presetWorld.fake.heldWorkingCopies()).toHaveLength(1);
  });

  it("binds only the id its own mint returned, never one from the body, the query or another binding", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    const smuggled = aDesignId();
    const bindRequests: BindWorkingCopyRequest[] = [];
    const bind = presetWorld.port.bindWorkingCopy.bind(presetWorld.port);
    vi.spyOn(presetWorld.port, "bindWorkingCopy").mockImplementation(
      (request) => {
        bindRequests.push(request);
        return bind(request);
      },
    );

    const answer = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
      search: `?designId=${smuggled}&id=${smuggled}`,
      json: { designId: smuggled, id: smuggled, presetId: aDesignId() },
    });

    const mintedId = mintWorld.minted[0]?.id;
    expect(mintedId).toBeDefined();
    expect(bindRequests.map(({ designId }) => designId)).toEqual([mintedId]);
    expect(bindRequests.map(({ presetId }) => presetId)).toEqual([preset.id]);
    expect(await jsonOf(answer)).toEqual({ id: mintedId });
    expect(presetWorld.fake.heldWorkingCopies().map((c) => c.designId)).toEqual(
      [mintedId],
    );
  });

  it("makes a second working copy of the same preset as a second design with its own binding", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();

    await startWorkingCopy(preset.id, { cookie: session.cookie });
    await startWorkingCopy(preset.id, { cookie: session.cookie });

    const bound = presetWorld.fake.heldWorkingCopies().map((c) => c.designId);
    expect(new Set(bound).size).toBe(2);
    expect(bound).toEqual(mintWorld.minted.map(({ id }) => id));
  });
});

describe("what the route imports (A5d-2)", () => {
  const WORKING_COPY_MODULE = "lib/server/staff/staff-preset-working-copy.ts";
  const OWN_MODULES = [
    WORKING_COPY_MODULE,
    "app/api/staff/presets/[id]/working-copy/route.ts",
  ];
  /** Step 1: the room screen's modules, the new-kitchen defaults it seeds from, and the preset adapter's callers. */
  const STEP_ONE_MODULE =
    /^(room\/|lib\/server\/price-dashboard\/new-kitchen-defaults|app\/configurator\/)/;
  const STEP_ONE_NAMES = [
    "stampedDesignOf",
    "KITCHEN_L_DESIGN",
    "adaptPreset",
    "evaluatePresets",
    "readNewKitchenDefaults",
  ];

  it("reaches no Step 1 module, directly or through anything it imports from this app", () => {
    const reached = new Set<string>();
    const pending = [...OWN_MODULES];
    let module = pending.pop();
    while (module !== undefined) {
      if (!reached.has(module)) {
        reached.add(module);
        pending.push(...appModulesImportedBy(module));
      }
      module = pending.pop();
    }

    expect(OWN_MODULES.every((module) => reached.has(module))).toBe(true);
    expect(
      [...reached].filter((module) => STEP_ONE_MODULE.test(module)),
    ).toEqual([]);
  });

  it("names nothing of Step 1 from the domain package or this app", () => {
    for (const module of OWN_MODULES) {
      const source = sourceUnderSrc(module);
      for (const name of STEP_ONE_NAMES) {
        expect(source, `${module} names ${name}`).not.toMatch(
          new RegExp(`\\b${name}\\b`),
        );
      }
    }
  });

  function appModulesImportedBy(module: string): string[] {
    const specifiers = [
      ...sourceUnderSrc(module).matchAll(
        /\bfrom\s+"((?:@\/|\.\/|\.\.\/)[^"]+)"/g,
      ),
    ].flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
    return specifiers.flatMap((specifier) => {
      const resolved = resolveInApp(module, specifier);
      return resolved === undefined ? [] : [resolved];
    });
  }

  function resolveInApp(from: string, specifier: string): string | undefined {
    const base = specifier.startsWith("@/")
      ? specifier.slice(2)
      : join(from, "..", specifier);
    const candidates = [
      `${base}.ts`,
      `${base}.tsx`,
      `${base}/index.ts`,
      `${base}/index.tsx`,
    ];
    return candidates.find((candidate) =>
      existsSync(join(SOURCE_ROOT, candidate)),
    );
  }

  it("can read its own source, so the check is not scanning nothing", () => {
    expect(sourceUnderSrc(WORKING_COPY_MODULE)).toContain(
      "startWorkingCopyAsStaff",
    );
  });
});

describe("a preset that is not there (A5d-3)", () => {
  it("answers 404 for a well-formed id no preset has, and mints and binds nothing", async () => {
    const { session } = await administrator();
    plantPresetOf();

    const answer = await startWorkingCopy(aDesignId(), {
      cookie: session.cookie,
    });

    expect(answer.status).toBe(404);
    expect(await jsonOf(answer)).toEqual({ status: "not-found" });
    expectNothingMintedOrBound();
    expectNoCookieSet(answer);
  });

  it("answers 404 for a preset deleted after it was planted, and mints nothing", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    presetWorld.fake.unplant(preset.id);

    const answer = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    expect(answer.status).toBe(404);
    expectNothingMintedOrBound();
    expectNoCookieSet(answer);
  });

  it("answers a row whose document this build cannot read as 404, and mints nothing", async () => {
    const { session } = await administrator();
    const preset = plantStaffPreset();

    const answer = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    expect(answer.status).toBe(404);
    expectNothingMintedOrBound();
  });

  it("answers a malformed id with the same 404, counting no bucket and asking no store", async () => {
    const { session } = await administrator();

    const answer = await startWorkingCopy("not-an-id", {
      cookie: session.cookie,
    });

    expect(answer.status).toBe(404);
    expect(await jsonOf(answer)).toEqual({ status: "not-found" });
    expect(limiterLedger.counted).toEqual([]);
    expect(presetWorld.calls).toEqual([]);
    expectNothingMintedOrBound();
  });
});

describe("a bind that does not succeed after the mint (A5d-4)", () => {
  async function startWithBindAnswering(
    answer: (request: BindWorkingCopyRequest) => Promise<BindWorkingCopyResult>,
  ) {
    const { session } = await administrator();
    const preset = plantPresetOf();
    vi.spyOn(presetWorld.port, "bindWorkingCopy").mockImplementation(answer);
    const response = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });
    return { response, preset };
  }

  async function expectUnboundDesignAndOnlyTheVisitorCookie(
    response: Response,
  ): Promise<void> {
    expect(mintWorld.minted).toHaveLength(1);
    expect(presetWorld.fake.heldWorkingCopies()).toEqual([]);
    const lines = setCookieLinesOf(response);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(new RegExp(`^${VISITOR_COOKIE_NAME}=`));
    expect(lines[0]).toContain("Secure");
    expect(sha256Hex(visitorValueOf(response) ?? "")).toBe(
      mintWorld.minted[0]?.request.visitor.visitorHash,
    );
    expect(await jsonOf(response)).not.toHaveProperty("id");
  }

  const STORE_FAILURES: readonly (readonly [
    "unavailable" | "database" | "unexpected-answer",
    number,
  ])[] = [
    ["unavailable", 503],
    ["database", 503],
    ["unexpected-answer", 503],
  ];

  it.each(STORE_FAILURES)(
    "answers a bind that fails as %s with %i, leaving an unbound design and setting only the visitor cookie",
    async (failure, status) => {
      const { response } = await startWithBindAnswering(() =>
        Promise.reject(
          new StaffPresetStoreError("bind a working copy", failure),
        ),
      );

      expect(response.status).toBe(status);
      expect(await jsonOf(response)).toEqual({ status: "unavailable" });
      await expectUnboundDesignAndOnlyTheVisitorCookie(response);
    },
  );

  it("answers a bind with no live session behind it with 401, leaving an unbound design and setting only the visitor cookie", async () => {
    const { response } = await startWithBindAnswering(() =>
      Promise.reject(
        new StaffPresetStoreError("bind a working copy", "not-recorded"),
      ),
    );

    expect(response.status).toBe(401);
    await expectUnboundDesignAndOnlyTheVisitorCookie(response);
  });

  it("answers a request the store refused with 503, not the caller's 400, setting only the visitor cookie", async () => {
    const { response } = await startWithBindAnswering(() =>
      Promise.reject(
        new StaffPresetStoreError("bind a working copy", "invalid-request", {
          refusal: "DESIGN_ID_NOT_WELL_FORMED",
        }),
      ),
    );

    expect(response.status).toBe(503);
    expect(await jsonOf(response)).toEqual({ status: "unavailable" });
    await expectUnboundDesignAndOnlyTheVisitorCookie(response);
  });

  it("answers a result it does not know with 503, never a bound copy, setting only the visitor cookie", async () => {
    const { response } = await startWithBindAnswering(() =>
      Promise.resolve({
        kind: "something-new",
      } as unknown as BindWorkingCopyResult),
    );

    expect(response.status).toBe(503);
    await expectUnboundDesignAndOnlyTheVisitorCookie(response);
  });

  it("answers a design that is already bound with 503, never a success", async () => {
    const { response } = await startWithBindAnswering(() =>
      Promise.resolve({ kind: "already-bound" }),
    );

    expect(response.status).toBe(503);
    expect(await jsonOf(response)).toEqual({ status: "unavailable" });
    await expectUnboundDesignAndOnlyTheVisitorCookie(response);
  });

  it("answers a preset hard-deleted between the load and the bind with 404, leaving an unbound design", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    const bind = presetWorld.port.bindWorkingCopy.bind(presetWorld.port);
    vi.spyOn(presetWorld.port, "bindWorkingCopy").mockImplementation(
      (request) => {
        presetWorld.fake.unplant(preset.id);
        return bind(request);
      },
    );

    const response = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    expect(response.status).toBe(404);
    expect(await jsonOf(response)).toEqual({ status: "not-found" });
    await expectUnboundDesignAndOnlyTheVisitorCookie(response);
  });

  it("leaks no driver text of a bind that failed with one", async () => {
    const console_ = captureConsole();
    const { response } = await startWithBindAnswering(() =>
      Promise.reject(new Error(DRIVER_FAILURE_MARKER)),
    );

    expect(response.status).toBe(503);
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
    await expectUnboundDesignAndOnlyTheVisitorCookie(response);
  });

  it("leaves a browser that carried a visitor able to open the design it already owned, whatever the bind says", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    const ownedDesignId = plantDesignOwnedBy(WELL_FORMED_VISITOR);
    vi.spyOn(presetWorld.port, "bindWorkingCopy").mockRejectedValue(
      new StaffPresetStoreError("bind a working copy", "database"),
    );

    const response = await startWorkingCopy(preset.id, {
      cookie: `${session.cookie}; ${VISITOR_COOKIE_NAME}=${WELL_FORMED_VISITOR}`,
    });

    expect(response.status).toBe(503);
    expect(isOwnedBy(ownedDesignId, WELL_FORMED_VISITOR)).toBe(false);
    const newVisitor = visitorValueOf(response);
    expect(newVisitor).toBeDefined();
    expect(newVisitor).not.toBe(WELL_FORMED_VISITOR);
    expect(isOwnedBy(ownedDesignId, newVisitor ?? "")).toBe(true);
    expect(
      setCookieLinesOf(response).filter((line) =>
        line.startsWith(WRITE_TOKEN_COOKIE_PREFIX),
      ),
    ).toEqual([]);
  });

  it("answers a mint that fails with 503, binds nothing and sets no cookie", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    mintWorld.failNextMintWith = new Error(DRIVER_FAILURE_MARKER);
    const console_ = captureConsole();

    const response = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    expect(response.status).toBe(503);
    expect(presetWorld.calls).not.toContain("store.bindWorkingCopy");
    expectNothingMintedOrBound();
    expectNoCookieSet(response);
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });
});

describe("the cross-site guard (A5d-7)", () => {
  const CROSS_SITE_ASKS: readonly (readonly [string, WorkingCopyAsk])[] = [
    ["Sec-Fetch-Site: cross-site", { secFetchSite: "cross-site" }],
    ["Sec-Fetch-Site: same-site", { secFetchSite: "same-site" }],
    ["Sec-Fetch-Site: none", { secFetchSite: "none" }],
    [
      "a foreign Origin and no Sec-Fetch-Site",
      { secFetchSite: null, headers: { origin: "https://evil.example" } },
    ],
  ];

  it.each(CROSS_SITE_ASKS)(
    "refuses %s with 403 before the session, a bucket, the store or the mint is touched",
    async (_title, ask) => {
      const { session } = await administrator();
      const preset = plantPresetOf();
      currentAccountWorld().calls.length = 0;

      const answer = await startWorkingCopy(preset.id, {
        cookie: session.cookie,
        ...ask,
      });

      expect(answer.status).toBe(403);
      expect(await jsonOf(answer)).toEqual({ status: "cross-site" });
      expect(currentAccountWorld().calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      expect(presetWorld.calls).toEqual([]);
      expectNothingMintedOrBound();
      expectNoCookieSet(answer);
    },
  );

  it("refuses a cross-site request that names no preset and holds no session the same way", async () => {
    const answer = await startWorkingCopy("not-an-id", {
      secFetchSite: "cross-site",
    });

    expect(answer.status).toBe(403);
  });

  it("accepts a request whose Origin is this site's when Sec-Fetch-Site is absent", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();

    const answer = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
      secFetchSite: null,
      headers: { origin: ORIGIN },
    });

    expect(answer.status).toBe(200);
  });
});

describe("the account's working-copy bucket (A5d-5)", () => {
  it("is 120 an hour over one UTC hour, so a retune is a decision made here", () => {
    expect(STAFF_PRESET_WORKING_COPY_PER_ACCOUNT_HOUR_FIGURE).toBe(120);
    expect(STAFF_PRESET_WORKING_COPY_BY_ACCOUNT_POLICY.window).toEqual({
      kind: "utc-minutes",
      minutes: 60,
    });
  });

  it("serves the 120th request and answers the 121st with 429 and a wait, minting and binding nothing, sparing no administrator", async () => {
    expect(hasCapability("administrator", "rate-limit.exempt")).toBe(true);
    const { session } = await administrator();
    const preset = plantPresetOf();
    limiterLedger.preload(
      WORKING_COPY_POLICY_NAME,
      STAFF_PRESET_WORKING_COPY_PER_ACCOUNT_HOUR_FIGURE - 1,
    );

    const last = await startWorkingCopy(preset.id, { cookie: session.cookie });
    presetWorld.calls.length = 0;
    const refused = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    expect(last.status).toBe(200);
    expect(refused.status).toBe(429);
    expectAWaitWithinTheWindowOf(refused, WORKING_COPY_POLICY_NAME);
    expect(await jsonOf(refused)).toEqual({ status: "rate-limited" });
    expect(presetWorld.calls).toEqual([]);
    expect(mintWorld.minted).toHaveLength(1);
    expect(presetWorld.fake.heldWorkingCopies()).toHaveLength(1);
    expectNoCookieSet(refused);
  });

  it("fails closed: a bucket that cannot be counted mints nothing, asks no store and leaks no driver text", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    const console_ = captureConsole();
    limiterLedger.unavailable.add(WORKING_COPY_POLICY_NAME);

    const answer = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(presetWorld.calls).toEqual([]);
    expectNothingMintedOrBound();
    expectNoCookieSet(answer);
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });
});

describe("the customer mint limit (A5d-6)", () => {
  it("counts the account's own bucket once and no other, counts no customer mint bucket, and does not ask the limits exemption", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();

    const answer = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    expect(answer.status).toBe(200);
    expect(limiterLedger.counted).toEqual([WORKING_COPY_POLICY_NAME]);
    expect(exemptionAsked.count).toBe(0);
  });

  it("is not refused by a customer mint bucket that is full", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);
    limiterLedger.refusing.set(E2E_MINT_POLICY_NAME, 1);

    const answer = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    expect(answer.status).toBe(200);
  });
});

describe("who may start a working copy", () => {
  const CALLERS: readonly (readonly [string, StaffCaller, 403])[] = [
    ["a client", { role: "client" }, 403],
    ["an operator", { role: "operator" }, 403],
    [
      "an administrator with an unconfirmed address",
      { role: "administrator", isVerified: false },
      403,
    ],
  ];

  it.each(CALLERS)(
    "refuses %s before any bucket, the store or the mint",
    async (_title, caller, status) => {
      const { session } = await signedInAs(caller, "caller@example.test");
      const preset = plantPresetOf();

      const answer = await startWorkingCopy(preset.id, {
        cookie: session.cookie,
      });

      expect(answer.status).toBe(status);
      expect(limiterLedger.counted).toEqual([]);
      expect(presetWorld.calls).toEqual([]);
      expectNothingMintedOrBound();
      expectNoCookieSet(answer);
    },
  );

  it("refuses a request with no session with 401, before any bucket, the store or the mint", async () => {
    const preset = plantPresetOf();

    const answer = await startWorkingCopy(preset.id);

    expect(answer.status).toBe(401);
    expect(limiterLedger.counted).toEqual([]);
    expect(presetWorld.calls).toEqual([]);
    expectNothingMintedOrBound();
  });

  it("answers a HEAD with the methods the route supports and asks nothing", async () => {
    const { HEAD } = await import(
      "@/app/api/staff/presets/[id]/working-copy/route"
    );

    const answer = HEAD();

    expect(answer.status).toBe(405);
    expect(answer.headers.get("allow")).toContain("POST");
  });
});
