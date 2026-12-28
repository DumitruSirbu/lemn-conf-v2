import {
  MAX_IDENTIFIER_LENGTH,
  MAX_PLACEMENTS,
  STAFF_KITCHEN_SEARCH_MAX_LENGTH,
  STAFF_KITCHEN_SEGMENTS,
  isRequestStatus,
  isUnstorableText,
  shownRequestStatus,
  staffKitchenOffsetOf,
} from "@lemnaria/configurator-domain";
import type {
  Design,
  PriceBookCurrency,
  RequestStatus,
  StaffKitchenQuery,
  StaffKitchenVisibility,
} from "@lemnaria/configurator-domain";

import type { DesignRevision } from "./design-revision.js";
import type { StaffAuditAccountRef } from "./staff-audit-store.js";

export type StaffKitchenReaderOperation =
  | "list staff kitchens"
  | "count changed staff kitchens"
  | "read a staff kitchen";

/**
 * Why a call failed, in the few kinds a route acts on:
 * - `unavailable`: a table is missing (42P01) or the application role lacks a grant (42501). The route answers 503.
 * - `invalid-query`: code refused the request before any statement.
 * - `unexpected-answer`: the database answered with something that is not the row this port reads.
 * - `database`: any other refusal or failure.
 */
export type StaffKitchenReaderFailure =
  | "unavailable"
  | "invalid-query"
  | "unexpected-answer"
  | "database";

const FAILURE_REASON: Readonly<Record<StaffKitchenReaderFailure, string>> = {
  unavailable: "a table it reads, or the grant to read it, is not in place",
  "invalid-query": "the query is not one this reader runs",
  "unexpected-answer":
    "the database answered with something this port does not read",
  database: "the database gave no trustworthy answer",
};

/**
 * Its message is built from fixed text and holds no value: no id, address, search text or driver text. A cause, when
 * there is one, is built (ADR 0146 B3, ADR 0153 d3): the driver error's type name and SQLSTATE and nothing else.
 */
export class StaffKitchenReaderError extends Error {
  readonly operation: StaffKitchenReaderOperation;
  readonly failure: StaffKitchenReaderFailure;

  constructor(
    operation: StaffKitchenReaderOperation,
    failure: StaffKitchenReaderFailure,
    options?: ErrorOptions,
  ) {
    super(
      `The staff kitchen reader could not ${operation}: ${FAILURE_REASON[failure]}.`,
      options,
    );
    this.name = "StaffKitchenReaderError";
    this.operation = operation;
    this.failure = failure;
  }
}

/**
 * What the request status column holds, as staff are shown it. `null` is a draft, which has no request and so no
 * status. `unrecognised` is a stored status this build's list does not name; it is never read as `new`.
 */
export type ShownStaffStatus = RequestStatus | "unrecognised" | null;

/** The account behind a kitchen on the list, from the profile: the e-mail as typed, and the two optional profile fields.
 *  The list never reads the postal address or a credential column. */
export interface StaffKitchenClient {
  readonly id: string;
  readonly email: string;
  readonly name: string | null;
  readonly phone: string | null;
}

/** The account behind one kitchen: the list's fields and the profile's postal address as stored (`null` when none was
 *  given). Only the kitchen's read selects the address; no credential column is read. */
export interface StaffKitchenDetailClient extends StaffKitchenClient {
  readonly address: string | null;
}

