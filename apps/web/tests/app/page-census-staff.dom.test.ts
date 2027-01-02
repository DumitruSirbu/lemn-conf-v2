// @vitest-environment happy-dom
//
// Every staff page of the census, for the new administrator of a freshly provisioned organization: the page's own server
// read runs, what it returns is mounted, and the screens that read over `fetch` are answered by the real route handlers.
// The stores are the persistence package's fakes, holding what the provisioning batch writes. It runs as a production
// build, so no screen is handed a sample. `ro` at no particular width: the matrix of languages and widths is the live pass.
import {
  SAMPLE_PRICE_BOOK,
  listAccessoryIds,
} from "@lemnaria/configurator-domain";
import { createTranslator } from "next-intl";
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import AccessoryPage from "@/app/[locale]/staff/catalog/accessories/[accessoryId]/page";
import AccessoryNewPage from "@/app/[locale]/staff/catalog/accessories/new/page";
import AccessoriesPage from "@/app/[locale]/staff/catalog/accessories/page";
import CabinetPage from "@/app/[locale]/staff/catalog/cabinets/[ruleId]/page";
import CabinetsPage from "@/app/[locale]/staff/catalog/cabinets/page";
import DefaultsPage from "@/app/[locale]/staff/catalog/defaults/page";
import HardwarePage from "@/app/[locale]/staff/catalog/hardware/[tierId]/page";
import HardwareNewPage from "@/app/[locale]/staff/catalog/hardware/new/page";
import HardwareListPage from "@/app/[locale]/staff/catalog/hardware/page";
import MaterialPage from "@/app/[locale]/staff/catalog/materials/[tierId]/page";
import MaterialsPage from "@/app/[locale]/staff/catalog/materials/page";
import VersionPage from "@/app/[locale]/staff/catalog/publish/[versionId]/page";
import HistoryPage from "@/app/[locale]/staff/catalog/publish/history/page";
import PublishPage from "@/app/[locale]/staff/catalog/publish/page";
import StaffAuditPage from "@/app/[locale]/staff/audit/page";
import StaffKitchen3dPage from "@/app/[locale]/staff/kitchens/[id]/3d/page";
import StaffKitchenPage from "@/app/[locale]/staff/kitchens/[id]/page";
import StaffKitchensPage from "@/app/[locale]/staff/kitchens/page";
import StaffPresetsPage from "@/app/[locale]/staff/presets/page";
import StaffTranslationsPage from "@/app/[locale]/staff/translations/page";
import { GET as ACCOUNT_SESSION } from "@/app/api/account/session/route";
import { GET as AUDIT } from "@/app/api/staff/audit/route";
import { GET as KITCHEN_3D } from "@/app/api/staff/kitchens/[id]/3d/route";
import { GET as KITCHEN } from "@/app/api/staff/kitchens/[id]/route";
import { GET as CHANGED_COUNT } from "@/app/api/staff/kitchens/changed-count/route";
import { GET as KITCHENS } from "@/app/api/staff/kitchens/route";
import { GET as PRESETS } from "@/app/api/staff/presets/route";
import { POST as USAGE } from "@/app/api/staff/prices/usage/route";
import { GET as TRANSLATIONS } from "@/app/api/staff/translations/route";
import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import { resetStaffSessionExpiryForTests } from "@/staff/staff-session-expiry";

