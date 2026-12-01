// @vitest-environment happy-dom
//
// The name of a class the catalogue does not key, on its own page (M14 W6, owner ruling O-4): shown as written, with no
// field and no rename button, because its words in both languages are edited in Traduceri. A rename already in the stored
// draft is still shown. A catalogue class keeps its words.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  HARDWARE_RATE_FIELDS,
  SAMPLE_PRICE_BOOK,
  type DraftChange,
  type HardwareTier,
} from "@lemnaria/configurator-domain";

import { resetStaffSessionExpiryForTests } from "@/staff/staff-session-expiry";

import { allIn } from "../support/render-with-intl";
import {
  CREATED,
  CREATED_CLASS,
  rowOf,
  mountHardwareList,
  menuEntry,
  openDialog,
  openMenuOf,
  HETTICH,
  hardwarePageOf,
  mountHardwareEdit,
  press,
  type MountedHardware,
} from "./hardware-harness";
import { roCopy } from "./romanian-copy";
import { leaveTheStaffServer, stubTheStaffServer } from "./staff-frame-harness";

const NAME = roCopy("priceDashboard.hardware.nameLabel");
const TRANSLATE = roCopy("priceDashboard.common.translateAction");
const CREATED_NAME = "GTV Economic";

let mounted: MountedHardware | undefined;

beforeEach(() => {
  stubTheStaffServer();
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  resetStaffSessionExpiryForTests();
  leaveTheStaffServer();
});

async function mountCreated(): Promise<HTMLElement> {
  mounted = await mountHardwareEdit(
    CREATED,
    hardwarePageOf({ changes: CREATED_CLASS }),
  );
  return mounted.container;
}

const headingOf = (container: HTMLElement) =>
  container.querySelector("h1")?.textContent;

const nameFieldsIn = (container: HTMLElement) =>
  allIn<HTMLLabelElement>(container, "label").filter(
    (label) => label.textContent.trim() === NAME,
  );

const translateLinksIn = (container: HTMLElement) =>
  allIn<HTMLAnchorElement>(container, "a").filter(
    (anchor) => anchor.textContent.trim() === TRANSLATE,
  );

describe("a class the catalogue does not key", () => {
  it("shows its name as written, with no field and no rename button, and says where it is edited", async () => {
    const container = await mountCreated();

    expect(nameFieldsIn(container)).toEqual([]);
    expect(headingOf(container)).toBe(CREATED_NAME);
    expect(container.textContent).toContain(CREATED_NAME);
    expect(container.textContent).toContain(
      roCopy("priceDashboard.common.createdTextEditNote"),
    );
    expect(mounted?.draftServer.calls).toEqual([]);
  });

  it("links to its row in Traduceri only when its id is a minted one: the page takes the key built from the id as its search", async () => {
    const minted = "ClassTier000000000001";
    mounted = await mountHardwareEdit(
      minted,
      hardwarePageOf({
        changes: CREATED_CLASS.map((change) => ({
          ...change,
          address:
            "tierId" in change.address
              ? { ...change.address, tierId: minted }
              : change.address,
        })) as typeof CREATED_CLASS,
      }),
    );

    expect(
      translateLinksIn(mounted.container).map((a) => a.getAttribute("href")),
    ).toEqual([
      `/ro/staff/translations?search=${encodeURIComponent(`createdRow.${minted}.name`)}`,
    ]);
    mounted.unmount();
    const unminted = await mountCreated();
    expect(translateLinksIn(unminted)).toEqual([]);
  });
});

describe("a class whose words are the catalogue's", () => {
  it("shows its name as text and offers no field and no link for it", async () => {
    mounted = await mountHardwareEdit(HETTICH, hardwarePageOf());

    expect(nameFieldsIn(mounted.container)).toEqual([]);
    expect(translateLinksIn(mounted.container)).toEqual([]);
    expect(mounted.container.textContent).toContain(
      roCopy("priceDashboard.common.keyedTextNote"),
    );
  });
});

describe("a class the active version holds and the catalogue does not key", () => {
  const PUBLISHED = "hardware.economic";
  const PUBLISHED_NAME = "GTV Economic";
  const publishedTier = {
    tierId: PUBLISHED,
    ruleId: PUBLISHED,
    name: PUBLISHED_NAME,
    description: "",
    ...Object.fromEntries(HARDWARE_RATE_FIELDS.map((field) => [field, 2_000])),
  } as unknown as HardwareTier;
  const storedRename: DraftChange = {
    address: {
      kind: "created-row-text",
      item: { kind: "hardware", tierId: PUBLISHED },
      field: "name",
    },
    value: "GTV Premium",
  };

  function pageWithThePublishedClass(changes: readonly DraftChange[] = []) {
    const page = hardwarePageOf({ changes });
    const book = {
      ...SAMPLE_PRICE_BOOK,
      hardware: {
        ...SAMPLE_PRICE_BOOK.hardware,
        tiers: [...SAMPLE_PRICE_BOOK.hardware.tiers, publishedTier],
      },
    };
    return {
      ...page,
      state: { ...page.state, active: { ...page.state.active, book } },
    };
  }

  it("shows the draft's name, not the active version's, on its page and in the list, for a rename the stored draft already holds", async () => {
    const page = pageWithThePublishedClass([storedRename]);
    mounted = await mountHardwareEdit(PUBLISHED, page);

    expect(headingOf(mounted.container)).toBe("GTV Premium");
    expect(nameFieldsIn(mounted.container)).toEqual([]);

    mounted.unmount();
    mounted = await mountHardwareList(page);
    expect(rowOf(mounted.container, PUBLISHED).textContent).toContain(
      "GTV Premium",
    );
    expect(rowOf(mounted.container, PUBLISHED).textContent).not.toContain(
      PUBLISHED_NAME,
    );
  });

  it("is named by its published name in the question that switches it off, though the list shows the draft's rename", async () => {
    const page = pageWithThePublishedClass([storedRename]);
    mounted = await mountHardwareList(page);
    expect(rowOf(mounted.container, PUBLISHED).textContent).toContain(
      "GTV Premium",
    );

    await openMenuOf(mounted.container, PUBLISHED, "GTV Premium");
    await press(
      menuEntry(
        mounted.container,
        PUBLISHED,
        roCopy("priceDashboard.common.deactivate"),
      ),
    );

    const text = openDialog()?.textContent ?? "";
    expect(text).toContain(
      roCopy("priceDashboard.lifecycle.deactivateTitle", {
        name: PUBLISHED_NAME,
      }),
    );
    expect(text).not.toContain("GTV Premium");
  });
});
