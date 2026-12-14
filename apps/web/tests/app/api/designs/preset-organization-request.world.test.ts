import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  POST as savePreset,
  PUT as updatePreset,
} from "@/app/api/designs/[id]/preset/route";
import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import { readSessionFailingClosed } from "@/lib/server/preset/preset-authoring-policy";
import { presetUpdateCandidateOf } from "@/lib/server/preset/preset-update-candidate";
import { presetToUpdateOf } from "@/lib/server/preset/preset-update-target";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  endPresetWorld,
  presetWorld,
  saveParams,
  saveRequest,
  sessionCookieOfRole,
  startPresetWorld,
} from "../../../support/preset-exemption-world";
import { DESIGN_ID } from "../../../support/design-routes-world";
import { serveRequestsFrom } from "../../../support/request-world";

/**
 * W6b-5, the request-level arm: within one request, every preset store a call reaches is the store of the organization
 * the request's `Host` names, whichever organization asked before it. The save-preset route, `presetToUpdateOf` and
 * `presetUpdateCandidateOf` are the real ones; the stores are the persistence package's fakes (the repository over one
 * shared database) and a recording staff store holding one binding per organization. `TRUSTED_HOST_SOURCE=host`, with
 * Acme and Beta mapped.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoriesModule(),
  ),
);
vi.mock("@/lib/server/preset/preset-repository-instance", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoryInstanceModule(),
  ),
);

const staffStores = vi.hoisted(() => ({
  asked: [] as number[],
  bound: new Map<number, { designId: string; presetId: string }>(),
  content: undefined as unknown,
  replacedIn: [] as number[],
}));

vi.mock("@/lib/server/staff/staff-preset-store-instance", () => ({
  getStaffPresetStore: (organization: number) => {
    staffStores.asked.push(organization);
    const binding = staffStores.bound.get(organization);
    return {
      bindingOf: (designId: string) =>
        Promise.resolve(
          binding?.designId === designId
            ? { kind: "bound", presetId: binding.presetId }
            : { kind: "none" },
        ),
      replaceContent: () => {
        staffStores.replacedIn.push(organization);
        return Promise.resolve({ kind: "replaced", revision: 4 });
      },
      loadLiveContent: (presetId: string) =>
        Promise.resolve(
          binding?.presetId === presetId
            ? { kind: "found", content: staffStores.content }
            : { kind: "none" },
        ),
    };
  },
}));

const ACME_ID = ACME.id;
const BETA_ID = BETA.id;
const ACME_PRESET_ID = "preset-held-by-acme";
const BETA_PRESET_ID = "preset-held-by-beta";

beforeEach(() => {
  startPresetWorld();
  staffStores.asked.length = 0;
  staffStores.replacedIn.length = 0;
  staffStores.bound.clear();
  staffStores.bound.set(ACME_ID, {
    designId: DESIGN_ID,
    presetId: ACME_PRESET_ID,
  });
  staffStores.bound.set(BETA_ID, {
    designId: "a-design-bound-in-beta-only",
    presetId: BETA_PRESET_ID,
  });
  staffStores.content = {
    position: 1,
    contentRevision: 3,
    design: KITCHEN_L_DESIGN,
  };
});

afterEach(endPresetWorld);

async function saveOn(host: string, cookie: string): Promise<Response> {
  serveRequestsFrom(host);
  return savePreset(saveRequest({ cookie }), saveParams());
}

describe("the save-preset route", () => {
  it("stores a save in the organization of the request's host and in no other", async () => {
    const cookie = await sessionCookieOfRole("administrator");

    const onAcme = await saveOn(ACME_HOST, cookie);
    const afterAcme = organizationsOfStoredPresets();
    const onBeta = await saveOn(BETA_HOST, cookie);

    expect([onAcme.status, onBeta.status]).toEqual([201, 201]);
    expect(afterAcme).toEqual([ACME_ID]);
    expect(organizationsOfStoredPresets()).toEqual([ACME_ID, BETA_ID]);
  });
});

async function updateOn(host: string, cookie: string): Promise<Response> {
  serveRequestsFrom(host);
  const post = saveRequest({ cookie, fields: { expectedContentRevision: 3 } });
  const put = new NextRequest(post.url, {
    method: "PUT",
    headers: post.headers,
    body: await post.text(),
  });
  return updatePreset(put, saveParams());
}

describe("the update half of the save-preset route", () => {
  it("replaces the content in the store of the request's organization, and finds no binding in another's", async () => {
    const cookie = await sessionCookieOfRole("administrator");

    const onAcme = await updateOn(ACME_HOST, cookie);
    const replacedAfterAcme = [...staffStores.replacedIn];
    const askedOnAcme = [...staffStores.asked];
    staffStores.asked.length = 0;
    const onBeta = await updateOn(BETA_HOST, cookie);

    expect(onAcme.status).toBe(200);
    expect(replacedAfterAcme).toEqual([ACME_ID]);
    expect(new Set(askedOnAcme)).toEqual(new Set([ACME_ID]));
    expect(onBeta.status).toBe(404);
    expect(staffStores.replacedIn).toEqual([ACME_ID]);
    expect(new Set(staffStores.asked)).toEqual(new Set([BETA_ID]));
  });
});

/** The organization of every stored row, oldest first: a save that went to the wrong organization shows here. */
function organizationsOfStoredPresets(): OrganizationId[] {
  return presetWorld.tables
    .rawRows()
    .map(({ organizationId }) => organizationId);
}

