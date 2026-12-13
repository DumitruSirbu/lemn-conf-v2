import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";

import { ACME } from "../organization/directory-for-tests";
import {
  DRIVER_FAILURE_MARKER,
  captureConsole,
  currentAccountWorld,
  freshAccountWorld,
  type SeededSession,
} from "../../../support/account-world";
import {
  freshDesignTable,
  plantPresetOf,
  plantWorkingCopyOf,
} from "../../../support/preset-update-world";
import {
  freshStaffPresetWorld,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import { signedInAs } from "../../../support/staff-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () =>
  import("../../../support/staff-preset-world").then((world) =>
    world.staffPresetStoreModule(),
  ),
);

const { presetUpdateCandidateOf } = await import(
  "@/lib/server/preset/preset-update-candidate"
);

// Whether the design page may draw update mode from the first frame: a session holding `preset.manage` on a confirmed
// address, and a binding naming a live preset. Every refusal is asked beside the administrator's yes in the same test.

let presetWorld: StaffPresetWorld;
let signedInCount = 0;

beforeEach(() => {
  freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  freshDesignTable();
  captureConsole();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** The organization the page resolved and passed down; the world answers for whoever asks, so it names no store. */
const ORGANIZATION = ACME.id;

type Role = "client" | "operator" | "administrator";

async function signedIn(role: Role, isVerified = true): Promise<SeededSession> {
  signedInCount += 1;
  const email = `${role}-${String(signedInCount)}@example.test`;
  return (
    await signedInAs(isVerified ? { role } : { role, isVerified: false }, email)
  ).session;
}

function cookiesOf(session: SeededSession | undefined) {
  return {
    get: (name: string) =>
      session !== undefined && name === SESSION_COOKIE_NAME
        ? { value: session.value }
        : undefined,
  };
}

describe("presetUpdateCandidateOf", () => {
  it("is true for a confirmed administrator on a design bound to a live preset", async () => {
    const administrator = await signedIn("administrator");
    const copy = await plantWorkingCopyOf(plantPresetOf().id, administrator);

    const isCandidate = await presetUpdateCandidateOf({
      designId: copy.id,
      organization: ORGANIZATION,
      cookies: cookiesOf(administrator),
    });

    expect(isCandidate).toBe(true);
  });

  it("is false for a bound design, and reads no binding, when the session is not a confirmed preset manager", async () => {
    const administrator = await signedIn("administrator");
    const copy = await plantWorkingCopyOf(plantPresetOf().id, administrator);
    const askers: readonly (readonly [string, SeededSession | undefined])[] = [
      ["a visitor", undefined],
      ["a client", await signedIn("client")],
      ["an operator", await signedIn("operator")],
      [
        "an administrator whose address is not confirmed",
        await signedIn("administrator", false),
      ],
    ];
    presetWorld.calls.length = 0;

    for (const [, session] of askers) {
      expect(
        await presetUpdateCandidateOf({
          designId: copy.id,
          organization: ORGANIZATION,
          cookies: cookiesOf(session),
        }),
      ).toBe(false);
    }

    expect(presetWorld.calls).toEqual([]);
  });

  it("is false for an administrator on a design that is bound to no preset", async () => {
    const administrator = await signedIn("administrator");
    const unboundId = "unbound-design-000000A";

    const isCandidate = await presetUpdateCandidateOf({
      designId: unboundId,
      organization: ORGANIZATION,
      cookies: cookiesOf(administrator),
    });

    expect(isCandidate).toBe(false);
    expect(presetWorld.calls).toEqual(["store.bindingOf"]);
  });

  it("is false for a binding to a deleted preset", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, administrator);
    presetWorld.fake.unplant(preset.id);

    const isCandidate = await presetUpdateCandidateOf({
      designId: copy.id,
      organization: ORGANIZATION,
      cookies: cookiesOf(administrator),
    });

    expect(isCandidate).toBe(false);
  });

  it("is false and reads no binding when the session store is down", async () => {
    const administrator = await signedIn("administrator");
    const copy = await plantWorkingCopyOf(plantPresetOf().id, administrator);
    currentAccountWorld().failOn("sessions.findLive");
    presetWorld.calls.length = 0;

    const isCandidate = await presetUpdateCandidateOf({
      designId: copy.id,
      organization: ORGANIZATION,
      cookies: cookiesOf(administrator),
    });

    expect(isCandidate).toBe(false);
    expect(presetWorld.calls).toEqual([]);
  });

  it("is false, without throwing, when the binding read fails", async () => {
    const administrator = await signedIn("administrator");
    const copy = await plantWorkingCopyOf(plantPresetOf().id, administrator);
    presetWorld.failWith = new Error(DRIVER_FAILURE_MARKER);

    const isCandidate = await presetUpdateCandidateOf({
      designId: copy.id,
      organization: ORGANIZATION,
      cookies: cookiesOf(administrator),
    });

    expect(isCandidate).toBe(false);
  });
});
