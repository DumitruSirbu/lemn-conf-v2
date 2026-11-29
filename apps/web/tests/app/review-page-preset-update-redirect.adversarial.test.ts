// The review redirect for a preset that is gone or only hidden, and for a locale segment nobody routes:
// it never leaves the app's own `/{locale}/d/{id}` path.
import { isValidElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type SeededSession } from "../support/account-world";
import {
  freshDesignPageWorld,
  signedInAdministrator,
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
  session: SeededSession,
  locale = "ro",
): Promise<unknown> {
  return asRequest({ session: session.value }, () =>
    ReviewPage({ params: Promise.resolve({ locale, id: designId }) }),
  );
}

async function redirectAddressOf(
  designId: string,
  session: SeededSession,
  locale: string,
): Promise<string> {
  const outcome = await openReview(designId, session, locale).then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(outcome instanceof Error)) {
    throw new Error("the review page did not redirect");
  }
  return outcome.message.replace("NEXT_REDIRECT:", "");
}

describe("the review page of a working copy whose preset is no longer live", () => {
  it("shows the review of a copy whose preset was deleted, and does not send the administrator to an editor with no target", async () => {
    const { session } = await signedInAdministrator();
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, session);
    presetWorld.fake.unplant(preset.id);

    const page = withoutPriceBook(await openReview(copy.id, session));

    expect(isValidElement(page) && page.type).toBe(framework.hydrateAndReview);
    expect(framework.redirect).not.toHaveBeenCalled();
  });

  it("still redirects for a hidden preset, which is live and updatable", async () => {
    const { session } = await signedInAdministrator();
    const preset = plantPresetOf(undefined, { status: "hidden" });
    const copy = await plantWorkingCopyOf(preset.id, session);

    await expect(openReview(copy.id, session)).rejects.toThrow(
      `NEXT_REDIRECT:/ro/d/${copy.id}`,
    );
  });
});

describe("the redirect never leaves the app's own editor path", () => {
  const HOSTILE_LOCALES = [
    "//evil.example",
    "https://evil.example",
    "https:",
    "%2F%2Fevil.example",
    "/\\evil.example",
    "ro/..",
    "ro/../../x",
    "..",
    "",
    " ro",
    "RO",
    "ro\n",
    "javascript:alert(1)",
    "constructor",
    "__proto__",
  ] as const;

  it.each(HOSTILE_LOCALES)(
    "answers the default locale's editor for the locale segment %j",
    async (locale) => {
      const { session } = await signedInAdministrator();
      const copy = await plantWorkingCopyOf(plantPresetOf().id, session);

      const address = await redirectAddressOf(copy.id, session, locale);

      expect(address).toBe(`/ro/d/${copy.id}`);
    },
  );

  it.each(["ro", "ru"])("keeps the routed locale %s", async (locale) => {
    const { session } = await signedInAdministrator();
    const copy = await plantWorkingCopyOf(plantPresetOf().id, session);

    expect(await redirectAddressOf(copy.id, session, locale)).toBe(
      `/${locale}/d/${copy.id}`,
    );
  });
});
