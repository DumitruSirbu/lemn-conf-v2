import { fc } from "@fast-check/vitest";
import { KITCHEN_L_DESIGN, isDesignId } from "@lemnaria/configurator-domain";
import type { Design } from "@lemnaria/configurator-domain";
import {
  StaffPresetStoreError,
  type BindWorkingCopyRequest,
  type BindWorkingCopyResult,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STAFF_PRESET_WORKING_COPY_BY_ACCOUNT_POLICY } from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  DRIVER_FAILURE_MARKER,
  aDesignId,
  captureConsole,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
  setCookieLinesOf,
  sha256Hex,
  wireOf,
} from "../../../support/account-world";
import { sourceUnderSrc } from "../../../support/route-source-scan";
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
  mintWorld,
  mintedDesigns,
  plantDesignOwnedBy,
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

const routeModule = await import(
  "@/app/api/staff/presets/[id]/working-copy/route"
);

const OTHER_WELL_FORMED_VISITOR = "d".repeat(43);
const THIRTY_DAYS_SECONDS = 2_592_000;
const MALFORMED_ID = "not-an-id";

let presetWorld: StaffPresetWorld;

beforeEach(() => {
  freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  freshMintWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function cookieHeader(sessionCookie: string, visitor?: string): string {
  return visitor === undefined
    ? sessionCookie
    : `${sessionCookie}; ${VISITOR_COOKIE_NAME}=${visitor}`;
}

interface ParsedCookie {
  readonly name: string;
  readonly value: string;
  readonly flags: readonly string[];
}

function parsedCookiesOf(answer: Response): ParsedCookie[] {
  return setCookieLinesOf(answer).map((line) => {
    const [pair = "", ...attributes] = line.split("; ");
    const separator = pair.indexOf("=");
    return {
      name: pair.slice(0, separator),
      value: pair.slice(separator + 1),
      flags: attributes.map((attribute) => attribute.toLowerCase()),
    };
  });
}

function cookieNamed(answer: Response, name: string): ParsedCookie | undefined {
  return parsedCookiesOf(answer).find((cookie) => cookie.name === name);
}

function writeTokenCookiesOf(answer: Response): ParsedCookie[] {
  return parsedCookiesOf(answer).filter((cookie) =>
    cookie.name.startsWith(WRITE_TOKEN_COOKIE_PREFIX),
  );
}

function expectWholeCredentialAttributes(
  cookie: ParsedCookie | undefined,
  path: string,
): void {
  expect(cookie).toBeDefined();
  expect(cookie?.flags).toContain("httponly");
  expect(cookie?.flags).toContain("secure");
  expect(cookie?.flags).toContain("samesite=lax");
  expect(cookie?.flags).toContain(`path=${path.toLowerCase()}`);
  expect(cookie?.flags).toContain(`max-age=${String(THIRTY_DAYS_SECONDS)}`);
  expect(cookie?.flags.some((flag) => flag.startsWith("domain"))).toBe(false);
}

describe("admission comes before the id's shape is judged", () => {
  const REFUSED_CALLERS: readonly (readonly [
    string,
    StaffCaller | undefined,
    number,
  ])[] = [
    ["no session", undefined, 401],
    ["a client", { role: "client" }, 403],
    ["an operator", { role: "operator" }, 403],
    [
      "an administrator with an unconfirmed address",
      { role: "administrator", isVerified: false },
      403,
    ],
  ];

  it.each(REFUSED_CALLERS)(
    "answers a malformed id from %s with the admission's own refusal, never the 404 that would confirm the id was judged",
    async (_title, caller, status) => {
      const cookie =
        caller === undefined
          ? undefined
          : (await signedInAs(caller, "caller@example.test")).session.cookie;

      const answer = await startWorkingCopy(MALFORMED_ID, {
        ...(cookie === undefined ? {} : { cookie }),
      });

      expect(answer.status).toBe(status);
      expect(limiterLedger.counted).toEqual([]);
      expect(presetWorld.calls).toEqual([]);
      expectNothingMintedOrBound();
      expectNoCookieSet(answer);
    },
  );

  it("answers a cross-site request with a malformed id and an admitted session with 403 before the id is judged", async () => {
    const { session } = await administrator();

    const answer = await startWorkingCopy(MALFORMED_ID, {
      cookie: session.cookie,
      secFetchSite: "cross-site",
    });

    expect(answer.status).toBe(403);
    expect(await jsonOf(answer)).toEqual({ status: "cross-site" });
  });
});

describe("an id that is not a preset's, whatever it looks like", () => {
  async function refusalOf(candidate: string, cookie: string): Promise<string> {
    return wireOf(await startWorkingCopy(candidate, { cookie }));
  }

  function misses(id: string): { malformed: string[]; wellShaped: string[] } {
    const flipped = id.replace(/[A-Za-z]/, (letter) =>
      letter === letter.toLowerCase()
        ? letter.toUpperCase()
        : letter.toLowerCase(),
    );
    return {
      malformed: [
        `${id} `,
        ` ${id}`,
        `${id}\n`,
        `${id}x`,
        id.slice(1),
        id.slice(0, -1),
        `${id}/../${id}`,
        "",
      ],
      wellShaped: flipped === id ? [] : [flipped],
    };
  }

  it("answers a near miss of a real preset's id with the one 404 of any unknown id, mints nothing, and counts a bucket only for a well-shaped miss", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    const near = misses(preset.id);
    const expected = await refusalOf(MALFORMED_ID, session.cookie);

    for (const candidate of [...near.malformed, ...near.wellShaped]) {
      expect(await refusalOf(candidate, session.cookie), candidate).toBe(
        expected,
      );
    }

    expectNothingMintedOrBound();
    expect(limiterLedger.counted).toEqual(
      near.wellShaped.map(() => WORKING_COPY_POLICY_NAME),
    );
  });

  it("answers any string that has not the shape of an id with the byte-identical 404, counting no bucket and touching no store", async () => {
    const { session } = await administrator();
    const expected = await refusalOf(MALFORMED_ID, session.cookie);

    await fc.assert(
      fc.asyncProperty(
        fc.string({ maxLength: 40 }).filter((id) => !isDesignId(id)),
        async (candidate) => {
          expect(await refusalOf(candidate, session.cookie)).toBe(expected);
        },
      ),
      { numRuns: 80 },
    );

    expect(limiterLedger.counted).toEqual([]);
    expect(presetWorld.calls).toEqual([]);
    expectNothingMintedOrBound();
  });

  it("answers an unknown id, a malformed id and a row whose document this build cannot read with one and the same 404", async () => {
    const { session } = await administrator();
    const unreadable = plantStaffPreset();

    const malformed = await refusalOf(MALFORMED_ID, session.cookie);
    const unknown = await refusalOf(aDesignId(), session.cookie);
    const unreadableRow = await refusalOf(unreadable.id, session.cookie);

    expect(unknown).toBe(malformed);
    expect(unreadableRow).toBe(malformed);
    expectNothingMintedOrBound();
  });
});

describe("the document the route saves", () => {
  const DOCUMENTS: readonly (readonly [string, Design])[] = [
    [
      "a kitchen with settings no new-kitchen default would hold",
      {
        ...KITCHEN_L_DESIGN,
        presetId: "preset-qa-own",
        settings: {
          ...KITCHEN_L_DESIGN.settings,
          materialTierId: "qa-material-tier",
          hardwareTierId: "qa-hardware-tier",
        },
      },
    ],
    // A current document cannot omit its settings: `migrateDesign` refuses one without `cabinetDepthMm`, so the database
    // reads such a row as no preset content. The least a readable document holds is that one key.
    [
      "a kitchen whose settings hold nothing but the cabinet depth",
      { ...KITCHEN_L_DESIGN, settings: { cabinetDepthMm: 600 } },
    ],
  ];

  it.each(DOCUMENTS)(
    "hands %s to the mint exactly as stored: nothing stamped, no key added or left undefined, and no account",
    async (_title, document) => {
      const { session } = await administrator();
      const preset = plantPresetOf(document);

      const answer = await startWorkingCopy(preset.id, {
        cookie: session.cookie,
      });

      expect(answer.status).toBe(200);
      expect(mintedDesigns()).toStrictEqual([document]);
      expect(Object.keys(mintWorld.minted[0]?.request ?? {}).sort()).toEqual([
        "design",
        "visitor",
        "writeTokenHash",
      ]);
    },
  );
});

describe("what the route reads of the request", () => {
  it("takes nothing from the headers, the cookies of other designs, an unparsable body or the query", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    const smuggled = aDesignId();
    const bound: BindWorkingCopyRequest[] = [];
    const bind = presetWorld.port.bindWorkingCopy.bind(presetWorld.port);
    vi.spyOn(presetWorld.port, "bindWorkingCopy").mockImplementation(
      (request) => {
        bound.push(request);
        return bind(request);
      },
    );

    const answer = await startWorkingCopy(preset.id, {
      cookie: `${session.cookie}; ${WRITE_TOKEN_COOKIE_PREFIX}${smuggled}=stolen`,
      headers: {
        "x-design-id": smuggled,
        "x-preset-id": smuggled,
        "x-original-url": `/api/staff/presets/${smuggled}/working-copy`,
        referer: `https://lemnaria.test/d/${smuggled}`,
      },
      search: `?id=${smuggled}&presetId=${smuggled}`,
      json: `{ "designId": "${smuggled}", not json`,
    });

    expect(answer.status).toBe(200);
    expect(bound.map(({ designId }) => designId)).toEqual([
      mintWorld.minted[0]?.id,
    ]);
    expect(bound.map(({ presetId }) => presetId)).toEqual([preset.id]);
    expect(JSON.stringify(await jsonOf(answer))).not.toContain(smuggled);
  });

  it("reads no body, no query and no URL of the request in either module, so a later edit cannot start to", () => {
    const READS =
      /\brequest\.(json|text|formData|arrayBuffer|blob|body|url)\b|searchParams|nextUrl/;
    for (const module of [
      "lib/server/staff/staff-preset-working-copy.ts",
      "app/api/staff/presets/[id]/working-copy/route.ts",
    ]) {
      const code = sourceUnderSrc(module)
        .split("\n")
        .filter((line) => !line.trimStart().startsWith("//"))
        .filter((line) => !line.trimStart().startsWith("*"))
        .join("\n");
      expect(code, module).not.toMatch(READS);
    }
  });
});

