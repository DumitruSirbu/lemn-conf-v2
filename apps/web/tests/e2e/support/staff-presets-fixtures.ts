import { deflateSync } from "node:zlib";

import {
  NeonStaffPresetStore,
  openScopedExecutor,
  resolveTestDatabaseUrl,
  countStaffFixturesForTests,
  removeStaffFixturesForTests,
  type StaffFixtureCounts,
} from "@lemnaria/persistence";
import { expect, type Page } from "@playwright/test";

import { ACCOUNT_KIND } from "../../../src/lib/server/rate-limit/bucket-subject";
import {
  STAFF_PRESET_DELETE_BY_ACCOUNT_DAY_POLICY,
  STAFF_PRESET_DELETE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_UPDATE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY,
  STAFF_PRESET_WORKING_COPY_BY_ACCOUNT_POLICY,
  STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY,
} from "../../../src/lib/server/rate-limit/limit-policy";
import { bucketKeyOfBlock, secretOfThisRun } from "./e2e-rate-limit-run";
import { deleteMintedDesigns } from "./minted-designs";
import { pressContinueUntilShown } from "./open-step-one";
import { sessionTokenHashOf } from "./staff-session";
import {
  plantSignedInAdministrator,
  type SignedInAdministrator,
} from "./staff-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";

// The scenario the staff presets specs share: an administrator with a live session, the presets this run saved through
// the real route, and every design it minted on the way. Nothing here asserts a behaviour of the screen under test; it
// reaches a state and removes it, and `removePresetsWorld` proves nothing was left.
//
// Presets are saved through the application's own `POST /api/designs/{id}/preset` and removed through the staff store's
// own delete: the `presets` table has no test-support writer, and the application role may not delete in production, so
// only the store's audited delete is a route out. Every preset is named under the world's marker, so a spec can tell its
// own cards from any other the shared library holds.

/** A linear room no other spec asks Step 1 about: a preset is offered to a room within 600 mm of its own, and the other
 *  linear rooms are 1.2, 3.56 to 4.0 and 6.0 m (the straight captures sweep 1.2, 3.7 and 6.0), all further than that
 *  from 4.8 m. So a published preset of this world never turns another spec's Step 1 into a list. */
export const PRESET_ROOM_WALL_A_METRES = "4.8";
export const PRESET_ROOM_HEIGHT_METRES = "2.6";
export const PRESET_ROOM_PATH = `/ro/configurator/room?shape=linear&wallA=${PRESET_ROOM_WALL_A_METRES}&height=${PRESET_ROOM_HEIGHT_METRES}`;

/** Far under the library's bound of 200 live presets and the staff list's ceiling of 250: a library this full would make a
 *  spec's own save refuse, and the failure would read as a defect of the screen. */
const LIBRARY_ROOM_REQUIRED = 180;

const THUMBNAIL_WIDTH_PX = 1280;
const THUMBNAIL_HEIGHT_PX = 960;
const OK_STATUS = 200;
const CREATED_STATUS = 201;

const DELETE_ATTEMPTS = 5;
const SKIP_PRESS_WAIT_MS = 5_000;
const SKIP_PRESSES_WAIT_MS = 60_000;
const IDLE_LIFETIME_SECONDS = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
} as const;

export interface PresetsWorld {
  readonly signedIn: SignedInAdministrator;
  /** Every preset this world saved, in the order saved. */
  readonly presetIds: string[];
  /** Every design this world's browsers minted: the kitchen the presets came from, the working copies, the copies a
   *  customer started from a preset. */
  readonly designIds: string[];
}

export async function plantPresetsWorld(): Promise<PresetsWorld> {
  return {
    signedIn: await plantSignedInAdministrator(),
    presetIds: [],
    designIds: [],
  };
}

