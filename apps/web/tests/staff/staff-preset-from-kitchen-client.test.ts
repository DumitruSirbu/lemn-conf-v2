// The browser half of `POST /api/staff/kitchens/{id}/preset` (M13 W8b): what it sends, and each answer as one of a
// closed list of outcomes. The server is a stand-in for `fetch`.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  sendPresetFromKitchen,
  type PresetFromKitchenOutcome,
} from "@/staff/staff-preset-from-kitchen-client";

import { STAFF_KITCHEN_ID } from "../support/staff-kitchen-wire";

const REQUEST = {
  kitchenId: STAFF_KITCHEN_ID,
  version: "current",
  image: { imageType: "image/webp", base64: "UklGRg==" },
} as const;

function answerWith(status: number, body?: unknown): ReturnType<typeof vi.fn> {
  const fetchStub = vi.fn(() =>
    Promise.resolve(
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    ),
  );
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("what the sender sends", () => {
  it("posts the copy and the image to the kitchen's own preset route, with no name, no document and no revision", async () => {
    const fetchStub = answerWith(201, { id: "preset-1" });

    await sendPresetFromKitchen(REQUEST);

    expect(fetchStub).toHaveBeenCalledTimes(1);
    const [address, init] = fetchStub.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(address).toBe(`/api/staff/kitchens/${STAFF_KITCHEN_ID}/preset`);
    expect(init.method).toBe("POST");
    expect(init.referrerPolicy).toBe("same-origin");
    expect(init.headers).toEqual({ "content-type": "application/json" });
    expect(JSON.parse(init.body as string)).toEqual({
      version: "current",
      imageType: "image/webp",
      image: "UklGRg==",
    });
  });

  it("writes an id that is not path-safe as one segment of the address", async () => {
    const fetchStub = answerWith(201, { id: "preset-1" });

    await sendPresetFromKitchen({ ...REQUEST, kitchenId: "a/b?c" });

    expect(fetchStub.mock.calls[0]?.[0]).toBe(
      "/api/staff/kitchens/a%2Fb%3Fc/preset",
    );
  });
});

describe("what each answer comes to", () => {
  it.each([
    ["201", 201, { id: "preset-1" }, { kind: "saved" }],
    ["401", 401, { status: "unauthenticated" }, { kind: "unauthenticated" }],
    [
      "409 PRESET_LIBRARY_FULL",
      409,
      { code: "PRESET_LIBRARY_FULL" },
      { kind: "refused", reason: "libraryFull" },
    ],
    [
      "a 409 of another code",
      409,
      { code: "PRESET_STALE" },
      { kind: "refused", reason: "failed" },
    ],
    [
      "422 PRESET_MATERIAL_NOT_OFFERED",
      422,
      { code: "PRESET_MATERIAL_NOT_OFFERED" },
      { kind: "refused", reason: "materialNotOffered" },
    ],
    [
      "422 PRESET_TOO_LARGE (the administrator cannot trim a customer's kitchen)",
      422,
      { code: "PRESET_TOO_LARGE" },
      { kind: "refused", reason: "failed" },
    ],
    [
      "422 PRESET_IMAGE_REFUSED",
      422,
      { code: "PRESET_IMAGE_REFUSED" },
      { kind: "refused", reason: "imageRefused" },
    ],
    [
      "422 for a missing sink and hob",
      422,
      { code: "PRESET_MINIMUM_NOT_MET", missing: ["hob", "sink"] },
      { kind: "refused", reason: "missingSinkAndHob" },
    ],
    [
      "422 for a missing hob",
      422,
      { code: "PRESET_MINIMUM_NOT_MET", missing: ["hob"] },
      { kind: "refused", reason: "missingHob" },
    ],
    [
      "422 for findings",
      422,
      { code: "PRESET_HAS_FINDINGS", finding: "X" },
      { kind: "refused", reason: "failed" },
    ],
    [
      "a 422 with no code",
      422,
      undefined,
      { kind: "refused", reason: "failed" },
    ],
    ["413", 413, undefined, { kind: "refused", reason: "imageRefused" }],
    [
      "429 PRESET_LIMIT_REACHED",
      429,
      { code: "PRESET_LIMIT_REACHED" },
      { kind: "refused", reason: "presetLimit" },
    ],
    [
      "a 429 with no code",
      429,
      { status: "rate-limited" },
      { kind: "refused", reason: "saveLimit" },
    ],
    [
      "503",
      503,
      { status: "unavailable" },
      { kind: "refused", reason: "unavailable" },
    ],
    [
      "403",
      403,
      { status: "forbidden" },
      { kind: "refused", reason: "failed" },
    ],
    ["404", 404, undefined, { kind: "refused", reason: "failed" }],
  ] as const)(
    "%s",
    async (_, status, body, expected: PresetFromKitchenOutcome) => {
      answerWith(status, body);

      expect(await sendPresetFromKitchen(REQUEST)).toEqual(expected);
    },
  );

  it("is a failure, never a throw, when the request gets no answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );

    expect(await sendPresetFromKitchen(REQUEST)).toEqual({
      kind: "refused",
      reason: "failed",
    });
  });

  it("is a failure when an error answer's body is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("<html>", { status: 422 }))),
    );

    expect(await sendPresetFromKitchen(REQUEST)).toEqual({
      kind: "refused",
      reason: "failed",
    });
  });
});