describe("the route's methods", () => {
  it("exports only POST, HEAD and its two route configuration constants, so no GET rides a Lax session cookie", () => {
    expect(Object.keys(routeModule).sort()).toEqual([
      "HEAD",
      "POST",
      "dynamic",
      "runtime",
    ]);
  });

  it("answers HEAD with a 405 that names POST alone and carries no body", async () => {
    const answer = routeModule.HEAD();

    expect(answer.status).toBe(405);
    expect(answer.headers.get("allow")).toBe("POST");
    expect(answer.headers.get("cache-control")).toBe("private, no-store");
    expect(await answer.text()).toBe("");
    expectNoCookieSet(answer);
  });
});

type BindStep = (
  request: BindWorkingCopyRequest,
) => Promise<BindWorkingCopyResult>;

interface PostMintOutcome {
  readonly title: string;
  readonly status: number;
  readonly bind?: BindStep;
}

const storeFailure = (
  failure: ConstructorParameters<typeof StaffPresetStoreError>[1],
) =>
  (() =>
    Promise.reject(
      new StaffPresetStoreError("bind a working copy", failure),
    )) as BindStep;

const POST_MINT_OUTCOMES: readonly PostMintOutcome[] = [
  { title: "bound", status: 200 },
  {
    title: "already-bound",
    status: 503,
    bind: () => Promise.resolve({ kind: "already-bound" }),
  },
  {
    title: "preset-not-found",
    status: 404,
    bind: () => Promise.resolve({ kind: "preset-not-found" }),
  },
  { title: "not-recorded", status: 401, bind: storeFailure("not-recorded") },
  { title: "unavailable", status: 503, bind: storeFailure("unavailable") },
  { title: "database", status: 503, bind: storeFailure("database") },
  {
    title: "a driver failure that is not the store's",
    status: 503,
    bind: () => Promise.reject(new Error(DRIVER_FAILURE_MARKER)),
  },
];

