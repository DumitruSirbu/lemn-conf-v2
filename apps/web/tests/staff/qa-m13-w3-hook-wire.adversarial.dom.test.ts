// @vitest-environment happy-dom
//
// The presets hook against hostile and out-of-contract bodies. The contract it reads
// (`staff-preset-wire.ts`): `position` is "the preset's place among every live preset in Step 1's order, from 1 with no
// gap", the list is "`StaffPreset.position` ascending" (`staff-preset-store.ts`), and the walls are the room's columns, which
// `presets_walls_match_shape` (`preset-validation.ts: wallsFitShape`) holds to wall A for a linear room, A and B for an L,
// A, B and C for a U. The hook's own rule: one member it names and finds malformed makes the whole list unreadable, since
// a list with a preset missing would say the wrong `#n`.
import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { staffPresetImagePath } from "@/staff/staff-preset-wire";
import {
  getStaffSessionExpiry,
  resetStaffSessionExpiryForTests,
} from "@/staff/staff-session-expiry";

import {
  installStaffKitchensServer,
  type ServerAnswer,
  type StaffKitchensServer,
} from "../support/staff-kitchens-wire";
import {
  bodyOf,
  idOf,
  library,
  mountPresetsHook,
  preset,
  type MountedPresetsHook,
  type Wire,
} from "./qa-m13-w3-harness.adversarial";

let server: StaffKitchensServer;
let mounted: MountedPresetsHook | undefined;

beforeEach(() => {
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  server = installStaffKitchensServer();
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** Mounts the hook against a route that answers `answer`, and says where the hook came to. */
async function stateFor(answer: ServerAnswer) {
  server.script(() => answer);
  mounted = await mountPresetsHook();
  const { state } = mounted.result.current;
  mounted.unmount();
  mounted = undefined;
  return state;
}

async function stateForBody(body: unknown) {
  return stateFor({ body });
}

const UNREADABLE = { phase: "failed", failure: { kind: "failed" } } as const;

describe("a list whose positions are not 1 to n in order (the wire's own contract)", () => {
  it.each<[string, Wire[]]>([
    ["a gap", [preset(1), preset(3)]],
    ["a list that starts at 2", [preset(2), preset(3)]],
    ["a list that starts at 5", [preset(5)]],
    ["positions in descending order", [preset(2), preset(1)]],
    ["a position repeated", [preset(1), preset(2, { position: 1 })]],
    [
      "a position repeated at the end",
      [preset(1), preset(2), preset(3, { position: 2 })],
    ],
  ])(
    "is unreadable for %s, never a list with the wrong #n",
    async (_label, presets) => {
      expect(await stateForBody(bodyOf(presets))).toEqual(UNREADABLE);
    },
  );

  it("is unreadable for any list of 1 to 20 whose positions are not 1 to n in order", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc
          .array(fc.integer({ min: 1, max: 25 }), {
            minLength: 1,
            maxLength: 20,
          })
          .filter((positions) =>
            positions.some((position, index) => position !== index + 1),
          ),
        async (positions) => {
          const presets = positions.map((position, index) =>
            preset(position, { id: idOf(index + 1) }),
          );

          expect(await stateForBody(bodyOf(presets))).toEqual(UNREADABLE);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("a list that names one preset twice", () => {
  it("is unreadable, never deduplicated: it is malformed like any other (coordinator, provisional)", async () => {
    const twice = preset(2, { id: idOf(1) });

    const state = await stateForBody(bodyOf([preset(1), twice]));

    expect(state).toEqual(UNREADABLE);
  });
});

describe("the walls of a preset against its shape (`presets_walls_match_shape`)", () => {
  it.each<[string, Wire]>([
    [
      "a linear room with wall A only",
      { shape: "linear", walls: { aMm: 2800 } },
    ],
    [
      "an L with walls A and B",
      { shape: "L", walls: { aMm: 3200, bMm: 2400 } },
    ],
    [
      "a U with walls A, B and C",
      { shape: "U", walls: { aMm: 4100, bMm: 2800, cMm: 2000 } },
    ],
  ])("is read for %s", async (_label, overrides) => {
    const state = await stateForBody(bodyOf([preset(1, overrides)]));

    expect(state.phase).toBe("ready");
  });

  it.each<[string, Wire]>([
    [
      "a linear room with wall B",
      { shape: "linear", walls: { aMm: 2800, bMm: 1000 } },
    ],
    [
      "a linear room with wall C",
      { shape: "linear", walls: { aMm: 2800, cMm: 1000 } },
    ],
    ["an L with no wall B", { shape: "L", walls: { aMm: 3200 } }],
    [
      "an L with a wall C",
      { shape: "L", walls: { aMm: 3200, bMm: 2400, cMm: 1000 } },
    ],
    ["a U with no walls B and C", { shape: "U", walls: { aMm: 4100 } }],
    ["a U with no wall C", { shape: "U", walls: { aMm: 4100, bMm: 2800 } }],
    [
      "a U with a wall C and no wall B",
      { shape: "U", walls: { aMm: 4100, cMm: 2000 } },
    ],
  ])(
    "is unreadable for %s, which no stored preset can be and would be named for the wrong room",
    async (_label, overrides) => {
      expect(await stateForBody(bodyOf([preset(1, overrides)]))).toEqual(
        UNREADABLE,
      );
    },
  );
});

describe("the image address", () => {
  it("is the preset's own staff route, whatever else a body offers", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string(), async (offered) => {
        fc.pre(offered !== staffPresetImagePath(idOf(1)));

        expect(
          await stateForBody(bodyOf([preset(1, { imageUrl: offered })])),
        ).toEqual(UNREADABLE);
      }),
      { numRuns: 80 },
    );
  });

  it.each([
    ["a member that is not text", 7],
    ["null", null],
    ["a list", [staffPresetImagePath(idOf(1))]],
    ["the route with a query", `${staffPresetImagePath(idOf(1))}?x=1`],
    ["the route with a fragment", `${staffPresetImagePath(idOf(1))}#x`],
    ["the route with a dot segment", `${staffPresetImagePath(idOf(1))}/../x`],
    [
      "an absolute address of the same route",
      `https://evil.test${staffPresetImagePath(idOf(1))}`,
    ],
    [
      "a scheme-relative address",
      `//evil.test${staffPresetImagePath(idOf(1))}`,
    ],
    ["the route in capitals", staffPresetImagePath(idOf(1)).toUpperCase()],
    ["a javascript address", "javascript:alert(1)"],
  ])("refuses %s", async (_label, imageUrl) => {
    expect(await stateForBody(bodyOf([preset(1, { imageUrl })]))).toEqual(
      UNREADABLE,
    );
  });

  it("refuses a body that carries no address at all", async () => {
    const withoutAddress = preset(1);
    Reflect.deleteProperty(withoutAddress, "imageUrl");

    expect(await stateForBody(bodyOf([withoutAddress]))).toEqual(UNREADABLE);
  });

  it("keeps an id that names an address only when it has the shape of a design id", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 40 }), async (id) => {
        const state = await stateForBody(
          bodyOf([preset(1, { id, imageUrl: staffPresetImagePath(id) })]),
        );

        if (state.phase === "ready") {
          expect(state.presets[0]?.id).toMatch(/^[A-Za-z0-9_-]{21}$/u);
          expect(state.presets[0]?.imageUrl).toBe(staffPresetImagePath(id));
        } else {
          expect(state).toEqual(UNREADABLE);
        }
      }),
      { numRuns: 120 },
    );
  });
});