export interface StaffListedKitchen {
  readonly id: string;
  readonly name: string | null;
  /**
   * The kitchen's document, for the list's thumbnail; `null` when this build cannot read it. It is a whole kitchen,
   * so a route sends only what the thumbnail needs and never the document as stored.
   */
  readonly design: Design | null;
  /** `null` for a kitchen no account owns, and for one whose account no longer resolves. */
  readonly client: StaffKitchenClient | null;
  readonly isSent: boolean;
  readonly isHidden: boolean;
  readonly sentAt: Date | null;
  readonly updatedAt: Date;
  readonly requestStatus: ShownStaffStatus;
  /**
   * Whether the kitchen changed after staff last saw it: sent, and its revision differs from the greater of the seen
   * revision and the latest submission's (ADR 0178 A-12). Judged in SQL; the revision stays opaque above it. `false`
   * for a kitchen never sent, which never shows the badge.
   */
  readonly isChangedSinceSeen: boolean;
  /**
   * When staff last saw the kitchen, by the mark that counts: the seen row's `seen_at`, which moves only when a mark
   * raises the revision, so it describes the revision the row keeps. `null` when no mark counts: none was made, or the one
   * held is above the kitchen's own revision, which the changed judgement also ignores.
   */
  readonly seenAt: Date | null;
}

export interface StaffKitchenPage {
  /** Every kitchen the query matches, counted in the snapshot of the page. */
  readonly total: number;
  /**
   * How many sent kitchens are changed after seen, whatever the segment, status, search and `onlyChanged` of the query:
   * the number the menu counter shows (A-12). Counted in the snapshot of the page, by the same judgement as
   * `isChangedSinceSeen`, so it equals the rows an unfiltered `onlyChanged` query returns over all its pages.
   */
  readonly changedCount: number;
  readonly page: number;
  readonly pageSize: number;
  readonly kitchens: readonly StaffListedKitchen[];
}

/** The latest request stored for the kitchen: the day it was stored, and nothing the client typed in it (the
 *  application role cannot read those columns, ADR 0153 d1). Its reference is not read: no screen shows it. */
export interface StaffKitchenRequest {
  readonly sentAt: Date;
}

export interface StaffKitchenStatus {
  readonly value: RequestStatus | "unrecognised";
  /** `null` while no status has been saved and the kitchen shows as new. */
  readonly change: {
    readonly by: StaffAuditAccountRef;
    readonly at: Date;
  } | null;
}

export interface StaffKitchenNote {
  readonly id: string;
  readonly text: string;
  readonly createdAt: Date;
  /** Shown to staff only; the client's own export leaves the author out. */
  readonly author: StaffAuditAccountRef;
}

/**
 * The total the latest request was priced at when it was sent, as stored in its snapshot
 * (`contact_submissions.priced`): never priced again, so a later publish does not move it (ADR 0154). With the
 * snapshot's cabinet lines (`StaffKitchenSentCabinetLine`), the only members of the snapshot that are read.
 */
export interface StaffKitchenSentTotal {
  /** Minor units, a whole number a `number` holds exactly. */
  readonly totalMinor: number;
  readonly currency: PriceBookCurrency;
}

/**
 * One cabinet line of the snapshot stored with the latest request: the placement it priced and the amount it was priced
 * at, in minor units, a whole number a `number` holds exactly. A line of any other kind is not read.
 */
export interface StaffKitchenSentCabinetLine {
  readonly placementId: string;
  readonly amountMinor: number;
}

export interface StaffKitchenDetail {
  readonly id: string;
  readonly name: string | null;
  /**
   * The revision the page displays, as `designs.revision` holds it: an opaque digit string, never parsed, ordered or
   * incremented above SQL. The page sends it back when it marks the kitchen seen (A-12).
   */
  readonly revision: DesignRevision;
  /** As `StaffListedKitchen.isChangedSinceSeen`: computed in the statement that read `revision`. */
  readonly isChangedSinceSeen: boolean;
  /** `null` when this build cannot read the stored document. */
  readonly design: Design | null;
  readonly isSent: boolean;
  readonly isHidden: boolean;
  readonly sentAt: Date | null;
  readonly updatedAt: Date;
  readonly client: StaffKitchenDetailClient | null;
  readonly request: StaffKitchenRequest | null;
  /**
   * The total stored with the latest request: `null` for a kitchen with no request, and for a request whose snapshot
   * holds no total this build can read. A request linked to a design always stores a snapshot, so `null` is never "an
   * unpriced request" in the application's own data.
   */
  readonly sentTotal: StaffKitchenSentTotal | null;
  /**
   * The cabinet lines stored with the latest request, at most `MAX_PLACEMENTS`, in the snapshot's order; empty for a
   * kitchen with no request and for a snapshot whose lines this build cannot read. A line this build cannot read is
   * left out, never read as a zero.
   */
  readonly sentCabinetLines: readonly StaffKitchenSentCabinetLine[];
  /** The kitchen as the shop's notice carried it, from the newest unrevoked copy of the latest request; `null` when
   *  none exists or this build cannot read it. */
  readonly asSent: Design | null;
  /** `null` for a draft. */
  readonly status: StaffKitchenStatus | null;
  /** The newest `NOTES_READ_LIMIT` notes, newest first. */
  readonly notes: readonly StaffKitchenNote[];
  /** True when the kitchen holds more notes than `notes` carries. */
  readonly notesTruncated: boolean;
}