describe("every answer after a committed mint", () => {
  async function startAfterBindStep(
    outcome: PostMintOutcome,
    carriedVisitor?: string,
  ) {
    const { session } = await administrator();
    const preset = plantPresetOf();
    if (outcome.bind !== undefined) {
      vi.spyOn(presetWorld.port, "bindWorkingCopy").mockImplementation(
        outcome.bind,
      );
    }
    const response = await startWorkingCopy(preset.id, {
      cookie: cookieHeader(session.cookie, carriedVisitor),
    });
    return { response, preset, session };
  }

  describe.each([
    ["a browser with no visitor cookie", undefined],
    ["a browser carrying a visitor value", WELL_FORMED_VISITOR],
  ] as const)("for %s", (_browser, carriedVisitor) => {
    it.each(POST_MINT_OUTCOMES)(
      "answers $title with $status, the visitor cookie whole, no-store, and a write-token cookie only if bound",
      async (outcome) => {
        const { response } = await startAfterBindStep(outcome, carriedVisitor);

        expect(response.status).toBe(outcome.status);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        const minted = mintWorld.minted[0];
        expect(minted).toBeDefined();
        const visitor = cookieNamed(response, VISITOR_COOKIE_NAME);
        expectWholeCredentialAttributes(visitor, "/");
        expect(visitor?.value).not.toBe(WELL_FORMED_VISITOR);
        expect(sha256Hex(visitor?.value ?? "")).toBe(
          minted?.request.visitor.visitorHash,
        );
        const tokens = writeTokenCookiesOf(response);
        if (outcome.title === "bound") {
          expect(tokens.map(({ name }) => name)).toEqual([
            `${WRITE_TOKEN_COOKIE_PREFIX}${minted?.id ?? ""}`,
          ]);
          expectWholeCredentialAttributes(
            tokens[0],
            `/api/designs/${minted?.id ?? ""}`,
          );
          expect(sha256Hex(tokens[0]?.value ?? "")).toBe(
            minted?.request.writeTokenHash,
          );
          expect(parsedCookiesOf(response)).toHaveLength(2);
        } else {
          expect(tokens).toEqual([]);
          expect(parsedCookiesOf(response)).toHaveLength(1);
          expect(JSON.stringify(await jsonOf(response))).not.toContain(
            minted?.id ?? "no id",
          );
        }
      },
    );
  });

  it.each(POST_MINT_OUTCOMES)(
    "moves the designs a carried visitor owned to the visitor value the browser is handed, when the bind is $title",
    async (outcome) => {
      const owned = plantDesignOwnedBy(WELL_FORMED_VISITOR);
      const bystander = plantDesignOwnedBy(OTHER_WELL_FORMED_VISITOR);

      const { response } = await startAfterBindStep(
        outcome,
        WELL_FORMED_VISITOR,
      );

      const handed = cookieNamed(response, VISITOR_COOKIE_NAME)?.value ?? "";
      expect(isOwnedBy(owned, WELL_FORMED_VISITOR)).toBe(false);
      expect(isOwnedBy(owned, handed)).toBe(true);
      expect(isOwnedBy(bystander, OTHER_WELL_FORMED_VISITOR)).toBe(true);
    },
  );

  const NOT_WELL_FORMED_VISITORS = [
    "short",
    `${"c".repeat(42)}!`,
    "c".repeat(44),
    "c".repeat(43).replace(/c$/, "="),
  ] as const;

  it.each(NOT_WELL_FORMED_VISITORS)(
    "mints under a fresh visitor, rotating nothing, when the browser carries the malformed value %s",
    async (carried) => {
      const { session } = await administrator();
      const preset = plantPresetOf();

      const answer = await startWorkingCopy(preset.id, {
        cookie: cookieHeader(session.cookie, carried),
      });

      expect(answer.status).toBe(200);
      expect(mintWorld.minted[0]?.request.visitor.kind).toBe("fresh");
    },
  );

  it("sets the visitor cookie of a failed bind on that answer alone, never on a later 503 of the same kind", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    vi.spyOn(presetWorld.port, "bindWorkingCopy").mockRejectedValueOnce(
      new StaffPresetStoreError("bind a working copy", "database"),
    );
    const failed = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });
    presetWorld.failWith = new StaffPresetStoreError(
      "load a live preset's content",
      "unavailable",
    );

    const laterUnavailable = await startWorkingCopy(preset.id, {
      cookie: session.cookie,
    });

    expect(failed.status).toBe(503);
    expect(cookieNamed(failed, VISITOR_COOKIE_NAME)).toBeDefined();
    expect(laterUnavailable.status).toBe(503);
    expectNoCookieSet(laterUnavailable);
  });
});

