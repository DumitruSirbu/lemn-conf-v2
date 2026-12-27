import { OrganizationDirectoryError } from "@lemnaria/persistence";
import type {
  OrganizationDirectory,
  OrganizationDirectoryFailure,
} from "@lemnaria/persistence";
import { notFound, redirect } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createI18nRequestConfig } from "@/i18n/request";
import { requireOrganizationOrOutage } from "@/lib/server/organization/require-organization-or-outage";
import { isDirectoryOutage } from "@/lib/server/translations/effective-messages";
import roMessages from "@/messages/ro.json";

import {
  ACME_HOST,
  countingDirectory,
  directoryWithFallback,
} from "./directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

/**
 * M23 W1 QA round 4: the one rule "an outage of the directory" (`isDirectoryOutage`) and its two consumers, the request
 * config (the deploy's files stand in) and `requireOrganizationOrOutage` (a text-only page goes on). They must agree for
 * every kind of failure, and neither may take for an outage what only looks like one. A throw that is not an outage
 * leaves both by identity: the very value, never a copy or a wrapper.
 */

const world = vi.hoisted(() => ({
  overlayAskedFor: [] as unknown[],
  filesAskedFor: [] as string[],
}));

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
      return Promise.resolve({ overlay: true });
    },
    loadDeployedMessagesAfterDirectoryFailure: (
      _failure: unknown,
      locale: string,
    ) => {
      world.filesAskedFor.push(locale);
      return Promise.resolve(roMessages);
    },
  }),
);

beforeEach(() => {
  world.overlayAskedFor.length = 0;
  world.filesAskedFor.length = 0;
  serveRequestsFrom(ACME_HOST);
});

/**
 * Every kind the directory can fail with, and whether it is an outage. Typed as a record of the kinds, so a fifth kind
 * added to `OrganizationDirectoryFailure` stops this file from compiling until it is judged here: the rule is a deny-list
 * (everything but `unexpected-answer`), so a new kind would otherwise serve the files unjudged.
 */
const IS_OUTAGE: Readonly<Record<OrganizationDirectoryFailure, boolean>> = {
  unavailable: true,
  database: true,
  misconfigured: true,
  "unexpected-answer": false,
};

const KINDS = Object.keys(IS_OUTAGE) as OrganizationDirectoryFailure[];

function directoryRejectingWith(failure: unknown): OrganizationDirectory {
  return {
    resolveHost: () => Promise.reject(failure as Error),
    listOrganizations: () => Promise.reject(failure as Error),
  };
}

function directoryThrowingWith(failure: unknown): OrganizationDirectory {
  return {
    resolveHost: () => {
      throw failure;
    },
    listOrganizations: () => {
      throw failure;
    },
  };
}

async function settlementOf(call: () => Promise<unknown>) {
  return call().then(
    (value) => ({ returned: value }),
    (thrown: unknown) => ({ thrown }),
  );
}

function signalOf(raise: () => never): unknown {
  try {
    raise();
  } catch (signal) {
    return signal;
  }
  throw new Error("the signal did not throw");
}

describe("isDirectoryOutage", () => {
  it.each(KINDS)("answers %s as the table says", (kind) => {
    expect(isDirectoryOutage(new OrganizationDirectoryError(kind))).toBe(
      IS_OUTAGE[kind],
    );
  });

  it("is false for a plain Error that carries the directory's name and kind", () => {
    const lookalike = Object.assign(new Error("the directory is down"), {
      name: "OrganizationDirectoryError",
      failure: "database",
    });

    expect(isDirectoryOutage(lookalike)).toBe(false);
  });

  it("is false for an Error whose cause is a real outage, and for a subclass-free wrapper of one", () => {
    const outage = new OrganizationDirectoryError("database");

    expect(isDirectoryOutage(new Error("wrapped", { cause: outage }))).toBe(
      false,
    );
    expect(isDirectoryOutage({ failure: outage })).toBe(false);
  });

  it("is true for a subclass of an outage and false for a subclass of an unreadable answer", () => {
    class Outage extends OrganizationDirectoryError {}

    expect(isDirectoryOutage(new Outage("unavailable"))).toBe(true);
    expect(isDirectoryOutage(new Outage("unexpected-answer"))).toBe(false);
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a string", "database"],
    ["a number", 503],
    ["an empty object", {}],
    ["an object with the kind only", { failure: "database" }],
  ])("is false for %s", (_what, value) => {
    expect(isDirectoryOutage(value)).toBe(false);
  });
});

