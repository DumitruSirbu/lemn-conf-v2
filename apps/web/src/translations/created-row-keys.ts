// **The message keys of the rows the dashboard created, and the book as a customer's page reads it** (M14 W6; ADR 0188 R6,
// security read N3).
//
// A Catalog-created row (a hardware class or a linked accessory) carries authored Romanian and no key into the message
// files (ADR 0178 A-21). Its words are edited in Traduceri and travel inside the merged messages under a **reserved
// namespace**, one message per field: `createdRow.<id>.name` and `createdRow.<id>.description`.
//
// **The key is attached where the book is read for rendering, and nowhere else.** A book the dashboard reads, applies a
// draft to and publishes never holds one: Catalog decides whether a row is keyed by whether it carries a key
// (`structural-changes.ts`), so a key in that book would make a created row look shipped, and the publish would store
// it. `withCreatedRowKeys` returns a copy for the customer's page; `readBookOf` and the publish path never call it.
//
// Pure and client-safe: no driver, no framework module, no server marker. `content.ts` imports it.
import type {
  HardwareTier,
  PriceBook,
  PricedDesign,
} from "@lemnaria/configurator-domain";

/** The namespace no file leaf may use (`created-row-keys.test.ts` is the gate): the only place a created row's words live. */
export const CREATED_ROW_NAMESPACE = "createdRow";

export const CREATED_ROW_FIELDS = ["name", "description"] as const;
export type CreatedRowField = (typeof CREATED_ROW_FIELDS)[number];

/**
 * The shape of an application-minted id, as the store's `isMintedId` checks it. A copy, because this module is client-safe
 * and the store's is not; `created-row-keys.test.ts` pins the two to each other.
 */
const MINTED_ID_SOURCE = "[A-Za-z0-9_-]{21}";
const MINTED_ID = new RegExp(`^${MINTED_ID_SOURCE}$`);
const CREATED_ROW_KEY = new RegExp(
  `^${CREATED_ROW_NAMESPACE}\\.(${MINTED_ID_SOURCE})\\.(${CREATED_ROW_FIELDS.join("|")})$`,
);

export interface CreatedRowKey {
  readonly id: string;
  readonly field: CreatedRowField;
}

/** `createdRow.<id>.<field>`: built only from a row's minted id, never from its rule id. */
export function createdRowKeyOf(id: string, field: CreatedRowField): string {
  if (!MINTED_ID.test(id)) {
    throw new Error("a created row's key is built from its minted id only");
  }
  return `${CREATED_ROW_NAMESPACE}.${id}.${field}`;
}

/** The key of a row's field, or `undefined` for an id that is not a minted one: no such row has a Traduceri row to link to. */
export function createdRowKeyOfMintedId(
  id: string,
  field: CreatedRowField,
): string | undefined {
  return MINTED_ID.test(id) ? createdRowKeyOf(id, field) : undefined;
}

/** The id and field a key names, or `undefined` for anything that is not exactly a created-row key. */
export function parseCreatedRowKey(key: unknown): CreatedRowKey | undefined {
  if (typeof key !== "string") return undefined;
  const match = CREATED_ROW_KEY.exec(key);
  const [, id, field] = match ?? [];
  if (id === undefined || field === undefined) return undefined;
  return { id, field: field as CreatedRowField };
}

/** Whether a key lies in the reserved namespace, well formed or not. A malformed one is refused as `unknown-key`. */
export function isInCreatedRowNamespace(key: unknown): key is string {
  return typeof key === "string" && key.startsWith(`${CREATED_ROW_NAMESPACE}.`);
}

/** A created row of the active book, as far as its words are concerned. */
export interface CreatedRow {
  /** The row's minted `tierId` or `accessoryId`; never its `ruleId`. */
  readonly id: string;
  readonly kind: "hardware" | "accessory";
  /** Authored Romanian: the base of the row's Romanian text. */
  readonly name: string;
  /** Authored Romanian; empty where the row was created without one. */
  readonly description: string;
}

