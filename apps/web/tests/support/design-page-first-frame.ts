import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { createElement } from "react";
import { vi } from "vitest";

import { usePresetUpdateCandidate } from "@/preset/preset-authoring-store";

import {
  captureConsole,
  freshAccountWorld,
  type SeededSession,
} from "./account-world";
import { freshDesignTable } from "./preset-update-world";
import {
  freshStaffPresetWorld,
  type StaffPresetWorld,
} from "./staff-preset-world";
import {
  signedInAs,
  type SignedInStaff,
  type StaffCaller,
} from "./staff-world";

// What the design page's first-frame tests share: a stand-in for the configure screen that prints the update-candidate
// hint it was handed, the page's repository double, and the worlds and signed-in accounts a page render reads.

export const STORED_REVISION = "3";

export const CANDIDATE_FRAME = '<span data-update-candidate="true"></span>';
export const PLAIN_FRAME = '<span data-update-candidate="false"></span>';

/** `loadOwned` of the repository the page reads its design through; `freshDesignPageWorld` makes it find a design. */
export const loadOwned = vi.fn();

/** The module `@/lib/server/repository` is mocked with. */
export function loadOwnedRepositoryModule() {
  return { getRepository: () => ({ loadOwned }) };
}

/** The module `@/app/configurator/configure/configure-screen` is mocked with. */
export function configureScreenProbeModule() {
  return {
    ConfigureScreen: () =>
      createElement("span", {
        "data-update-candidate": String(usePresetUpdateCandidate()),
      }),
  };
}

/** A target as `GET /api/designs/{id}` names it, with the picture address the server builds for it. */
export function presetTargetFor(id: string, contentRevision: number) {
  return {
    id,
    position: 1,
    contentRevision,
    thumbnailUrl: `/api/staff/presets/${id}/image?v=${String(contentRevision)}`,
  };
}

/** Call in `beforeEach`, after the instance modules are mocked. */
export function freshDesignPageWorld(): StaffPresetWorld {
  freshAccountWorld();
  const presetWorld = freshStaffPresetWorld();
  freshDesignTable();
  captureConsole();
  loadOwned.mockReset();
  loadOwned.mockResolvedValue({
    kind: "found",
    design: KITCHEN_L_DESIGN,
    revision: STORED_REVISION,
  });
  return presetWorld;
}

let signedInCount = 0;

/** A signed-in account of its own, so two in one test never share an address. */
export async function signedInStaff(
  caller: StaffCaller,
): Promise<SignedInStaff> {
  signedInCount += 1;
  return signedInAs(
    caller,
    `${caller.role}-${String(signedInCount)}@example.test`,
  );
}

export async function signedInAdministrator(): Promise<SignedInStaff> {
  return signedInStaff({ role: "administrator" });
}

export async function signedInSessionOf(
  caller: StaffCaller,
): Promise<SeededSession> {
  return (await signedInStaff(caller)).session;
}
