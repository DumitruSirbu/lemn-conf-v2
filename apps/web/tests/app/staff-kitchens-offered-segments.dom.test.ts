// @vitest-environment happy-dom
//
// The kitchens page's segment choice by organization kind: the real gate over an organization-aware world, and the
// screen the page returns drawn with its own props.
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type { FakeOrganization, OrganizationId } from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import { act, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { resetStaffSessionExpiryForTests } from "@/staff/staff-session-expiry";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { countingDirectory } from "../lib/server/organization/directory-for-tests";
import {
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
} from "../support/account-world";
import { flushPromises } from "../support/render-hook";
import {
  allIn,
  mountInCatalogue,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";
import { installStaffKitchensServer } from "../support/staff-kitchens-wire";

const framework = vi.hoisted(() => ({ cookie: "" }));

vi.mock("next/server", () => ({ connection: () => Promise.resolve() }));
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const [cookieName, value] = framework.cookie.split("=");
        return cookieName === name && value !== undefined
          ? { name, value }
          : undefined;
      },
    }),
}));
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);
vi.mock("@/price-dashboard/publish-source", () => ({
  readPendingPriceCount: () => Promise.resolve(0),
}));

const { default: StaffKitchensPage } = await import(
  "../../src/app/[locale]/staff/kitchens/page"
);
const { readStaffPage } = await import("@/lib/server/staff/staff-page");

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const SEGMENT_KEYS = {
  sent: "segmentSent",
  drafts: "segmentDrafts",
  all: "segmentAll",
} as const;

function organization(
  id: number,
  slug: string,
  kind: "consumer" | "manufacturer",
): FakeOrganization {
  return {
    id: id as OrganizationId,
    slug,
    kind,
    displayName: slug,
    status: "active",
    isFallbackForUnmappedHosts: false,
  };
}

const ORGANIZATIONS = {
  consumer: {
    ...organization(1, "platform", "consumer"),
    host: "platform.example",
    offered: [] as const,
  },
  manufacturer: {
    ...organization(7, "workshop", "manufacturer"),
    host: "workshop.example",
    offered: ["sent", "drafts", "all"] as const,
  },
};

const CASES = (["consumer", "manufacturer"] as const).flatMap((kind) =>
  (["operator", "administrator"] as const).flatMap((role) =>
    (["ro", "ru"] as const).map((locale) => ({ kind, role, locale })),
  ),
);

let screen: MountedScreen | undefined;

function directoryOfBoth() {
  const { consumer, manufacturer } = ORGANIZATIONS;
  return countingDirectory(
    new FakeOrganizationDirectory({
      organizations: [consumer, manufacturer],
      domains: [consumer, manufacturer].map(({ host, id }) => ({
        host,
        organizationId: id,
      })),
    }),
  );
}

async function signIn(
  kind: keyof typeof ORGANIZATIONS,
  role: "operator" | "administrator",
): Promise<void> {
  const { id, host } = ORGANIZATIONS[kind];
  const world = freshOrganizationAwareAccountWorld([id]);
  const account = await seedSignedInAccountOf(id, `${role}@example.test`);
  world.storesOf(id).accounts.setRoleOf(account.accountId, role);
  framework.cookie = account.cookie;
  serveRequestsFrom(host);
}

function wordsOf(locale: TestLocale) {
  return createTranslator({
    locale,
    messages: CATALOGUES[locale] as typeof roMessages,
    namespace: "staffKitchens",
  });
}

beforeEach(() => {
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  installStaffKitchensServer();
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("the segments of the kitchens page", () => {
  it.each(CASES)(
    "offers a $kind organization's $role its own segments in $locale",
    async ({ kind, role, locale }) => {
      await signIn(kind, role);
      useOrganizationDirectory(directoryOfBoth());

      const page = (await StaffKitchensPage({
        params: Promise.resolve({ locale }),
      })) as ReactElement;
      screen = mountInCatalogue(page, locale);
      await act(() => flushPromises(2));

      const words = wordsOf(locale);
      const labels = allIn<HTMLInputElement>(
        screen.container,
        'input[type="radio"]',
      ).map((radio) => radio.closest("label")?.textContent);
      expect(labels).toEqual(
        ORGANIZATIONS[kind].offered.map((segment) =>
          words(SEGMENT_KEYS[segment]),
        ),
      );
      const isChoosing = kind === "manufacturer";
      expect(screen.container.querySelector("fieldset") !== null).toBe(
        isChoosing,
      );
      for (const key of ["filterSegment", SEGMENT_KEYS.drafts] as const) {
        expect(screen.container.textContent.includes(words(key))).toBe(
          isChoosing,
        );
      }
    },
  );

  it.each(CASES.filter(({ kind }) => kind === "consumer"))(
    "lets the consumer's $role filter by status in $locale, over the sent kitchens",
    async ({ kind, role, locale }) => {
      await signIn(kind, role);
      useOrganizationDirectory(directoryOfBoth());
      const server = installStaffKitchensServer();
      const page = (await StaffKitchensPage({
        params: Promise.resolve({ locale }),
      })) as ReactElement;
      screen = mountInCatalogue(page, locale);
      await act(() => flushPromises(2));
      const select = screen.container.querySelector("select");
      if (select === null) throw new Error("no status select");

      expect(select.disabled).toBe(false);
      expect(screen.container.textContent).not.toContain(
        wordsOf(locale)("statusOnlyForSent"),
      );
      const [, status] = [...select.options].map(({ value }) => value);
      act(() => {
        select.value = status ?? "";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await act(() => flushPromises(2));

      const asked = server.requests.at(-1)?.url.searchParams;
      expect(status).toBeTruthy();
      expect([asked?.get("segment"), asked?.get("status")]).toEqual([
        "sent",
        status,
      ]);
    },
  );

  it.each(["consumer", "manufacturer"] as const)(
    "asks the directory for a %s no more often than the gate does",
    async (kind) => {
      await signIn(kind, "administrator");
      const ofTheGate = directoryOfBoth();
      useOrganizationDirectory(ofTheGate);
      await readStaffPage({ locale: "ro", page: "kitchens" });
      const ofThePage = directoryOfBoth();
      useOrganizationDirectory(ofThePage);

      await StaffKitchensPage({ params: Promise.resolve({ locale: "ro" }) });

      expect(ofThePage.askedHosts).toEqual(ofTheGate.askedHosts);
      expect(ofThePage.askedHosts.length).toBeGreaterThan(0);
    },
  );
});
