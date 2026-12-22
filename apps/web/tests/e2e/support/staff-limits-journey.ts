// M13 W9, item 1, third and fourth scenarios, on a second server under the production policy (ADR 0187):
//
//  - staff are exempt from the customer's mint cap: an operator and an administrator mint past the day's twenty, and none of
//    it is counted, so a customer who comes after still has all twenty; a signed-in client has no such exemption;
//  - the preset-creation cap stays for staff: the 101st save in a Chișinău day is refused, with nothing stored.
//
// The suite's own server runs the mint's e2e twin (a figure of 2700), which would prove nothing about twenty, so both
// scenarios run on `startProductionPolicyServer`, which counts under a secret of its own. That secret also makes the
// preset cap this server's alone, so the saves of the other specs are not in it.
//
// **The cap is reached by seeding its counter, and says so.** A hundred real saves would store a hundred presets in the
// shared library and the delete limits (ten an hour and thirty a day) would leave them there. The day's counter of this
// server's own secret is set to 99 through the persistence package's own rate-limit store, on the key and the window the
// server counts under; the 100th save and the 101st are then real, through the real dialog. The key is proved to be the
// server's by reading the counter back at the end: it must hold the 99 seeded hits and every real one.
import {
  NeonRateLimitStore,
  openScopedExecutor,
  resolveTestDatabaseUrl,
  countStaffFixturesForTests,
  removeStaffFixturesForTests,
  type StaffFixtureCounts,
} from "@lemnaria/persistence";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

import { chisinauDayOf } from "../../../src/lib/server/rate-limit/chisinau-day";
import {
  MINT_DAILY_FIGURE,
  MINT_POLICY_NAME,
  PRESET_CREATION_POLICY,
  PRESET_CREATIONS_PER_DAY_FIGURE,
} from "../../../src/lib/server/rate-limit/limit-policy";
import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";
import { ro } from "../../support/romanian-content.e2e";
import {
  bucketKeyOfTheRun,
  removeCountersOf,
  removeCountersOfTheRun,
} from "./e2e-rate-limit-run";
import { deleteMintedDesigns } from "./minted-designs";
import { expectEditorReady } from "./qa-8d-review";
import { press } from "./qa-m7c-c1-s3-back";
import type { ProductionPolicyServer } from "./production-policy-server";
import {
  generateKitchen,
  postPreset,
  readStaffLibrary,
  type PresetsWorld,
} from "./staff-presets-fixtures";
import { SESSION_COOKIE_NAME } from "./staff-session";
import {
  plantStaffWorld,
  type StaffWorld,
  type WorldMember,
} from "./staff-world";

const CREATED = 201;
const REFUSED = 429;
const FORBIDDEN = 403;
const MINT_LIMIT_CODE = "MINT_LIMIT_REACHED";
const PRESET_LIMIT_CODE = "PRESET_LIMIT_REACHED";
/** Past twenty by five, the figure a person doing a day's work could reach. */
const STAFF_MINTS_EACH = MINT_DAILY_FIGURE + 5;
/** More than the lapses allowed, so an exemption lost once the bucket is full still fails. */
const STAFF_MINTS_PAST_A_FULL_BUCKET = 4;
const MOST_LAPSED_LOOKUPS = 3;
/** The line `limitExemptionOf` logs, once per process and cause, when its lookup lapses or fails. */
const LAPSED_LOOKUP_LINE = /session-read[\s\S]{0,80}unavailable/;
const SEEDING_BATCH = 11;
const HUE = 80;

// ---------------------------------------------------------------------------------------------------------------------
// Staff mint past the customer's cap
// ---------------------------------------------------------------------------------------------------------------------

interface MintAnswer {
  readonly status: number;
  readonly code: string | undefined;
  readonly designId: string | undefined;
}

/** `POST /api/designs` on `server`, as a person at the given session (or none) makes it: same-origin, since a cross-site
 *  request is never exempt. */
async function mintOn(
  server: ProductionPolicyServer,
  options: { readonly as?: WorldMember; readonly site?: string } = {},
): Promise<MintAnswer> {
  const headers: Record<string, string> = {
    "sec-fetch-site": options.site ?? "same-origin",
  };
  if (options.as !== undefined) {
    headers.cookie = `${SESSION_COOKIE_NAME}=${options.as.cookieValue}`;
  }
  const response = await fetch(`${server.origin}/api/designs`, {
    method: "POST",
    headers,
  });
  const body = (await response.json()) as { id?: string; code?: string };
  return { status: response.status, code: body.code, designId: body.id };
}

async function mintTimes(
  server: ProductionPolicyServer,
  times: number,
  options: { readonly as?: WorldMember } = {},
): Promise<MintAnswer[]> {
  const answers: MintAnswer[] = [];
  for (let mint = 0; mint < times; mint += 1) {
    answers.push(await mintOn(server, options));
  }
  return answers;
}

