// Which pages of the staff area an organization of each kind has, and which of them a role
// sees. The expected tables are written out here as literals, so a change to `ADMIN_PAGE_CAPABILITY` moves the table
// in a reviewed edit of this file rather than moving the oracle with it.
import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  CAPABILITIES,
  ROLES,
  hasCapability,
  type Capability,
  type Role,
} from "../../src/account/index.js";
import {
  ADMIN_PAGES,
  ADMIN_PAGE_CAPABILITY,
  hasAdminPage,
  showsPrices,
  staffPagesFor,
  type AdminOrganizationKind,
  type AdminPage,
} from "../../src/organization-admin/index.js";

const KINDS: readonly AdminOrganizationKind[] = ["consumer", "manufacturer"];
const ROLE_NAMES = Object.keys(ROLES) as Role[];

/** The six pages of the price dashboard; the consumer organization shows no prices (owner, 2026-12-27). */
const CATALOG_PAGES: readonly AdminPage[] = [
  "cabinets",
  "hardware",
  "materials",
  "accessories",
  "defaults",
  "publish",
];

const EVERY_PAGE_IN_ORDER: readonly AdminPage[] = [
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
  "settings",
  "team",
];

const CONSUMER_ADMINISTRATOR_PAGES: readonly AdminPage[] = [
  "kitchens",
  "translations",
  "audit",
  "presets",
  "settings",
  "team",
];

/** Role by kind, the whole 3 x 2 table. */
const EXPECTED_PAGES: Readonly<
  Record<Role, Readonly<Record<AdminOrganizationKind, readonly AdminPage[]>>>
> = {
  administrator: {
    manufacturer: EVERY_PAGE_IN_ORDER,
    consumer: CONSUMER_ADMINISTRATOR_PAGES,
  },
  operator: { manufacturer: ["kitchens"], consumer: ["kitchens"] },
  client: { manufacturer: [], consumer: [] },
};

/** Text that is not a role, including the names an object literal inherits. */
const NOT_A_ROLE = [
  "",
  "root",
  "Administrator",
  " administrator",
  "constructor",
  "__proto__",
  "toString",
];

describe("the page list of the staff area", () => {
  it("names the twelve pages once each, in the order the navigation lists them", () => {
    expect([...ADMIN_PAGES]).toEqual(EVERY_PAGE_IN_ORDER);
    expect(new Set(ADMIN_PAGES).size).toBe(ADMIN_PAGES.length);
  });

  it("asks every page for exactly one capability that the domain lists, and no other page", () => {
    expect(Object.keys(ADMIN_PAGE_CAPABILITY).sort()).toEqual(
      [...EVERY_PAGE_IN_ORDER].sort(),
    );
    for (const page of ADMIN_PAGES) {
      expect(CAPABILITIES).toContain(ADMIN_PAGE_CAPABILITY[page]);
    }
  });

  it("keeps the capability each of the ten existing pages asks of its session today (section 5.1, as today)", () => {
    expect(ADMIN_PAGE_CAPABILITY).toMatchObject({
      kitchens: "design.read.any",
      translations: "translation.edit",
      audit: "audit.read",
      presets: "preset.manage",
      cabinets: "price.edit",
      hardware: "price.edit",
      materials: "price.edit",
      accessories: "price.edit",
      defaults: "price.edit",
      publish: "price.edit",
    });
  });

  it("gives the two new pages their capabilities: settings is organization.manage, team is user.manage", () => {
    expect(ADMIN_PAGE_CAPABILITY.settings).toBe("organization.manage");
    expect(ADMIN_PAGE_CAPABILITY.team).toBe("user.manage");
  });
});