import roMessages from "../../src/messages/ro.json";
import { accountRequest } from "../support/account-world";
import {
  currentFreshOrganization,
  freshOrganizationWorld,
} from "../support/fresh-organization-world";
import {
  mountInCatalogue,
  type MountedScreen,
} from "../support/render-with-intl";
import { PAGE_CENSUS, isVisited, type VisitedPage } from "./page-census-table";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  connection: () => Promise.resolve(),
}));
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === SESSION_COOKIE_NAME
          ? { value: currentFreshOrganization().administratorSessionValue }
          : undefined,
    }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale }: { locale: "ro" }) =>
    Promise.resolve(createTranslator({ locale, messages: roMessages })),
}));
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.organizationAwareAccountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);
vi.mock("@/lib/server/price-stores", () =>
  import("../support/fresh-organization-world").then((world) =>
    world.freshPriceStoresModule(),
  ),
);
vi.mock("@/lib/server/translations/translation-stores", () =>
  import("../support/fresh-organization-world").then((world) =>
    world.freshTranslationStoresModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-kitchen-reader-instance", () =>
  import("../support/fresh-organization-world").then((world) =>
    world.freshStaffKitchenReaderModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../support/fresh-organization-world").then((world) =>
    world.freshStaffAuditStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () =>
  import("../support/fresh-organization-world").then((world) =>
    world.freshStaffPresetStoreModule(),
  ),
);
// happy-dom has no WebGL: the 3D page's canvas alone is replaced, and the screen around it is the real one.
vi.mock("@/scene/kitchen-canvas", () => ({
  default: () => null,
  ViewOnlyKitchenCanvas: () => null,
}));
vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
  detectWebGLSupport: () => true,
}));

const LOCALE = "ro";
const WAIT_ROUNDS = 200;
const ROUND_MS = 10;

type PageComponent = (props: {
  params: Promise<never>;
  searchParams: Promise<Record<string, never>>;
}) => Promise<ReactNode>;

interface StaffPageUnderTest {
  readonly component: unknown;
  /** The dynamic segments, read from the world at the time of the visit. */
  readonly segments?: () => Readonly<Record<string, string>>;
}

const sentKitchen = () => ({
  id: currentFreshOrganization().plantSentKitchen().id,
});

function firstOf<Item>(items: readonly Item[]): Item {
  const [first] = items;
  if (first === undefined) throw new Error("the template holds none");
  return first;
}

const PAGES: Readonly<Record<string, StaffPageUnderTest>> = {
  audit: { component: StaffAuditPage },
  kitchens: { component: StaffKitchensPage },
  "kitchens/[id]": { component: StaffKitchenPage, segments: sentKitchen },
  "kitchens/[id]/3d": { component: StaffKitchen3dPage, segments: sentKitchen },
  presets: { component: StaffPresetsPage },
  translations: { component: StaffTranslationsPage },
  "catalog/cabinets": { component: CabinetsPage },
  "catalog/cabinets/[ruleId]": {
    component: CabinetPage,
    segments: () => ({
      ruleId: firstOf(SAMPLE_PRICE_BOOK.cabinetRules).ruleId,
    }),
  },
  "catalog/materials": { component: MaterialsPage },
  "catalog/materials/[tierId]": {
    component: MaterialPage,
    segments: () => ({
      tierId: firstOf(SAMPLE_PRICE_BOOK.material.tiers).tierId,
    }),
  },
  "catalog/hardware": { component: HardwareListPage },
  "catalog/hardware/new": { component: HardwareNewPage },
  "catalog/hardware/[tierId]": {
    component: HardwarePage,
    segments: () => ({
      tierId: firstOf(SAMPLE_PRICE_BOOK.hardware.tiers).tierId,
    }),
  },
  "catalog/accessories": { component: AccessoriesPage },
  "catalog/accessories/new": { component: AccessoryNewPage },
  "catalog/accessories/[accessoryId]": {
    component: AccessoryPage,
    segments: () => ({
      accessoryId: firstOf(listAccessoryIds(SAMPLE_PRICE_BOOK)),
    }),
  },
  "catalog/defaults": { component: DefaultsPage },
  "catalog/publish": { component: PublishPage },
  "catalog/publish/history": { component: HistoryPage },
  "catalog/publish/[versionId]": {
    component: VersionPage,
    segments: () => ({ versionId: currentFreshOrganization().versionId }),
  },
};

const STAFF_ROWS = PAGE_CENSUS.filter(isVisited).filter((row) =>
  row.audience.startsWith("staff-"),
);

function pathOf(row: VisitedPage): string {
  return row.page.replace("[locale]/staff/", "").replace("/page.tsx", "");
}

type Handler = (
  request: ReturnType<typeof accountRequest>,
  context: { params: Promise<{ id: string }> },
) => Promise<Response>;