export interface MintExemptionWorld {
  readonly staff: StaffWorld;
  readonly designIds: string[];
}

export async function plantMintExemptionWorld(): Promise<MintExemptionWorld> {
  return { staff: await plantStaffWorld(), designIds: [] };
}

/** Deletes the designs first (an account row waits for them), then the world; answers what is left. */
export async function removeMintExemptionWorld(
  world: MintExemptionWorld,
): Promise<StaffFixtureCounts> {
  await deleteMintedDesigns(world.designIds);
  await removeStaffFixturesForTests(world.staff.marker);
  return countStaffFixturesForTests(world.staff.marker);
}

export async function expectStaffMintPastTheCustomerCap(
  server: ProductionPolicyServer,
  world: MintExemptionWorld,
): Promise<void> {
  const { operator, administrator, client } = world.staff;
  const record = (answers: readonly MintAnswer[]): void => {
    for (const { designId } of answers) {
      if (designId !== undefined) world.designIds.push(designId);
    }
  };

  const operatorMints = await mintTimes(server, STAFF_MINTS_EACH, {
    as: operator,
  });
  const administratorMints = await mintTimes(server, STAFF_MINTS_EACH, {
    as: administrator,
  });
  record([...operatorMints, ...administratorMints]);
  expect(
    [...operatorMints, ...administratorMints].map((mint) => mint.status),
    "every staff mint is allowed, past the customer's twenty",
  ).toEqual(new Array<number>(2 * STAFF_MINTS_EACH).fill(CREATED));
  await clearLapsedStaffLookups(server);

  // A customer who comes after still has all twenty: nothing the staff made was counted against them.
  const anonymousMints = await mintTimes(server, MINT_DAILY_FIGURE / 2);
  const clientMints = await mintTimes(server, MINT_DAILY_FIGURE / 2, {
    as: client,
  });
  record([...anonymousMints, ...clientMints]);
  expect(
    [...anonymousMints, ...clientMints].map((mint) => mint.status),
    "the customer's twenty are all there",
  ).toEqual(new Array<number>(MINT_DAILY_FIGURE).fill(CREATED));

  const clientRefused = await mintOn(server, { as: client });
  expect(clientRefused.status, "a signed-in client has no exemption").toBe(
    REFUSED,
  );
  expect(clientRefused.code).toBe(MINT_LIMIT_CODE);
  const anonymousRefused = await mintOn(server);
  expect(anonymousRefused.status).toBe(REFUSED);

  const staffCrossSite = await mintOn(server, {
    as: operator,
    site: "cross-site",
  });
  expect(
    staffCrossSite.status,
    "a cross-site request is refused outright, whoever sends it, and never reaches the limiter",
  ).toBe(FORBIDDEN);
  const staffAgain = await mintTimes(server, STAFF_MINTS_PAST_A_FULL_BUCKET, {
    as: administrator,
  });
  record(staffAgain);
  const countedAgain = staffAgain.filter(({ status }) => status !== CREATED);
  expect(
    countedAgain.map(({ status }) => status),
    "a staff mint is only ever refused by the limiter",
  ).toEqual(new Array<number>(countedAgain.length).fill(REFUSED));
  expectLapsesTheServerReported(server, countedAgain.length);

  const counted = await removeCountersOfTheRun(server.secret, MINT_POLICY_NAME);
  expect(
    counted.mintsCounted,
    "only the customer's twenty, the two refusals and the reported lapses were counted",
  ).toBe(MINT_DAILY_FIGURE + 2 + countedAgain.length);
}

/**
 * The exemption lookup has 250 ms and fails toward limiting (ADR 0187 decision 3), so on a loaded machine a staff mint
 * can be counted in the customer's bucket. Those hits are removed here, and only when the server reported a lapse.
 */
async function clearLapsedStaffLookups(
  server: ProductionPolicyServer,
): Promise<void> {
  const { hitsCounted } = await removeCountersOf(
    server.secret,
    MINT_POLICY_NAME,
  );
  expectLapsesTheServerReported(server, hitsCounted);
}

function expectLapsesTheServerReported(
  server: ProductionPolicyServer,
  lapses: number,
): void {
  if (lapses === 0) return;
  expect(
    lapses,
    "staff mints are uncounted but for a rare lapsed lookup",
  ).toBeLessThanOrEqual(MOST_LAPSED_LOOKUPS);
  expect(
    server.output(),
    "a counted staff mint is a lookup the server reported as unavailable",
  ).toMatch(LAPSED_LOOKUP_LINE);
}

/**
 * One mint by a visitor on the suite's own server, which the run's teardown counts. The mints above are counted under the
 * second server's secret, and the teardown fails a run that wrote designs and found no counter of its own, so a file
 * whose every mint is on another server keeps one here (as `mint-limit-production-policy.e2e.spec.ts` does).
 */
