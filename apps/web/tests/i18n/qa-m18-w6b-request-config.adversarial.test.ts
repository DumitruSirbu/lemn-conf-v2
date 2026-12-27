import {
  FakeOrganizationDirectory,
  OrganizationDirectoryError,
} from "@lemnaria/persistence";
import type { OrganizationDirectory } from "@lemnaria/persistence";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { shopCatalogueOf } from "../support/catalogues";

import { createI18nRequestConfig } from "../../src/i18n/request";
import { OrganizationSuspendedError } from "@/lib/server/organization/request-organization";
import roMessages from "../../src/messages/ro.json";
import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  SUSPENDED_HOST,
} from "../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  setRequestHeaders,
  useOrganizationDirectory,
} from "../support/request-world";

// The request config over the real resolver and a world's directory: it falls back to the deploy's files, not an error
// page, when the directory cannot answer (ADR 0188 D3 step 4), and propagates everything else, `notFound()` and
// `HostSourceMisconfiguredError` included. `request-directory-unreachable.test.ts` plays the resolver's answers; here
// the resolver is the real one, so the classification is of what the directory and the host source actually produce.

const world = vi.hoisted(() => ({
  overlayAskedFor: [] as unknown[],
  filesAskedFor: [] as string[],
  directoryFailuresReported: [] as unknown[],
}));
const OVERLAY_MESSAGES = { overlay: true };

vi.mock("next/root-params", () => ({ locale: vi.fn() }));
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

beforeEach(() => {
  world.overlayAskedFor.length = 0;
  world.filesAskedFor.length = 0;
  world.directoryFailuresReported.length = 0;
});

function directoryFailingWith(
  failure: unknown,
  isSynchronous = false,
): OrganizationDirectory {
  const calls = { count: 0 };
  const directory = {
    calls,
    resolveHost: () => {
      calls.count += 1;
      if (isSynchronous) throw failure;
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a directory may reject with anything.
      return Promise.reject(failure);
    },
  };
  return directory as unknown as OrganizationDirectory;
}

const DIRECTORY_FAILURES: readonly (readonly [
  string,
  OrganizationDirectoryError,
  boolean,
])[] = [
  ["a database failure", new OrganizationDirectoryError("database"), false],
  ["a missing grant", new OrganizationDirectoryError("unavailable"), false],
  [
    "a misconfigured connection",
    new OrganizationDirectoryError("misconfigured"),
    false,
  ],
  [
    "a synchronous throw of its own error",
    new OrganizationDirectoryError("database"),
    true,
  ],
];

// A row the directory answered but cannot read is no outage: the request ends, whatever the shape it is thrown in
// (ruling of M23 W1 round 4, ADR 0188 promises the files for an unreachable database only).
const UNREADABLE_ANSWERS: readonly (readonly [
  string,
  OrganizationDirectoryError,
  boolean,
])[] = [
  [
    "an answer it cannot read",
    new OrganizationDirectoryError("unexpected-answer"),
    false,
  ],
  [
    "a synchronous throw of an answer it cannot read",
    new OrganizationDirectoryError("unexpected-answer"),
    true,
  ],
];

// What is not the directory's own failure is not this branch's to answer, whatever the shape it is thrown in.
const OTHER_FAILURES: readonly (readonly [string, unknown, boolean])[] = [
  ["an Error", new Error("fetch failed"), false],
  ["a string", "connection refused", false],
  ["an object that is no Error", { code: "ECONNRESET" }, false],
  ["undefined", undefined, false],
  ["a synchronous throw", new Error("no connection string"), true],
];