describe("no answer before a committed mint sets a cookie or moves a visitor's designs", () => {
  interface BeforeMint {
    readonly title: string;
    readonly status: number;
    readonly prepare: (preset: { readonly id: string }) => {
      readonly presetId: string;
      readonly ask?: Partial<WorkingCopyAsk>;
      readonly caller?: StaffCaller | "anonymous";
    };
    readonly arrange?: () => void;
  }

  const BEFORE_MINT: readonly BeforeMint[] = [
    {
      title: "a cross-site request",
      status: 403,
      prepare: (preset) => ({
        presetId: preset.id,
        ask: { secFetchSite: "cross-site" },
      }),
    },
    {
      title: "a request with no session",
      status: 401,
      prepare: (preset) => ({ presetId: preset.id, caller: "anonymous" }),
    },
    {
      title: "a client",
      status: 403,
      prepare: (preset) => ({
        presetId: preset.id,
        caller: { role: "client" },
      }),
    },
    {
      title: "a malformed id",
      status: 404,
      prepare: () => ({ presetId: MALFORMED_ID }),
    },
    {
      title: "an unknown preset",
      status: 404,
      prepare: () => ({ presetId: aDesignId() }),
    },
    {
      title: "a full bucket",
      status: 429,
      prepare: (preset) => ({ presetId: preset.id }),
      arrange: () => {
        limiterLedger.refusing.set(WORKING_COPY_POLICY_NAME, 1);
      },
    },
    {
      title: "a bucket that cannot be counted",
      status: 503,
      prepare: (preset) => ({ presetId: preset.id }),
      arrange: () => {
        limiterLedger.unavailable.add(WORKING_COPY_POLICY_NAME);
      },
    },
    {
      title: "a load that is unavailable",
      status: 503,
      prepare: (preset) => ({ presetId: preset.id }),
      arrange: () => {
        presetWorld.failWith = new StaffPresetStoreError(
          "load a live preset's content",
          "unavailable",
        );
      },
    },
    {
      title: "a load with no live session behind it",
      status: 401,
      prepare: (preset) => ({ presetId: preset.id }),
      arrange: () => {
        presetWorld.failWith = new StaffPresetStoreError(
          "load a live preset's content",
          "not-recorded",
        );
      },
    },
    {
      title: "a mint that fails",
      status: 503,
      prepare: (preset) => ({ presetId: preset.id }),
      arrange: () => {
        mintWorld.failNextMintWith = new Error(DRIVER_FAILURE_MARKER);
      },
    },
  ];

  it.each(BEFORE_MINT)(
    "answers $title with $status, no cookie of any kind, and leaves the carried visitor's design where it was",
    async (scenario) => {
      const { session } = await administrator();
      const preset = plantPresetOf();
      const owned = plantDesignOwnedBy(WELL_FORMED_VISITOR);
      const planned = scenario.prepare(preset);
      scenario.arrange?.();
      const sessionCookie =
        planned.caller === "anonymous"
          ? undefined
          : planned.caller === undefined
            ? session.cookie
            : (await signedInAs(planned.caller, "caller@example.test")).session
                .cookie;

      const answer = await startWorkingCopy(planned.presetId, {
        ...planned.ask,
        cookie:
          sessionCookie === undefined
            ? `${VISITOR_COOKIE_NAME}=${WELL_FORMED_VISITOR}`
            : cookieHeader(sessionCookie, WELL_FORMED_VISITOR),
      });

      expect(answer.status).toBe(scenario.status);
      expectNoCookieSet(answer);
      expect(isOwnedBy(owned, WELL_FORMED_VISITOR)).toBe(true);
      expect(presetWorld.fake.heldWorkingCopies()).toEqual([]);
    },
  );
});

