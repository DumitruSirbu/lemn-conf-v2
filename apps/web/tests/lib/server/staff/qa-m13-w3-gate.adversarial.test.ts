// M13 W3, adversarial: the presets page's gate, pinned outcome by outcome (A3-2) and not by parity with the signed-in gate,
// then the page that stands on it with the real gate in between (only the session read, the cookie and the framework's
// redirect are replaced). Every caller the gate can meet, and every built-page subset the navigation can be handed.
import type { Role } from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ForbiddenScreen } from "@/account/forbidden-screen";
import type { CurrentSession } from "@/lib/server/account/current-session";
import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import type { StaffAreaPage } from "@/staff/staff-paths";
import {
  StaffPresetsScreen,
  StaffPresetsUnavailableScreen,
} from "@/staff/staff-presets-screen";
import { StaffForbiddenScreen } from "@/staff/staff-shell";

import roMessages from "../../../../src/messages/ro.json";
import {
  gateSessionOf,
  type GateSession,
} from "../../../support/staff-gate-session";

const reading = vi.hoisted(() => ({
  session: { kind: "anonymous" } as CurrentSession,
  failure: undefined as Error | undefined,
  hasSessionCookie: false,
}));

vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        reading.hasSessionCookie && name === SESSION_COOKIE_NAME
          ? { value: "x".repeat(43) }
          : undefined,
    }),
}));
vi.mock("next/navigation", () => ({
  unstable_rethrow: () => undefined,
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("not-found");
  },
}));
vi.mock("next/server", () => ({ connection: () => Promise.resolve() }));
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale }: { locale: "ro" | "ru" }) =>
    Promise.resolve(
      createTranslator({
        locale,
        messages: roMessages,
      }),
    ),
}));
vi.mock("@/lib/server/account/current-session", () => ({
  readCurrentSessionOrThrow: () =>
    reading.failure === undefined
      ? Promise.resolve(reading.session)
      : Promise.reject(reading.failure),
}));

const { readStaffPage, staffNavigationOf } = await import(
  "@/lib/server/staff/staff-page"
);
const { default: StaffPresetsPage, generateMetadata } = await import(
  "../../../../src/app/[locale]/staff/presets/page"
);

const STAFF_ADDRESS = "staff@example.test";
const SEEDED_WORLD_PENDING_PRICES = 0;
/** The administrator's whole menu in the order the plan gives it (A3-1: Presete after Setări implicite). */
const WHOLE_MENU: readonly StaffAreaPage[] = [
  "kitchens",
  "translations",
  "audit",
  "cabinets",
  "hardware",
  "materials",
  "accessories",
  "defaults",
  "publish",
  "presets",
];

function signedIn(role: string, isEmailVerified = true): CurrentSession {
  return {
    kind: "signed-in",
    accountId: "a".repeat(21),
    role: role as Role,
    capabilities: [],
    isEmailVerified,
    email: STAFF_ADDRESS,
  };
}

interface Caller {
  readonly label: string;
  readonly session: CurrentSession;
  readonly hasSessionCookie: boolean;
  readonly failure?: Error;
}

const VISITOR: Caller = {
  label: "a visitor",
  session: { kind: "anonymous" },
  hasSessionCookie: false,
};
const EXPIRED: Caller = {
  label: "a cookie that names no live session",
  session: { kind: "anonymous" },
  hasSessionCookie: true,
};
const STORE_DOWN: Caller = {
  label: "a session store that cannot be read",
  session: { kind: "anonymous" },
  hasSessionCookie: true,
  failure: new Error("store down"),
};
const OPERATOR_FRAME = {
  role: "operator",
  email: STAFF_ADDRESS,
  navigation: ["kitchens"],
} as const;
const ADMINISTRATOR_FRAME = {
  role: "administrator",
  email: STAFF_ADDRESS,
  navigation: WHOLE_MENU,
  pendingPriceCount: SEEDED_WORLD_PENDING_PRICES,
} as const;

