import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

import {
  FakeOrganizationDirectory,
  OrganizationDirectoryError,
} from "@lemnaria/persistence";
import type {
  FakeOrganization,
  OrganizationDirectory,
  OrganizationId,
} from "@lemnaria/persistence";
import {
  CAPABILITIES,
  hasCapability,
  type Capability,
  type Role,
} from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ForbiddenScreen } from "@/account/forbidden-screen";
import { BUILT_CATALOG_PAGES } from "@/price-dashboard/catalog-pages";
import { OrganizationSuspendedError } from "@/lib/server/organization/request-organization";
import { StaffForbiddenScreen } from "@/staff/staff-shell";

import roMessages from "../../src/messages/ro.json";
import { LEMNARIA } from "../lib/server/organization/directory-for-tests";
import {
  aDesignId,
  captureConsole,
  cookieOfValue,
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
  type OrganizationSignedInAccount,
} from "../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";

/**
 * The kind gate of the staff pages, attacked over both kinds of organization with the real session read over an
 * organization-aware world (so "the session was never read" is a count of the store's getter, not a belief). A page the
 * organization's kind does not have is the framework's not-found for every caller, before the session is read; every
 * other answer, and the whole of a manufacturer's, is what it was. The framework's signals are replaced here by classes
 * the suite can tell apart, with an `unstable_rethrow` that rethrows them (a stub that swallowed them would turn the 404
 * into the "unavailable" notice and report a defect that is the stub's); the sibling file
 * `qa-m20-w1-kind-gate-real-404.adversarial.test.ts` drives the real `next/navigation` and holds the digest.
 */

const framework = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly address: string) {
      super(`NEXT_REDIRECT:${address}`);
    }
  }
  class NotFoundSignal extends Error {
    constructor() {
      super("NEXT_NOT_FOUND");
    }
  }
  return {
    RedirectSignal,
    NotFoundSignal,
    cookie: undefined as string | undefined,
    pendingPriceReads: 0,
  };
});

vi.mock("next/server", () => ({ connection: () => Promise.resolve() }));
vi.mock("next/navigation", () => ({
  unstable_rethrow: (failure: unknown) => {
    if (
      failure instanceof framework.RedirectSignal ||
      failure instanceof framework.NotFoundSignal
    ) {
      throw failure;
    }
  },
  notFound: () => {
    throw new framework.NotFoundSignal();
  },
  redirect: (address: string) => {
    throw new framework.RedirectSignal(address);
  },
  permanentRedirect: (address: string) => {
    throw new framework.RedirectSignal(address);
  },
}));
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const [cookieName, value] = (framework.cookie ?? "").split("=");
        return cookieName === name && value !== undefined
          ? { name, value }
          : undefined;
      },
    }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale }: { locale: "ro" }) =>
    Promise.resolve(createTranslator({ locale, messages: roMessages })),
}));
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);
vi.mock("@/price-dashboard/publish-source", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/price-dashboard/publish-source")>();
  return {
    ...original,
    readPendingPriceCount: () => {
      framework.pendingPriceReads += 1;
      return Promise.resolve(0);
    },
  };
});

const { BUILT_STAFF_PAGES, readStaffPage, staffNavigationOf } = await import(
  "@/lib/server/staff/staff-page"
);
const { readSignedInPage } = await import(
  "@/lib/server/account/signed-in-page"
);

// ---------------------------------------------------------------------------------------------------------------------
// The two kinds of organization, on their own hosts.

const CONSUMER = organization(6, "platform", "consumer");
const MANUFACTURER = organization(7, "workshop", "manufacturer");
const SUSPENDED_CONSUMER = organization(8, "paused", "consumer", "suspended");
const CONSUMER_HOST = "platform.example";
const MANUFACTURER_HOST = "workshop.example";
const SUSPENDED_CONSUMER_HOST = "paused.example";
const UNMAPPED_HOST = "nobody.example";

function organization(
  id: number,
  slug: string,
  kind: "consumer" | "manufacturer",
  status: "active" | "suspended" = "active",
): FakeOrganization {
  return {
    id: id as OrganizationId,
    slug,
    kind,
    displayName: slug,
    status,
    isFallbackForUnmappedHosts: false,
  };
}