describe("what the logs of any outcome hold", () => {
  const BEFORE_MINT_LOGGED: readonly (readonly [
    string,
    (preset: { readonly id: string }) => void,
  ])[] = [
    [
      "a full bucket",
      () => limiterLedger.refusing.set(WORKING_COPY_POLICY_NAME, 1),
    ],
    [
      "a preset that is not there",
      (preset) => {
        presetWorld.fake.unplant(preset.id);
      },
    ],
    [
      "a load that fails with driver text",
      () => {
        presetWorld.failWith = new Error(DRIVER_FAILURE_MARKER);
      },
    ],
    [
      "a mint that fails with driver text",
      () => {
        mintWorld.failNextMintWith = new Error(DRIVER_FAILURE_MARKER);
      },
    ],
  ];

  async function runCapturing(
    arrange: (preset: { readonly id: string }) => void,
    bind?: BindStep,
  ) {
    const console_ = captureConsole();
    const { account, session } = await administrator();
    const preset = plantPresetOf();
    arrange(preset);
    if (bind !== undefined) {
      vi.spyOn(presetWorld.port, "bindWorkingCopy").mockImplementation(bind);
    }
    const response = await startWorkingCopy(preset.id, {
      cookie: cookieHeader(session.cookie, WELL_FORMED_VISITOR),
    });
    return { console_, response, preset, account, session };
  }

  function secretsOf(run: Awaited<ReturnType<typeof runCapturing>>): string[] {
    const sessionValue = run.session.cookie.split("=").slice(1).join("=");
    const cookies = parsedCookiesOf(run.response);
    return [
      run.preset.id,
      sessionValue,
      run.account.email,
      WELL_FORMED_VISITOR,
      ...cookies.map(({ value }) => value),
      ...mintWorld.minted.map(({ id }) => id),
      ...mintWorld.minted.map(({ request }) => request.writeTokenHash),
      ...mintWorld.minted.map(({ request }) => request.visitor.visitorHash),
    ].filter((secret) => secret.length > 0);
  }

  it.each(POST_MINT_OUTCOMES)(
    "writes one line of event and outcome and no id, token, visitor value or address when the bind is $title",
    async (outcome) => {
      const run = await runCapturing(() => undefined, outcome.bind);

      const lines = run.console_.accountLines();
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ event: "staff-preset-working-copy" });
      expect(Object.keys(lines[0] ?? {}).sort()).toEqual(
        Object.keys(lines[0] ?? {})
          .filter((key) =>
            ["event", "organizationId", "outcome", "policy"].includes(key),
          )
          .sort(),
      );
      const everything = run.console_.everything();
      for (const secret of secretsOf(run)) {
        expect(everything).not.toContain(secret);
      }
      expect(everything).not.toContain(DRIVER_FAILURE_MARKER);
    },
  );

  it.each(BEFORE_MINT_LOGGED)(
    "writes no id, token, visitor value, address or driver text when the request ends in %s",
    async (_title, arrange) => {
      const run = await runCapturing(arrange);

      const everything = run.console_.everything();
      for (const secret of secretsOf(run)) {
        expect(everything).not.toContain(secret);
      }
      expect(everything).not.toContain(DRIVER_FAILURE_MARKER);
      expect(run.response.status).toBeGreaterThanOrEqual(404);
    },
  );
});

