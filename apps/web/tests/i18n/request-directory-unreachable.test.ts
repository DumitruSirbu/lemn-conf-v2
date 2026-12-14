import { beforeEach, describe, expect, it, vi } from "vitest";

import { createI18nRequestConfig } from "../../src/i18n/request";
import roMessages from "../../src/messages/ro.json";

// M18 W6b (ADR 0188 R2): the request config learns the overlay's organization from the directory. A directory that
// cannot answer is a failure of the overlay, never of the page, so the files are served under no organization; an
// unmapped host and a misconfigured host source still end the request.

const world = vi.hoisted(() => ({
  resolution: (): Promise<{ id: unknown }> => Promise.resolve({ id: 7 }),
  overlayAskedFor: [] as unknown[],
  filesAskedFor: [] as string[],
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
vi.mock("@/lib/server/translations/effective-messages", () => ({
  loadEffectiveMessagesForRequest: (organization: unknown) => {
    world.overlayAskedFor.push(organization);
    return Promise.resolve(OVERLAY_MESSAGES);
  },
  loadDeployedMessages: (locale: string) => {
    world.filesAskedFor.push(locale);
    return Promise.resolve(roMessages);
  },
}));

const { HostSourceMisconfiguredError } = await import(
  "@/lib/server/organization/request-organization"
);

beforeEach(() => {
  world.overlayAskedFor.length = 0;
  world.filesAskedFor.length = 0;
});

describe("the request config when the directory cannot answer", () => {
  it("serves the deploy's files and asks no overlay", async () => {
    world.resolution = () => Promise.reject(new Error("fetch failed"));

    const config = await createI18nRequestConfig("ro");

    expect(config.messages).toBe(roMessages);
    expect(world.filesAskedFor).toEqual(["ro"]);
    expect(world.overlayAskedFor).toEqual([]);
  });

  it("serves the overlay of the resolved organization when the directory answers", async () => {
    world.resolution = () => Promise.resolve({ id: 7 });

    const config = await createI18nRequestConfig("ro");

    expect(config.messages).toBe(OVERLAY_MESSAGES);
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

  it("still ends an unmapped host's request with notFound, and serves nothing", async () => {
    const { notFound } = await import("next/navigation");
    world.resolution = () => Promise.resolve().then(() => notFound());

    await expect(createI18nRequestConfig("ro")).rejects.toMatchObject({
      digest: expect.stringContaining("404") as string,
    });
    expect(world.filesAskedFor).toEqual([]);
  });
});