describe("a directory that cannot answer, behind the real resolver", () => {
  it.each(DIRECTORY_FAILURES)(
    "serves the deploy's files, not an error page, when it fails with %s",
    async (_name, failure, isSynchronous) => {
      serveRequestsFrom(ACME_HOST);
      useOrganizationDirectory(directoryFailingWith(failure, isSynchronous));

      const config = await createI18nRequestConfig("ro");

      expect(config.messages).toEqual(shopCatalogueOf(roMessages));
      expect(world.filesAskedFor).toEqual(["ro"]);
      expect(world.overlayAskedFor).toEqual([]);
      expect(world.directoryFailuresReported).toEqual([failure]);
    },
  );

  it.each(UNREADABLE_ANSWERS)(
    "ends the request with it, serving no file and no overlay, when the directory fails with %s",
    async (_name, failure, isSynchronous) => {
      serveRequestsFrom(ACME_HOST);
      useOrganizationDirectory(directoryFailingWith(failure, isSynchronous));

      await expect(createI18nRequestConfig("ro")).rejects.toBe(failure);

      expect(world.filesAskedFor).toEqual([]);
      expect(world.overlayAskedFor).toEqual([]);
      expect(world.directoryFailuresReported).toEqual([]);
    },
  );

  it.each(OTHER_FAILURES)(
    "ends the request with it, serving no file, when the directory fails with %s",
    async (_name, failure, isSynchronous) => {
      serveRequestsFrom(ACME_HOST);
      useOrganizationDirectory(directoryFailingWith(failure, isSynchronous));

      await expect(createI18nRequestConfig("ro")).rejects.toBe(failure);

      expect(world.filesAskedFor).toEqual([]);
      expect(world.overlayAskedFor).toEqual([]);
      expect(world.directoryFailuresReported).toEqual([]);
    },
  );

  it("does not remember the failure: the next request, with the directory answering, gets its organization's overlay", async () => {
    serveRequestsFrom(ACME_HOST);
    useOrganizationDirectory(
      directoryFailingWith(new OrganizationDirectoryError("database")),
    );
    await createI18nRequestConfig("ro");

    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [ACME],
        domains: [{ host: ACME_HOST, organizationId: ACME.id }],
      }),
    );
    const config = await createI18nRequestConfig("ro");

    expect(config.messages).toEqual(shopCatalogueOf(OVERLAY_MESSAGES));
    expect(world.overlayAskedFor).toEqual([ACME.id]);
  });
});

describe("a request that must end, though the overlay could not be had", () => {
  it("throws OrganizationSuspendedError for a suspended organization's host, and serves no file (M23 W1 D9)", async () => {
    serveRequestsFrom(SUSPENDED_HOST);

    await expect(createI18nRequestConfig("ro")).rejects.toBeInstanceOf(
      OrganizationSuspendedError,
    );
    expect(world.filesAskedFor).toEqual([]);
    expect(world.overlayAskedFor).toEqual([]);
  });

  it("is notFound for a request that names no host, and serves no file", async () => {
    serveRequestsFrom(ACME_HOST);
    setRequestHeaders({});

    await expect(createI18nRequestConfig("ro")).rejects.toMatchObject({
      digest: expect.stringContaining("404") as string,
    });
    expect(world.filesAskedFor).toEqual([]);
  });

  it("is the misconfiguration's own error when the host source names no source, and serves no file", async () => {
    serveRequestsFrom(ACME_HOST);
    process.env.TRUSTED_HOST_SOURCE = "not-a-source";

    await expect(createI18nRequestConfig("ro")).rejects.toMatchObject({
      name: "HostSourceMisconfiguredError",
    });
    expect(world.filesAskedFor).toEqual([]);
    expect(world.overlayAskedFor).toEqual([]);
  });

  it("is notFound for a locale the app does not serve, before the directory is asked at all", async () => {
    serveRequestsFrom(ACME_HOST);
    const directory = directoryFailingWith(new Error("must not be asked"));
    useOrganizationDirectory(directory);

    await expect(createI18nRequestConfig("xx")).rejects.toMatchObject({
      digest: expect.stringContaining("404") as string,
    });
    expect(
      (directory as unknown as { calls: { count: number } }).calls.count,
    ).toBe(0);
  });
});

describe("two requests in turn", () => {
  it("each get the overlay of their own host's organization, with nothing kept between them", async () => {
    serveRequestsFrom(ACME_HOST);
    await createI18nRequestConfig("ro");
    serveRequestsFrom(BETA_HOST);
    await createI18nRequestConfig("ru");
    serveRequestsFrom(ACME_HOST);
    await createI18nRequestConfig("ro");

    expect(world.overlayAskedFor).toEqual([ACME.id, BETA.id, ACME.id]);
  });
});
