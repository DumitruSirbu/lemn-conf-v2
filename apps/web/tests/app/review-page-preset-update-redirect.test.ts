// A preset manager who opens the review page of a working copy is sent to the editor;
// every other asker gets the review.
import { isValidElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { aDesignId, type SeededSession } from "../support/account-world";
import {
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

const framework = vi.hoisted(() => ({
  redirect: vi.fn((address: string) => {
    throw new Error(`NEXT_REDIRECT:${address}`);
  }),
  hydrateAndReview: vi.fn(() => null),
}));

// The refusal screen imports navigation helpers that read more of this module than `redirect`.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: framework.redirect,
}));
vi.mock("@/app/d/[id]/review/hydrate-and-review", () => ({
  HydrateAndReview: framework.hydrateAndReview,
}));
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

const { default: ReviewPage } = await import(
  "@/app/[locale]/d/[id]/review/page"
);

let presetWorld: StaffPresetWorld;

beforeEach(() => {
  presetWorld = freshDesignPageWorld();
  framework.redirect.mockClear();
});

function openReview(
  designId: string,
  session: SeededSession | undefined,
  locale = "ro",
) {
  return asRequest({ session: session?.value }, () =>
    ReviewPage({ params: Promise.resolve({ locale, id: designId }) }),
  );
}

describe("the review page of a preset's working copy", () => {
  it("sends a confirmed administrator on to the editor, in the page's own locale", async () => {
    const { session } = await signedInAdministrator();
    const copy = await plantWorkingCopyOf(plantPresetOf().id, session);

    await expect(openReview(copy.id, session, "ru")).rejects.toThrow(
      `NEXT_REDIRECT:/ru/d/${copy.id}`,
    );
  });

  it("falls back to the default locale for a locale the app does not route", async () => {
    const { session } = await signedInAdministrator();
    const copy = await plantWorkingCopyOf(plantPresetOf().id, session);

    await expect(openReview(copy.id, session, "xx")).rejects.toThrow(
      `NEXT_REDIRECT:/ro/d/${copy.id}`,
    );
  });

  it("still shows the review to every other asker of a bound design, and reads no binding for them", async () => {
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
      const page = withoutPriceBook(await openReview(copy.id, asker));
      expect(isValidElement(page) && page.type).toBe(
        framework.hydrateAndReview,
      );
    }

    expect(framework.redirect).not.toHaveBeenCalled();
    expect(presetWorld.calls).toEqual([]);
  });

  it("still shows the review of an administrator's own unbound design", async () => {
    const { session } = await signedInAdministrator();

    const page = withoutPriceBook(await openReview(aDesignId(), session));

    expect(isValidElement(page) && page.type).toBe(framework.hydrateAndReview);
    expect(framework.redirect).not.toHaveBeenCalled();
  });

  it("shows the review, not a redirect, when the binding cannot be read", async () => {
    const { session } = await signedInAdministrator();
    const copy = await plantWorkingCopyOf(plantPresetOf().id, session);
    presetWorld.failWith = new Error("the binding read failed");

    const page = withoutPriceBook(await openReview(copy.id, session));

    expect(isValidElement(page) && page.type).toBe(framework.hydrateAndReview);
  });

  it("reads no binding, and does not redirect, for a design the request may not see", async () => {
    const { session } = await signedInAdministrator();
    const copy = await plantWorkingCopyOf(plantPresetOf().id, session);
    loadOwned.mockResolvedValue({ kind: "none" });
    presetWorld.calls.length = 0;

    await openReview(copy.id, session);

    expect(framework.redirect).not.toHaveBeenCalled();
    expect(presetWorld.calls).toEqual([]);
  });
});
