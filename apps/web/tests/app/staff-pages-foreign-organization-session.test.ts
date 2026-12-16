import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ForbiddenScreen } from "@/account/forbidden-screen";
import { BUILT_STAFF_PAGES } from "@/lib/server/staff/staff-page";
import { BUILT_CATALOG_PAGES } from "@/price-dashboard/catalog-pages";
import { StaffForbiddenScreen } from "@/staff/staff-shell";

import roMessages from "../../src/messages/ro.json";
import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../lib/server/organization/directory-for-tests";
import {
  aDesignId,
  captureConsole,
  cookieOfValue,
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
  type OrganizationSignedInAccount,
} from "../support/account-world";
import { serveRequestsFrom } from "../support/request-world";

/**
 * M18 W9-5 (D13), the staff PAGES: a staff session issued by organization B, presented on A's host, is answered as a
 * cookie that names no live session there (the login redirect with `reason=session-expired`) and never draws a staff
 * screen. Every `page.tsx` under `app/[locale]/staff` is driven through its own default export, so a page that skipped
 * the gate would answer the foreign session with a screen. The census holds the list both ways against the disk; the
 * control is the same session on B's own host, which passes the gate on every page. The session read is the real one,
 * over an organization-aware world of two organizations on one fake database: B's session row is really there for
 * A's host to reach if the gate asked the wrong partition.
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

interface PageProps {
  params: Promise<Record<string, string>>;
  searchParams: Promise<Record<string, string>>;
}

interface PageModule {
  default: (props: never) => Promise<unknown>;
}

interface StaffPageUnderTest {
  readonly load: () => Promise<PageModule>;
  /** What the route's own segments hold besides the locale. */
  readonly segments: Readonly<Record<string, string>>;
}

const STAFF_ROOT = join(__dirname, "../../src/app/[locale]/staff");
const A_DESIGN_ID = aDesignId();
const ANY_SEGMENT = "anything";

/** Every `page.tsx` under `app/[locale]/staff`, keyed by its directory below `staff/`. */
const STAFF_PAGES: Readonly<Record<string, StaffPageUnderTest>> = {
  audit: {
    load: () => import("../../src/app/[locale]/staff/audit/page"),
    segments: {},
  },
  kitchens: {
    load: () => import("../../src/app/[locale]/staff/kitchens/page"),
    segments: {},
  },
  "kitchens/[id]": {
    load: () => import("../../src/app/[locale]/staff/kitchens/[id]/page"),
    segments: { id: A_DESIGN_ID },
  },
  "kitchens/[id]/3d": {
    load: () => import("../../src/app/[locale]/staff/kitchens/[id]/3d/page"),
    segments: { id: A_DESIGN_ID },
  },
  presets: {
    load: () => import("../../src/app/[locale]/staff/presets/page"),
    segments: {},
  },
  translations: {
    load: () => import("../../src/app/[locale]/staff/translations/page"),
    segments: {},
  },
  "catalog/accessories": {
    load: () => import("../../src/app/[locale]/staff/catalog/accessories/page"),
    segments: {},
  },
  "catalog/accessories/[accessoryId]": {
    load: () =>
      import(
        "../../src/app/[locale]/staff/catalog/accessories/[accessoryId]/page"
      ),
    segments: { accessoryId: ANY_SEGMENT },
  },
  "catalog/accessories/new": {
    load: () =>
      import("../../src/app/[locale]/staff/catalog/accessories/new/page"),
    segments: {},
  },
  "catalog/cabinets": {
    load: () => import("../../src/app/[locale]/staff/catalog/cabinets/page"),
    segments: {},
  },
  "catalog/cabinets/[ruleId]": {
    load: () =>
      import("../../src/app/[locale]/staff/catalog/cabinets/[ruleId]/page"),
    segments: { ruleId: ANY_SEGMENT },
  },
  "catalog/defaults": {
    load: () => import("../../src/app/[locale]/staff/catalog/defaults/page"),
    segments: {},
  },
  "catalog/hardware": {
    load: () => import("../../src/app/[locale]/staff/catalog/hardware/page"),
    segments: {},
  },
  "catalog/hardware/[tierId]": {
    load: () =>
      import("../../src/app/[locale]/staff/catalog/hardware/[tierId]/page"),
    segments: { tierId: ANY_SEGMENT },
  },
  "catalog/hardware/new": {
    load: () =>
      import("../../src/app/[locale]/staff/catalog/hardware/new/page"),
    segments: {},
  },
  "catalog/materials": {
    load: () => import("../../src/app/[locale]/staff/catalog/materials/page"),
    segments: {},
  },
  "catalog/materials/[tierId]": {
    load: () =>
      import("../../src/app/[locale]/staff/catalog/materials/[tierId]/page"),
    segments: { tierId: ANY_SEGMENT },
  },
  "catalog/publish": {
    load: () => import("../../src/app/[locale]/staff/catalog/publish/page"),
    segments: {},
  },
  "catalog/publish/[versionId]": {
    load: () =>
      import("../../src/app/[locale]/staff/catalog/publish/[versionId]/page"),
    segments: { versionId: ANY_SEGMENT },
  },
  "catalog/publish/history": {
    load: () =>
      import("../../src/app/[locale]/staff/catalog/publish/history/page"),
    segments: {},
  },
};