/**
 * `none` answers an unknown id, a malformed id, a kitchen its client deleted, and a visitor's unsent draft alike; under
 * `sent-only` it answers any unsent kitchen too.
 */
export type StaffKitchenReading =
  | { readonly kind: "found"; readonly kitchen: StaffKitchenDetail }
  | { readonly kind: "none" };

/**
 * The staff arm for reading kitchens, apart from the client and visitor arms so no predicate of theirs is shared or
 * loosened. A kitchen its client hid is included; one its client deleted is not. No method writes.
 */
export interface StaffKitchenReader {
  /**
   * Throws `StaffKitchenReaderError`. Sent kitchens newest sent first, the others newest changed first; ties by id.
   *
   * The search is over the CLIENT's e-mail (its stored normal form) and profile name, never the kitchen's own name or
   * a request reference, so the screen's label must say the client's name. It is case-insensitive, and folds the
   * Romanian cedilla letters to their comma-below forms (`foldRomanianSearchText`) and nothing else.
   *
   * `visibility` is required, with no default: under `sent-only` an unsent kitchen is in no segment, no total and no
   * page, as if it did not exist.
   */
  listPage(
    query: StaffKitchenQuery,
    visibility: StaffKitchenVisibility,
  ): Promise<StaffKitchenPage>;
  /**
   * Throws `StaffKitchenReaderError`. How many sent, visible kitchens changed after staff saw them: the number
   * `listPage` returns as `changedCount` for any query, without reading a page. It ranks every submission on each call,
   * so a poll bounds its own rate.
   */
  countChanged(): Promise<number>;
  /** Throws `StaffKitchenReaderError`. */
  readOne(
    designId: string,
    visibility: StaffKitchenVisibility,
  ): Promise<StaffKitchenReading>;
}

/** What `designs.id` may hold (legacy ids are not all the generator's 21 characters), as `isKitchenCursor` accepts. */
const DESIGN_ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;

const LIKE_METACHARACTERS = /[\\%_]/g;

/** The most notes `readOne` returns; the newest ones, with `notesTruncated` set when there are more. */
export const NOTES_READ_LIMIT = 100;

/** The cedilla forms of S and T (S, s, T, t) that older keyboards and files type for the comma-below letters. */
export const ROMANIAN_CEDILLA_LETTERS = String.fromCodePoint(
  0x15e,
  0x15f,
  0x162,
  0x163,
);
/** The comma-below forms, in the same order, that the cedilla letters fold to. */
export const ROMANIAN_COMMA_BELOW_LETTERS = String.fromCodePoint(
  0x218,
  0x219,
  0x21a,
  0x21b,
);

/**
 * The cabinet lines of a stored snapshot, as the kitchen's statement projects them. Anything that is not an array reads
 * as no lines; of the first `MAX_PLACEMENTS` entries, one is kept only when its id is a string of at most
 * `MAX_IDENTIFIER_LENGTH` and its amount a non-negative safe integer. Shared by every store of this port, so they agree.
 */