function directory(withFallback: boolean): OrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [
      { ...LEMNARIA, isFallbackForUnmappedHosts: withFallback },
      CONSUMER,
      MANUFACTURER,
    ],
    domains: [
      { host: CONSUMER_HOST, organizationId: CONSUMER.id },
      { host: MANUFACTURER_HOST, organizationId: MANUFACTURER.id },
    ],
  });
}

/** The directory allows one consumer organization, so the suspended one stands in for the consumer of its own world. */
function directoryWithSuspendedConsumer(): OrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [LEMNARIA, MANUFACTURER, SUSPENDED_CONSUMER],
    domains: [
      { host: MANUFACTURER_HOST, organizationId: MANUFACTURER.id },
      { host: SUSPENDED_CONSUMER_HOST, organizationId: SUSPENDED_CONSUMER.id },
    ],
  });
}

function failingDirectory(): OrganizationDirectory {
  const failure = new OrganizationDirectoryError("unexpected-answer");
  return {
    resolveHost: () => Promise.reject(failure),
    listOrganizations: () => Promise.reject(failure),
  } as unknown as OrganizationDirectory;
}

type Kind = "consumer" | "manufacturer";
const KINDS: readonly {
  readonly kind: Kind;
  readonly host: string;
  readonly id: OrganizationId;
}[] = [
  { kind: "consumer", host: CONSUMER_HOST, id: CONSUMER.id },
  { kind: "manufacturer", host: MANUFACTURER_HOST, id: MANUFACTURER.id },
];

// ---------------------------------------------------------------------------------------------------------------------
// Callers: one seeded account of each role per organization, plus a visitor and a cookie that names no session.

type CallerName =
  | "a visitor"
  | "a cookie that names no live session"
  | "a client"
  | "an operator"
  | "an administrator";

const CALLER_NAMES: readonly CallerName[] = [
  "a visitor",
  "a cookie that names no live session",
  "a client",
  "an operator",
  "an administrator",
];
const ROLE_OF_CALLER: Readonly<Partial<Record<CallerName, Role>>> = {
  "a client": "client",
  "an operator": "operator",
  "an administrator": "administrator",
};
const NO_SUCH_SESSION = cookieOfValue("x".repeat(43));

let world: OrganizationAwareAccountWorld;
let console_: ReturnType<typeof captureConsole>;
const accountsOf = new Map<string, OrganizationSignedInAccount>();

function accountOf(id: OrganizationId, caller: CallerName) {
  const account = accountsOf.get(`${String(id)}/${caller}`);
  if (account === undefined) throw new Error(`no account for ${caller}`);
  return account;
}

function cookieOf(id: OrganizationId, caller: CallerName): string | undefined {
  if (caller === "a visitor") return undefined;
  if (caller === "a cookie that names no live session") return NO_SUCH_SESSION;
  return accountOf(id, caller).cookie;
}

beforeEach(async () => {
  world = freshOrganizationAwareAccountWorld([
    LEMNARIA.id,
    CONSUMER.id,
    MANUFACTURER.id,
    SUSPENDED_CONSUMER.id,
  ]);
  console_ = captureConsole();
  accountsOf.clear();
  for (const { id } of KINDS) {
    for (const caller of CALLER_NAMES) {
      const role = ROLE_OF_CALLER[caller];
      if (role === undefined) continue;
      const account = await seedSignedInAccountOf(
        id,
        `${role}-of-${String(id)}@example.test`,
      );
      world.storesOf(id).accounts.setRoleOf(account.accountId, role);
      accountsOf.set(`${String(id)}/${caller}`, account);
    }
  }
  world.asked.sessions.length = 0;
  framework.cookie = undefined;
  framework.pendingPriceReads = 0;
  useOrganizationDirectory(directory(false));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------------------------------
// The pages: every `page.tsx` under `app/[locale]/staff`, from the disk, driven through its default export.

interface PageModule {
  default: (props: {
    params: Promise<Record<string, string>>;
    searchParams: Promise<Record<string, string>>;
  }) => Promise<unknown>;
}

const STAFF_ROOT = join(import.meta.dirname, "../../src/app/[locale]/staff");
const LOADERS = import.meta.glob<PageModule>(
  "../../src/app/*/staff/**/page.tsx",
);
const A_DESIGN_ID = aDesignId();
const ANY_SEGMENT = "anything";

interface StaffPage {
  readonly directory: string;
  readonly isCatalog: boolean;
  readonly load: () => Promise<PageModule>;
  readonly params: Record<string, string>;
}

function pageDirectoriesOnDisk(directory = STAFF_ROOT): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return pageDirectoriesOnDisk(path);
    if (entry.name !== "page.tsx") return [];
    return [relative(STAFF_ROOT, directory).split(sep).join("/")];
  });
}