describe("both consumers, for every kind of failure of the directory", () => {
  it.each(KINDS)(
    "%s: the helper and the request config agree, and the table decides",
    async (kind) => {
      const failure = new OrganizationDirectoryError(kind);
      useOrganizationDirectory(directoryRejectingWith(failure));

      const helper = await settlementOf(requireOrganizationOrOutage);
      const config = await settlementOf(() => createI18nRequestConfig("ro"));

      if (IS_OUTAGE[kind]) {
        expect(helper).toEqual({ returned: undefined });
        expect(config).toEqual({ returned: expect.anything() as unknown });
        expect(world.filesAskedFor).toEqual(["ro"]);
      } else {
        expect(helper).toEqual({ thrown: failure });
        expect((helper as { thrown: unknown }).thrown).toBe(failure);
        expect((config as { thrown: unknown }).thrown).toBe(failure);
        expect(world.filesAskedFor).toEqual([]);
      }
      expect(world.overlayAskedFor).toEqual([]);
    },
  );

  it.each(KINDS)(
    "%s thrown synchronously by the directory is judged the same way",
    async (kind) => {
      const failure = new OrganizationDirectoryError(kind);
      useOrganizationDirectory(directoryThrowingWith(failure));

      const helper = await settlementOf(requireOrganizationOrOutage);
      const config = await settlementOf(() => createI18nRequestConfig("ro"));

      expect("thrown" in helper).toBe(!IS_OUTAGE[kind]);
      expect("thrown" in config).toBe(!IS_OUTAGE[kind]);
    },
  );
});

describe("what leaves both consumers as it came, by identity", () => {
  const SIGNALS: readonly (readonly [string, () => unknown])[] = [
    ["a thrown notFound()", () => signalOf(() => notFound())],
    [
      "a thrown redirect()",
      () => signalOf(() => redirect("/ro/account/login")),
    ],
    [
      "a dynamic-usage signal",
      () =>
        Object.assign(new Error("Dynamic server usage"), {
          digest: "DYNAMIC_SERVER_USAGE",
        }),
    ],
    [
      "a bailout to client-side rendering",
      () =>
        Object.assign(new Error("bailout"), {
          digest: "BAILOUT_TO_CLIENT_SIDE_RENDERING",
        }),
    ],
    [
      "a plain Error that carries the directory's name and kind",
      () =>
        Object.assign(new Error("lookalike"), {
          name: "OrganizationDirectoryError",
          failure: "database",
        }),
    ],
    [
      "an Error whose cause is a real outage",
      () =>
        new Error("wrapped", {
          cause: new OrganizationDirectoryError("database"),
        }),
    ],
    ["a string", () => "connection refused"],
    ["an object that is no Error", () => ({ code: "ECONNRESET" })],
  ];

  it.each(SIGNALS)("%s", async (_what, make) => {
    const thrown = make();
    useOrganizationDirectory(directoryRejectingWith(thrown));

    const helper = await settlementOf(requireOrganizationOrOutage);
    const config = await settlementOf(() => createI18nRequestConfig("ro"));

    expect((helper as { thrown: unknown }).thrown).toBe(thrown);
    expect((config as { thrown: unknown }).thrown).toBe(thrown);
    expect(world.filesAskedFor).toEqual([]);
  });

  it("a rejection with undefined leaves the helper rejecting with undefined, not resolving", async () => {
    useOrganizationDirectory(directoryRejectingWith(undefined));

    const helper = await settlementOf(requireOrganizationOrOutage);

    expect(helper).toEqual({ thrown: undefined });
    expect("thrown" in helper).toBe(true);
  });
});

describe("requireOrganizationOrOutage when nothing is wrong", () => {
  it("resolves to nothing for a host the directory maps, and asks the directory for exactly that host", async () => {
    const directory = countingDirectory(directoryWithFallback());
    useOrganizationDirectory(directory);

    const helper = await settlementOf(requireOrganizationOrOutage);

    expect(helper).toEqual({ returned: undefined });
    expect(directory.askedHosts).toEqual([ACME_HOST]);
  });
});