/** A name under the world's marker, so a card or a Step 1 entry of this world is found by it alone. */
export function presetNameOf(world: PresetsWorld, label: string): string {
  return `${world.signedIn.marker} ${label}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Removal
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Deletes the presets this world saved (through the store, as the administrator), then the designs, then the person and
 * every counter the staff routes kept for them. Answers what is left: every figure must be zero.
 */
export async function removePresetsWorld(
  world: PresetsWorld,
): Promise<StaffFixtureCounts> {
  const presetsFailure = await failureOf(() => deletePresetsOf(world));
  // Whatever stopped a preset from going, the designs and the person go: a failed removal never leaves the rest behind.
  await deleteMintedDesigns(world.designIds);
  const { marker, administrator } = world.signedIn;
  const scope = {
    rateLimitKeys: staffPresetCounterKeysOf(administrator),
    organizationId: LEMNARIA_ORGANIZATION_ID,
  };
  await removeStaffFixturesForTests(marker, scope);
  if (presetsFailure !== undefined) throw presetsFailure;
  return countStaffFixturesForTests(marker, scope);
}

async function failureOf(
  step: () => Promise<void>,
): Promise<Error | undefined> {
  try {
    await step();
    return undefined;
  } catch (failure) {
    return failure instanceof Error ? failure : new Error(String(failure));
  }
}

/**
 * Every preset this world saved, by the id its save answered and by its marked name: a save whose answer the spec never
 * read (a spec that failed in the middle of one, or one that saved through the dialog) is still found, so no run leaves a
 * published preset in the library for the next spec's Step 1. The delete carries the order the person saw, so each
 * delete reads the order again and a lost race reads it once more.
 */
async function deletePresetsOf(world: PresetsWorld): Promise<void> {
  const store = new NeonStaffPresetStore(
    openScopedExecutor(LEMNARIA_ORGANIZATION_ID, resolveTestDatabaseUrl()),
  );
  const session = {
    sessionTokenHash: sessionTokenHashOf(
      world.signedIn.administrator.cookieValue,
    ),
    idleLifetimeSeconds: IDLE_LIFETIME_SECONDS,
  };
  const ids = new Set([
    ...world.presetIds,
    ...(await presetIdsNamedUnder(store, world.signedIn.marker)),
  ]);
  for (const presetId of ids) {
    await deleteOne(store, session, presetId);
  }
}

async function presetIdsNamedUnder(
  store: NeonStaffPresetStore,
  marker: string,
): Promise<readonly string[]> {
  const listing = await store.listLive();
  if (listing.kind !== "listed") return [];
  return listing.presets
    .filter((preset) => preset.typedName?.startsWith(marker) === true)
    .map((preset) => preset.id);
}

async function deleteOne(
  store: NeonStaffPresetStore,
  session: {
    readonly sessionTokenHash: string;
    readonly idleLifetimeSeconds: typeof IDLE_LIFETIME_SECONDS;
  },
  presetId: string,
): Promise<void> {
  for (let attempt = 0; attempt < DELETE_ATTEMPTS; attempt += 1) {
    const listing = await store.listLive();
    if (listing.kind !== "listed") {
      throw new Error("The library is too large to list: nothing to delete by");
    }
    const order = listing.presets.map((preset) => preset.id);
    // A preset the spec itself deleted is already gone: the store refuses a request naming one that is not in the order.
    if (!order.includes(presetId)) return;
    const result = await store.deletePreset({
      session,
      presetId,
      expectedOrder: order,
    });
    if (result.kind !== "order-changed") return;
  }
  throw new Error(
    `The preset ${presetId} could not be deleted: the order kept changing`,
  );
}

/** The counters the staff preset routes keep for one account, by the keys the server counts under. */
function staffPresetCounterKeysOf(
  administrator: SignedInAdministrator["administrator"],
): readonly string[] {
  return STAFF_PRESET_POLICIES.map((policy) =>
    bucketKeyOfBlock(secretOfThisRun(), policy.name, {
      kind: ACCOUNT_KIND,
      subject: administrator.accountId,
    }),
  );
}

const STAFF_PRESET_POLICIES = [
  STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY,
  STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY,
  STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_UPDATE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_WORKING_COPY_BY_ACCOUNT_POLICY,
  STAFF_PRESET_DELETE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_DELETE_BY_ACCOUNT_DAY_POLICY,
] as const;

// ---------------------------------------------------------------------------------------------------------------------
// Saving a preset through the real route
// ---------------------------------------------------------------------------------------------------------------------

const DESIGN_URL = /\/ro\/d\/[^/]+$/;
const DESIGN_PATH = /^\/ro\/d\/([^/]+)$/;

/** The id of the design the page is on, which a page on another origin than the suite's has too. */
export function designIdOfPage(page: Page): string {
  const id = DESIGN_PATH.exec(new URL(page.url()).pathname)?.[1];
  if (id === undefined) throw new Error(`no design id in ${page.url()}`);
  return decodeURIComponent(id);
}

/**
 * Step 1 to the editor for the preset room, as a person does it: the room, then "Continuă". When the library already
 * offers a preset for the room the list stands between, and the person asks for a new kitchen. Answers the new design's
 * id, which the world records.
 */
export async function generateKitchen(
  page: Page,
  world: PresetsWorld,
  origin = "",
): Promise<string> {
  await page.goto(`${origin}${PRESET_ROOM_PATH}`);
  await expect(page.locator("main[data-room-substate]")).toHaveAttribute(
    "data-room-substate",
    "1D",
  );
  const list = page.getByTestId("room-presets-list");
  // Step 1 wears the same pill ("1/4"), so the editor is told by its own "2/4".
  const editorStep = page
    .getByTestId("top-bar-step")
    .filter({ hasText: "2/4" });
  await pressContinueUntilShown(page, list.or(editorStep));
  if (await list.isVisible()) {
    // The list is drawn by the server before the page can answer a press; a press that came too early is made again.
    await expect(async () => {
      if (!DESIGN_URL.test(page.url())) {
        await page.getByTestId("room-presets-skip").click();
      }
      await page.waitForURL(DESIGN_URL, { timeout: SKIP_PRESS_WAIT_MS });
    }).toPass({ timeout: SKIP_PRESSES_WAIT_MS });
  }
  await page.waitForURL(DESIGN_URL);
  const designId = designIdOfPage(page);
  world.designIds.push(designId);
  return designId;
}

export interface SavedPreset {
  readonly id: string;
  readonly name: string;
}

/** What a save answered: the status and the body, so a refusal can be read as well as a saved preset. */
export interface PresetSaveAnswer {
  readonly status: number;
  readonly retryAfter: string | null;
  readonly body: Record<string, unknown>;
}

/**
 * Saves the design's stored kitchen as a preset through `POST /api/designs/{id}/preset`, from the page so the browser's
 * own cookies go with it: the administrator's session and the design's write credentials. The image is a real PNG of the
 * capture size, so every card draws a picture.
 */
export async function postPreset(
  page: Page,
  { origin, designId, name, hue }: PostPresetRequest,
): Promise<PresetSaveAnswer> {
  const stored = await page.request.get(`${origin}/api/designs/${designId}`);
  expect(stored.status()).toBe(OK_STATUS);
  const { revision } = (await stored.json()) as { revision: string };
  const response = await page.request.post(
    `${origin}/api/designs/${designId}/preset`,
    {
      data: {
        revision,
        name,
        imageType: "image/png",
        image: thumbnailPng(hue).toString("base64"),
      },
    },
  );
  return {
    status: response.status(),
    retryAfter: response.headers()["retry-after"] ?? null,
    body: (await response.json()) as Record<string, unknown>,
  };
}

export interface PostPresetRequest {
  /** Empty for the suite's own server; another server's origin otherwise. */
  readonly origin: string;
  readonly designId: string;
  readonly name: string;
  /** A degree of hue, so each preset's picture is told from the others'. */
  readonly hue: number;
}

/** Saves and records the preset in the world, which deletes it at the end. */
export async function savePreset(
  page: Page,
  world: PresetsWorld,
  request: Omit<PostPresetRequest, "origin"> & { readonly origin?: string },
): Promise<SavedPreset> {
  const answer = await postPreset(page, { origin: "", ...request });
  expect(answer.status, JSON.stringify(answer.body)).toBe(CREATED_STATUS);
  const id = answer.body.id;
  if (typeof id !== "string") throw new Error("the save answered no id");
  world.presetIds.push(id);
  return { id, name: request.name };
}

/** The library as staff see it, in Step 1's order: a refusal to read it ends the spec, since nothing below could be told. */
export async function readStaffLibrary(
  page: Page,
  origin = "",
): Promise<readonly { id: string; typedName?: string; status: string }[]> {
  const response = await page.request.get(`${origin}/api/staff/presets`);
  expect(response.status()).toBe(OK_STATUS);
  const { presets } = (await response.json()) as {
    presets: { id: string; typedName?: string; status: string }[];
  };
  return presets;
}

/** A library near its bound would refuse this world's own saves; the spec says so instead of failing in a save. */
export async function requireRoomInTheLibrary(
  page: Page,
  origin = "",
): Promise<void> {
  const live = await readStaffLibrary(page, origin);
  expect(
    live.length,
    `the shared test library holds ${String(live.length)} live presets; a spec of this world needs room under ${String(LIBRARY_ROOM_REQUIRED)}`,
  ).toBeLessThan(LIBRARY_ROOM_REQUIRED);
}

// ---------------------------------------------------------------------------------------------------------------------
// The picture
// ---------------------------------------------------------------------------------------------------------------------

/** A PNG of exactly the capture size, a vertical wash of one hue: small once deflated, and a real image to the browser. */
export function thumbnailPng(hue: number): Buffer {
  const bytesPerPixel = 3;
  const rowBytes = 1 + THUMBNAIL_WIDTH_PX * bytesPerPixel;
  const raw = Buffer.alloc(rowBytes * THUMBNAIL_HEIGHT_PX);
  for (let row = 0; row < THUMBNAIL_HEIGHT_PX; row += 1) {
    const [red, green, blue] = rgbOfHue(hue, row / THUMBNAIL_HEIGHT_PX);
    const rowStart = row * rowBytes;
    raw[rowStart] = 0;
    for (let column = 0; column < THUMBNAIL_WIDTH_PX; column += 1) {
      const at = rowStart + 1 + column * bytesPerPixel;
      raw[at] = red;
      raw[at + 1] = green;
      raw[at + 2] = blue;
    }
  }
  return Buffer.concat([
    PNG_SIGNATURE,
    chunkOf("IHDR", headerOf()),
    chunkOf("IDAT", deflateSync(raw)),
    chunkOf("IEND", Buffer.alloc(0)),
  ]);
}

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const COLOUR_TYPE_RGB = 2;
const BIT_DEPTH = 8;

function headerOf(): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(THUMBNAIL_WIDTH_PX, 0);
  header.writeUInt32BE(THUMBNAIL_HEIGHT_PX, 4);
  header[8] = BIT_DEPTH;
  header[9] = COLOUR_TYPE_RGB;
  return header;
}

function chunkOf(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32Of(typeAndData), 0);
  return Buffer.concat([length, typeAndData, checksum]);
}

const CRC_TABLE: readonly number[] = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32Of(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function rgbOfHue(
  hue: number,
  lightnessStep: number,
): readonly [number, number, number] {
  const lightness = 0.75 - 0.35 * lightnessStep;
  const chroma = 0.6 * (1 - Math.abs(2 * lightness - 1));
  const sector = (hue % 360) / 60;
  const second = chroma * (1 - Math.abs((sector % 2) - 1));
  const [red, green, blue] = primariesOf(sector, chroma, second);
  const offset = lightness - chroma / 2;
  return [
    Math.round((red + offset) * 255),
    Math.round((green + offset) * 255),
    Math.round((blue + offset) * 255),
  ];
}

function primariesOf(
  sector: number,
  chroma: number,
  second: number,
): readonly [number, number, number] {
  if (sector < 1) return [chroma, second, 0];
  if (sector < 2) return [second, chroma, 0];
  if (sector < 3) return [0, chroma, second];
  if (sector < 4) return [0, second, chroma];
  if (sector < 5) return [second, 0, chroma];
  return [chroma, 0, second];
}