function paramsOf(directory: string): Record<string, string> {
  const params: Record<string, string> = { locale: "ro" };
  for (const [, name] of directory.matchAll(/\[(\w+)\]/g)) {
    if (name !== undefined)
      params[name] = name === "id" ? A_DESIGN_ID : ANY_SEGMENT;
  }
  return params;
}

const STAFF_PAGES: readonly StaffPage[] = pageDirectoriesOnDisk()
  .sort()
  .map((directory) => {
    const key = `../../src/app/[locale]/staff/${directory}/page.tsx`;
    const load = LOADERS[key];
    if (load === undefined) throw new Error(`the glob did not find ${key}`);
    return {
      directory,
      isCatalog: directory.startsWith("catalog/"),
      load,
      params: paramsOf(directory),
    };
  });
const CATALOG_PAGES = STAFF_PAGES.filter((page) => page.isCatalog);
const OTHER_PAGES = STAFF_PAGES.filter((page) => !page.isCatalog);

type Outcome =
  | { readonly kind: "redirect"; readonly address: string }
  | { readonly kind: "not-found" }
  | { readonly kind: "screen"; readonly screen: string }
  | { readonly kind: "failed"; readonly message: string };

function screenNameOf(screen: unknown): string {
  const type = (screen as { type?: unknown } | null)?.type;
  if (type === ForbiddenScreen) return "account-403";
  if (type === StaffForbiddenScreen) return "staff-403";
  return "page";
}

async function outcomeOf(
  page: StaffPage,
  { host, cookie }: { host: string; cookie: string | undefined },
): Promise<Outcome> {
  serveRequestsFrom(host);
  framework.cookie = cookie;
  const { default: render } = await page.load();
  try {
    const screen = await render({
      params: Promise.resolve(page.params),
      searchParams: Promise.resolve({}),
    });
    return { kind: "screen", screen: screenNameOf(screen) };
  } catch (failure) {
    if (failure instanceof framework.RedirectSignal) {
      return { kind: "redirect", address: failure.address };
    }
    if (failure instanceof framework.NotFoundSignal) {
      return { kind: "not-found" };
    }
    return {
      kind: "failed",
      message: failure instanceof Error ? failure.message : String(failure),
    };
  }
}