describe("organization.manage: the capability of the settings page", () => {
  it("is listed once by the domain and held by the administrator alone", () => {
    expect(
      CAPABILITIES.filter((c) => c === "organization.manage"),
    ).toHaveLength(1);
    expect(hasCapability("administrator", "organization.manage")).toBe(true);
    expect(hasCapability("operator", "organization.manage")).toBe(false);
    expect(hasCapability("client", "organization.manage")).toBe(false);
  });

  it.each(NOT_A_ROLE)("is not held by the non-role %j", (text) => {
    expect(hasCapability(text, "organization.manage")).toBe(false);
  });

  it("is held by no role that user.manage is not also held by (the two pages are the administrator's pair)", () => {
    for (const role of ROLE_NAMES) {
      expect(hasCapability(role, "organization.manage")).toBe(
        hasCapability(role, "user.manage"),
      );
    }
  });
});

/** What a confirmed account of the role holds: the held capabilities `staffPagesFor` is asked about. */
function heldBy(role: Role): readonly Capability[] {
  return CAPABILITIES.filter((capability) => hasCapability(role, capability));
}

describe("the pages a session sees in each kind of organization", () => {
  it.each(ROLE_NAMES.flatMap((role) => KINDS.map((kind) => ({ role, kind }))))(
    "a confirmed $role in a $kind organization sees the written-out list",
    ({ role, kind }) => {
      expect(staffPagesFor(heldBy(role), kind)).toEqual(
        EXPECTED_PAGES[role][kind],
      );
    },
  );

  it.each(KINDS)(
    "a session that holds nothing sees no page in a %s organization",
    (kind) => {
      expect(staffPagesFor([], kind)).toEqual([]);
    },
  );

  it.each(KINDS)(
    "an unconfirmed administrator, who holds only its own sign-in details, sees no page in a %s organization",
    (kind) => {
      expect(staffPagesFor(["account.manage.own"], kind)).toEqual([]);
    },
  );

  it.each(KINDS)(
    "lists translations in a %s organization for translation.edit alone",
    (kind) => {
      expect(staffPagesFor(["translation.edit"], kind)).toEqual([
        "translations",
      ]);
      expect(staffPagesFor(["audit.read"], kind)).not.toContain("translations");
    },
  );

  it("gives price.edit alone the six catalog pages in a manufacturer organization and none in the consumer one", () => {
    expect(staffPagesFor(["price.edit"], "manufacturer")).toEqual(
      CATALOG_PAGES,
    );
    expect(staffPagesFor(["price.edit"], "consumer")).toEqual([]);
  });

  it("gives organization.manage the settings page alone, and user.manage the team page alone, in both kinds", () => {
    for (const kind of KINDS) {
      expect(staffPagesFor(["organization.manage"], kind)).toEqual([
        "settings",
      ]);
      expect(staffPagesFor(["user.manage"], kind)).toEqual(["team"]);
    }
  });

  it("gives the operator's capabilities the kitchens page and nothing the administrator alone holds", () => {
    expect(staffPagesFor(heldBy("operator"), "manufacturer")).toEqual([
      "kitchens",
    ]);
  });

  it("answers the same for a capability listed twice and in any order", () => {
    const held = heldBy("administrator");

    expect(staffPagesFor([...held, ...held], "consumer")).toEqual(
      staffPagesFor([...held].reverse(), "consumer"),
    );
    expect(staffPagesFor([...held].reverse(), "consumer")).toEqual(
      CONSUMER_ADMINISTRATOR_PAGES,
    );
  });

  it("ignores text that is no capability", () => {
    const held = ["constructor", "__proto__", "", "price", "design.read.any "];

    expect(staffPagesFor(held as Capability[], "manufacturer")).toEqual([]);
  });

  it("hands out a fresh list on every call, so a caller that edits one changes no later answer", () => {
    const held = heldBy("administrator");
    const first = staffPagesFor(held, "consumer") as AdminPage[];
    first.length = 0;

    expect(staffPagesFor(held, "consumer")).toEqual(
      CONSUMER_ADMINISTRATOR_PAGES,
    );
  });

  it("does not change the list it is handed", () => {
    const held = Object.freeze([...heldBy("administrator")]);

    expect(() => staffPagesFor(held, "manufacturer")).not.toThrow();
    expect(held).toEqual(heldBy("administrator"));
  });
});