/** The authored Romanian of a field: its base. `null` where the row has no such text (a description it was made without). */
export function authoredTextOf(
  row: CreatedRow,
  field: CreatedRowField,
): string | null {
  const text = field === "name" ? row.name : row.description;
  return text.trim() === "" ? null : text;
}

/** The fields of a row that can be edited in Traduceri: the name, and the description where the row has one. */
export function editableFieldsOf(row: CreatedRow): readonly CreatedRowField[] {
  return CREATED_ROW_FIELDS.filter(
    (field) => authoredTextOf(row, field) !== null,
  );
}

/**
 * The rows the dashboard created in a book: a hardware class with a minted id that names no key (a shipped tier's id is a
 * dotted word and a brand row is unkeyed on purpose), and every linked accessory. Material tiers are never created.
 */
export function createdRowsOf(book: PriceBook): readonly CreatedRow[] {
  const classes = book.hardware.tiers.filter(isCreatedHardwareClass).map(
    (tier): CreatedRow => ({
      id: tier.tierId,
      kind: "hardware",
      name: tier.name,
      description: tier.description,
    }),
  );
  const accessories = book.linkedAccessories
    .filter((accessory) => MINTED_ID.test(accessory.accessoryId))
    .map(
      (accessory): CreatedRow => ({
        id: accessory.accessoryId,
        kind: "accessory",
        name: accessory.name,
        description: accessory.description ?? "",
      }),
    );
  return [...classes, ...accessories];
}

function isCreatedHardwareClass(tier: HardwareTier): boolean {
  return (
    MINTED_ID.test(tier.tierId) &&
    tier.nameKey === undefined &&
    tier.descriptionKey === undefined
  );
}

/**
 * A copy of the book in which every created **hardware class** names the messages its words are in, for the customer's
 * page: the whole-kitchen offer, the settings sheet and the defaults rows read a tier's key off the book. The book itself
 * is never changed, and the copy is never stored: it is made where the book is read for rendering.
 *
 * A created accessory cannot be keyed in the book. The pricing parser reads a linked accessory's words as authored
 * Romanian and refuses a key on it (ADR 0178 A-21), so its key is put on the **priced line** (`withCreatedRowLineKeys`).
 */
export function withCreatedRowKeys(book: PriceBook): PriceBook {
  if (!book.hardware.tiers.some(isCreatedHardwareClass)) return book;
  return {
    ...book,
    hardware: {
      ...book.hardware,
      tiers: book.hardware.tiers.map((tier) =>
        isCreatedHardwareClass(tier) ? keyed(tier, tier.tierId) : tier,
      ),
    },
  };
}

/**
 * The priced lines of a customer's design with each created accessory's line naming the messages its words are in. The
 * lines are derived on every read and stored nowhere, so this is the one place a created accessory's key exists.
 */
export function withCreatedRowLineKeys(
  priced: PricedDesign,
  book: PriceBook,
): PricedDesign {
  const accessories = new Map(
    createdRowsOf(book)
      .filter((row) => row.kind === "accessory")
      .map((row) => [row.id, row] as const),
  );
  if (accessories.size === 0) return priced;
  return {
    ...priced,
    lines: priced.lines.map((line) => {
      const row =
        line.kind === "accessory"
          ? accessories.get(line.accessoryId)
          : undefined;
      return row === undefined ? line : { ...line, ...keysOf(row) };
    }),
  };
}

function keyed<Row extends { readonly description?: string | undefined }>(
  row: Row,
  id: string,
): Row & {
  readonly nameKey: string;
  readonly descriptionKey?: string;
} {
  return { ...row, ...keysOf({ id, description: row.description ?? "" }) };
}

/** The keys of a row's words: always its name's, and its description's only where it has one. */
function keysOf(row: { readonly id: string; readonly description: string }): {
  readonly nameKey: string;
  readonly descriptionKey?: string;
} {
  return {
    nameKey: createdRowKeyOf(row.id, "name"),
    ...(row.description.trim() === ""
      ? {}
      : { descriptionKey: createdRowKeyOf(row.id, "description") }),
  };
}