/** What a staff screen asks on arrival, each answered by the real handler. The one `POST` only counts item usage.
 *  A capture group is the path's kitchen id. */
const ROUTES: readonly (readonly [string, RegExp, Handler])[] = [
  ["GET", /^\/api\/account\/session$/, ACCOUNT_SESSION],
  ["GET", /^\/api\/staff\/audit$/, AUDIT],
  ["GET", /^\/api\/staff\/kitchens$/, KITCHENS],
  ["GET", /^\/api\/staff\/kitchens\/changed-count$/, CHANGED_COUNT],
  ["GET", /^\/api\/staff\/kitchens\/([^/]+)$/, KITCHEN],
  ["GET", /^\/api\/staff\/kitchens\/([^/]+)\/3d$/, KITCHEN_3D],
  ["GET", /^\/api\/staff\/presets$/, PRESETS],
  ["GET", /^\/api\/staff\/translations$/, TRANSLATIONS],
  ["POST", /^\/api\/staff\/prices\/usage$/, USAGE],
];

let unanswered: string[];
let refused: string[];
let inFlight = 0;

/** The request as the server receives it from this administrator's browser. happy-dom's `Request` drops the headers a
 *  browser sets itself, so they are put on after it is made. */
function asTheBrowserSends(
  { pathname, search }: URL,
  { method, body }: { method: string; body: RequestInit["body"] },
) {
  const { host, administratorSessionValue } = currentFreshOrganization();
  const request = accountRequest(pathname, {
    method,
    search,
    headers: { "x-forwarded-for": "192.0.2.10" },
    ...(typeof body === "string" ? { json: body } : {}),
  });
  request.headers.set("host", host);
  request.headers.set("sec-fetch-site", "same-origin");
  request.cookies.set(SESSION_COOKIE_NAME, administratorSessionValue);
  return request;
}

async function answer(
  address: string,
  init: RequestInit = {},
): Promise<Response> {
  const url = new URL(address, "https://census.invalid");
  const method = init.method ?? "GET";
  const asked = `${method} ${url.pathname}`;
  const route = ROUTES.find(
    ([of, pattern]) => of === method && pattern.test(url.pathname),
  );
  if (route === undefined) {
    unanswered.push(asked);
    throw new Error(`no route answers ${asked}`);
  }
  const [, pattern, handler] = route;
  const id = pattern.exec(url.pathname)?.[1] ?? "";
  inFlight += 1;
  try {
    const response = await handler(
      asTheBrowserSends(url, { method, body: init.body }),
      { params: Promise.resolve({ id }) },
    );
    if (!response.ok) refused.push(`${String(response.status)} ${asked}`);
    return response;
  } finally {
    inFlight -= 1;
  }
}

let screen: MountedScreen | undefined;
let errorLines: unknown[][];

