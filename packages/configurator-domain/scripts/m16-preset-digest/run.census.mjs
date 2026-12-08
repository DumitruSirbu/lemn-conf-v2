// The preset digest driver, run by `run.sh` under vitest (which is what lets a plain `.mjs` import the package's
// TypeScript source). It writes `preset-digest.json` to `$M16_PRESET_DIGEST_OUT` and prints the summary.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it, vi } from "vitest";
import { adaptEverywhere, designHashOf } from "./adapt-digest.mjs";
import { CABINET_DEPTHS_MM, CEILINGS_MM } from "./axes.mjs";
import { buildPresetFixtures } from "./fixtures.mjs";
import { DIGEST_FILE_NAME, outputDirectory } from "./paths.mjs";
import { roomsAcross } from "./rooms.mjs";
import { printSummary, serializeDigest, summaryOf } from "./digest-file.mjs";

// The test support's switch for "the generator as it stood before ADR 0193" (`before-adr-0193.ts`) works only through
// this mock, which vitest hoists per file. `fixtures.mjs` flips the switch around a generation, never around an
// adaptation, and refuses a fixture the mock did not change.
vi.mock("../../src/wall-body-over-it.ts", async (importOriginal) => {
  const { withTheColumnDeclarationSwitchable } = await import(
    "../../tests/support/before-adr-0193.ts"
  );
  return withTheColumnDeclarationSwitchable(await importOriginal());
});

it("digests every preset fixture adapted across the preset rooms", async () => {
  const started = Date.now();
  const { fixtures, unbuilt } = buildPresetFixtures();
  const rooms = roomsAcross(fixtures);
  const adapted = await adaptEverywhere(fixtures, rooms);
  const digest = {
    version: 1,
    axes: { ceilingsMm: CEILINGS_MM, cabinetDepthsMm: CABINET_DEPTHS_MM },
    presets: fixtures.map(
      ({ name, source, variant, baseRoom, tags, design }) => ({
        name,
        source,
        variant,
        baseRoom,
        tags,
        designSha256: designHashOf(design),
      }),
    ),
    rooms: adapted.rooms,
    designs: adapted.designs,
    meta: {
      roomsEntered: rooms.length,
      roomsInNoWindow: adapted.roomsInNoWindow,
      crossChecked: adapted.crossChecked,
      unbuiltWitnesses: unbuilt,
    },
  };
  const text = serializeDigest(digest);
  mkdirSync(outputDirectory(), { recursive: true });
  writeFileSync(join(outputDirectory(), DIGEST_FILE_NAME), text);
  printSummary(summaryOf(JSON.parse(text), text));
  console.log(`seconds ${String((Date.now() - started) / 1000)}`);
}, 7_200_000);