const PAGE_DIRECTORIES = Object.keys(STAFF_PAGES).sort();
const PAGES_BY_DIRECTORY = Object.entries(STAFF_PAGES).sort(([a], [b]) =>
  a.localeCompare(b),
);

function pageDirectoriesOnDisk(directory = STAFF_ROOT): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return pageDirectoriesOnDisk(path);
    if (entry.name !== "page.tsx") return [];
    return [relative(STAFF_ROOT, directory).split(sep).join("/")];
  });
}

/** The staff area page a route belongs to: its first segment, or its second under `catalog/`. */
function areaPageOf(directory: string): string {
  const [first = "", second = ""] = directory.split("/");
  return first === "catalog" ? second : first;
}

describe("the staff pages this suite drives", () => {
  it("are every page.tsx on disk and nothing else", () => {
    expect(PAGE_DIRECTORIES).toEqual(pageDirectoriesOnDisk().sort());
  });

  it("belong to the staff area pages the gate lists as built, and every built page has a screen on disk", () => {
    const builtPages = new Set<string>([
      ...BUILT_STAFF_PAGES,
      ...BUILT_CATALOG_PAGES,
    ]);

    expect(new Set(PAGE_DIRECTORIES.map(areaPageOf))).toEqual(builtPages);
    expect(new Set(pageDirectoriesOnDisk().map(areaPageOf))).toEqual(
      builtPages,
    );
  });
});

type Outcome =
  | { readonly kind: "redirect"; readonly address: string }
  | { readonly kind: "not-found" }
  | { readonly kind: "screen"; readonly screen: unknown }
  | { readonly kind: "failed"; readonly message: string };

async function outcomeOf(
  page: StaffPageUnderTest,
  hostAndCookie: { host: string; cookie: string | undefined },
): Promise<Outcome> {
  serveRequestsFrom(hostAndCookie.host);
  framework.cookie = hostAndCookie.cookie;
  const { default: pageModule } = await page.load();
  const render = pageModule as (props: PageProps) => Promise<unknown>;
  const params = Promise.resolve({ locale: "ro", ...page.segments });
  try {
    const searchParams = Promise.resolve({});
    return { kind: "screen", screen: await render({ params, searchParams }) };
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

const LOGIN_PATH = "/ro/account/login";
const LOGIN_AS_EXPIRED = `${LOGIN_PATH}?reason=session-expired`;
const SESSION_VALUE_LENGTH = 43;

let world: OrganizationAwareAccountWorld;
let staffOfB: OrganizationSignedInAccount;

beforeEach(async () => {
  world = freshOrganizationAwareAccountWorld([ACME.id, BETA.id]);
  captureConsole();
  staffOfB = await seedSignedInAccountOf(
    BETA.id,
    "administrator-of-b@example.test",
  );
  world
    .storesOf(BETA.id)
    .accounts.setRoleOf(staffOfB.accountId, "administrator");
  world.asked.sessions.length = 0;
  framework.cookie = undefined;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A screen that is not a refusal; a page that names one record may also be the page's own not-found for that record. */
function passedTheGate(outcome: Outcome, isDetailPage: boolean): boolean {
  if (outcome.kind === "not-found") return isDetailPage;
  return outcome.kind === "screen" && !isAStaffOrAccountRefusal(outcome.screen);
}

function isAStaffOrAccountRefusal(screen: unknown): boolean {
  const type = (screen as { type?: unknown } | null)?.type;
  return type === ForbiddenScreen || type === StaffForbiddenScreen;
}

describe.each(PAGES_BY_DIRECTORY)("staff page %s", (_directory, page) => {
  // A page that names one record judges the record after the gate, so a record the fake world does not hold is the
  // page's own not-found: the gate has let the session in, and the foreign arm's redirect is what it is told apart from.
  const isDetailPage = Object.keys(page.segments).length > 0;

  it("answers B's administrator session on A's host as it answers a cookie that names no live session there", async () => {
    const foreign = await outcomeOf(page, {
      host: ACME_HOST,
      cookie: staffOfB.cookie,
    });
    const askedForForeign = [...world.asked.sessions];
    const unknown = await outcomeOf(page, {
      host: ACME_HOST,
      cookie: cookieOfValue("x".repeat(SESSION_VALUE_LENGTH)),
    });

    expect(foreign).toEqual({ kind: "redirect", address: LOGIN_AS_EXPIRED });
    expect(foreign).toEqual(unknown);
    expect(askedForForeign).not.toHaveLength(0);
    expect(new Set(askedForForeign)).toEqual(new Set([ACME.id]));
  });

  it("sends a visitor with no cookie to the plain login page, which is the same address without the reason", async () => {
    const visitor = await outcomeOf(page, {
      host: ACME_HOST,
      cookie: undefined,
    });

    expect(visitor).toEqual({ kind: "redirect", address: LOGIN_PATH });
  });

  it("lets the same session through the gate on B's own host, reading it under B alone", async () => {
    const own = await outcomeOf(page, {
      host: BETA_HOST,
      cookie: staffOfB.cookie,
    });

    expect(passedTheGate(own, isDetailPage)).toBe(true);
    expect(world.asked.sessions).not.toHaveLength(0);
    expect(new Set(world.asked.sessions)).toEqual(new Set([BETA.id]));
  });
});