describe("members that are inherited, not the body's own", () => {
  it("reads nothing a prototype supplies", async () => {
    const inherited = Object.create(preset(1)) as Wire;
    const hostileBody = Object.create({ presets: [preset(1)] }) as Wire;

    expect(await stateForBody(bodyOf([inherited]))).toEqual(UNREADABLE);
    expect(await stateForBody(hostileBody)).toEqual(UNREADABLE);
  });

  it("is not moved by a __proto__ or constructor member of the body", async () => {
    const text = JSON.stringify({
      presets: [{ ...preset(1) }],
      __proto__: { presets: [] },
      constructor: { prototype: { presets: [] } },
    }).replace('"presets":[{', '"presets":[{"__proto__":{"id":"x"},');

    server.script(() => ({ body: JSON.parse(text) as unknown }));
    mounted = await mountPresetsHook();
    const state = mounted.result.current.state;

    expect(state.phase).toBe("ready");
    expect(Object.hasOwn(Object.prototype, "id")).toBe(false);
    expect({}.constructor).toBe(Object);
  });
});

describe("a typed name the screen would not be shown", () => {
  it.each([
    ["a name with a stray space", " padded "],
    ["an empty name", ""],
    ["a name with a control character", "a\u0007b"],
    ["a name with a right-to-left override", "‮evil"],
    ["a name that is not in NFC", "é"],
    ["a name of 81 characters", "n".repeat(81)],
    ["a number", 7],
    ["null", null],
    ["a list", ["Compact"]],
  ])("is left out for %s, the preset kept", async (_label, typedName) => {
    const state = await stateForBody(bodyOf([preset(1, { typedName })]));

    expect(state.phase).toBe("ready");
    expect(state.phase === "ready" && state.presets[0]).not.toHaveProperty(
      "typedName",
    );
  });

  it("is kept at its longest, 80 characters, and with markup in it", async () => {
    const name = `<b>${"n".repeat(77)}`;

    const state = await stateForBody(bodyOf([preset(1, { typedName: name })]));

    expect(state.phase === "ready" && state.presets[0]?.typedName).toBe(name);
  });
});