beforeEach(async () => {
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  await freshOrganizationWorld();
  unanswered = [];
  refused = [];
  inFlight = 0;
  errorLines = [];
  vi.spyOn(console, "error").mockImplementation((...line: unknown[]) => {
    errorLines.push(line);
  });
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubGlobal("fetch", answer);
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function visit(path: string): Promise<void> {
  const page = PAGES[path];
  if (page === undefined) throw new Error(`no page under test for ${path}`);
  const element = await (page.component as PageComponent)({
    params: Promise.resolve({
      locale: LOCALE,
      ...page.segments?.(),
    }) as Promise<never>,
    searchParams: Promise.resolve({}),
  });
  screen = mountInCatalogue(element as ReactElement, LOCALE);
}

function isDrawn(testId: string): boolean {
  return document.querySelector(`[data-testid="${testId}"]`) !== null;
}

function testIdsOf(row: VisitedPage): string[] {
  return row.states.map((state) => {
    if (state.by !== "test-id") {
      throw new Error(`${row.page}: a staff state is read by test id`);
    }
    return state.testId;
  });
}

/** Lets the screen's reads arrive: until the row is drawn as recorded and no request has been in flight for two rounds
 *  running, or the rounds run out and the caller's assertion says what is missing. */
async function settle(row: VisitedPage): Promise<void> {
  const isDrawnAsRecorded = () =>
    testIdsOf(row).every(isDrawn) && !(row.absent ?? []).some(isDrawn);
  let quietRounds = 0;
  for (let round = 0; round < WAIT_ROUNDS && quietRounds < 2; round += 1) {
    await act(() => new Promise<void>((done) => setTimeout(done, ROUND_MS)));
    const isQuiet = inFlight === 0 && isDrawnAsRecorded();
    quietRounds = isQuiet ? quietRounds + 1 : 0;
  }
}

describe("a freshly provisioned organization's world", () => {
  it("holds what the batch writes: a manufacturer on its own host with no deployment flag, at version 1", () => {
    const { provisioned, host } = currentFreshOrganization();

    expect(provisioned.organizations?.[0]?.kind).toBe("manufacturer");
    expect(host).toBe("atelier-nord.tenants.example");
    expect(provisioned.organization_settings?.[0]).toMatchObject({
      locales: ["ro", "ru"],
      uses_deployment_notification_address: false,
      uses_deployment_shop_phone: false,
      uses_deployment_origin: false,
    });
    expect(provisioned.price_book_versions?.[0]?.sequence_number).toBe(1);
    expect(provisioned.price_book_draft?.[0]?.changes).toEqual([]);
    expect(provisioned.translation_versions?.[0]?.texts).toEqual({});
  });
});

describe("every staff page of the census, for the new administrator", () => {
  it.each(STAFF_ROWS.map((row) => [pathOf(row), row] as const))(
    "staff/%s draws its recorded state",
    async (path, row) => {
      await visit(path);
      await settle(row);

      expect({
        drawn: testIdsOf(row).filter(isDrawn),
        alsoDrawn: (row.absent ?? []).filter(isDrawn),
        unanswered,
        refused,
        inFlight,
        errorLines,
      }).toEqual({
        drawn: testIdsOf(row),
        alsoDrawn: [],
        unanswered: [],
        refused: [],
        inFlight: 0,
        errorLines: [],
      });
    },
  );
});

describe("the getting-started panel of the kitchens page", () => {
  const openSteps = () =>
    [...document.querySelectorAll('[data-testid="getting-started-panel"] li')]
      .map((step) => step.getAttribute("data-testid"))
      .join(" ");

  function kitchensRow(): VisitedPage {
    const row = STAFF_ROWS.find((each) => pathOf(each) === "kitchens");
    if (row === undefined) throw new Error("no kitchens row");
    return row;
  }

  it("draws the three steps in order for a new organization", async () => {
    await visit("kitchens");
    await settle(kitchensRow());

    expect(openSteps()).toBe(
      "getting-started-prices getting-started-preset getting-started-share",
    );
  });

  it("drops the share step once a visitor has sent a kitchen", async () => {
    currentFreshOrganization().plantSentKitchen();
    const listed: VisitedPage = {
      ...kitchensRow(),
      states: [
        {
          by: "test-id",
          testId: "staff-kitchens-count",
          source: {
            file: "staff/staff-kitchens-list.tsx",
            line: 0,
            text: "staff-kitchens-count",
          },
        },
      ],
    };

    await visit("kitchens");
    await settle(listed);

    expect(openSteps()).toBe("getting-started-prices getting-started-preset");
  });
});

describe("a staff page the census says is drawn differently after the first visit", () => {
  const rows = STAFF_ROWS.filter((row) => row.laterVisits !== undefined);

  it.each(rows.map((row) => [pathOf(row), row] as const))(
    "staff/%s draws its later state on the second visit",
    async (path, row) => {
      const later: VisitedPage = { ...row, ...row.laterVisits };
      await visit(path);
      await settle(row);
      screen?.unmount();

      await visit(path);
      await settle(later);

      expect({
        drawn: testIdsOf(later).filter(isDrawn),
        alsoDrawn: (later.absent ?? []).filter(isDrawn),
        errorLines,
      }).toEqual({
        drawn: testIdsOf(later),
        alsoDrawn: [],
        errorLines: [],
      });
    },
  );
});
