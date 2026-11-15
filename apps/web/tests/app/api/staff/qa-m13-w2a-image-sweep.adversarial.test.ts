import {
  PRESET_THUMBNAIL_TYPES,
  isDesignId,
} from "@lemnaria/configurator-domain";
import { StaffPresetStoreError } from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cspResponseHeaderName } from "@/lib/security-headers";
import { STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY } from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  DRIVER_FAILURE_MARKER,
  aDesignId,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import {
  freshStaffPresetWorld,
  plantStaffPreset,
} from "../../../support/staff-preset-world";
import { signedInAs } from "../../../support/staff-world";

// A store this file controls, so it can answer what the real one cannot be made to: a type off the closed list, bytes
// that are a window onto a larger buffer, a failure of any kind. `useTheFake` hands the calls back to the shared fake.
const store = vi.hoisted(() => ({
  loadImage: undefined as unknown as (id: string) => Promise<unknown>,
  calls: [] as string[],
}));

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () => ({
  getStaffPresetStore: () => ({
    loadImage: (id: string) => {
      store.calls.push(id);
      return store.loadImage(id);
    },
  }),
}));

const { GET } = await import("@/app/api/staff/presets/[id]/image/route");

// The id sweep (nothing malformed reaches the store or a bucket), the closed type list, bytes that are a view, every
// answer's `Cache-Control`, and a store's failures.

const IMAGE_POLICY = STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY.name;
// Independent of `isDesignId`: what `nanoid()` makes, written out again.
const ID_SHAPE = /^[A-Za-z0-9_-]{21}$/;
const NOT_FOUND_BODY = { status: "not-found" };

let cookie = "";

