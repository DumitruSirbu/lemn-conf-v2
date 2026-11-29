// `updatePreset` against answers a server should never send:
// only a 200 naming a revision after the expected one is an update.
import type { DesignId } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  updatePreset,
  type PresetUpdateRequest,
} from "@/persistence/preset-save-client";

const UPDATE: PresetUpdateRequest = {
  designId: "design-under-update" as DesignId,
  revision: "7",
  name: "Kitchen name",
  image: { imageType: "image/webp", base64: "AAAA" },
  expectedContentRevision: 4,
};

const FIRST_ERROR_STATUS = 400;
const LAST_ERROR_STATUS = 599;

function answerWithText(status: number, text: string): void {
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(text, { status })));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Any JSON, and bodies that name a revision with every kind of number around the edges of a valid one. */
function bodiesOf200() {
  const nearTheEdges = fc.oneof(
    fc.integer({ min: -3, max: 10 }),
    fc.constantFrom(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1),
    fc.double({ noNaN: true, noDefaultInfinity: true }),
    fc.jsonValue(),
  );
  return fc.oneof(fc.jsonValue(), fc.record({ contentRevision: nearTheEdges }));
}

describe("a 200 whose body is any JSON at all", () => {
  it("is an update only when it names a safe whole number after the expected revision, and then exactly that number", async () => {
    await fc.assert(
      fc.asyncProperty(bodiesOf200(), async (body) => {
        answerWithText(200, JSON.stringify(body));

        const outcome = await updatePreset(UPDATE);

        const named =
          typeof body === "object" && body !== null && !Array.isArray(body)
            ? (body as { contentRevision?: unknown }).contentRevision
            : undefined;
        const isReadable =
          typeof named === "number" &&
          Number.isSafeInteger(named) &&
          named > UPDATE.expectedContentRevision;
        expect(outcome).toEqual(
          isReadable
            ? { kind: "updated", contentRevision: named }
            : { kind: "refused", reason: "failed" },
        );
      }),
    );
  });

  it.each([
    ["a negative number", -3],
    ["a boolean", true],
    ["null", null],
    ["a list", [6]],
    ["an object", { value: 6 }],
    ["a numeric string", "6"],
    ["infinity written as a string", "Infinity"],
    ["negative zero", -0],
    ["the largest number a double holds exactly plus one", 2 ** 53 + 1],
    ["a number written with an exponent past the safe range", 1e21],
  ])("is not an update when contentRevision is %s", async (_case, named) => {
    answerWithText(200, JSON.stringify({ contentRevision: named }));

    expect(await updatePreset(UPDATE)).toEqual({
      kind: "refused",
      reason: "failed",
    });
  });

  it.each([
    ["an empty body", ""],
    ["a body that is not JSON", "<html>200 OK</html>"],
    ["a JSON null", "null"],
    ["a JSON string", '"6"'],
  ])("is not an update for %s", async (_case, text) => {
    answerWithText(200, text);

    expect(await updatePreset(UPDATE)).toEqual({
      kind: "refused",
      reason: "failed",
    });
  });

  it("is not an update when a refusal's code rides on a 200 beside no revision", async () => {
    answerWithText(200, JSON.stringify({ code: "PRESET_CHANGED" }));

    expect(await updatePreset(UPDATE)).toEqual({
      kind: "refused",
      reason: "failed",
    });
  });
});

describe("an answer that is an error status", () => {
  it("is never an update, whatever its body says, for every error status", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: FIRST_ERROR_STATUS, max: LAST_ERROR_STATUS }),
        fc.jsonValue(),
        async (status, body) => {
          answerWithText(status, JSON.stringify(body));

          const outcome = await updatePreset(UPDATE);

          expect(outcome.kind).toBe("refused");
        },
      ),
    );
  });

  it("is never an update even when it carries a readable revision", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: FIRST_ERROR_STATUS, max: LAST_ERROR_STATUS }),
        fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
        async (status, contentRevision) => {
          answerWithText(status, JSON.stringify({ contentRevision }));

          const outcome = await updatePreset(UPDATE);

          expect(outcome.kind).toBe("refused");
        },
      ),
    );
  });
});