describe("two requests for the same preset at the same moment", () => {
  function holdBothAfterTheirLoads(): { readonly arrivals: () => number } {
    let arrived = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    presetWorld.afterContentRead = async () => {
      arrived += 1;
      if (arrived === 2) release();
      await gate;
    };
    return { arrivals: () => arrived };
  }

  it("mint two designs, bind each to its own, and answer each with its own id and write token", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    const held = holdBothAfterTheirLoads();

    const answers = await Promise.all([
      startWorkingCopy(preset.id, { cookie: session.cookie }),
      startWorkingCopy(preset.id, { cookie: session.cookie }),
    ]);

    expect(held.arrivals()).toBe(2);
    expect(mintWorld.minted).toHaveLength(2);
    const bodies = await Promise.all(
      answers.map((answer) => jsonOf(answer) as Promise<{ id: string }>),
    );
    expect(new Set(bodies.map(({ id }) => id)).size).toBe(2);
    for (const [index, answer] of answers.entries()) {
      const id = bodies[index]?.id ?? "";
      const minted = mintWorld.minted.find((record) => record.id === id);
      expect(minted, id).toBeDefined();
      const tokens = writeTokenCookiesOf(answer);
      expect(tokens.map(({ name }) => name)).toEqual([
        `${WRITE_TOKEN_COOKIE_PREFIX}${id}`,
      ]);
      expect(sha256Hex(tokens[0]?.value ?? "")).toBe(
        minted?.request.writeTokenHash,
      );
      expect(
        sha256Hex(cookieNamed(answer, VISITOR_COOKIE_NAME)?.value ?? ""),
      ).toBe(minted?.request.visitor.visitorHash);
    }
    expect(
      presetWorld.fake
        .heldWorkingCopies()
        .map(({ designId, presetId }) => [designId, presetId])
        .sort(),
    ).toEqual(mintWorld.minted.map(({ id }) => [id, preset.id]).sort());
  });

  it("that both carry one visitor value each answer with the visitor cookie of their own mint", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    holdBothAfterTheirLoads();

    const answers = await Promise.all([
      startWorkingCopy(preset.id, {
        cookie: cookieHeader(session.cookie, WELL_FORMED_VISITOR),
      }),
      startWorkingCopy(preset.id, {
        cookie: cookieHeader(session.cookie, WELL_FORMED_VISITOR),
      }),
    ]);

    const handedHashes = answers.map((answer) =>
      sha256Hex(cookieNamed(answer, VISITOR_COOKIE_NAME)?.value ?? ""),
    );
    expect(new Set(handedHashes).size).toBe(2);
    expect(handedHashes.sort()).toEqual(
      mintWorld.minted.map(({ request }) => request.visitor.visitorHash).sort(),
    );
  });

  it("when the mint fails for one of them leave the other's answer and cookies whole", async () => {
    const { session } = await administrator();
    const preset = plantPresetOf();
    holdBothAfterTheirLoads();
    mintWorld.failNextMintWith = new Error(DRIVER_FAILURE_MARKER);

    const answers = await Promise.all([
      startWorkingCopy(preset.id, { cookie: session.cookie }),
      startWorkingCopy(preset.id, { cookie: session.cookie }),
    ]);

    const [failed, served] = [...answers].sort(
      (first, second) => second.status - first.status,
    );
    expect(failed?.status).toBe(503);
    expectNoCookieSet(failed as Response);
    expect(served?.status).toBe(200);
    expect(mintWorld.minted).toHaveLength(1);
    expect(
      writeTokenCookiesOf(served as Response).map(({ name }) => name),
    ).toEqual([`${WRITE_TOKEN_COOKIE_PREFIX}${mintWorld.minted[0]?.id ?? ""}`]);
    expect(presetWorld.fake.heldWorkingCopies()).toHaveLength(1);
  });
});

describe("the working-copy bucket belongs to one account", () => {
  const FIGURE = STAFF_PRESET_WORKING_COPY_BY_ACCOUNT_POLICY.figure;

  it("refuses the administrator who spent it from every network address and still serves another administrator", async () => {
    const first = await administrator("first-admin@example.test");
    const second = await administrator("second-admin@example.test");
    const preset = plantPresetOf();
    const asFirst = (address: string) =>
      startWorkingCopy(preset.id, {
        cookie: first.session.cookie,
        headers: { "x-forwarded-for": address },
      });

    for (let request = 0; request < FIGURE; request += 1) {
      expect((await asFirst("192.0.2.10")).status).toBe(200);
    }
    const refusedAtSameAddress = await asFirst("192.0.2.10");
    const refusedAtAnotherAddress = await asFirst("198.51.100.7");
    const otherAdministrator = await startWorkingCopy(preset.id, {
      cookie: second.session.cookie,
      headers: { "x-forwarded-for": "192.0.2.10" },
    });

    expect(refusedAtSameAddress.status).toBe(429);
    expect(refusedAtAnotherAddress.status).toBe(429);
    expect(otherAdministrator.status).toBe(200);
    expect(mintWorld.minted).toHaveLength(FIGURE + 1);
  });
});