describe("which pages an organization of a kind has at all, whoever asks", () => {
  it.each(ADMIN_PAGES)("a manufacturer has %s", (page) => {
    expect(hasAdminPage("manufacturer", page)).toBe(true);
  });

  it.each(CATALOG_PAGES)(
    "the consumer organization has no %s: a 404, not a 403",
    (page) => {
      expect(hasAdminPage("consumer", page)).toBe(false);
    },
  );

  it.each(EVERY_PAGE_IN_ORDER.filter((page) => !CATALOG_PAGES.includes(page)))(
    "the consumer organization has %s",
    (page) => {
      expect(hasAdminPage("consumer", page)).toBe(true);
    },
  );

  it("never gives a price page to a kind it does not know, whatever the text", () => {
    for (const kind of ["", "Manufacturer", "platform", "constructor"]) {
      for (const page of CATALOG_PAGES) {
        expect(hasAdminPage(kind as AdminOrganizationKind, page)).toBe(false);
      }
    }
  });
});

describe("over every set of held capabilities and both kinds", () => {
  const heldSet = fc.subarray([...CAPABILITIES]);
  const kind = fc.constantFrom<AdminOrganizationKind>(...KINDS);

  propertyTest.prop([heldSet], { numRuns: 400 })(
    "the consumer organization never gets a price-dashboard page",
    (held) => {
      const pages = staffPagesFor(held, "consumer");

      for (const page of CATALOG_PAGES) {
        expect(pages).not.toContain(page);
      }
    },
  );

  propertyTest.prop([heldSet, kind], { numRuns: 400 })(
    "a page appears only with its capability",
    (held, organizationKind) => {
      for (const page of staffPagesFor(held, organizationKind)) {
        expect(held).toContain(ADMIN_PAGE_CAPABILITY[page]);
      }
    },
  );

  propertyTest.prop([heldSet, kind], { numRuns: 400 })(
    "a page its organization has and its capability allows is never withheld, and the list keeps the page order",
    (held, organizationKind) => {
      const expected = ADMIN_PAGES.filter(
        (page) =>
          held.includes(ADMIN_PAGE_CAPABILITY[page]) &&
          (organizationKind === "manufacturer" ||
            !CATALOG_PAGES.includes(page)),
      );

      expect(staffPagesFor(held, organizationKind)).toEqual(expected);
    },
  );

  propertyTest.prop([heldSet], { numRuns: 300 })(
    "a consumer list is the manufacturer list less the catalog pages, nothing added",
    (held) => {
      expect(staffPagesFor(held, "consumer")).toEqual(
        staffPagesFor(held, "manufacturer").filter(
          (page) => !CATALOG_PAGES.includes(page),
        ),
      );
    },
  );

  propertyTest.prop([heldSet, fc.constantFrom(...CAPABILITIES), kind], {
    numRuns: 400,
  })(
    "holding one more capability never takes a page away",
    (held, added, organizationKind) => {
      const before = staffPagesFor(held, organizationKind);
      const after = staffPagesFor([...held, added], organizationKind);

      for (const page of before) expect(after).toContain(page);
    },
  );

  propertyTest.prop([heldSet, kind], { numRuns: 300 })(
    "lists translations in both kinds exactly when translation.edit is held",
    (held, organizationKind) => {
      expect(
        staffPagesFor(held, organizationKind).includes("translations"),
      ).toBe(held.includes("translation.edit"));
    },
  );
});

describe("whether an organization shows prices", () => {
  it.each([
    ["manufacturer", true],
    ["consumer", false],
  ] as const)("answers for a %s organization", (kind, isPriced) => {
    expect(showsPrices(kind)).toBe(isPriced);
  });
});
