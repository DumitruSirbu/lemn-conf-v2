// @vitest-environment happy-dom
//
// The presets hook when answers arrive late, twice, out of order or after the page has gone. The
// server stand-in is told not to honour an abort (`honoursAbort = false`), as a response already on the wire does when
// the abort comes too late, so every late answer really arrives.
import { act, createElement, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import {
  getStaffSessionExpiry,
  resetStaffSessionExpiryForTests,
  resolveStaffSessionExpired,
} from "@/staff/staff-session-expiry";

import { flushPromises } from "../support/render-hook";
import {
  UNAUTHENTICATED_ANSWER,
  UNAVAILABLE_ANSWER,
  installStaffKitchensServer,
  type StaffKitchensServer,
} from "../support/staff-kitchens-wire";
import {
  bodyOf,
  library,
  mountPresetsHook,
  type MountedPresetsHook,
} from "./qa-m13-w3-harness.adversarial";

let server: StaffKitchensServer;
let mounted: MountedPresetsHook | undefined;
let complaint: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  server = installStaffKitchensServer();
  server.honoursAbort = false;
  complaint = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function holdEverything(): void {
  server.script(() => "hold");
}

function current(): MountedPresetsHook["result"]["current"] {
  if (mounted === undefined) throw new Error("the hook is not mounted");
  return mounted.result.current;
}

function heldRequest(index: number) {
  const held = server.held[index];
  if (held === undefined)
    throw new Error(`request ${String(index)} was not held`);
  return held;
}

async function answerHeld(index: number, count: number): Promise<void> {
  heldRequest(index).answer({ body: bodyOf(library(count)) });
  await flushPromises(4);
}

function listedCount(): number | undefined {
  const { state } = current();
  return state.phase === "ready" ? state.presets.length : undefined;
}

describe("an answer that arrives after the page has gone", () => {
  it("changes nothing and complains of nothing, and asks for nothing more", async () => {
    holdEverything();
    mounted = await mountPresetsHook();
    mounted.unmount();

    await answerHeld(0, 3);

    expect(complaint).not.toHaveBeenCalled();
    expect(server.requests).toHaveLength(1);
    mounted = undefined;
  });

  it("does not reach the next mount, which waits for its own answer", async () => {
    holdEverything();
    mounted = await mountPresetsHook();
    mounted.unmount();
    mounted = await mountPresetsHook();

    await answerHeld(0, 3);

    expect(current().state).toEqual({ phase: "loading" });

    await answerHeld(1, 5);

    expect(listedCount()).toBe(5);
  });

  it("is dropped in a StrictMode dev render too, which mounts, unmounts and mounts again", async () => {
    holdEverything();
    mounted = await mountPresetsHook((children) =>
      createElement(StrictMode, null, children),
    );

    expect(server.held.length).toBeGreaterThanOrEqual(2);
    await answerHeld(0, 3);
    expect(current().state).toEqual({ phase: "loading" });

    await answerHeld(server.held.length - 1, 4);

    expect(listedCount()).toBe(4);
  });
});

describe("a retry while a request is in flight", () => {
  it("asks again, and keeps the page loading until the newer request is answered", async () => {
    holdEverything();
    mounted = await mountPresetsHook();

    act(() => {
      current().retry();
    });
    await flushPromises(2);
    expect(server.requests).toHaveLength(2);

    await answerHeld(0, 3);

    expect(current().state).toEqual({ phase: "loading" });
  });

  it("shows the newer answer when the older one comes after it, and never the older", async () => {
    holdEverything();
    mounted = await mountPresetsHook();
    act(() => {
      current().retry();
    });
    await flushPromises(2);

    await answerHeld(1, 5);
    await answerHeld(0, 2);

    expect(listedCount()).toBe(5);
  });

  it("shows the newer answer when the older one comes first, and never the older", async () => {
    holdEverything();
    mounted = await mountPresetsHook();
    act(() => {
      current().retry();
    });
    await flushPromises(2);

    await answerHeld(0, 2);
    await answerHeld(1, 5);

    expect(listedCount()).toBe(5);
  });

  it("holds when the older request is a refusal that arrives after a newer list", async () => {
    holdEverything();
    mounted = await mountPresetsHook();
    act(() => {
      current().retry();
    });
    await flushPromises(2);

    await answerHeld(1, 5);
    heldRequest(0).answer(UNAVAILABLE_ANSWER);
    await flushPromises(4);

    expect(listedCount()).toBe(5);
    expect(getStaffSessionExpiry()).toBeUndefined();
  });

  it("holds when the older request is a 401 that arrives after a newer list: no sheet is raised for a page that is fine", async () => {
    holdEverything();
    mounted = await mountPresetsHook();
    act(() => {
      current().retry();
    });
    await flushPromises(2);

    await answerHeld(1, 5);
    heldRequest(0).answer(UNAUTHENTICATED_ANSWER);
    await flushPromises(4);

    expect(listedCount()).toBe(5);
    expect(getStaffSessionExpiry()).toBeUndefined();
  });

  it("is one request for each press, after a failure: three presses, three more requests, one list", async () => {
    server.script(() => UNAVAILABLE_ANSWER);
    mounted = await mountPresetsHook();
    holdEverything();

    for (let press = 0; press < 3; press += 1) {
      act(() => {
        current().retry();
      });
      await flushPromises(2);
    }

    expect(server.requests).toHaveLength(4);
    await answerHeld(2, 7);
    expect(listedCount()).toBe(7);
  });
});

describe("a refused session", () => {
  it("is not asked again once the page has gone, whenever the person signs in", async () => {
    server.script(() => UNAUTHENTICATED_ANSWER);
    mounted = await mountPresetsHook();
    expect(getStaffSessionExpiry()).toBeDefined();
    mounted.unmount();

    act(() => {
      resolveStaffSessionExpired();
    });
    await flushPromises(4);

    expect(server.requests).toHaveLength(1);
    mounted = undefined;
  });

  it("is asked again once, however many times the person is told to continue", async () => {
    let isSignedIn = false;
    server.script(() =>
      isSignedIn ? { body: bodyOf(library(2)) } : UNAUTHENTICATED_ANSWER,
    );
    mounted = await mountPresetsHook();

    isSignedIn = true;
    for (let times = 0; times < 3; times += 1) {
      act(() => {
        resolveStaffSessionExpired();
      });
      await flushPromises(4);
    }

    expect(server.requests).toHaveLength(2);
    expect(listedCount()).toBe(2);
  });

  it("raises the sheet again, with no loop, when the person is refused again after signing in", async () => {
    server.script(() => UNAUTHENTICATED_ANSWER);
    mounted = await mountPresetsHook();

    act(() => {
      resolveStaffSessionExpired();
    });
    await flushPromises(6);

    expect(server.requests).toHaveLength(2);
    expect(getStaffSessionExpiry()).toBeDefined();
    expect(current().state).toEqual({ phase: "loading" });

    await flushPromises(6);
    expect(server.requests).toHaveLength(2);
  });

  it("is not asked again by an older mount: after a remount, signing in costs one more request, not two", async () => {
    let isSignedIn = false;
    server.script(() =>
      isSignedIn ? { body: bodyOf(library(1)) } : UNAUTHENTICATED_ANSWER,
    );
    mounted = await mountPresetsHook();
    mounted.unmount();
    mounted = await mountPresetsHook();
    expect(server.requests).toHaveLength(2);

    isSignedIn = true;
    act(() => {
      resolveStaffSessionExpired();
    });
    await flushPromises(4);

    expect(server.requests).toHaveLength(3);
    expect(listedCount()).toBe(1);
  });

  it("does not let a retry that was started before the sign-in be undone by the sign-in's own refetch", async () => {
    let answers = 0;
    server.script(() => {
      answers += 1;
      return answers === 1 ? UNAUTHENTICATED_ANSWER : "hold";
    });
    mounted = await mountPresetsHook();
    act(() => {
      current().retry();
    });
    await flushPromises(2);
    expect(server.requests).toHaveLength(2);

    act(() => {
      resolveStaffSessionExpired();
    });
    await flushPromises(4);

    // The first request's way of asking again belongs to a request that retry replaced: it must not ask a third time.
    expect(server.requests).toHaveLength(2);
    await answerHeld(0, 6);
    expect(listedCount()).toBe(6);
  });
});
