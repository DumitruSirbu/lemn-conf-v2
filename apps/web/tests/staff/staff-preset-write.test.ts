// What a staff preset write sends and how each answer of the route is told (M13 P-2, P-3, P-7). The request is what the
// route's guard needs (a JSON media type, a same-origin referrer policy, the body as JSON); the answer is one of six classes,
// and a request that got no answer is a failure, never a throw. `fetch` is a stand-in.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  sendPresetMove,
  sendPresetVisibility,
  type PresetWriteOutcome,
} from "@/staff/staff-preset-write";

import { staffPresetIdOf } from "../support/staff-presets-wire";

const PRESET_ID = staffPresetIdOf(1);
const NOW_MS = Date.UTC(2026, 10, 16, 12, 0, 0);
const MOVE = {
  toPosition: 2,
  expectedOrder: [staffPresetIdOf(1), staffPresetIdOf(2)],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function answerWith(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(typeof body === "string" ? body : JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json", ...headers },
        }),
      ),
    ),
  );
}

function lastCall(): { readonly address: string; readonly init: RequestInit } {
  const [address, init] = vi.mocked(fetch).mock.lastCall as [
    string,
    RequestInit,
  ];
  return { address, init };
}

describe("the request a staff preset write sends", () => {
  it("posts the status to the preset's visibility route as JSON, under a same-origin referrer policy", async () => {
    answerWith(200, { id: PRESET_ID, status: "hidden" });

    await sendPresetVisibility(PRESET_ID, { status: "hidden" });

    const { address, init } = lastCall();
    expect(address).toBe(`/api/staff/presets/${PRESET_ID}/visibility`);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "content-type": "application/json" });
    expect(init.referrerPolicy).toBe("same-origin");
    expect(JSON.parse(init.body as string)).toEqual({ status: "hidden" });
  });

  it("posts the target place and the order that was shown to the preset's position route", async () => {
    answerWith(200, { order: MOVE.expectedOrder });

    await sendPresetMove(PRESET_ID, MOVE);

    const { address, init } = lastCall();
    expect(address).toBe(`/api/staff/presets/${PRESET_ID}/position`);
    expect(init.headers).toEqual({ "content-type": "application/json" });
    expect(JSON.parse(init.body as string)).toEqual(MOVE);
  });
});

describe("the classes an answer is told as", () => {
  it("tells a 200 as the route's own body, unread", async () => {
    answerWith(200, { order: ["x"] });

    expect(await sendPresetMove(PRESET_ID, MOVE)).toEqual({
      kind: "succeeded",
      body: { order: ["x"] },
    });
  });

  it("tells a 409 that says the order changed as that, and any other 409 as a failure", async () => {
    answerWith(409, { status: "order-changed" });
    expect(await sendPresetMove(PRESET_ID, MOVE)).toEqual({
      kind: "order-changed",
    });

    answerWith(409, { status: "something-else" });
    expect(await sendPresetMove(PRESET_ID, MOVE)).toEqual({ kind: "failed" });

    answerWith(409, "not json");
    expect(await sendPresetMove(PRESET_ID, MOVE)).toEqual({ kind: "failed" });
  });

  it("tells a refused session and a refused right as themselves", async () => {
    answerWith(401, { status: "unauthenticated" });
    expect(await sendPresetMove(PRESET_ID, MOVE)).toEqual({
      kind: "unauthenticated",
    });

    answerWith(403, { status: "forbidden" });
    expect(await sendPresetVisibility(PRESET_ID, { status: "hidden" })).toEqual(
      {
        kind: "forbidden",
      },
    );
  });

  it("tells a 429 with the instant its wait ends", async () => {
    vi.useFakeTimers({ now: NOW_MS });
    answerWith(429, { status: "rate-limited" }, { "retry-after": "30" });

    const outcome = await sendPresetMove(PRESET_ID, MOVE);

    expect(outcome).toEqual({
      kind: "rate-limited",
      notice: { kind: "countdown", endsAtMs: NOW_MS + 30_000 },
    });
  });

  it.each<[string, number, unknown]>([
    ["the outage", 503, { status: "unavailable" }],
    ["a malformed request", 400, { status: "invalid-request" }],
    ["a media type the route refuses", 415, { status: "invalid-request" }],
    ["a server error with a page for a body", 500, "<html></html>"],
  ])("tells %s as a failure", async (_name, status, body) => {
    answerWith(status, body);

    const outcome: PresetWriteOutcome = await sendPresetMove(PRESET_ID, MOVE);

    expect(outcome).toEqual({ kind: "failed" });
  });

  it("tells a preset that is gone as its own class, for a move and for a visibility write", async () => {
    answerWith(404, { status: "not-found" });

    const move = await sendPresetMove(PRESET_ID, MOVE);
    const visibility = await sendPresetVisibility(PRESET_ID, {
      status: "hidden",
    });

    expect(move).toEqual({ kind: "not-found" });
    expect(visibility).toEqual({ kind: "not-found" });
  });

  it("tells a 404 that is not the route's own word as a failure", async () => {
    answerWith(404, "<html></html>");

    const outcome = await sendPresetMove(PRESET_ID, MOVE);

    expect(outcome).toEqual({ kind: "failed" });
  });

  it("tells a request that got no answer as a failure and does not throw", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );

    await expect(sendPresetMove(PRESET_ID, MOVE)).resolves.toEqual({
      kind: "failed",
    });
  });
});