function cookiesOf(pair: string) {
  const separator = pair.indexOf("=");
  const name = pair.slice(0, separator);
  const value = pair.slice(separator + 1);
  return {
    get: (asked: string) => (asked === name ? { value } : undefined),
  };
}

describe("presetToUpdateOf and presetUpdateCandidateOf", () => {
  it("read the binding of the organization their caller passes", async () => {
    const pair = await sessionCookieOfRole("administrator");
    expect(pair.startsWith(`${SESSION_COOKIE_NAME}=`)).toBe(true);
    const session = await readSessionFailingClosed(
      { cookies: cookiesOf(pair) },
      ACME_ID,
    );

    const candidateOnAcme = await candidateIn(ACME_ID, pair);
    const targetOnAcme = await targetIn(ACME_ID, session);
    const candidateOnBeta = await candidateIn(BETA_ID, pair);
    const targetOnBeta = await targetIn(BETA_ID, session);

    expect(candidateOnAcme).toBe(true);
    expect(targetOnAcme).toMatchObject({ id: ACME_PRESET_ID });
    expect(candidateOnBeta).toBe(false);
    expect(targetOnBeta).toBeNull();
  });

  it("ask the store of that organization for every call, the binding and the content alike", async () => {
    const pair = await sessionCookieOfRole("administrator");
    const session = await readSessionFailingClosed(
      { cookies: cookiesOf(pair) },
      ACME_ID,
    );

    await targetIn(ACME_ID, session);
    const askedOnAcme = [...staffStores.asked];
    staffStores.asked.length = 0;
    await targetIn(BETA_ID, session);

    expect(askedOnAcme).toEqual([ACME_ID, ACME_ID]);
    expect(staffStores.asked).toEqual([BETA_ID]);
  });
});

function candidateIn(
  organization: OrganizationId,
  pair: string,
): Promise<boolean> {
  return presetUpdateCandidateOf({
    designId: DESIGN_ID,
    organization,
    cookies: cookiesOf(pair),
  });
}

function targetIn(
  organization: OrganizationId,
  session: Awaited<ReturnType<typeof readSessionFailingClosed>>,
): Promise<unknown> {
  return presetToUpdateOf({
    organization,
    designId: DESIGN_ID,
    design: KITCHEN_L_DESIGN,
    session,
  });
}
