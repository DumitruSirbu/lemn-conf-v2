// @vitest-environment happy-dom
//
// What the presets hook comes to for each answer of `GET /api/staff/presets` (M13 W3): the list for a `200`, the
// session sheet and nothing else for a `401`, the forbidden state for a `403`, and a failure the screen can tell for a
// limit, an outage, no connection or a body it cannot read. The server is a stand-in for `fetch`.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { staffPresetImagePath } from "@/staff/staff-preset-wire";
import {
  getStaffSessionExpiry,
  resetStaffSessionExpiryForTests,
  resolveStaffSessionExpired,
} from "@/staff/staff-session-expiry";
import { useStaffPresets, type ReloadOutcome } from "@/staff/use-staff-presets";

import { flushPromises, renderHook } from "../support/render-hook";
import {
  FORBIDDEN_ANSWER,
  RATE_LIMITED_ANSWER,
  UNAUTHENTICATED_ANSWER,
  UNAVAILABLE_ANSWER,
  installStaffKitchensServer,
  type StaffKitchensServer,
} from "../support/staff-kitchens-wire";
import {
  staffPresetIdOf,
  wirePreset,
  wirePresetList,
} from "../support/staff-presets-wire";

let server: StaffKitchensServer;
let mounted: ReturnType<typeof renderHook<ReturnType<typeof useStaffPresets>>>;

beforeEach(() => {
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  server = installStaffKitchensServer();
});

