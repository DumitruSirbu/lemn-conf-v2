import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DRIVER_FAILURE_MARKER,
  aDesignId,
  type SeededSession,
} from "../support/account-world";
import {
  CANDIDATE_FRAME,
  PLAIN_FRAME,
  freshDesignPageWorld,
  loadOwned,
  signedInAdministrator,
  signedInSessionOf,
} from "../support/design-page-first-frame";
import {
  plantPresetOf,
  plantWorkingCopyOf,
} from "../support/preset-update-world";
import { withoutPriceBook } from "../support/price-book-wrapper";
import { asRequest } from "../support/request-cookies";
import type { StaffPresetWorld } from "../support/staff-preset-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () =>
  import("../support/staff-preset-world").then((world) =>
    world.staffPresetStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../support/design-page-first-frame").then((world) =>
    world.loadOwnedRepositoryModule(),
  ),
);
vi.mock("next/headers", () =>
  import("../support/request-cookies").then((world) =>
    world.requestCookiesModule(),
  ),
);
vi.mock("@/app/configurator/configure/configure-screen", () =>
  import("../support/design-page-first-frame").then((world) =>
    world.configureScreenProbeModule(),
  ),
);

const { default: DesignPage } = await import("@/app/[locale]/d/[id]/page");

// The first server frame offers update mode only to a confirmed preset manager on a design a binding names.

let presetWorld: StaffPresetWorld;

beforeEach(() => {
  presetWorld = freshDesignPageWorld();
});

function visitPage(designId: string, session: SeededSession | undefined) {
  return asRequest({ session: session?.value }, () =>
    DesignPage({ params: Promise.resolve({ locale: "ro", id: designId }) }),
  );
}

async function firstFrameOf(
  designId: string,
  session?: SeededSession,
): Promise<string> {
  return renderToStaticMarkup(
    withoutPriceBook(await visitPage(designId, session)),
  );
}

describe("the design page's first server frame", () => {
  it("draws update mode for a confirmed administrator on a design bound to a live preset", async () => {
    const { session } = await signedInAdministrator();
    const copy = await plantWorkingCopyOf(plantPresetOf().id, session);

    const frame = await firstFrameOf(copy.id, session);

    expect(frame).toBe(CANDIDATE_FRAME);
  });

  it("draws the plain editor, and asks no binding, for every other asker of a bound design", async () => {
    const { session } = await signedInAdministrator();
    const copy = await plantWorkingCopyOf(plantPresetOf().id, session);
    const askers: readonly (readonly [string, SeededSession | undefined])[] = [
      ["a visitor", undefined],
      ["a client", await signedInSessionOf({ role: "client" })],
      ["an operator", await signedInSessionOf({ role: "operator" })],
      [
        "an administrator whose address is not confirmed",
        await signedInSessionOf({ role: "administrator", isVerified: false }),
      ],
    ];
    presetWorld.calls.length = 0;

    for (const [, asker] of askers) {
      expect(await firstFrameOf(copy.id, asker)).toBe(PLAIN_FRAME);
    }

    expect(presetWorld.calls).toEqual([]);
  });

  it("draws the plain editor for an administrator's own unbound design", async () => {
    const { session } = await signedInAdministrator();

    const frame = await firstFrameOf(aDesignId(), session);

    expect(frame).toBe(PLAIN_FRAME);
    expect(presetWorld.calls).toEqual(["store.bindingOf"]);
  });

  it("still draws the editor, plain, when the binding cannot be read", async () => {
    const { session } = await signedInAdministrator();
    const copy = await plantWorkingCopyOf(plantPresetOf().id, session);
    presetWorld.failWith = new Error(DRIVER_FAILURE_MARKER);

    const frame = await firstFrameOf(copy.id, session);

    expect(frame).toBe(PLAIN_FRAME);
  });

  it("reads no binding for a design the request may not see", async () => {
    const { session } = await signedInAdministrator();
    const copy = await plantWorkingCopyOf(plantPresetOf().id, session);
    loadOwned.mockResolvedValue({ kind: "none" });
    presetWorld.calls.length = 0;

    await visitPage(copy.id, session);

    expect(presetWorld.calls).toEqual([]);
  });
});