export async function mintOnTheSuitesOwnServer(
  request: APIRequestContext,
  world: MintExemptionWorld,
): Promise<void> {
  const response = await request.post("/api/designs", {
    headers: { "sec-fetch-site": "same-origin" },
  });
  const body = (await response.json()) as { id?: string };
  if (body.id !== undefined) world.designIds.push(body.id);
  expect(response.status()).toBe(CREATED);
}

// ---------------------------------------------------------------------------------------------------------------------
// The 101st preset save in a day
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Sets this server's preset-creation counter to the figure less one, on the key and the window the server counts under,
 * so the next save is the 100th of the day.
 */
async function seedTheDaysCountToOneBelowTheFigure(
  server: ProductionPolicyServer,
): Promise<void> {
  const store = new NeonRateLimitStore(
    openScopedExecutor(LEMNARIA_ORGANIZATION_ID, resolveTestDatabaseUrl()),
  );
  const bucket = {
    key: bucketKeyOfTheRun(server.secret, PRESET_CREATION_POLICY.name),
    window: chisinauDayOf(new Date()),
  };
  const seeded = PRESET_CREATIONS_PER_DAY_FIGURE - 1;
  for (let done = 0; done < seeded; done += SEEDING_BATCH) {
    const batch = Math.min(SEEDING_BATCH, seeded - done);
    await Promise.all(
      Array.from({ length: batch }, () => store.recordHits([bucket])),
    );
  }
}

export async function expectThe101stPresetSaveRefused(
  page: Page,
  server: ProductionPolicyServer,
  world: PresetsWorld,
): Promise<void> {
  const { marker } = world.signedIn;
  const hundredth = `${marker} centul`;
  const hundredFirst = `${marker} o suta una`;
  const hundredSecond = `${marker} o suta doua`;

  const designId = await generateKitchen(page, world, server.origin);
  await expectEditorReady(page);
  await seedTheDaysCountToOneBelowTheFigure(server);

  const saved = await saveByTheDialog(page, designId, hundredth);
  expect(saved, "the 100th save of the day is stored").toBe(CREATED);
  await expect(page.getByTestId("save-as-preset-status")).toHaveText(
    ro.presetSave.saved,
  );
  await expect(page.getByTestId("save-as-preset-dialog")).toBeHidden();

  const refused = await saveByTheDialog(page, designId, hundredFirst);
  expect(refused, "the 101st is refused").toBe(REFUSED);
  await expect(page.getByTestId("save-as-preset-status")).toHaveText(
    ro.presetSave.refusal.presetLimit,
  );
  await expect(
    page.getByTestId("save-as-preset-dialog"),
    "the refusal keeps the dialog open, with the name still in it",
  ).toBeVisible();
  await expect(page.getByTestId("save-as-preset-name")).toHaveValue(
    hundredFirst,
  );

  const again = await postPreset(page, {
    origin: server.origin,
    designId,
    name: hundredSecond,
    hue: HUE,
  });
  expect(again.status, "and so is the 102nd").toBe(REFUSED);
  expect(again.body.code).toBe(PRESET_LIMIT_CODE);
  expect(
    Number(again.retryAfter),
    "the refusal says how long until the day turns",
  ).toBeGreaterThanOrEqual(1);

  const library = await readStaffLibrary(page, server.origin);
  const stored = library
    .map((preset) => preset.typedName)
    .filter((name) => name?.startsWith(marker) === true);
  expect(stored, "only the 100th save stored a preset").toEqual([hundredth]);

  const counted = await removeCountersOf(
    server.secret,
    PRESET_CREATION_POLICY.name,
  );
  expect(
    counted.hitsCounted,
    "the 99 seeded hits and the three real ones are under the key the server counts under",
  ).toBe(PRESET_CREATIONS_PER_DAY_FIGURE - 1 + 3);
}

/** The dialog opened if it is not, `name` typed and "Salvează" pressed: the status the route answered that one press with.
 *  The body is not read here, since the dialog's own line and the route's answer to a plain request say the rest. */
async function saveByTheDialog(
  page: Page,
  designId: string,
  name: string,
): Promise<number> {
  const open = page.getByTestId("save-as-preset");
  if (!(await page.getByTestId("save-as-preset-dialog").isVisible())) {
    await expect(open).toBeVisible();
    await press(page, open);
  }
  await expect(page.getByTestId("save-as-preset-dialog")).toBeVisible();
  await page.getByTestId("save-as-preset-name").fill(name);
  const confirm = page.getByTestId("save-as-preset-confirm");
  await expect(confirm).toBeEnabled();
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === `/api/designs/${designId}/preset`,
  );
  await press(page, confirm);
  return (await answered).status();
}