afterEach(() => {
  mounted.unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function mountHook(): Promise<void> {
  mounted = renderHook(() => useStaffPresets());
  await flushPromises(4);
}

function state() {
  return mounted.result.current.state;
}

function readyPresets() {
  const current = state();
  if (current.phase !== "ready") {
    throw new Error(`Expected the list to be ready, it is ${current.phase}`);
  }
  return current.presets;
}

describe("the presets hook, for each answer of the list route", () => {
  it("asks once, with a GET to the staff presets route, and is loading until it is answered", async () => {
    server.script(() => "hold");

    await mountHook();

    expect(state()).toEqual({ phase: "loading" });
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]?.url.pathname).toBe("/api/staff/presets");
    expect(server.requests[0]?.init.method).toBe("GET");
  });

  it("is ready with the presets in the order the server sent them, hidden ones included", async () => {
    server.script(() => ({
      body: wirePresetList([
        wirePreset(1, { typedName: "Compact" }),
        wirePreset(2, {
          status: "hidden",
          shape: "U",
          walls: { aMm: 4100, bMm: 2800, cMm: 2000 },
        }),
      ]),
    }));

    await mountHook();

    expect(state()).toEqual({
      phase: "ready",
      presets: [
        {
          id: staffPresetIdOf(1),
          position: 1,
          status: "published",
          shape: "L",
          walls: { aMm: 3200, bMm: 2400 },
          typedName: "Compact",
          nameFacts: { shape: "L", wallsMm: [3200, 2400], finish: undefined },
          imageUrl: staffPresetImagePath(staffPresetIdOf(1)),
        },
        {
          id: staffPresetIdOf(2),
          position: 2,
          status: "hidden",
          shape: "U",
          walls: { aMm: 4100, bMm: 2800, cMm: 2000 },
          nameFacts: {
            shape: "U",
            wallsMm: [4100, 2800, 2000],
            finish: undefined,
          },
          imageUrl: staffPresetImagePath(staffPresetIdOf(2)),
        },
      ],
    });
  });

  it("is ready with no presets for an empty library", async () => {
    server.script(() => ({ body: wirePresetList([]) }));

    await mountHook();

    expect(state()).toEqual({ phase: "ready", presets: [] });
  });

  it("ignores a member of a preset it does not name, so the wire can grow", async () => {
    server.script(() => ({
      body: {
        presets: [{ ...wirePreset(1), later: true }],
        later: true,
      },
    }));

    await mountHook();

    expect(state().phase).toBe("ready");
  });

  it("carries the name facts of each preset: its shape and walls from the columns, its finish from the wire", async () => {
    const oak = { kind: "free-colour", value: "#b8c4a1" } as const;
    server.script(() => ({
      body: wirePresetList([wirePreset(1, { finish: oak }), wirePreset(2)]),
    }));

    await mountHook();

    const facts = readyPresets().map((preset) => preset.nameFacts);
    expect(facts).toEqual([
      { shape: "L", wallsMm: [3200, 2400], finish: oak },
      { shape: "L", wallsMm: [3200, 2400], finish: undefined },
    ]);
  });

  it.each([
    ["a string", "oak"],
    [
      "a palette entry that is not one",
      { kind: "palette-entry", entryId: "nope" },
    ],
    [
      "a free colour with a stray member",
      { kind: "free-colour", value: "#b8c4a1", more: 1 },
    ],
  ])(
    "keeps the preset, without a finish, when its finish is %s",
    async (_label, finish) => {
      server.script(() => ({
        body: wirePresetList([wirePreset(1, { finish }), wirePreset(2)]),
      }));

      await mountHook();

      expect(readyPresets().map((preset) => preset.nameFacts.finish)).toEqual([
        undefined,
        undefined,
      ]);
    },
  );

  it("raises the session sheet on a 401 and keeps its place, then asks again once the person is signed in", async () => {
    let isSignedIn = false;
    server.script(() =>
      isSignedIn
        ? { body: wirePresetList([wirePreset(1)]) }
        : UNAUTHENTICATED_ANSWER,
    );

    await mountHook();

    expect(getStaffSessionExpiry()).toBeDefined();
    expect(state()).toEqual({ phase: "loading" });

    isSignedIn = true;
    act(() => {
      resolveStaffSessionExpired();
    });
    await flushPromises(4);

    expect(server.requests).toHaveLength(2);
    expect(state().phase).toBe("ready");
  });

  it("is forbidden on a 403, and never raises the session sheet", async () => {
    server.script(() => FORBIDDEN_ANSWER);

    await mountHook();

    expect(state()).toEqual({ phase: "forbidden" });
    expect(getStaffSessionExpiry()).toBeUndefined();
  });

  it("is a rate-limited failure on a 429, naming the wait", async () => {
    server.script(() => RATE_LIMITED_ANSWER(90));

    await mountHook();

    const current = state();
    expect(current.phase).toBe("failed");
    expect(current.phase === "failed" && current.failure.kind).toBe(
      "rate-limited",
    );
  });

  it("is an unavailable failure on a 503, which is also what a library past the list's ceiling answers", async () => {
    server.script(() => UNAVAILABLE_ANSWER);

    await mountHook();

    expect(state()).toEqual({
      phase: "failed",
      failure: { kind: "unavailable" },
    });
  });

  it("is an offline failure when no answer comes", async () => {
    server.script(() => "offline");

    await mountHook();

    expect(state()).toEqual({ phase: "failed", failure: { kind: "offline" } });
  });

  it.each([
    ["no presets member", {}],
    ["presets that is not a list", { presets: "none" }],
    ["a preset that is not an object", wirePresetList(["p"])],
    [
      "an id that is not a design id",
      wirePresetList([wirePreset(1, { id: "short" })]),
    ],
    ["a position of zero", wirePresetList([wirePreset(1, { position: 0 })])],
    [
      "a position that is not whole",
      wirePresetList([wirePreset(1, { position: 1.5 })]),
    ],
    [
      "a status the screen does not name",
      wirePresetList([wirePreset(1, { status: "deleted" })]),
    ],
    [
      "a shape no preset has",
      wirePresetList([wirePreset(1, { shape: "round" })]),
    ],
    ["no walls", wirePresetList([wirePreset(1, { walls: undefined })])],
    [
      "a wall that is not a length",
      wirePresetList([wirePreset(1, { walls: { aMm: "3200" } })]),
    ],
    [
      "a second wall that is not a length",
      wirePresetList([wirePreset(1, { walls: { aMm: 3200, bMm: -1 } })]),
    ],
    [
      "an image from another address",
      wirePresetList([
        wirePreset(1, { imageUrl: "https://elsewhere.test/a.png" }),
      ]),
    ],
    [
      "an image of another preset",
      wirePresetList([
        wirePreset(1, { imageUrl: staffPresetImagePath(staffPresetIdOf(2)) }),
      ]),
    ],
    [
      "one good preset and one malformed",
      wirePresetList([wirePreset(1), wirePreset(2, { position: "2" })]),
    ],
  ])("is a failed request, with no list, for %s", async (_label, body) => {
    server.script(() => ({ body }));

    await mountHook();

    expect(state()).toEqual({ phase: "failed", failure: { kind: "failed" } });
  });

  it("leaves out a typed name that Step 1 would not show, keeping the preset", async () => {
    server.script(() => ({
      body: wirePresetList([wirePreset(1, { typedName: " padded " })]),
    }));

    await mountHook();

    const current = state();
    expect(current.phase === "ready" && current.presets[0]).not.toHaveProperty(
      "typedName",
    );
  });

  it("asks again only on retry, showing loading while it waits", async () => {
    let answers = 0;
    server.script(() => {
      answers += 1;
      return answers === 1 ? UNAVAILABLE_ANSWER : "hold";
    });
    await mountHook();
    expect(state().phase).toBe("failed");

    act(() => {
      mounted.result.current.retry();
    });
    await flushPromises(2);

    expect(server.requests).toHaveLength(2);
    expect(state()).toEqual({ phase: "loading" });
  });

  it("aborts the request still in flight when the screen unmounts", async () => {
    server.script(() => "hold");
    await mountHook();
    const held = server.held[0];

    mounted.unmount();

    expect(held?.signal.aborted).toBe(true);
    mounted = renderHook(() => useStaffPresets());
  });
});