type Expected =
  | { readonly kind: "redirect"; readonly to: string }
  | { readonly kind: "unavailable" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "staff-forbidden"; readonly shell: object }
  | (GateSession & {
      readonly kind: "signed-in";
      readonly shell: object;
      readonly organizationKind: "manufacturer";
    });

const MATRIX: readonly (readonly [Caller, Expected])[] = [
  [VISITOR, { kind: "redirect", to: "/ro/account/login" }],
  [
    EXPIRED,
    { kind: "redirect", to: "/ro/account/login?reason=session-expired" },
  ],
  [STORE_DOWN, { kind: "unavailable" }],
  [
    {
      label: "a verified client",
      session: signedIn("client"),
      hasSessionCookie: true,
    },
    { kind: "forbidden" },
  ],
  [
    {
      label: "an unconfirmed client",
      session: signedIn("client", false),
      hasSessionCookie: true,
    },
    { kind: "forbidden" },
  ],
  [
    {
      label: "an unconfirmed operator",
      session: signedIn("operator", false),
      hasSessionCookie: true,
    },
    { kind: "forbidden" },
  ],
  [
    {
      label: "an unconfirmed administrator",
      session: signedIn("administrator", false),
      hasSessionCookie: true,
    },
    { kind: "forbidden" },
  ],
  [
    {
      label: "a role the table does not know",
      session: signedIn("ghost"),
      hasSessionCookie: true,
    },
    { kind: "forbidden" },
  ],
  [
    {
      label: "a verified operator",
      session: signedIn("operator"),
      hasSessionCookie: true,
    },
    { kind: "staff-forbidden", shell: OPERATOR_FRAME },
  ],
  [
    {
      label: "a verified administrator",
      session: signedIn("administrator"),
      hasSessionCookie: true,
    },
    {
      kind: "signed-in",
      shell: ADMINISTRATOR_FRAME,
      organizationKind: "manufacturer",
      ...gateSessionOf("administrator"),
    },
  ],
];

const LABELLED_MATRIX = MATRIX.map(
  ([caller, expected]) => [caller.label, caller, expected] as const,
);

function become(caller: Caller): void {
  reading.session = caller.session;
  reading.hasSessionCookie = caller.hasSessionCookie;
  reading.failure = caller.failure;
}

/** A gate or a page, told by what a person on the other side would see: a redirect by its address. */
async function outcomeOf<Result>(
  run: () => Promise<Result>,
): Promise<{ result: Result } | { redirect: string }> {
  try {
    return { result: await run() };
  } catch (thrown) {
    const message = thrown instanceof Error ? thrown.message : "";
    if (!message.startsWith("redirect:")) throw thrown;
    return { redirect: message.slice("redirect:".length) };
  }
}