describe("the staff pages this suite drives", () => {
  it("are the fourteen price-catalog pages and the six others, found on disk", () => {
    expect(CATALOG_PAGES).toHaveLength(14);
    expect(OTHER_PAGES.map((page) => page.directory)).toEqual([
      "audit",
      "kitchens",
      "kitchens/[id]",
      "kitchens/[id]/3d",
      "presets",
      "translations",
    ]);
    expect(Object.keys(LOADERS)).toHaveLength(STAFF_PAGES.length);
  });

  it("include the detail, new and history routes of the price catalog", () => {
    const directories = CATALOG_PAGES.map((page) => page.directory);

    for (const route of [
      "accessories/[accessoryId]",
      "accessories/new",
      "hardware/[tierId]",
      "hardware/new",
      "materials/[tierId]",
      "cabinets/[ruleId]",
      "publish/[versionId]",
      "publish/history",
    ]) {
      expect(directories, route).toContain(`catalog/${route}`);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The consumer organization has none of the price catalog.

describe.each(CATALOG_PAGES)(
  "the price-catalog page $directory on the consumer organization's host",
  (page) => {
    it.each(CALLER_NAMES)(
      "is not found for %s, and no session is read for it",
      async (caller) => {
        const outcome = await outcomeOf(page, {
          host: CONSUMER_HOST,
          cookie: cookieOf(CONSUMER.id, caller),
        });

        expect(outcome).toEqual({ kind: "not-found" });
        expect(world.asked.sessions).toEqual([]);
        expect(console_.accountLines()).toEqual([]);
      },
    );

    it("is not found for a signed-in administrator of ANOTHER organization too, without a session read", async () => {
      const outcome = await outcomeOf(page, {
        host: CONSUMER_HOST,
        cookie: cookieOf(MANUFACTURER.id, "an administrator"),
      });

      expect(outcome).toEqual({ kind: "not-found" });
      expect(world.asked.sessions).toEqual([]);
    });

    it("reaches the session read on a manufacturer's host (the control: the 404 is the kind's and nothing else's)", async () => {
      const outcome = await outcomeOf(page, {
        host: MANUFACTURER_HOST,
        cookie: cookieOf(MANUFACTURER.id, "an administrator"),
      });

      expect(world.asked.sessions).toContain(MANUFACTURER.id);
      expect(outcome.kind).not.toBe("failed");
      expect(outcome.kind).not.toBe("redirect");
    });
  },
);

describe.each(CATALOG_PAGES)(
  "the price-catalog page $directory on a manufacturer's host",
  (page) => {
    it.each(CALLER_NAMES)(
      "answers %s as the gate always did",
      async (caller) => {
        const outcome = await outcomeOf(page, {
          host: MANUFACTURER_HOST,
          cookie: cookieOf(MANUFACTURER.id, caller),
        });

        expect(outcome).toEqual(manufacturerAnswer(caller, page, outcome));
      },
    );
  },
);

/**
 * What the gate answers a caller on a page of a manufacturer: the redirect, the 403 screens, or the page itself. An
 * operator holds the kitchens' capability only; a detail page judges its record after the gate, and the world holds none.
 */
function manufacturerAnswer(
  caller: CallerName,
  page: StaffPage,
  actual: Outcome,
): Outcome {
  if (caller === "a visitor") {
    return { kind: "redirect", address: "/ro/account/login" };
  }
  if (caller === "a cookie that names no live session") {
    return {
      kind: "redirect",
      address: "/ro/account/login?reason=session-expired",
    };
  }
  if (caller === "a client") return { kind: "screen", screen: "account-403" };
  // The translations page draws its own forbidden screen, so only the gate matrix below can tell it from the page.
  const isKitchensPage = page.directory.startsWith("kitchens");
  const hasOwnForbiddenScreen = page.directory === "translations";
  if (caller === "an operator" && !isKitchensPage && !hasOwnForbiddenScreen) {
    return { kind: "screen", screen: "staff-403" };
  }
  const isDetailPage = Object.keys(page.params).length > 1;
  const isOwnNotFound = isDetailPage && actual.kind === "not-found";
  return isOwnNotFound ? actual : { kind: "screen", screen: "page" };
}

describe.each(OTHER_PAGES)(
  "the page $directory, which both kinds have",
  (page) => {
    it.each(CALLER_NAMES)(
      "answers %s on the consumer organization's host as it does on a manufacturer's",
      async (caller) => {
        const onConsumer = await outcomeOf(page, {
          host: CONSUMER_HOST,
          cookie: cookieOf(CONSUMER.id, caller),
        });
        const consumerSessionReads = [...world.asked.sessions];
        world.asked.sessions.length = 0;
        const onManufacturer = await outcomeOf(page, {
          host: MANUFACTURER_HOST,
          cookie: cookieOf(MANUFACTURER.id, caller),
        });

        expect(onConsumer).toEqual(onManufacturer);
        expect(consumerSessionReads.length).toBe(world.asked.sessions.length);
        expect(onConsumer).toEqual(
          manufacturerAnswer(caller, page, onConsumer),
        );
      },
    );
  },
);

describe("the gate of a page the operator may not open, on each kind", () => {
  it.each(
    KINDS.flatMap((kind) =>
      (["audit", "presets", "translations"] as const).map(
        (page) => [kind.kind, kind, page] as const,
      ),
    ),
  )(
    "keeps an operator out of a %s organization's %s page, inside the staff frame",
    async (_kindName, kind, page) => {
      serveRequestsFrom(kind.host);
      framework.cookie = cookieOf(kind.id, "an operator");

      expect(await readStaffPage({ locale: "ro", page })).toMatchObject({
        kind: "staff-forbidden",
      });
    },
  );
});

describe("the gate of every built page, for an administrator of each kind", () => {
  const BUILT_PAGES = [...BUILT_STAFF_PAGES, ...BUILT_CATALOG_PAGES];

  it("are four staff pages and six catalog pages, from the gate's own lists", () => {
    expect(BUILT_STAFF_PAGES).toHaveLength(4);
    expect(BUILT_CATALOG_PAGES).toHaveLength(6);
  });

  it.each(BUILT_PAGES)(
    "opens %s to a manufacturer's administrator, and to a consumer's unless it is a price page",
    async (page) => {
      serveRequestsFrom(MANUFACTURER_HOST);
      framework.cookie = cookieOf(MANUFACTURER.id, "an administrator");
      const onManufacturer = await readStaffPage({ locale: "ro", page });
      serveRequestsFrom(CONSUMER_HOST);
      framework.cookie = cookieOf(CONSUMER.id, "an administrator");
      const onConsumer = await readStaffPage({ locale: "ro", page }).catch(
        (thrown: unknown) => thrown,
      );

      expect(onManufacturer.kind).toBe("signed-in");
      if ((BUILT_CATALOG_PAGES as readonly string[]).includes(page)) {
        expect(onConsumer).toBeInstanceOf(framework.NotFoundSignal);
      } else {
        expect(onConsumer).toMatchObject({ kind: "signed-in" });
      }
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// What does not change: outages, host faults and suspension, on a page of the catalog and on one of the others.

describe.each([
  ["a price-catalog page", "cabinets"],
  ["a kitchens page", "kitchens"],
] as const)(
  "the gate of %s when the organization cannot be told",
  (_label, page) => {
    const read = () => readStaffPage({ locale: "ro", page });

    it("is the unavailable notice, with no session read, when the directory is down", async () => {
      useOrganizationDirectory(failingDirectory());
      serveRequestsFrom(CONSUMER_HOST);
      framework.cookie = cookieOf(CONSUMER.id, "an administrator");

      expect(await read()).toEqual({ kind: "unavailable" });
      expect(world.asked.sessions).toEqual([]);
    });

    it("is the unavailable notice, never a 404, when the host source is misconfigured", async () => {
      serveRequestsFrom(CONSUMER_HOST);
      vi.stubEnv("TRUSTED_HOST_SOURCE", "not-a-source");
      framework.cookie = cookieOf(CONSUMER.id, "an administrator");

      expect(await read()).toEqual({ kind: "unavailable" });
      expect(world.asked.sessions).toEqual([]);
    });

    it("is OrganizationSuspendedError, not a 404, for a suspended consumer organization", async () => {
      useOrganizationDirectory(directoryWithSuspendedConsumer());
      serveRequestsFrom(SUSPENDED_CONSUMER_HOST);
      framework.cookie = NO_SUCH_SESSION;

      const outcome: unknown = await read().catch((thrown: unknown) => thrown);

      expect(outcome).toBeInstanceOf(OrganizationSuspendedError);
      expect(world.asked.sessions).toEqual([]);
    });

    it("is the framework's 404 for a host that maps to nothing, with no fallback", async () => {
      serveRequestsFrom(UNMAPPED_HOST);
      framework.cookie = NO_SUCH_SESSION;

      await expect(read()).rejects.toBeInstanceOf(framework.NotFoundSignal);
      expect(world.asked.sessions).toEqual([]);
    });

    it("is the fallback organization's own answer for a host that maps to nothing, with a fallback", async () => {
      useOrganizationDirectory(directory(true));
      serveRequestsFrom(UNMAPPED_HOST);
      framework.cookie = cookieOf(LEMNARIA.id, "a visitor");

      await expect(read()).rejects.toMatchObject({
        address: "/ro/account/login",
      });
    });

    it("is the 404 of a locale the site does not serve, on either kind, before anything else", async () => {
      for (const { host } of KINDS) {
        serveRequestsFrom(host);
        await expect(
          readStaffPage({ locale: "xx", page }),
        ).rejects.toBeInstanceOf(framework.NotFoundSignal);
      }
    });
  },
);

describe("the order of the kind check, on the consumer organization", () => {
  it("answers a visitor on a catalog page 404 and not the login redirect, and the redirect on a page it has", async () => {
    serveRequestsFrom(CONSUMER_HOST);
    framework.cookie = undefined;

    await expect(
      readStaffPage({ locale: "ro", page: "publish" }),
    ).rejects.toBeInstanceOf(framework.NotFoundSignal);
    await expect(
      readStaffPage({ locale: "ro", page: "audit" }),
    ).rejects.toMatchObject({ address: "/ro/account/login" });
  });

  it("answers the same 404 for a catalog page whatever the session store holds", async () => {
    serveRequestsFrom(CONSUMER_HOST);
    framework.cookie = cookieOf(CONSUMER.id, "an administrator");
    const sessions = world.storesOf(CONSUMER.id).sessions;
    vi.spyOn(sessions, "findLive").mockRejectedValue(new Error("store down"));

    await expect(
      readStaffPage({ locale: "ro", page: "defaults" }),
    ).rejects.toBeInstanceOf(framework.NotFoundSignal);
    expect(world.asked.sessions).toEqual([]);
  });

  it("still reports an unreadable session store as unavailable on a page the kind has", async () => {
    serveRequestsFrom(CONSUMER_HOST);
    framework.cookie = cookieOf(CONSUMER.id, "an administrator");
    const sessions = world.storesOf(CONSUMER.id).sessions;
    vi.spyOn(sessions, "findLive").mockRejectedValue(new Error("store down"));

    expect(await readStaffPage({ locale: "ro", page: "audit" })).toEqual({
      kind: "unavailable",
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The shell: what the navigation offers, read through the gate and not only through `staffNavigationOf`.

/** What a confirmed account of the role holds. */
function capabilitiesOf(role: Role): readonly Capability[] {
  return CAPABILITIES.filter((capability) => hasCapability(role, capability));
}

describe("the staff frame of an administrator, by kind", () => {
  const OTHERS_IN_ORDER = ["kitchens", "translations", "audit", "presets"];
  const PRICE_PAGES = [
    "cabinets",
    "hardware",
    "materials",
    "accessories",
    "defaults",
    "publish",
  ];

  it("lists the consumer organization the four pages it has, in the domain's order, and no price page", async () => {
    serveRequestsFrom(CONSUMER_HOST);
    framework.cookie = cookieOf(CONSUMER.id, "an administrator");

    const read = await readStaffPage({ locale: "ro", page: "audit" });

    expect(read).toEqual({
      kind: "signed-in",
      organization: CONSUMER.id,
      organizationKind: "consumer",
      capabilities: capabilitiesOf("administrator"),
      shell: expect.objectContaining({
        role: "administrator",
        navigation: OTHERS_IN_ORDER,
      }) as unknown,
    });
  });

  it("reads no pending price count for the consumer organization, and draws none", async () => {
    serveRequestsFrom(CONSUMER_HOST);
    framework.cookie = cookieOf(CONSUMER.id, "an administrator");

    const read = await readStaffPage({ locale: "ro", page: "kitchens" });

    expect(framework.pendingPriceReads).toBe(0);
    expect(read.kind).toBe("signed-in");
    if (read.kind === "signed-in") {
      expect("pendingPriceCount" in read.shell).toBe(false);
    }
  });

  it("lists a manufacturer's administrator the whole menu, with the price pages between audit and presets, and reads the count", async () => {
    serveRequestsFrom(MANUFACTURER_HOST);
    framework.cookie = cookieOf(MANUFACTURER.id, "an administrator");

    const read = await readStaffPage({ locale: "ro", page: "audit" });

    expect(read.kind).toBe("signed-in");
    if (read.kind === "signed-in") {
      expect(read.shell.navigation).toEqual([
        "kitchens",
        "translations",
        "audit",
        ...PRICE_PAGES,
        "presets",
      ]);
    }
    expect(framework.pendingPriceReads).toBe(1);
  });

  it.each(KINDS)(
    "offers an operator on a $kind organization the kitchens page only",
    async ({ kind, host, id }) => {
      serveRequestsFrom(host);
      framework.cookie = cookieOf(id, "an operator");

      const read = await readStaffPage({ locale: "ro", page: "kitchens" });

      expect(read).toEqual({
        kind: "signed-in",
        organization: id,
        organizationKind: kind,
        capabilities: capabilitiesOf("operator"),
        shell: {
          role: "operator",
          email: expect.any(String) as unknown,
          navigation: ["kitchens"],
        },
      });
    },
  );

  it.each(KINDS)(
    "never offers the unbuilt settings and team pages on a $kind organization, whatever the caller holds",
    async ({ host, id }) => {
      serveRequestsFrom(host);
      framework.cookie = cookieOf(id, "an administrator");

      const read = await readStaffPage({ locale: "ro", page: "kitchens" });

      expect(read.kind).toBe("signed-in");
      if (read.kind === "signed-in") {
        expect(read.shell.navigation).not.toContain("settings");
        expect(read.shell.navigation).not.toContain("team");
      }
    },
  );

  it("shows a client and an operator's refusals inside the consumer organization as the manufacturer's: staff-forbidden on a page it has", async () => {
    serveRequestsFrom(CONSUMER_HOST);
    framework.cookie = cookieOf(CONSUMER.id, "an operator");

    const read = await readStaffPage({ locale: "ro", page: "audit" });

    expect(read).toEqual({
      kind: "staff-forbidden",
      shell: expect.objectContaining({ navigation: ["kitchens"] }) as unknown,
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The signed-in gate: the kind it reads travels with the session, and the callback is asked once, with that kind.

describe("readSignedInPage and the page of a kind", () => {
  const gate = (hasPage?: (kind: string) => boolean) =>
    readSignedInPage({
      locale: "ro",
      capability: "account.manage.own",
      hasPage: hasPage as never,
    });

  it.each(KINDS)(
    "answers the $kind of the organization it read the session under",
    async ({ kind, host, id }) => {
      serveRequestsFrom(host);
      framework.cookie = cookieOf(id, "a client");

      expect(await gate()).toMatchObject({
        kind: "signed-in",
        organization: id,
        organizationKind: kind,
      });
    },
  );

  it.each(KINDS)(
    "asks the callback once, with the $kind, before the session is read",
    async ({ kind, host, id }) => {
      serveRequestsFrom(host);
      framework.cookie = cookieOf(id, "a client");
      const asked: string[] = [];
      let sessionReadsWhenAsked = -1;

      const read = await gate((askedKind) => {
        asked.push(askedKind);
        sessionReadsWhenAsked = world.asked.sessions.length;
        return true;
      });

      expect(asked).toEqual([kind]);
      expect(sessionReadsWhenAsked).toBe(0);
      expect(read.kind).toBe("signed-in");
    },
  );

  it("is not found, with no session read, when the callback says the kind lacks the page, and for a visitor too", async () => {
    serveRequestsFrom(MANUFACTURER_HOST);
    framework.cookie = cookieOf(MANUFACTURER.id, "an administrator");

    await expect(gate(() => false)).rejects.toBeInstanceOf(
      framework.NotFoundSignal,
    );
    framework.cookie = undefined;
    await expect(gate(() => false)).rejects.toBeInstanceOf(
      framework.NotFoundSignal,
    );
    expect(world.asked.sessions).toEqual([]);
  });

  it("does not ask the callback when the host maps to nothing, the directory is down or the source is misconfigured", async () => {
    const asked: string[] = [];
    const callback = (kind: string) => {
      asked.push(kind);
      return true;
    };
    serveRequestsFrom(UNMAPPED_HOST);
    await gate(callback).catch(() => undefined);
    useOrganizationDirectory(failingDirectory());
    serveRequestsFrom(CONSUMER_HOST);
    await gate(callback);
    useOrganizationDirectory(directory(false));
    vi.stubEnv("TRUSTED_HOST_SOURCE", "not-a-source");
    await gate(callback);

    expect(asked).toEqual([]);
  });

  it("is not asked about a page when no callback is given: an account page of the consumer organization opens", async () => {
    serveRequestsFrom(CONSUMER_HOST);
    framework.cookie = cookieOf(CONSUMER.id, "a client");

    expect((await gate()).kind).toBe("signed-in");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The navigation itself, over every role, both states of the address, both kinds and any set of built pages.

describe("staffNavigationOf over both kinds", () => {
  const STAFF_ROLES = ["client", "operator", "administrator"] as const;
  const BUILT = [
    "kitchens",
    "audit",
    "presets",
    "translations",
    "cabinets",
    "hardware",
    "materials",
    "accessories",
    "defaults",
    "publish",
  ] as const;
  const PRICE_PAGES = new Set([
    "cabinets",
    "hardware",
    "materials",
    "accessories",
    "defaults",
    "publish",
  ]);
  /** The navigation written out independently of the domain table: the order and the capability of each page. */
  const OLD_ORDER: readonly (readonly [string, string])[] = [
    ["kitchens", "design.read.any"],
    ["translations", "translation.edit"],
    ["audit", "audit.read"],
    ["cabinets", "price.edit"],
    ["hardware", "price.edit"],
    ["materials", "price.edit"],
    ["accessories", "price.edit"],
    ["defaults", "price.edit"],
    ["publish", "price.edit"],
    ["presets", "preset.manage"],
  ];

  /** An unconfirmed address holds no page's capability: only `account.manage.own` is held without one. */
  function holds(role: Role, isEmailVerified: boolean, capability: string) {
    return isEmailVerified && hasCapability(role, capability as Capability);
  }

  it.each(
    STAFF_ROLES.flatMap((role) =>
      [true, false].map((isEmailVerified) => [role, isEmailVerified] as const),
    ),
  )(
    "lists a %s with a verified address %s exactly what the old table opened on a manufacturer, and no price page on a consumer",
    (role, isEmailVerified) => {
      const oldMenu = OLD_ORDER.filter(
        ([page, capability]) =>
          (BUILT as readonly string[]).includes(page) &&
          holds(role, isEmailVerified, capability),
      ).map(([page]) => page);

      const manufacturer = staffNavigationOf(
        { role, isEmailVerified },
        { kind: "manufacturer" },
      );
      const consumer = staffNavigationOf(
        { role, isEmailVerified },
        { kind: "consumer" },
      );

      expect(manufacturer).toEqual(oldMenu);
      expect(consumer).toEqual(
        oldMenu.filter((page) => !PRICE_PAGES.has(page)),
      );
    },
  );

  it("never lists a price page to the consumer organization, whichever pages are built", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...STAFF_ROLES),
        fc.boolean(),
        fc.shuffledSubarray([...BUILT], { minLength: 0 }),
        (role, isEmailVerified, builtPages) => {
          const consumer = staffNavigationOf(
            { role, isEmailVerified },
            { kind: "consumer", builtPages },
          );
          const manufacturer = staffNavigationOf(
            { role, isEmailVerified },
            { kind: "manufacturer", builtPages },
          );

          expect(consumer.some((page) => PRICE_PAGES.has(page))).toBe(false);
          expect(consumer.every((page) => manufacturer.includes(page))).toBe(
            true,
          );
          expect(manufacturer.filter((page) => !PRICE_PAGES.has(page))).toEqual(
            consumer,
          );
          expect(manufacturer.every((page) => builtPages.includes(page))).toBe(
            true,
          );
        },
      ),
    );
  });
});
