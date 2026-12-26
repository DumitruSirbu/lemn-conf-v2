import { OrganizationDirectoryError } from "@lemnaria/persistence";
import { DynamicServerError } from "next/dist/client/components/hooks-server-context";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { shopCatalogueOf } from "../support/catalogues";

import { createI18nRequestConfig } from "../../src/i18n/request";
import roMessages from "../../src/messages/ro.json";

// The request config learns the overlay's organization from the directory. A directory that cannot answer (ADR 0188 D3
// step 4) is a failure of the overlay, never of the page, so the files are served under no organization and one line
// says why. Any other failure, an unmapped host and a misconfigured host source still end the request.

const world = vi.hoisted(() => ({
  resolution: (): Promise<{ id: unknown }> => Promise.resolve({ id: 7 }),
  overlayAskedFor: [] as unknown[],
  filesAskedFor: [] as string[],
  directoryFailuresReported: [] as unknown[],
}));

const OVERLAY_MESSAGES = { overlay: true };

vi.mock("next/root-params", () => ({ locale: vi.fn() }));
vi.mock(
  "@/lib/server/organization/request-organization",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    resolveRequestOrganization: () => world.resolution(),
  }),
);
vi.mock(
  "@/lib/server/translations/effective-messages",
  async (importOriginal) => ({
    isDirectoryOutage: (
      await importOriginal<
        typeof import("@/lib/server/translations/effective-messages")
      >()
    ).isDirectoryOutage,
    loadEffectiveMessagesForRequest: (organization: unknown) => {
      world.overlayAskedFor.push(organization);
      return Promise.resolve(OVERLAY_MESSAGES);
    },
    loadDeployedMessagesAfterDirectoryFailure: (
      failure: unknown,
      locale: string,
    ) => {
      world.directoryFailuresReported.push(failure);
      world.filesAskedFor.push(locale);
      return Promise.resolve(roMessages);
    },
  }),
);

const { HostSourceMisconfiguredError, OrganizationSuspendedError } =
  await import("@/lib/server/organization/request-organization");

beforeEach(() => {
  world.overlayAskedFor.length = 0;
  world.filesAskedFor.length = 0;
  world.directoryFailuresReported.length = 0;
});

describe("the request config when the directory cannot answer", () => {
  it("serves the deploy's files and asks no overlay", async () => {
    const failure = new OrganizationDirectoryError("database");
    world.resolution = () => Promise.reject(failure);

    const config = await createI18nRequestConfig("ro");

    expect(config.messages).toEqual(shopCatalogueOf(roMessages));
    expect(world.filesAskedFor).toEqual(["ro"]);
    expect(world.overlayAskedFor).toEqual([]);
  });

  it("reports the failure it served the files for, once", async () => {
    const failure = new OrganizationDirectoryError("unavailable");
    world.resolution = () => Promise.reject(failure);

    await createI18nRequestConfig("ro");

    expect(world.directoryFailuresReported).toEqual([failure]);
  });

  it.each(["unavailable", "database", "misconfigured"] as const)(
    "serves the deploy's files for an outage of kind %s",
    async (kind) => {
      world.resolution = () =>
        Promise.reject(new OrganizationDirectoryError(kind));

      const config = await createI18nRequestConfig("ro");

      expect(config.messages).toEqual(shopCatalogueOf(roMessages));
      expect(world.overlayAskedFor).toEqual([]);
    },
  );

  it("ends the request for a row the directory cannot read, and serves neither the files nor an overlay", async () => {
    const failure = new OrganizationDirectoryError("unexpected-answer");
    world.resolution = () => Promise.reject(failure);

    await expect(createI18nRequestConfig("ro")).rejects.toBe(failure);
    expect(world.filesAskedFor).toEqual([]);
    expect(world.overlayAskedFor).toEqual([]);
    expect(world.directoryFailuresReported).toEqual([]);
  });

  it("propagates a failure that is not the directory's, and serves nothing", async () => {
    world.resolution = () => Promise.reject(new Error("fetch failed"));

    await expect(createI18nRequestConfig("ro")).rejects.toThrow("fetch failed");
    expect(world.filesAskedFor).toEqual([]);
    expect(world.directoryFailuresReported).toEqual([]);
  });

  it("propagates Next's dynamic-usage signal, which is not a failure to be answered with the files", async () => {
    const signal = new DynamicServerError("headers() was called");
    world.resolution = () => Promise.reject(signal);

    await expect(createI18nRequestConfig("ro")).rejects.toBe(signal);
    expect(world.filesAskedFor).toEqual([]);
  });

  it("serves the overlay of the resolved organization when the directory answers", async () => {
    world.resolution = () => Promise.resolve({ id: 7 });

    const config = await createI18nRequestConfig("ro");

    expect(config.messages).toEqual(OVERLAY_MESSAGES);
    expect(world.overlayAskedFor).toEqual([7]);
    expect(world.filesAskedFor).toEqual([]);
  });

  it("still throws a misconfigured host source, and serves nothing", async () => {
    world.resolution = () => Promise.reject(new HostSourceMisconfiguredError());

    await expect(createI18nRequestConfig("ro")).rejects.toBeInstanceOf(
      HostSourceMisconfiguredError,
    );
    expect(world.filesAskedFor).toEqual([]);
  });

  it("still throws a suspended organization, and serves neither the files nor the overlay (M23 W1 D9)", async () => {
    world.resolution = () => Promise.reject(new OrganizationSuspendedError());

    await expect(createI18nRequestConfig("ro")).rejects.toBeInstanceOf(
      OrganizationSuspendedError,
    );
    expect(world.filesAskedFor).toEqual([]);
    expect(world.overlayAskedFor).toEqual([]);
    expect(world.directoryFailuresReported).toEqual([]);
  });

  it("still ends an unmapped host's request with notFound, and serves nothing", async () => {
    const { notFound } = await import("next/navigation");
    world.resolution = () => Promise.resolve().then(() => notFound());

    await expect(createI18nRequestConfig("ro")).rejects.toMatchObject({
      digest: expect.stringContaining("404") as string,
    });
    expect(world.filesAskedFor).toEqual([]);
  });
});