export function sentCabinetLinesFrom(
  stored: unknown,
): readonly StaffKitchenSentCabinetLine[] {
  if (!Array.isArray(stored)) return [];
  return (stored as readonly unknown[])
    .slice(0, MAX_PLACEMENTS)
    .flatMap((entry) => {
      const line = sentCabinetLineFrom(entry);
      return line === undefined ? [] : [line];
    });
}

function sentCabinetLineFrom(
  entry: unknown,
): StaffKitchenSentCabinetLine | undefined {
  const placementId = ownMember(entry, "placementId");
  const amountMinor = ownMember(entry, "amountMinor");
  if (!isStoredPlacementId(placementId)) return undefined;
  if (!isStoredAmount(amountMinor)) return undefined;
  return { placementId, amountMinor };
}

/** A member the value holds itself, never one it inherits; `undefined` for a value that is not an object. */
export function ownMember(value: unknown, name: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  return Object.hasOwn(value, name)
    ? (value as Readonly<Record<string, unknown>>)[name]
    : undefined;
}

function isStoredPlacementId(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_IDENTIFIER_LENGTH;
}

function isStoredAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isWellFormedDesignId(value: unknown): value is string {
  return typeof value === "string" && DESIGN_ID_SHAPE.test(value);
}

/** Refuses a query the statement would answer wrongly or not at all; throws an `invalid-query` error. */
export function requireValidStaffKitchenQuery(query: StaffKitchenQuery): void {
  if (isValidStaffKitchenQuery(query)) return;
  throw new StaffKitchenReaderError("list staff kitchens", "invalid-query");
}

function isValidStaffKitchenQuery(query: StaffKitchenQuery): boolean {
  const { segment, status, search, page, onlyChanged } = query;
  return (
    STAFF_KITCHEN_SEGMENTS.some((named) => named === segment) &&
    isValidStatusFilter(segment, status) &&
    isValidSearch(search) &&
    isCountablePage(page) &&
    (onlyChanged === undefined || typeof onlyChanged === "boolean")
  );
}

/** A status filter means something only under the sent segment. */
function isValidStatusFilter(segment: string, status: unknown): boolean {
  return status === null || (segment === "sent" && isRequestStatus(status));
}

function isValidSearch(search: unknown): boolean {
  if (search === null) return true;
  return (
    typeof search === "string" &&
    search !== "" &&
    Array.from(search).length <= STAFF_KITCHEN_SEARCH_MAX_LENGTH &&
    !isUnstorableText(search)
  );
}

function isCountablePage(page: unknown): boolean {
  if (typeof page !== "number") return false;
  try {
    staffKitchenOffsetOf(page);
    return true;
  } catch {
    return false;
  }
}

/**
 * The text with each cedilla letter written as its comma-below letter, one code point for one, so its length is
 * unchanged. Applied to the search here and to the name by the statement's `translate`, it makes the two spellings
 * match; no other letter folds.
 */
export function foldRomanianSearchText(text: string): string {
  return Array.from(text, (character) => {
    const index = ROMANIAN_CEDILLA_LETTERS.indexOf(character);
    return index < 0
      ? character
      : (ROMANIAN_COMMA_BELOW_LETTERS[index] ?? character);
  }).join("");
}

/**
 * The text a `like` matches when the search is a substring of the column: the search with `\`, `%` and `_` made
 * literal, between two `%`. One pass over the characters, so a backslash it adds is never escaped again.
 */
export function likePatternContaining(search: string): string {
  return `%${search.replace(LIKE_METACHARACTERS, "\\$&")}%`;
}

/**
 * The status staff are shown for a stored status text. A stored text outside the list is `unrecognised` on a sent
 * kitchen, and is not read as `new`; a draft has none.
 */
export function shownStaffStatusOf(facts: {
  readonly isSent: boolean;
  readonly storedStatus: string | null;
}): ShownStaffStatus {
  const { isSent, storedStatus } = facts;
  if (storedStatus === null) {
    return shownRequestStatus({ isSent, recorded: null });
  }
  if (!isRequestStatus(storedStatus)) return isSent ? "unrecognised" : null;
  return shownRequestStatus({ isSent, recorded: storedStatus });
}
