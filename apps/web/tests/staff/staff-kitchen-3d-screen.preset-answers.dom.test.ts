// @vitest-environment happy-dom
//
// *Salvează ca preset* on the staff 3D page, attacked at the route's answers and at its words (M13 W8b, ADR 0186 decision
// 13): every answer the route can give lands on its own sentence, in both languages, and no sentence is cut short. The
// route is a stand-in for `fetch`; the scene and the capture are stubs.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PresetFromKitchenRefusal } from "@/staff/staff-preset-from-kitchen-client";

import {
  ADMINISTRATOR,
  CATALOGUES,
  LOCALES,
  elementOf,
  mountPage,
  pressChip,
  pressSave,
  presetRequestsOf,
  resetAfterEach,
  serve,
  startServer,
  statusLine,
  type MountedPage,
} from "../support/staff-3d-preset-harness";
import type {
  ServerAnswer,
  StaffKitchensServer,
} from "../support/staff-kitchens-wire";

vi.mock("@/scene/capture-scene-image", () => ({
  captureSceneImage: vi.fn(),
}));

vi.mock("@/app/s/[token]/shared-design-view", async () => {
  const { createElement: element } = await import("react");
  return {
    SharedDesignView: () =>
      element(
        "main",
        { "data-testid": "stub-shared-view" },
        element("p", null, "scene"),
      ),
  };
});

let server: StaffKitchensServer;
let page: MountedPage | undefined;

beforeEach(() => {
  server = startServer();
});

afterEach(() => {
  resetAfterEach(page);
  page = undefined;
});

/** Every reason the sender can give; the type makes a reason added later a compile error here until it is listed. */
const EVERY_REASON = {
  missingSink: true,
  missingHob: true,
  missingSinkAndHob: true,
  tooLarge: true,
  imageRefused: true,
  libraryFull: true,
  materialNotOffered: true,
  presetLimit: true,
  saveLimit: true,
  unavailable: true,
  failed: true,
} as const satisfies Record<PresetFromKitchenRefusal, true>;
const REASONS = Object.keys(EVERY_REASON) as PresetFromKitchenRefusal[];

const ROUTE_ANSWERS: readonly (readonly [
  string,
  ServerAnswer,
  PresetFromKitchenRefusal,
])[] = [
  ["413", { status: 413, body: { code: "PAYLOAD_TOO_LARGE" } }, "imageRefused"],
  ["413 with no body", { status: 413 }, "imageRefused"],
  [
    "422 PRESET_IMAGE_REFUSED",
    { status: 422, body: { code: "PRESET_IMAGE_REFUSED" } },
    "imageRefused",
  ],
  [
    "422 PRESET_TOO_LARGE",
    { status: 422, body: { code: "PRESET_TOO_LARGE" } },
    "failed",
  ],
  [
    "422 PRESET_MINIMUM_NOT_MET, hob",
    {
      status: 422,
      body: { code: "PRESET_MINIMUM_NOT_MET", missing: ["hob"] },
    },
    "missingHob",
  ],
  [
    "422 PRESET_MINIMUM_NOT_MET, sink and hob",
    {
      status: 422,
      body: { code: "PRESET_MINIMUM_NOT_MET", missing: ["sink", "hob"] },
    },
    "missingSinkAndHob",
  ],
  [
    "422 PRESET_MINIMUM_NOT_MET naming nothing",
    { status: 422, body: { code: "PRESET_MINIMUM_NOT_MET", missing: [] } },
    "failed",
  ],
  [
    "422 PRESET_MINIMUM_NOT_MET with a missing that is not a list",
    { status: 422, body: { code: "PRESET_MINIMUM_NOT_MET", missing: "sink" } },
    "failed",
  ],
  [
    "422 with a body that is not an object",
    { status: 422, body: [1] },
    "failed",
  ],
  ["409 with no code", { status: 409 }, "failed"],
  [
    "400 PRESET_REQUEST_INVALID",
    { status: 400, body: { code: "PRESET_REQUEST_INVALID" } },
    "failed",
  ],
  ["404", { status: 404 }, "failed"],
  [
    "429 with a PRESET_LIBRARY_FULL code",
    { status: 429, body: { code: "PRESET_LIBRARY_FULL" } },
    "saveLimit",
  ],
  [
    "409 with a PRESET_LIMIT_REACHED code",
    { status: 409, body: { code: "PRESET_LIMIT_REACHED" } },
    "failed",
  ],
];

describe.each(LOCALES)("the answers of the preset route in %s", (locale) => {
  const words = CATALOGUES[locale].presetSave;

  it.each(ROUTE_ANSWERS)(
    "says the line of %s, keeps the dialog and sends one request",
    async (_, answer, reason) => {
      serve(server, "as-sent", answer);
      page = await mountPage({ locale, context: ADMINISTRATOR });
      await pressChip(page);

      await pressSave(page);

      expect(statusLine(page)).toBe(words.refusal[reason]);
      expect(presetRequestsOf(server)).toHaveLength(1);
      expect(
        elementOf(page, "staff-preset-from-kitchen-confirm").hasAttribute(
          "disabled",
        ),
      ).toBe(false);
    },
  );

  it("says each reason in its own sentence, so no two answers read alike", () => {
    const sentences = REASONS.map((reason) => words.refusal[reason]);

    expect(new Set(sentences).size).toBe(REASONS.length);
    for (const sentence of sentences) expect(sentence.trim()).not.toBe("");
  });

  it("says the sentence of a kitchen whose material is gone as a refusal that nothing was stored", () => {
    const sentence = words.refusal.materialNotOffered;

    expect(sentence).not.toBe(words.refusal.failed);
    expect(sentence).not.toBe(words.refusal.findings);
  });

  it("cuts no sentence of the control short with an ellipsis", () => {
    const sentences = [
      words.open,
      words.intro,
      words.confirm,
      words.close,
      words.saved,
      ...REASONS.map((reason) => words.refusal[reason]),
    ];

    for (const sentence of sentences) {
      expect(sentence).not.toContain("...");
      expect(sentence.endsWith("…")).toBe(false);
    }
  });
});

describe("the control's own style", () => {
  const STYLE_SOURCES = [
    [
      "the chip's",
      join(__dirname, "../../src/staff/staff-kitchen-3d.module.css"),
    ],
    [
      "the chip's base",
      join(
        __dirname,
        "../../src/app/configurator/configure/configure.module.css",
      ),
    ],
    [
      "the dialog's",
      join(
        __dirname,
        "../../src/app/configurator/configure/save-as-preset.module.css",
      ),
    ],
  ] as const;

  it.each(STYLE_SOURCES)("truncates no line in %s sheet", (_, path) => {
    const rules = chipRulesOf(readFileSync(path, "utf8"));

    expect(rules).not.toMatch(/text-overflow\s*:\s*ellipsis/);
    expect(rules).not.toMatch(/line-clamp/);
  });
});

/** The rules of the file that style the chip (`.savePreset…`) or, in a sheet with no such class, every rule: comments
 *  are left out, since they say what a rule is not. `configure.module.css` styles the whole screen, and its title
 *  truncates on purpose. */
function chipRulesOf(source: string): string {
  const uncommented = source.replace(/\/\*[\s\S]*?\*\//g, "");
  if (!uncommented.includes(".savePreset")) return uncommented;
  return (uncommented.match(/\.savePreset[^{}]*\{[^}]*\}/g) ?? []).join("\n");
}
