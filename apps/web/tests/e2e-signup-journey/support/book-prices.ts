import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  ITEM_ID_MEMBER_OF_KIND,
  parsePriceBook,
  type CatalogueAvailability,
  type Design,
  type ItemRef,
  type PriceBook,
  type PricedDesign,
} from "@lemnaria/configurator-domain";

import {
  priceAgainstBook,
  type ActivePriceBook,
} from "../../../src/price/price-book-root";
import { ownerQuery } from "../../e2e-signup/support/owner-database";

// What a kitchen costs under a book, computed in the test from the rows the database holds and from the design document
// the visitor's own browser was served, with the product's pricing query. A page's figure is compared with this and
// never the other way round: the test reads the book from the owner's connection, the page got it from the application's.

export interface BookOfAnOrganization {
  readonly sequenceNumber: number;
  readonly root: ActivePriceBook;
}

/** The newest published version of an organization (the active one, or the one with this sequence number). */
export async function bookOfOrganization(
  organizationId: number,
  sequenceNumber?: number,
): Promise<BookOfAnOrganization> {
  const book = await readableBookOfOrganization(organizationId, sequenceNumber);
  if (book === undefined) {
    throw new Error(
      `organization ${String(organizationId)} has no published price book version that can be read`,
    );
  }
  return book;
}

/**
 * The same, or nothing when the version the application would price from does not parse: such an organization shows no
 * price at all, and a figure read from it would be a figure the page does not show.
 */
export async function readableBookOfOrganization(
  organizationId: number,
  sequenceNumber?: number,
): Promise<BookOfAnOrganization | undefined> {
  const [version] = await ownerQuery(
    `select id, sequence_number::int as sequence_number, book from price_book_versions
     where organization_id = $1::bigint and ($2::int is null or sequence_number = $2::int)
     order by sequence_number desc limit 1`,
    [organizationId, sequenceNumber ?? null],
  );
  if (version === undefined) return undefined;
  const parsed = parsePriceBook(version.book);
  if (!parsed.ok) return undefined;
  const book: PriceBook = parsed.book;
  return {
    sequenceNumber: Number(version.sequence_number),
    root: {
      kind: "active",
      versionId: String(version.id),
      book,
      availability: await availabilityOf(organizationId),
    },
  };
}

/** What is switched off at the head of an organization's availability log, as the application reads it. */
async function availabilityOf(
  organizationId: number,
): Promise<CatalogueAvailability> {
  const rows = await ownerQuery(
    `select h.revision::text as revision, c.item_kind, c.item_id
     from catalogue_availability_head h
     left join lateral (
       select latest.item_kind, latest.item_id
       from (
         select distinct on (l.item_kind, l.item_id) l.item_kind, l.item_id, l.active
         from catalogue_availability_changes l
         where l.organization_id = $1::bigint and l.revision <= h.revision
         order by l.item_kind, l.item_id, l.revision desc
       ) latest
       where not latest.active
     ) c on true
     where h.organization_id = $1::bigint
     order by c.item_kind, c.item_id`,
    [organizationId],
  );
  const disabled = rows
    .filter((row) => row.item_kind !== null)
    .map((row) => itemOf(String(row.item_kind), String(row.item_id)));
  return {
    revision: typeof rows[0]?.revision === "string" ? rows[0].revision : "0",
    disabled,
  };
}

function itemOf(kind: string, id: string): ItemRef {
  const member =
    ITEM_ID_MEMBER_OF_KIND[kind as keyof typeof ITEM_ID_MEMBER_OF_KIND];
  return { kind, [member]: id } as unknown as ItemRef;
}

/** The design priced under a book; a refusal is a failure of the test, whose message holds the code and nothing else. */
export function pricingOf(root: ActivePriceBook, design: Design): PricedDesign {
  const result = priceAgainstBook(
    root,
    design,
    buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
  );
  if (!result.ok) {
    throw new Error(`the design could not be priced: ${result.failure.code}`);
  }
  return result.priced;
}

/**
 * The rules of the book that price a manufacturer's cabinet standing in this design, dearest first: the only prices whose
 * change can move this kitchen's total. A rule prices a catalogue row, and a line names the row it was priced as.
 */
export function ruleIdsOfTheKitchen(
  root: ActivePriceBook,
  design: Design,
): string[] {
  const dearestFirst = pricingOf(root, design)
    .lines.filter(
      (line) =>
        line.kind === "cabinet" &&
        line.suppliedBy === "manufacturer" &&
        line.amountMinor > 0,
    )
    .sort((left, right) => right.amountMinor - left.amountMinor);
  const ruleIds = dearestFirst.flatMap((line) => {
    const rule = root.book.cabinetRules.find(
      (candidate) =>
        line.kind === "cabinet" && candidate.buildId === line.pricedAsBuildId,
    );
    return rule === undefined ? [] : [rule.ruleId];
  });
  return [...new Set(ruleIds)];
}

/** The newest sequence number an organization has published, or 0: what a published book is counted by. */
export async function latestSequenceOf(
  organizationId: number,
): Promise<number> {
  const [row] = await ownerQuery(
    "select coalesce(max(sequence_number), 0)::int as latest from price_book_versions where organization_id = $1::bigint",
    [organizationId],
  );
  return Number(row?.latest);
}

export async function statusOfOrganization(
  organizationId: number,
): Promise<string> {
  const [row] = await ownerQuery(
    "select status from organizations where id = $1::bigint",
    [organizationId],
  );
  return String(row?.status);
}
