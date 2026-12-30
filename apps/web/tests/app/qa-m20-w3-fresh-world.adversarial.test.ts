// Adversarial QA of M20 W3 S4: the census rests on a fake world said to hold what the provisioning batch writes, so the
// stores the pages read are compared with the batch's own rows, and the S2 facts read is run on that world unmocked.
import { CAPABILITIES } from "@lemnaria/configurator-domain";
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { entryOfOrganization } from "@/lib/server/organization/organization-mail-identity";
import { readGettingStartedFacts } from "@/lib/server/staff/getting-started";
import { readActivePriceSequence } from "@/price-dashboard/publish-source";

import {
  currentFreshOrganization,
  freshOrganizationWorld,
} from "../support/fresh-organization-world";
import { useOrganizationDirectory } from "../support/request-world";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  connection: () => Promise.resolve(),
}));
vi.mock("@/lib/server/price-stores", () =>
  import("../support/fresh-organization-world").then((world) =>
    world.freshPriceStoresModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () =>
  import("../support/fresh-organization-world").then((world) =>
    world.freshStaffPresetStoreModule(),
  ),
);
vi.mock("@/lib/server/translations/translation-stores", () =>
  import("../support/fresh-organization-world").then((world) =>
    world.freshTranslationStoresModule(),
  ),
);

/** Every table the batch inserts into; none of them is an audit log, so the first read of the log finds it empty. */
const BATCH_TABLES = [
  "accounts",
  "catalogue_availability_head",
  "csp_report_cursor",
  "kitchen_defaults",
  "organization_domains",
  "organization_settings",
  "organizations",
  "price_book_draft",
  "price_book_versions",
  "translation_draft",
  "translation_versions",
];

let errorLines: unknown[][];

beforeEach(async () => {
  await freshOrganizationWorld();
  errorLines = [];
  vi.spyOn(console, "error").mockImplementation((...line: unknown[]) => {
    errorLines.push(line);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function batchRow(table: string): Readonly<Record<string, unknown>> {
  const [row] = currentFreshOrganization().provisioned[table] ?? [];
  if (row === undefined) throw new Error(`the batch wrote no ${table} row`);
  return row;
}

describe("the fresh-organization world against the rows the batch writes", () => {
  it("holds a row for every insert of the batch, and no audit table among them", () => {
    const tables = Object.keys(currentFreshOrganization().provisioned).sort();

    expect(tables).toEqual(BATCH_TABLES);
  });

  it("serves the batch's price book as version 1, with an empty draft on it", async () => {
    const { prices, versionId } = currentFreshOrganization();
    const row = batchRow("price_book_versions");

    const active = await prices.priceBook.readActive();
    const draft = await prices.priceBook.readDraft();
    if (active.kind !== "found") throw new Error(`active: ${active.kind}`);

    expect(active.version).toMatchObject({
      versionId,
      sequenceNumber: row.sequence_number,
      label: row.label,
    });
    // The publish that stands in for the batch's insert stamps its own id into the book.
    expect(active.version.book).toEqual({
      ...(row.book as object),
      version: versionId,
    });
    expect(draft.changes).toEqual(batchRow("price_book_draft").changes);
  });

  it("serves no saved kitchen default and no item switched off", async () => {
    const { prices } = currentFreshOrganization();

    const defaults = await prices.defaults.read();
    const availability = await prices.availability.readCurrent();

    expect(batchRow("kitchen_defaults").defaults).toEqual({});
    expect(defaults).toEqual({ kind: "none-saved" });
    expect(availability.disabled).toEqual([]);
  });

  it("serves the batch's translation version 1, which holds no text", async () => {
    const { translations } = currentFreshOrganization();
    const row = batchRow("translation_versions");

    const newest = await translations.readNewestVersionId();
    const texts = await translations.readTexts(newest.versionId);

    expect(newest.sequenceNumber).toBe(row.sequence_number);
    expect(texts).toEqual({ kind: "found", texts: row.texts });
  });

  it("serves the batch's host as the organization's canonical one", async () => {
    const { organizationId, host } = currentFreshOrganization();
    expect(batchRow("organization_domains")).toMatchObject({
      host,
      is_canonical: true,
    });

    const entry = await entryOfOrganization(organizationId);

    expect(entry).toMatchObject({
      canonical: { kind: "host", host },
    });
  });
});

describe("the S2 facts read on the fresh organization", () => {
  const ADMINISTRATOR = {
    kind: "manufacturer",
    capabilities: CAPABILITIES,
  } as const;

  function factsOfTheNewOrganization() {
    return readGettingStartedFacts({
      viewer: ADMINISTRATOR,
      organization: currentFreshOrganization().organizationId,
    });
  }

  it("reads version 1 through the real price state read", async () => {
    const { organizationId } = currentFreshOrganization();

    await expect(readActivePriceSequence(organizationId)).resolves.toBe(1);
  });

  // The control for the case below: the production read is sound once the directory says what the batch wrote.
  it("gives every fact once the directory holds the host as canonical", async () => {
    const { organizationId, host } = currentFreshOrganization();
    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [
          {
            id: organizationId,
            slug: "atelier-nord",
            kind: "manufacturer",
            displayName: "Atelier Nord",
            status: "active",
            isFallbackForUnmappedHosts: false,
          },
        ],
        domains: [{ host, organizationId, isCanonical: true }],
      }),
    );

    await expect(factsOfTheNewOrganization()).resolves.toEqual({
      activePriceSequence: 1,
      hasPublishedPreset: false,
      shareLink: `https://${host}/ro`,
    });
  });

  it("gives sequence 1, no preset and the link on the organization's own host, logging nothing", async () => {
    const { host } = currentFreshOrganization();

    const facts = await factsOfTheNewOrganization();

    expect({ facts, errorLines }).toEqual({
      facts: {
        activePriceSequence: 1,
        hasPublishedPreset: false,
        shareLink: `https://${host}/ro`,
      },
      errorLines: [],
    });
  });
});
