// What `updatePreset` sends and what each answer becomes; `savePreset` is held to what it sent before.
import type { DesignId } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  savePreset,
  updatePreset,
  type PresetSaveRequest,
  type PresetUpdateRequest,
} from "@/persistence/preset-save-client";

const REQUEST: PresetSaveRequest = {
  designId: "design-under-update" as DesignId,
  revision: "7",
  name: "Kitchen name",
  image: { imageType: "image/webp", base64: "AAAA" },
};
const UPDATE: PresetUpdateRequest = { ...REQUEST, expectedContentRevision: 4 };

interface SentRequest {
  readonly url: string;
  readonly method: string | undefined;
  readonly body: Record<string, unknown>;
}

const sent: SentRequest[] = [];

function answerWith(response: () => Promise<Response>): void {
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push({
      url,
      method: init.method,
      body: JSON.parse(init.body as string) as Record<string, unknown>,
    });
    return response();
  });
}

function answerJson(status: number, body: unknown): void {
  answerWith(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    ),
  );
}

beforeEach(() => {
  sent.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("updatePreset sends", () => {
  it("a PUT to the design's preset route carrying the preset revision it expects", async () => {
    answerJson(200, { id: "preset-1", contentRevision: 5 });

    await updatePreset(UPDATE);

    expect(sent).toEqual([
      {
        url: "/api/designs/design-under-update/preset",
        method: "PUT",
        body: {
          revision: "7",
          name: "Kitchen name",
          imageType: "image/webp",
          image: "AAAA",
          expectedContentRevision: 4,
        },
      },
    ]);
  });

  it("no name key when the name was cleared, so the server generates it again", async () => {
    answerJson(200, { id: "preset-1", contentRevision: 5 });

    await updatePreset({ ...UPDATE, name: undefined });

    expect(sent[0]?.body).not.toHaveProperty("name");
  });
});

describe("savePreset still sends", () => {
  it("a POST that carries no preset revision", async () => {
    answerJson(201, { id: "preset-1" });

    const outcome = await savePreset(REQUEST);

    expect(outcome).toEqual({ kind: "saved" });
    expect(sent[0]?.method).toBe("POST");
    expect(sent[0]?.body).not.toHaveProperty("expectedContentRevision");
  });
});

describe("what an update's answer becomes", () => {
  it("is the new revision, read from the 200", async () => {
    answerJson(200, { id: "preset-1", contentRevision: 9 });

    expect(await updatePreset(UPDATE)).toEqual({
      kind: "updated",
      contentRevision: 9,
    });
  });

  it.each([
    ["missing", { id: "preset-1" }],
    ["a string", { id: "preset-1", contentRevision: "5" }],
    ["zero", { id: "preset-1", contentRevision: 0 }],
    ["the one that was expected", { id: "preset-1", contentRevision: 4 }],
    [
      "one before the one that was expected",
      { id: "preset-1", contentRevision: 3 },
    ],
    ["a fraction", { id: "preset-1", contentRevision: 1.5 }],
    ["unsafe", { id: "preset-1", contentRevision: 2 ** 53 }],
  ])(
    "is a failure when the 200 names a revision that is %s",
    async (_case, body) => {
      answerJson(200, body);

      expect(await updatePreset(UPDATE)).toEqual({
        kind: "refused",
        reason: "failed",
      });
    },
  );

  it("is a failure when the 200 has no readable body", async () => {
    answerWith(() =>
      Promise.resolve(new Response("not json", { status: 200 })),
    );

    expect(await updatePreset(UPDATE)).toEqual({
      kind: "refused",
      reason: "failed",
    });
  });

  it("says the preset changed meanwhile for a 409 PRESET_CHANGED", async () => {
    answerJson(409, { code: "PRESET_CHANGED" });

    expect(await updatePreset(UPDATE)).toEqual({
      kind: "refused",
      reason: "presetChanged",
    });
  });

  it("says the room differs for a 409 PRESET_ROOM_DIFFERS, and not that the preset changed", async () => {
    answerJson(409, { code: "PRESET_ROOM_DIFFERS" });

    expect(await updatePreset(UPDATE)).toEqual({
      kind: "refused",
      reason: "roomDiffers",
    });
  });

  it.each([
    ["the not-found body", { error: "not found" }],
    ["a body that is not JSON", undefined],
  ] as const)(
    "says the preset is gone for a 404 with %s",
    async (_case, body) => {
      answerWith(() =>
        Promise.resolve(
          new Response(body === undefined ? "<html>" : JSON.stringify(body), {
            status: 404,
          }),
        ),
      );

      expect(await updatePreset(UPDATE)).toEqual({
        kind: "refused",
        reason: "presetGone",
      });
    },
  );

  it("keeps a 404 on a new preset's save a plain failure: only an update has a preset to be gone", async () => {
    answerJson(404, { error: "not found" });

    expect(await savePreset(REQUEST)).toEqual({
      kind: "refused",
      reason: "failed",
    });
  });

  it("tells a full library from a 409 PRESET_LIBRARY_FULL on a new preset's save", async () => {
    answerJson(409, { code: "PRESET_LIBRARY_FULL" });

    expect(await savePreset(REQUEST)).toEqual({
      kind: "refused",
      reason: "libraryFull",
    });
  });

  it.each([
    ["a 503", 503, { code: "PRESET_UNAVAILABLE" }, "unavailable"],
    ["a 400", 400, { code: "PRESET_REQUEST_INVALID" }, "failed"],
    ["an unnamed 409", 409, { code: "PRESET_STALE" }, "stale"],
    ["a refused name", 422, { code: "PRESET_NAME_REFUSED" }, "nameRefused"],
    [
      "the update bucket's 429, which carries no code",
      429,
      { status: "rate-limited" },
      "saveLimit",
    ],
  ] as const)(
    "keeps the save's reason for %s",
    async (_case, status, body, reason) => {
      answerJson(status, body);

      expect(await updatePreset(UPDATE)).toEqual({ kind: "refused", reason });
    },
  );

  it("is a failure, never a rejection, when the network fails", async () => {
    answerWith(() => Promise.reject(new TypeError("offline")));

    expect(await updatePreset(UPDATE)).toEqual({
      kind: "refused",
      reason: "failed",
    });
  });
});
