import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FetchConfigurationRepository } from "../../src/persistence/fetch-configuration-repository";

// `presetToUpdate` as the browser reads it from `GET /api/designs/{id}`. Its revision is sent back as
// `expectedContentRevision`, so a value that is not a positive safe integer must never reach the store.

const WIRE_TARGET = {
  id: "preset-under-update",
  typedName: "Nice kitchen",
  position: 2,
  contentRevision: 5,
  thumbnailUrl: "/api/staff/presets/preset-under-update/image?v=5",
};

function answerWith(presetToUpdate: unknown): void {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          id: "design-1",
          revision: "1",
          design: KITCHEN_L_DESIGN,
          canWrite: true,
          ...(presetToUpdate === undefined ? {} : { presetToUpdate }),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    ),
  );
}

async function presetToUpdateRead() {
  return (await new FetchConfigurationRepository().loadWithAccess("design-1"))
    .presetToUpdate;
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("FetchConfigurationRepository.loadWithAccess: presetToUpdate", () => {
  it("carries the target with its content revision", async () => {
    answerWith(WIRE_TARGET);

    expect(await presetToUpdateRead()).toEqual(WIRE_TARGET);
  });

  it("leaves the name out when the preset has none", async () => {
    answerWith({ ...WIRE_TARGET, typedName: undefined });

    const target = await presetToUpdateRead();

    expect(target).toMatchObject({ id: WIRE_TARGET.id });
    expect(target).not.toHaveProperty("typedName");
  });

  it.each([
    { name: "absent", answer: undefined },
    { name: "null", answer: null },
    { name: "a string", answer: "preset-under-update" },
    { name: "an array", answer: [WIRE_TARGET] },
    { name: "without an id", answer: { ...WIRE_TARGET, id: undefined } },
    { name: "with an empty id", answer: { ...WIRE_TARGET, id: "" } },
    { name: "with a numeric id", answer: { ...WIRE_TARGET, id: 7 } },
    { name: "with a numeric name", answer: { ...WIRE_TARGET, typedName: 7 } },
    {
      name: "without a content revision",
      answer: { ...WIRE_TARGET, contentRevision: undefined },
    },
    {
      name: "with a fractional content revision",
      answer: { ...WIRE_TARGET, contentRevision: 5.5 },
    },
    {
      name: "with a content revision as text",
      answer: { ...WIRE_TARGET, contentRevision: "5" },
    },
    {
      name: "with a null content revision",
      answer: { ...WIRE_TARGET, contentRevision: null },
    },
    {
      name: "without a position",
      answer: { ...WIRE_TARGET, position: undefined },
    },
    {
      name: "without a picture",
      answer: { ...WIRE_TARGET, thumbnailUrl: undefined },
    },
  ])(
    "reads $name as no target, so the editor stays out of update mode",
    async ({ answer }) => {
      answerWith(answer);

      expect(await presetToUpdateRead()).toBeNull();
    },
  );
});

describe("FetchConfigurationRepository.loadWithAccess: presetToUpdate picture address", () => {
  it.each([
    { name: "a foreign path", url: "/u" },
    {
      name: "another site's address",
      url: "https://elsewhere.example/api/staff/presets/preset-under-update/image?v=5",
    },
    {
      name: "another preset's picture",
      url: "/api/staff/presets/another-preset/image?v=5",
    },
    {
      name: "a mismatched version",
      url: "/api/staff/presets/preset-under-update/image?v=4",
    },
    {
      name: "no version",
      url: "/api/staff/presets/preset-under-update/image",
    },
    {
      name: "an extra query member",
      url: "/api/staff/presets/preset-under-update/image?v=5&x=1",
    },
  ])("reads $name as no target", async ({ url }) => {
    answerWith({ ...WIRE_TARGET, thumbnailUrl: url });

    expect(await presetToUpdateRead()).toBeNull();
  });
});
