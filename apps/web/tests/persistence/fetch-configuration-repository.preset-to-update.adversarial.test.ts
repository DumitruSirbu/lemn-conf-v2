import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FetchConfigurationRepository } from "../../src/persistence/fetch-configuration-repository";

// Hostile `presetToUpdate` answers. The browser sends `contentRevision` back as `expectedContentRevision`, and
// the server accepts only a positive safe integer there (`expectedContentRevisionOf`), as it only ever stores one
// (`isPositiveColumnInteger`). An answer outside that set cannot be a real one, so it must read as no target: the editor
// would otherwise sit in update mode with a save that is refused every time.

const TARGET = {
  id: "preset-under-update",
  typedName: "Nice kitchen",
  position: 2,
  contentRevision: 5,
  thumbnailUrl: "/api/staff/presets/preset-under-update/image?v=5",
};

const LOADED_DESIGN_JSON = JSON.stringify(KITCHEN_L_DESIGN);

/** The address the server would name for this preset and revision (JSON text), so a row is refused by its number alone. */
function imagePathOf(presetId: string, revisionJson: string): string {
  return `/api/staff/presets/${presetId}/image?v=${String(JSON.parse(revisionJson))}`;
}

function answerWithRawBody(presetToUpdateJson: string): void {
  const body = `{"id":"design-1","revision":"1","design":${LOADED_DESIGN_JSON},"canWrite":true,"presetToUpdate":${presetToUpdateJson}}`;
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(body, {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ),
  );
}

async function presetToUpdateRead() {
  return (await new FetchConfigurationRepository().loadWithAccess("design-1"))
    .presetToUpdate;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("contentRevision outside the positive safe integers", () => {
  it.each([
    ["zero", "0"],
    ["minus one", "-1"],
    ["a large negative", "-9007199254740993"],
    ["one past the safe integers", "9007199254740992"],
    ["a value JSON cannot hold exactly", "9007199254740993"],
    ["a vast integer", "1e21"],
    ["the largest double", "1.7976931348623157e308"],
    ["an object", '{"__proto__":{"valueOf":1}}'],
    ["a list holding one", "[5]"],
    ["true", "true"],
  ])("reads %s as no target", async (_name, contentRevisionJson) => {
    answerWithRawBody(
      `{"id":"p","position":2,"contentRevision":${contentRevisionJson},"thumbnailUrl":"${imagePathOf("p", contentRevisionJson)}"}`,
    );

    expect(await presetToUpdateRead()).toBeNull();
  });

  it.each([
    ["the first revision", "1"],
    ["the largest safe integer", String(Number.MAX_SAFE_INTEGER)],
  ])("reads %s as a target", async (_name, contentRevisionJson) => {
    answerWithRawBody(
      `{"id":"p","position":2,"contentRevision":${contentRevisionJson},"thumbnailUrl":"${imagePathOf("p", contentRevisionJson)}"}`,
    );

    expect(await presetToUpdateRead()).toMatchObject({
      contentRevision: Number(contentRevisionJson),
    });
  });
});

describe("position outside the positive safe integers", () => {
  it.each([
    ["zero", "0"],
    ["a negative", "-3"],
    ["one past the safe integers", "9007199254740992"],
    ["a vast integer", "1e21"],
  ])("reads %s as no target", async (_name, positionJson) => {
    answerWithRawBody(
      `{"id":"p","position":${positionJson},"contentRevision":5,"thumbnailUrl":"${imagePathOf("p", "5")}"}`,
    );

    expect(await presetToUpdateRead()).toBeNull();
  });
});

describe("keys that name an object's prototype", () => {
  it("reads a target held only under __proto__ as no target", async () => {
    answerWithRawBody(
      `{"__proto__":{"id":"p","position":2,"contentRevision":5,"thumbnailUrl":"${imagePathOf("p", "5")}"}}`,
    );

    expect(await presetToUpdateRead()).toBeNull();
  });

  it("keeps a valid target exact and plain when it also carries __proto__ and other keys", async () => {
    answerWithRawBody(
      JSON.stringify(TARGET).replace(
        /\}$/,
        ',"__proto__":{"contentRevision":99,"isAdmin":true},"constructor":"x","isAdmin":true}',
      ),
    );

    const target = await presetToUpdateRead();

    expect(target).toEqual(TARGET);
    expect(Object.getPrototypeOf(target)).toBe(Object.prototype);
    expect(Object.keys(target ?? {}).sort()).toEqual(
      Object.keys(TARGET).sort(),
    );
    expect(({} as { isAdmin?: unknown }).isAdmin).toBeUndefined();
  });

  it("reads no target when the whole answer keeps its presetToUpdate under __proto__", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        new Response(
          `{"id":"design-1","revision":"1","design":${LOADED_DESIGN_JSON},"canWrite":true,"__proto__":{"presetToUpdate":${JSON.stringify(TARGET)}}}`,
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    expect(await presetToUpdateRead()).toBeNull();
  });

  it("carries a preset id that is the word __proto__ as the text it is", async () => {
    answerWithRawBody(
      JSON.stringify({
        ...TARGET,
        id: "__proto__",
        typedName: "__proto__",
        thumbnailUrl: imagePathOf("__proto__", "5"),
      }),
    );

    const target = await presetToUpdateRead();

    expect(target).toMatchObject({ id: "__proto__", typedName: "__proto__" });
    expect(Object.getPrototypeOf(target)).toBe(Object.prototype);
  });
});
