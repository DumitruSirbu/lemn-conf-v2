// M13 W6c QA: which answers become `presetGone` and `libraryFull`, over every refusal status and a set of bodies (the
// domain is finite, so it is walked whole rather than sampled). A 404 is a gone preset for an update and nothing but a
// failure for a new preset's save; no other status is ever a gone preset.
import type { DesignId } from "@lemnaria/configurator-domain";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  savePreset,
  updatePreset,
  type PresetSaveRequest,
  type PresetUpdateRequest,
} from "@/persistence/preset-save-client";

const REQUEST: PresetSaveRequest = {
  designId: "design-w6c-qa" as DesignId,
  revision: "7",
  name: "Kitchen name",
  image: { imageType: "image/webp", base64: "AAAA" },
};
const UPDATE: PresetUpdateRequest = { ...REQUEST, expectedContentRevision: 4 };

const FIRST_REFUSAL_STATUS = 400;
const LAST_REFUSAL_STATUS = 599;
const NOT_FOUND = 404;

type Body = string | object;

function answerWith(status: number, body: Body): void {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(typeof body === "string" ? body : JSON.stringify(body), {
        status,
      }),
    ),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const EVERY_REFUSAL_STATUS: readonly number[] = Array.from(
  { length: LAST_REFUSAL_STATUS - FIRST_REFUSAL_STATUS + 1 },
  (_, offset) => FIRST_REFUSAL_STATUS + offset,
);
const BODIES_WITHOUT_CODE: readonly Body[] = [
  { error: "not found" },
  {},
  "<html>not json</html>",
  "",
];
const BODIES_WITH_OTHER_CODES: readonly Body[] = [
  { code: "PRESET_STALE" },
  { code: "PRESET_LIMIT_REACHED" },
];
const EVERY_BODY: readonly Body[] = [
  ...BODIES_WITHOUT_CODE,
  ...BODIES_WITH_OTHER_CODES,
];

async function walk(
  statuses: readonly number[],
  bodies: readonly Body[],
  check: (status: number, body: Body) => Promise<void>,
): Promise<void> {
  for (const status of statuses) {
    for (const body of bodies) {
      await check(status, body);
    }
  }
}

describe("a new preset's save is never a gone preset", () => {
  it("whatever the refusal status and body, the reason is never presetGone", async () => {
    await walk(EVERY_REFUSAL_STATUS, EVERY_BODY, async (status, body) => {
      answerWith(status, body);

      const outcome = await savePreset(REQUEST);

      expect(outcome.kind).toBe("refused");
      expect(outcome).not.toEqual({ kind: "refused", reason: "presetGone" });
    });
  });

  it("a 404 that names no code is exactly a failure", async () => {
    await walk([NOT_FOUND], BODIES_WITHOUT_CODE, async (status, body) => {
      answerWith(status, body);

      expect(await savePreset(REQUEST)).toEqual({
        kind: "refused",
        reason: "failed",
      });
    });
  });
});

describe("an update is a gone preset for a 404 and for no other status", () => {
  it("a 404 with a body that names no code of its own is presetGone, whatever the body", async () => {
    await walk([NOT_FOUND], BODIES_WITHOUT_CODE, async (status, body) => {
      answerWith(status, body);

      expect(await updatePreset(UPDATE)).toEqual({
        kind: "refused",
        reason: "presetGone",
      });
    });
  });

  it("no status but 404 is presetGone, over every refusal status and body", async () => {
    const otherStatuses = EVERY_REFUSAL_STATUS.filter(
      (status) => status !== NOT_FOUND,
    );

    await walk(otherStatuses, EVERY_BODY, async (status, body) => {
      answerWith(status, body);

      const outcome = await updatePreset(UPDATE);

      expect(outcome).not.toEqual({ kind: "refused", reason: "presetGone" });
    });
  });

  it("a stale revision and a room difference keep their own reasons, and a 429 and a 503 keep theirs", async () => {
    answerWith(409, { code: "PRESET_CHANGED" });
    expect(await updatePreset(UPDATE)).toEqual({
      kind: "refused",
      reason: "presetChanged",
    });
    answerWith(409, { code: "PRESET_ROOM_DIFFERS" });
    expect(await updatePreset(UPDATE)).toEqual({
      kind: "refused",
      reason: "roomDiffers",
    });
    answerWith(429, { status: "rate-limited" });
    expect(await updatePreset(UPDATE)).toEqual({
      kind: "refused",
      reason: "saveLimit",
    });
    answerWith(503, { code: "PRESET_UNAVAILABLE" });
    expect(await updatePreset(UPDATE)).toEqual({
      kind: "refused",
      reason: "unavailable",
    });
  });

  it("a network failure is a plain failure, not a gone preset", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));

    expect(await updatePreset(UPDATE)).toEqual({
      kind: "refused",
      reason: "failed",
    });
  });
});

describe("a full library is told by its code and by nothing else", () => {
  it("PRESET_LIBRARY_FULL on a 409 is libraryFull and a 409 with another code is not", async () => {
    answerWith(409, { code: "PRESET_LIBRARY_FULL" });
    expect(await savePreset(REQUEST)).toEqual({
      kind: "refused",
      reason: "libraryFull",
    });
    answerWith(409, { code: "PRESET_STALE" });
    expect(await savePreset(REQUEST)).toEqual({
      kind: "refused",
      reason: "stale",
    });
    answerWith(409, {});
    expect(await savePreset(REQUEST)).toEqual({
      kind: "refused",
      reason: "failed",
    });
  });

  it("the creation cap's 429 stays the creation cap's, and a 503 stays unavailable", async () => {
    answerWith(429, { code: "PRESET_LIMIT_REACHED" });
    expect(await savePreset(REQUEST)).toEqual({
      kind: "refused",
      reason: "presetLimit",
    });
    answerWith(503, { code: "PRESET_UNAVAILABLE" });
    expect(await savePreset(REQUEST)).toEqual({
      kind: "refused",
      reason: "unavailable",
    });
  });
});