describe("the presets hook, for a list that is changed or read again behind the page", () => {
  const TWO = { body: wirePresetList([wirePreset(1), wirePreset(2)]) };
  const SWAPPED = {
    body: wirePresetList([
      wirePreset(2, { position: 1 }),
      wirePreset(1, { position: 2 }),
    ]),
  };

  function reload(): Promise<ReloadOutcome> {
    let reloaded: Promise<ReloadOutcome> | undefined;
    act(() => {
      reloaded = mounted.result.current.reloadInPlace();
    });
    if (reloaded === undefined) throw new Error("no reload was started");
    return reloaded;
  }

  it("replaces the shown list with what the update makes of it", async () => {
    server.script(() => TWO);
    await mountHook();

    act(() => {
      mounted.result.current.replacePresets((current) => current.slice(1));
    });

    expect(readyPresets().map(({ id }) => id)).toEqual([staffPresetIdOf(2)]);
  });

  it("replaces nothing while there is no list, however the update would change it", async () => {
    server.script(() => UNAVAILABLE_ANSWER);
    await mountHook();

    act(() => {
      mounted.result.current.replacePresets(() => []);
    });

    expect(state().phase).toBe("failed");
  });

  it("reads again without ever showing the loading frame, and shows the list it read", async () => {
    server.script(() => TWO);
    await mountHook();
    server.script(() => "hold");

    const reloaded = reload();
    await flushPromises(2);

    expect(state().phase).toBe("ready");
    expect(server.requests).toHaveLength(2);

    server.held[0]?.answer(SWAPPED);
    await flushPromises(4);

    await expect(reloaded).resolves.toBe("loaded");
    expect(readyPresets().map(({ id }) => id)).toEqual([
      staffPresetIdOf(2),
      staffPresetIdOf(1),
    ]);
  });

  it.each([
    ["an outage", UNAVAILABLE_ANSWER],
    ["a limit", RATE_LIMITED_ANSWER(30)],
    ["no answer", "offline" as const],
    ["a list it cannot read", { body: { presets: "none" } }],
  ])(
    "keeps the list it has, and says it did not load, for %s",
    async (_label, answer) => {
      server.script(() => TWO);
      await mountHook();
      server.script(() => answer);

      const reloaded = reload();
      await flushPromises(4);

      await expect(reloaded).resolves.toBe("not-loaded");
      expect(readyPresets().map(({ id }) => id)).toEqual([
        staffPresetIdOf(1),
        staffPresetIdOf(2),
      ]);
    },
  );

  it("becomes forbidden when the account may no longer see the list", async () => {
    server.script(() => TWO);
    await mountHook();
    server.script(() => FORBIDDEN_ANSWER);

    const reloaded = reload();
    await flushPromises(4);

    await expect(reloaded).resolves.toBe("not-loaded");
    expect(state()).toEqual({ phase: "forbidden" });
  });

  it("raises the session sheet for a refused session and keeps the list", async () => {
    server.script(() => TWO);
    await mountHook();
    server.script(() => UNAUTHENTICATED_ANSWER);

    const reloaded = reload();
    await flushPromises(4);

    await expect(reloaded).resolves.toBe("session-refused");
    expect(getStaffSessionExpiry()).toBeDefined();
    expect(state().phase).toBe("ready");
  });
});
