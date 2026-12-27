import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as route from "@/app/api/signup/availability/route";

import { countingDirectory } from "../lib/server/organization/directory-for-tests";
import { baselineDirectory } from "../support/signup-surface-baseline";
import { useOrganizationDirectory } from "../support/request-world";
import { currentSignUpWorld } from "../support/signup-store";
import {
  availabilityPost,
  stubSignUpSurfaceOn,
} from "../support/signup-surface-world";

/**
 * M23 W5-S3, plan section 12 W5-2: with the surface on, the availability route makes zero calls to the organization
 * directory and zero calls to the translation overlay's store, counted on fakes, whatever it answers. Its own reads are
 * the sign-up rows, the live names and the platform's counter, which the other tests of the route count.
 */

const overlayCalls = vi.hoisted(() => ({ methods: [] as string[] }));

vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore: () =>
    new Proxy(
      {},
      {
        get: (_target, method) => () => {
          overlayCalls.methods.push(String(method));
          return Promise.reject(new Error("the overlay was read"));
        },
      },
    ),
}));

let directory: ReturnType<typeof countingDirectory>;

beforeEach(() => {
  stubSignUpSurfaceOn();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  overlayCalls.methods.length = 0;
  directory = countingDirectory(baselineDirectory());
  useOrganizationDirectory(directory);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the availability route, with the surface on", () => {
  it.each([
    ["an available name", "freshname", 200],
    ["a taken name", "acme", 200],
    ["an invalid name", "A", 200],
    ["a reserved name", "admin", 200],
  ])(
    "asks no directory and reads no overlay for %s",
    async (_name, name, status) => {
      currentSignUpWorld().liveNames.slugs.add("acme");

      const answer = await route.POST(availabilityPost(name));

      expect(answer.status).toBe(status);
      expect(directory.askedHosts).toEqual([]);
      expect(overlayCalls.methods).toEqual([]);
    },
  );

  it("asks no directory and reads no overlay when it cannot answer, is refused or is not served", async () => {
    currentSignUpWorld().liveNames.holdsSlugOrHost = () =>
      Promise.reject(new Error("down"));
    const unanswerable = await route.POST(availabilityPost("freshname"));
    const crossSite = await route.POST(
      availabilityPost("freshname", {
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );
    const otherHost = await route.POST(
      availabilityPost("freshname", { host: "acme.tenants.example" }),
    );

    expect([unanswerable.status, crossSite.status, otherHost.status]).toEqual([
      503, 403, 404,
    ]);
    expect(directory.askedHosts).toEqual([]);
    expect(overlayCalls.methods).toEqual([]);
  });

  it("counts a read, so the counter in this test is not blind: the overlay store, asked, is recorded", async () => {
    const { getTranslationStore } = await import(
      "@/lib/server/translations/translation-stores"
    );
    const store = getTranslationStore(2 as never);

    await expect(store.readDraft()).rejects.toThrow("the overlay was read");

    expect(overlayCalls.methods).toEqual(["readDraft"]);
  });
});