beforeEach(() => {
  become(VISITOR);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("the gate of the presets page, outcome by outcome (A3-2)", () => {
  it.each(LABELLED_MATRIX)(
    "answers %s exactly as the plan says",
    async (_label, caller, expected) => {
      become(caller);

      const outcome = await outcomeOf(() =>
        readStaffPage({ locale: "ro", page: "presets" }),
      );

      if (expected.kind === "redirect") {
        expect(outcome).toEqual({ redirect: expected.to });
      } else if ("shell" in expected) {
        expect(outcome).toEqual({ result: expected });
      } else {
        expect(outcome).toEqual({ result: { kind: expected.kind } });
      }
    },
  );

  it.each(["ro", "ru"])(
    "sends a visitor to the login page of the page's own language: %s",
    async (locale) => {
      become(VISITOR);

      expect(
        await outcomeOf(() => readStaffPage({ locale, page: "presets" })),
      ).toEqual({ redirect: `/${locale}/account/login` });
    },
  );

  it("never lists the presets page in an operator's frame, however the page is asked for", async () => {
    become(MATRIX[8]?.[0] ?? VISITOR);

    for (const page of ["kitchens", "audit", "presets", "cabinets"] as const) {
      const read = await readStaffPage({ locale: "ro", page });
      expect("shell" in read && read.shell.navigation).toEqual(["kitchens"]);
    }
  });
});

describe("the presets page, with the real gate under it", () => {
  async function pageFor(caller: Caller, locale = "ro") {
    become(caller);
    return outcomeOf(() =>
      StaffPresetsPage({ params: Promise.resolve({ locale }) }),
    );
  }

  it.each(LABELLED_MATRIX)(
    "draws for %s the screen the plan names",
    async (_label, caller, expected) => {
      const outcome = await pageFor(caller);

      switch (expected.kind) {
        case "redirect":
          expect(outcome).toEqual({ redirect: expected.to });
          return;
        case "unavailable":
          expect("result" in outcome && outcome.result.type).toBe(
            StaffPresetsUnavailableScreen,
          );
          return;
        case "forbidden":
          expect("result" in outcome && outcome.result.type).toBe(
            ForbiddenScreen,
          );
          return;
        case "staff-forbidden":
          expect("result" in outcome && outcome.result.type).toBe(
            StaffForbiddenScreen,
          );
          expect("result" in outcome && outcome.result.props).toEqual({
            locale: "ro",
            page: "presets",
            context: expected.shell,
          });
          return;
        case "signed-in":
          expect("result" in outcome && outcome.result.type).toBe(
            StaffPresetsScreen,
          );
          expect("result" in outcome && outcome.result.props).toEqual({
            locale: "ro",
            context: expected.shell,
          });
      }
    },
  );

  it("draws no word of the staff area for anyone who is not staff", async () => {
    const outcome = await pageFor(MATRIX[3]?.[0] ?? VISITOR);

    expect(
      JSON.stringify("result" in outcome ? outcome.result.props : {}),
    ).not.toMatch(/presets|operator|administrator/u);
  });

  it("is not found for a locale the site does not serve, whoever asks", async () => {
    for (const [caller] of MATRIX) {
      expect(await pageFor(caller, "xx").catch((e: unknown) => e)).toEqual(
        new Error("not-found"),
      );
    }
  });
});

describe("the title of the presets page, built before the gate runs", () => {
  it.each(["ro", "ru"])(
    "is the brand and nothing that names the page: %s",
    async (locale) => {
      const metadata = await generateMetadata({
        params: Promise.resolve({ locale }),
      });

      expect(metadata.title).toBe(roMessages.brand);
      expect(JSON.stringify(metadata.title)).not.toContain(
        roMessages.staffPresets.title,
      );
    },
  );

  it("is not found for a locale the site does not serve", async () => {
    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "xx" }) }),
    ).rejects.toThrow("not-found");
  });
});

describe("the navigation of the real server, for any set of built pages", () => {
  const ADMINISTRATOR = {
    role: "administrator",
    isEmailVerified: true,
  } as const;

  it.each([
    ["an operator", { role: "operator", isEmailVerified: true }],
    [
      "an unconfirmed administrator",
      { role: "administrator", isEmailVerified: false },
    ],
    ["a client", { role: "client", isEmailVerified: true }],
  ] as const)(
    "never offers %s the presets page, whatever is built",
    (_label, holder) => {
      expect(
        staffNavigationOf(holder, {
          kind: "manufacturer",
          builtPages: WHOLE_MENU,
        }),
      ).not.toContain("presets");
    },
  );

  it("offers a verified administrator every built page in the plan's order, in any order they were built, presets last", () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray([...WHOLE_MENU], { minLength: 0 }),
        (built) => {
          const offered = staffNavigationOf(ADMINISTRATOR, {
            kind: "manufacturer",
            builtPages: built,
          });

          expect(offered).toEqual(
            WHOLE_MENU.filter((page) => built.includes(page)),
          );
        },
      ),
      { numRuns: 300 },
    );
  });

  it("is the administrator's whole menu by default, and the operator's kitchens only", () => {
    expect(staffNavigationOf(ADMINISTRATOR, { kind: "manufacturer" })).toEqual(
      WHOLE_MENU,
    );
    expect(
      staffNavigationOf(
        { role: "operator", isEmailVerified: true },
        { kind: "manufacturer" },
      ),
    ).toEqual(["kitchens"]);
  });
});