describe("a library of any size up to the server's ceiling", () => {
  it.each([0, 1, 2, 199, 200, 250, 251])(
    "is read whole at %i presets, in the order sent",
    async (count) => {
      const state = await stateForBody(bodyOf(library(count)));

      expect(state.phase).toBe("ready");
      expect(
        state.phase === "ready" &&
          state.presets.map(({ position }) => position),
      ).toEqual(library(count).map((_, index) => index + 1));
    },
  );
});

describe("an arbitrary JSON body", () => {
  it("never leaves the hook in anything but ready or failed, and a ready list is the whole of the body's list", async () => {
    await fc.assert(
      fc.asyncProperty(fc.jsonValue(), async (body) => {
        const state = await stateForBody(body);

        expect(["ready", "failed"]).toContain(state.phase);
        if (state.phase === "ready") {
          const listed = (body as { presets: unknown[] }).presets;
          expect(state.presets).toHaveLength(listed.length);
        } else if (state.phase === "failed") {
          expect(state.failure).toEqual({ kind: "failed" });
        }
      }),
      { numRuns: 150 },
    );
  });

  it("never yields a partial list: one broken member of a healthy list makes the whole list unreadable", async () => {
    const BREAKS: readonly [string, unknown][] = [
      ["id", 5],
      ["id", "short"],
      ["position", "1"],
      ["position", 0],
      ["position", -1],
      ["position", 1.5],
      ["position", Number.MAX_SAFE_INTEGER + 2],
      ["status", "deleted"],
      ["status", ["published"]],
      ["shape", "round"],
      ["shape", null],
      ["walls", null],
      ["walls", []],
      ["walls", { aMm: 0 }],
      ["walls", { aMm: 3200, bMm: "2400" }],
      ["walls", { aMm: 3200.5, bMm: 2400 }],
      ["imageUrl", "/x.png"],
    ];
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 30 }),
        fc.nat(),
        fc.nat(),
        async (count, entryDraw, breakDraw) => {
          const presets = library(count);
          const [member, bad] = BREAKS[breakDraw % BREAKS.length] ?? ["id", 5];
          const broken = entryDraw % count;
          presets[broken] = { ...presets[broken], [member]: bad };

          expect(await stateForBody(bodyOf(presets))).toEqual(UNREADABLE);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("ignores every member it does not name, on the body and on each preset, and keeps the rest exactly", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 12 }),
        fc.dictionary(
          fc
            .string({ minLength: 1, maxLength: 8 })
            .filter(
              (key) =>
                ![
                  "id",
                  "position",
                  "status",
                  "shape",
                  "walls",
                  "typedName",
                  "imageUrl",
                  "presets",
                ].includes(key),
            ),
          fc.jsonValue(),
        ),
        async (count, extras) => {
          const presets = library(count).map((row) => ({ ...extras, ...row }));

          const state = await stateForBody({ ...extras, presets });

          expect(state).toEqual({ phase: "ready", presets: library(count) });
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("the answer's status", () => {
  it("is a list for a 200 only: no other status shows presets, whatever the body", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 201, max: 599 }), async (status) => {
        const hasNoBody = [204, 205, 304].includes(status);

        const state = await stateFor({
          status,
          ...(hasNoBody ? {} : { body: bodyOf(library(2)) }),
        });

        expect(state.phase).toBe("failed");
      }),
      { numRuns: 120 },
    );
    expect(getStaffSessionExpiry()).toBeUndefined();
  });

  it.each<[string, ServerAnswer, string]>([
    [
      "a 401 that is not the session's refusal",
      { status: 401, body: { status: "other" } },
      "failed",
    ],
    [
      "a 403 that is not the role's refusal",
      { status: 403, body: { status: "other" } },
      "failed",
    ],
    ["a 404", { status: 404, body: { error: "gone" } }, "failed"],
    [
      "a 429 with no Retry-After",
      { status: 429, body: { status: "rate-limited" } },
      "failed",
    ],
    ["a 500", { status: 500, body: { status: "unavailable" } }, "failed"],
    ["a 502 with no body", { status: 502 }, "failed"],
    ["a 503 with no body", { status: 503 }, "failed"],
    ["a 200 with no body", { status: 200 }, "failed"],
  ])(
    "tells %s as a failure, not as a list, an empty library or a refusal",
    async (_label, answer, phase) => {
      const state = await stateFor(answer);

      expect(state.phase).toBe(phase);
      expect(getStaffSessionExpiry()).toBeUndefined();
    },
  );

  it("tells a 200 whose body names another status word as a list all the same", async () => {
    const state = await stateForBody({
      ...bodyOf(library(1)),
      status: "forbidden",
    });

    expect(state.phase).toBe("ready");
  });
});