beforeEach(async () => {
  freshAccountWorld();
  freshStaffPresetWorld();
  store.calls.length = 0;
  store.loadImage = () => Promise.resolve({ kind: "none" });
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  cookie = (await signedInAs({ role: "administrator" })).session.cookie;
  limiterLedger.counted.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function ask(id: string, asked: { readonly cookie?: string } = { cookie }) {
  return GET(
    accountRequest("/api/staff/presets/ID/image", {
      ...(asked.cookie === undefined ? {} : { cookie: asked.cookie }),
    }),
    { params: Promise.resolve({ id }) },
  );
}

function bytesOf(answer: Response): Promise<Uint8Array> {
  return answer
    .clone()
    .arrayBuffer()
    .then((buffer) => new Uint8Array(buffer));
}

describe("the id sweep", () => {
  const HAND_PICKED_MALFORMED = [
    "",
    " ",
    "a",
    "A".repeat(20),
    "A".repeat(22),
    `${"A".repeat(21)}\n`,
    `\n${"A".repeat(21)}`,
    `${"A".repeat(20)}/`,
    "a/b",
    "..",
    "../x",
    "../../etc/passwd-aaaaaaaa",
    `${"A".repeat(18)}%2FA`,
    "%2e%2e%2f".repeat(3),
    `${"A".repeat(20)}\u0000`,
    `${"A".repeat(20)}Ａ`,
    `${"A".repeat(20)}é`,
    `${"A".repeat(20)}.`,
    `${"A".repeat(20)} `,
    "image",
    "constructor",
    "__proto__",
  ];

  it.each(HAND_PICKED_MALFORMED.map((id) => [JSON.stringify(id), id]))(
    "answers the one 404 for %s, asking no store and counting no bucket",
    async (_label, id) => {
      const answer = await ask(id);

      expect(answer.status).toBe(404);
      expect(await jsonOf(answer)).toEqual(NOT_FOUND_BODY);
      expect(store.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
    },
  );

  it("agrees with the independent shape, for any string whatever: no malformed id reaches the store or a bucket", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string({ maxLength: 40 }),
          fc.string({ unit: "binary", maxLength: 40 }),
          fc.stringMatching(/^[A-Za-z0-9_\-/.%]{0,30}$/),
          fc
            .stringMatching(/^[A-Za-z0-9_-]{21}$/)
            .chain((valid) =>
              fc.constantFrom(
                `${valid}\n`,
                `${valid}x`,
                valid.slice(1),
                `/${valid.slice(1)}`,
                `${valid.slice(2)}%2F`,
              ),
            ),
        ),
        async (id) => {
          limiterLedger.counted.length = 0;
          store.calls.length = 0;

          const answer = await ask(id);

          if (ID_SHAPE.test(id)) {
            expect(store.calls).toEqual([id]);
            expect(limiterLedger.counted).toEqual([IMAGE_POLICY]);
          } else {
            expect(answer.status).toBe(404);
            expect(store.calls).toEqual([]);
            expect(limiterLedger.counted).toEqual([]);
          }
          expect(isDesignId(id)).toBe(ID_SHAPE.test(id));
        },
      ),
      { numRuns: 300 },
    );
  });

  it("asks the store exactly once and counts exactly once for each well-formed id, and answers 404 when it knows none", async () => {
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[A-Za-z0-9_-]{21}$/), async (id) => {
        limiterLedger.counted.length = 0;
        store.calls.length = 0;

        const answer = await ask(id);

        expect(answer.status).toBe(404);
        expect(store.calls).toEqual([id]);
        expect(limiterLedger.counted).toEqual([IMAGE_POLICY]);
        expect(await answer.clone().text()).not.toContain(id);
      }),
      { numRuns: 200 },
    );
  });

  it("serves each preset its own bytes and type, however many are held, a hidden one included", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(
          fc.record({
            id: fc.stringMatching(/^[A-Za-z0-9_-]{21}$/),
            bytes: fc.uint8Array({ minLength: 0, maxLength: 48 }),
            type: fc.constantFrom(...PRESET_THUMBNAIL_TYPES),
            status: fc.constantFrom("published", "hidden" as const),
          }),
          { minLength: 1, maxLength: 5, selector: ({ id }) => id },
        ),
        async (held) => {
          const world = freshStaffPresetWorld();
          store.loadImage = (id) => world.fake.loadImage(id);
          for (const { id, bytes, type, status } of held) {
            plantStaffPreset({
              id,
              thumbnail: bytes,
              thumbnailType: type,
              status: status === "hidden" ? "hidden" : "published",
            });
          }

          for (const { id, bytes, type } of held) {
            const answer = await ask(id);
            expect(answer.status).toBe(200);
            expect(answer.headers.get("content-type")).toBe(type);
            expect(await bytesOf(answer)).toEqual(bytes);
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("the type list", () => {
  it.each(PRESET_THUMBNAIL_TYPES)(
    "serves %s under exactly that type, with nosniff, inline and same-origin resource headers",
    async (type) => {
      store.loadImage = () =>
        Promise.resolve({ kind: "found", bytes: new Uint8Array([1, 2]), type });

      const answer = await ask(aDesignId());

      expect(answer.status).toBe(200);
      expect(answer.headers.get("content-type")).toBe(type);
      expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
      expect(answer.headers.get("content-disposition")).toBe("inline");
      expect(answer.headers.get("cross-origin-resource-policy")).toBe(
        "same-origin",
      );
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      expect(answer.headers.get(cspResponseHeaderName("enforce"))).toBe(
        "default-src 'none'; sandbox",
      );
    },
  );

  const OFF_THE_LIST = [
    "IMAGE/PNG",
    "Image/Png",
    "image/png; charset=utf-8",
    "image/png ",
    " image/png",
    "image/png\r\nSet-Cookie: injected=1",
    "image/gif",
    "image/svg+xml",
    "image/avif",
    "image/*",
    "text/html",
    "application/octet-stream",
    "png",
    "",
  ];

  it.each(OFF_THE_LIST.map((type) => [JSON.stringify(type), type]))(
    "answers the one 404 for a stored type of %s, whose bytes are never sent",
    async (_label, type) => {
      store.loadImage = () =>
        Promise.resolve({
          kind: "found",
          bytes: new TextEncoder().encode("SECRET-BYTES"),
          type,
        });

      const answer = await ask(aDesignId());

      expect(answer.status).toBe(404);
      expect(await jsonOf(answer)).toEqual(NOT_FOUND_BODY);
      expect(await answer.clone().text()).not.toContain("SECRET-BYTES");
      expect(answer.headers.get("content-type")).toMatch(/^application\/json/);
      expect(answer.headers.get("set-cookie")).toBeNull();
    },
  );

  it.each([undefined, null, 0, 42, ["image/png"], { type: "image/png" }])(
    "answers 404 for a stored type that is not text at all (%j)",
    async (type) => {
      store.loadImage = () =>
        Promise.resolve({ kind: "found", bytes: new Uint8Array([1]), type });

      const answer = await ask(aDesignId());

      expect(answer.status).toBe(404);
    },
  );

  it("answers 404 for any string that is not one of the three types", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(fc.string(), fc.string({ unit: "binary" })),
        async (type) => {
          fc.pre(!(PRESET_THUMBNAIL_TYPES as readonly string[]).includes(type));
          store.loadImage = () =>
            Promise.resolve({
              kind: "found",
              bytes: new Uint8Array([1]),
              type,
            });

          const answer = await ask(aDesignId());

          expect(answer.status).toBe(404);
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("the bytes", () => {
  it("sends the bytes of a window onto a larger buffer, and nothing around them", async () => {
    const wide = new Uint8Array(64).fill(0xee);
    wide.set([1, 2, 3, 4, 5], 20);
    store.loadImage = () =>
      Promise.resolve({
        kind: "found",
        bytes: wide.subarray(20, 25),
        type: "image/png",
      });

    const answer = await ask(aDesignId());

    expect(await bytesOf(answer)).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
  });

  it("sends every byte value unchanged, including the ones that are not text", async () => {
    const everyByte = Uint8Array.from({ length: 256 }, (_, value) => value);
    store.loadImage = () =>
      Promise.resolve({ kind: "found", bytes: everyByte, type: "image/webp" });

    const answer = await ask(aDesignId());

    expect(await bytesOf(answer)).toEqual(everyByte);
  });

  it("does not let the response change what the store holds", async () => {
    const held = new Uint8Array([9, 9, 9]);
    store.loadImage = () =>
      Promise.resolve({ kind: "found", bytes: held, type: "image/jpeg" });

    await bytesOf(await ask(aDesignId()));

    expect(held).toEqual(new Uint8Array([9, 9, 9]));
  });
});

describe("Cache-Control on every answer", () => {
  it("is `private, no-store` on a 200, a 404, a 401, a 403, a 429, a 503 and a store's 400", async () => {
    const operator = await signedInAs({ role: "operator" }, "op@example.test");
    store.loadImage = () =>
      Promise.resolve({
        kind: "found",
        bytes: new Uint8Array([1]),
        type: "image/png",
      });
    const served = await ask(aDesignId());
    store.loadImage = () => Promise.resolve({ kind: "none" });
    const unknown = await ask(aDesignId());
    const malformed = await ask("nope");
    const anonymous = await ask(aDesignId(), {});
    const forbidden = await ask(aDesignId(), {
      cookie: operator.session.cookie,
    });
    limiterLedger.refusing.set(IMAGE_POLICY, 1);
    const limited = await ask(aDesignId());
    limiterLedger.refusing.clear();
    limiterLedger.unavailable.add(IMAGE_POLICY);
    const unjudged = await ask(aDesignId());
    limiterLedger.unavailable.clear();
    store.loadImage = () =>
      Promise.reject(
        new StaffPresetStoreError(
          "load a live preset's image",
          "invalid-request",
          {
            refusal: "PRESET_ID_NOT_WELL_FORMED",
          },
        ),
      );
    const refusedByStore = await ask(aDesignId());

    const answers = [
      served,
      unknown,
      malformed,
      anonymous,
      forbidden,
      limited,
      unjudged,
      refusedByStore,
    ];
    expect(answers.map(({ status }) => status)).toEqual([
      200, 404, 404, 401, 403, 429, 503, 400,
    ]);
    for (const answer of answers) {
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
    }
  });
});

describe("a store that does not answer, on both reads", () => {
  const FAILURES = [
    ["unavailable", 503, "unavailable"],
    ["unexpected-answer", 503, "unavailable"],
    ["database", 503, "unavailable"],
    ["not-recorded", 401, "unauthenticated"],
    ["invalid-request", 400, "invalid-request"],
  ] as const;

  it.each(FAILURES)(
    "the image answers a %s failure with %i and `{ status: %s }`",
    async (failure, status, word) => {
      store.loadImage = () =>
        Promise.reject(
          new StaffPresetStoreError("load a live preset's image", failure, {
            ...(failure === "invalid-request"
              ? { refusal: "PRESET_ID_NOT_WELL_FORMED" as const }
              : {}),
          }),
        );

      const answer = await ask(aDesignId());

      expect(answer.status).toBe(status);
      expect(await jsonOf(answer)).toEqual({ status: word });
    },
  );

  it.each(FAILURES)(
    "a %s failure carrying a driver's text as its cause leaks it into no body, header or log line",
    async (failure) => {
      const console_ = captureConsole();
      const driver = new Error(`${DRIVER_FAILURE_MARKER} relation "presets"`);
      store.loadImage = () =>
        Promise.reject(
          new StaffPresetStoreError("load a live preset's image", failure, {
            cause: driver,
            ...(failure === "invalid-request"
              ? { refusal: "PRESET_ID_NOT_WELL_FORMED" as const }
              : {}),
          }),
        );

      const answer = await ask(aDesignId());

      const everythingSeen = `${await answer.clone().text()}${JSON.stringify([...answer.headers])}${console_.everything()}`;
      expect(everythingSeen).not.toContain(DRIVER_FAILURE_MARKER);
      expect(everythingSeen).not.toContain("presets");
    },
  );

  it.each([
    ["a string", "boom"],
    ["undefined", undefined],
    ["an error with a status", Object.assign(new Error("x"), { status: 404 })],
  ])("answers 503 when the store throws %s", async (_label, thrown) => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a store that rejects with what is not an Error is the case
    store.loadImage = () => Promise.reject(thrown);

    const answer = await ask(aDesignId());

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
  });
});
