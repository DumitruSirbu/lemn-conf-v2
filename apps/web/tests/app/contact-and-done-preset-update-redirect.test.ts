// The contact and done pages send a preset manager's working copy to the editor before reading the contact store;
// every other asker gets the page as before.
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
  hydrateAndContact: vi.fn(() => null),
  hydrateAndDone: vi.fn(() => null),
  readSentReference: vi.fn(() => Promise.resolve({ kind: "none" })),
}));

// The refusal screen imports navigation helpers that read more of this module than `redirect`.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: framework.redirect,
}));
vi.mock("@/app/d/[id]/contact/hydrate-and-contact", () => ({
  HydrateAndContact: framework.hydrateAndContact,
}));
vi.mock("@/app/d/[id]/done/hydrate-and-done", () => ({
  HydrateAndDone: framework.hydrateAndDone,
}));
vi.mock("@/lib/server/contact/sent-reference", () => ({
  CONTACT_PAGE_READ_DEADLINE_MS: 1000,
  readSentReference: framework.readSentReference,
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

const [{ default: ContactPage }, { default: DonePage }] = await Promise.all([
  import("@/app/[locale]/d/[id]/contact/page"),
  import("@/app/[locale]/d/[id]/done/page"),
]);

const PAGES = [
  ["contact", ContactPage, framework.hydrateAndContact],
  ["done", DonePage, framework.hydrateAndDone],
] as const;

let presetWorld: StaffPresetWorld;

beforeEach(() => {
  presetWorld = freshDesignPageWorld();
  framework.redirect.mockClear();
  framework.readSentReference.mockClear();
});

describe.each(PAGES)(
  "the %s page of a preset's working copy",
  (_name, Page, screen) => {
    function open(
      designId: string,
      session: SeededSession | undefined,
      locale = "ro",
    ) {
      return asRequest({ session: session?.value }, () =>
        Page({ params: Promise.resolve({ locale, id: designId }) }),
      );
    }

    it("sends a confirmed administrator on to the editor, in the page's own locale, before reading the contact store", async () => {
      const { session } = await signedInAdministrator();
      const copy = await plantWorkingCopyOf(plantPresetOf().id, session);

      await expect(open(copy.id, session, "ru")).rejects.toThrow(
        `NEXT_REDIRECT:/ru/d/${copy.id}`,
      );
      expect(framework.readSentReference).not.toHaveBeenCalled();
    });

    it("falls back to the default locale for a locale the app does not route", async () => {
      const { session } = await signedInAdministrator();
      const copy = await plantWorkingCopyOf(plantPresetOf().id, session);

      await expect(open(copy.id, session, "xx")).rejects.toThrow(
        `NEXT_REDIRECT:/ro/d/${copy.id}`,
      );
    });

    it("still opens for every other asker of a bound design, and reads no binding for them", async () => {
      const { session } = await signedInAdministrator();
      const copy = await plantWorkingCopyOf(plantPresetOf().id, session);
      const askers: readonly (readonly [string, SeededSession | undefined])[] =
        [
          ["a visitor", undefined],
          ["a client", await signedInSessionOf({ role: "client" })],
          ["an operator", await signedInSessionOf({ role: "operator" })],
          [
            "an administrator whose address is not confirmed",
            await signedInSessionOf({
              role: "administrator",
              isVerified: false,
            }),
          ],
        ];
      presetWorld.calls.length = 0;

      for (const [, asker] of askers) {
        const page = withoutPriceBook(await open(copy.id, asker));
        expect(isValidElement(page) && page.type).toBe(screen);
      }

      expect(framework.redirect).not.toHaveBeenCalled();
      expect(presetWorld.calls).toEqual([]);
    });

    it("still opens for an administrator's own unbound design", async () => {
      const { session } = await signedInAdministrator();

      const page = withoutPriceBook(await open(aDesignId(), session));

      expect(isValidElement(page) && page.type).toBe(screen);
      expect(framework.redirect).not.toHaveBeenCalled();
    });

    it("reads no binding, and does not redirect, for a design the request may not see", async () => {
      const { session } = await signedInAdministrator();
      const copy = await plantWorkingCopyOf(plantPresetOf().id, session);
      loadOwned.mockResolvedValue({ kind: "none" });
      presetWorld.calls.length = 0;

      await open(copy.id, session);

      expect(framework.redirect).not.toHaveBeenCalled();
      expect(presetWorld.calls).toEqual([]);
    });
  },
);
