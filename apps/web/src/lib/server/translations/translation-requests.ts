import "server-only";

import { isRevisionShape } from "@lemnaria/configurator-domain";

import { routing, type AppLocale } from "@/i18n/routing";
import {
  onlyMembersOf,
  refusedRequest,
  type Judged,
} from "@/lib/server/staff/staff-body-judgement";
import { GROUP_IDS, type GroupId } from "@/translations/catalogue-groups";
import { isInCreatedRowNamespace } from "@/translations/created-row-keys";
import {
  TRANSLATION_SOURCE_FILTERS,
  TRANSLATION_STATUS_FILTERS,
  type TranslationSourceFilter,
  type TranslationStatusFilter,
} from "@/translations/panel-wire";
import { MAX_TEXT_CODE_POINTS } from "@/translations/text-admission";
import type { ReviewReference } from "@/translations/text-status";

import { isEditableKey } from "./translation-deployed";
import type { DraftCommand } from "./translation-draft-plan";
import type { KeySnapshot } from "./translation-key-state";
import {
  isMailFamilyName,
  isMailPreviewField,
  MAIL_PREVIEW_FIELDS,
  type MailFamilyName,
  type MailPreviewField,
} from "./translation-mail-preview";
import { foldedForSearch, type PanelQuery } from "./translation-panel-read";

// **What a request to the panel's routes may say, judged before anything else is done** (M14 W4 item 5; security read B2).
// Every key and every language in a body is checked against the closed sets (the deploy's keys, `routing.locales`) before
// the limiter, the store or any rule is touched: a refused body writes nothing and writes no audit row. A body is read
// member by member through `Object.hasOwn`, and no stored or typed name is ever used as a property name.

const LOCALES: readonly string[] = routing.locales;

/**
 * The bound of a write's body, in bytes, counted as they are read: a save carries one text of at most 2,000 characters
 * and the four texts of the key it expected, each of which a client may spell with six-byte escapes.
 */
export const TRANSLATION_BODY_MAX_BYTES = 96 * 1024;

/** A search typed into the box: long enough for any key, short enough to be one line. */
const MAX_SEARCH_CODE_POINTS = 200;

/** The pages a list can be asked for: a safe bound, not a promise that the last one holds a row. */
const MAX_PAGE = 100_000;

export function isDeclaredLocale(value: unknown): value is AppLocale {
  return typeof value === "string" && LOCALES.includes(value);
}

const DRAFT_KINDS = ["set", "reset", "keep", "confirm"] as const;

export interface DraftSaveBody {
  readonly command: DraftCommand;
  readonly expected: KeySnapshot;
}

export function judgedDraftSave(bodyText: string): Judged<DraftSaveBody> {
  const members = onlyMembersOf(bodyText, [
    "kind",
    "locale",
    "key",
    "text",
    "expected",
  ]);
  if (members.kind === "refused") return members;
  const { kind, locale, key, text, expected } = members.value;
  const snapshot = expectedSnapshotOf(expected);
  const isKnownKind = DRAFT_KINDS.some((known) => known === kind);
  if (
    !isKnownKind ||
    !isDeclaredLocale(locale) ||
    !isKeyOfADraftSave(key) ||
    snapshot === undefined
  ) {
    return refusedRequest();
  }
  if (kind === "set") {
    if (!isTypedText(text)) return refusedRequest();
    return {
      kind: "judged",
      value: { command: { kind, locale, key, text }, expected: snapshot },
    };
  }
  if (text !== undefined) return refusedRequest();
  return {
    kind: "judged",
    value: {
      command: { kind: kind as "reset" | "keep" | "confirm", locale, key },
      expected: snapshot,
    },
  };
}

/**
 * A key a save may name: a deployed one, or one in the reserved namespace of the created rows (bounded, so nothing
 * long is carried further). Whether a created-row key is well formed and names a row of the **active** book is the draft
 * plan's to judge, and it answers `unknown-key`: only the active book can say (M14 W6, security read N3).
 */
function isKeyOfADraftSave(key: unknown): key is string {
  return (
    isEditableKey(key) ||
    (isInCreatedRowNamespace(key) && key.length <= MAX_CREATED_ROW_KEY_LENGTH)
  );
}

/** `AUDIT_DETAIL_ID_SHAPE`'s bound, which every key an audit row carries fits. */
const MAX_CREATED_ROW_KEY_LENGTH = 64;

export function judgedPublish(
  bodyText: string,
): Judged<{ readonly expectedDraftRevision: string }> {
  const members = onlyMembersOf(bodyText, ["expectedDraftRevision"]);
  if (members.kind === "refused") return members;
  const { expectedDraftRevision } = members.value;
  if (!isRevisionText(expectedDraftRevision)) return refusedRequest();
  return { kind: "judged", value: { expectedDraftRevision } };
}

export interface RestoreBody {
  readonly expectedDraftRevision: string;
  readonly expectedNewestSequenceNumber: number;
  readonly confirmDropped: number | undefined;
}

export function judgedRestore(bodyText: string): Judged<RestoreBody> {
  const members = onlyMembersOf(bodyText, [
    "expectedDraftRevision",
    "expectedNewestSequenceNumber",
    "confirmDropped",
  ]);
  if (members.kind === "refused") return members;
  const {
    expectedDraftRevision,
    expectedNewestSequenceNumber,
    confirmDropped,
  } = members.value;
  const isConfirmGood =
    confirmDropped === undefined || isWholeCount(confirmDropped);
  if (
    !isRevisionText(expectedDraftRevision) ||
    !isPositiveWholeNumber(expectedNewestSequenceNumber) ||
    !isConfirmGood
  ) {
    return refusedRequest();
  }
  return {
    kind: "judged",
    value: {
      expectedDraftRevision,
      expectedNewestSequenceNumber,
      confirmDropped,
    },
  };
}

export interface PreviewBody {
  readonly mail: MailFamilyName;
  readonly locale: AppLocale;
  readonly fields: Readonly<Partial<Record<MailPreviewField, string>>>;
}

export function judgedPreview(bodyText: string): Judged<PreviewBody> {
  const members = onlyMembersOf(bodyText, ["mail", "locale", "fields"]);
  if (members.kind === "refused") return members;
  const { mail, locale, fields } = members.value;
  if (!isMailFamilyName(mail) || !isDeclaredLocale(locale)) {
    return refusedRequest();
  }
  const judgedFields = previewFieldsOf(fields);
  if (judgedFields === undefined) return refusedRequest();
  return { kind: "judged", value: { mail, locale, fields: judgedFields } };
}

function previewFieldsOf(
  fields: unknown,
): Partial<Record<MailPreviewField, string>> | undefined {
  if (typeof fields !== "object" || fields === null || Array.isArray(fields)) {
    return undefined;
  }
  if (!Object.keys(fields).every(isMailPreviewField)) return undefined;
  const judged: [MailPreviewField, string][] = [];
  for (const field of MAIL_PREVIEW_FIELDS) {
    if (!Object.hasOwn(fields, field)) continue;
    const value = (fields as Record<string, unknown>)[field];
    if (!isTypedText(value)) return undefined;
    judged.push([field, value]);
  }
  return Object.fromEntries(judged);
}

/** The list's query, from the URL's own search parameters; any name or value outside the closed lists is refused. */
export function judgedPanelQuery(parameters: URLSearchParams): Judged<
  PanelQuery & {
    readonly view: "rows" | "pending";
    readonly uiLocale: AppLocale;
  }
> {
  const known = [
    "view",
    "group",
    "status",
    "source",
    "q",
    "page",
    "row",
    "uiLocale",
  ];
  const names = [...parameters.keys()];
  if (names.some((name) => !known.includes(name))) return refusedRequest();
  if (names.length !== new Set(names).size) return refusedRequest();
  const view = parameters.get("view") ?? "rows";
  const group = parameters.get("group") ?? "all";
  const status = parameters.get("status") ?? "all";
  const source = parameters.get("source") ?? "all";
  const search = parameters.get("q") ?? "";
  const page = parameters.get("page") ?? "1";
  const uiLocale = parameters.get("uiLocale") ?? routing.defaultLocale;
  const row = parameters.get("row") ?? undefined;
  if (
    !(view === "rows" || view === "pending") ||
    !isGroupFilter(group) ||
    !isStatusFilter(status) ||
    !isSourceFilter(source) ||
    !isPageText(page) ||
    !isDeclaredLocale(uiLocale) ||
    Array.from(search).length > MAX_SEARCH_CODE_POINTS ||
    (row !== undefined && !isEditableRowId(row))
  ) {
    return refusedRequest();
  }
  return {
    kind: "judged",
    value: {
      view,
      group,
      status,
      source,
      search: foldedForSearch(search.trim()),
      page: Number(page),
      uiLocale,
      ...(row === undefined ? {} : { row }),
    },
  };
}

/** The versions list's page and the language its labels are in. */
export function judgedVersionsQuery(
  parameters: URLSearchParams,
): Judged<{ readonly page: number; readonly uiLocale: AppLocale }> {
  const names = [...parameters.keys()];
  if (names.some((name) => name !== "page" && name !== "uiLocale")) {
    return refusedRequest();
  }
  if (names.length !== new Set(names).size) return refusedRequest();
  const page = parameters.get("page") ?? "1";
  const uiLocale = parameters.get("uiLocale") ?? routing.defaultLocale;
  if (!isPageText(page) || !isDeclaredLocale(uiLocale)) return refusedRequest();
  return { kind: "judged", value: { page: Number(page), uiLocale } };
}

/** The shape a version id has: the application's 21-character id (the seeded one is as long). */
export function isVersionIdShape(value: string): boolean {
  return /^[A-Za-z0-9_-]{21}$/.test(value);
}

// ---------------------------------------------------------------------------------------------------------------------

function expectedSnapshotOf(value: unknown): KeySnapshot | undefined {
  if (!isPlainObject(value)) return undefined;
  const members = Object.keys(value);
  const allowed = ["ro", "ru", "reference"];
  if (members.some((name) => !allowed.includes(name))) return undefined;
  const ro = ownValueOf(value, "ro");
  const ru = ownValueOf(value, "ru");
  const reference = referenceOf(ownValueOf(value, "reference"));
  if (!isTextOrNull(ro) || !isTextOrNull(ru) || reference === undefined) {
    return undefined;
  }
  return { ro, ru, reference };
}

function referenceOf(value: unknown): ReviewReference | null | undefined {
  if (value === null) return null;
  if (!isPlainObject(value)) return undefined;
  if (Object.keys(value).some((name) => name !== "ro" && name !== "ru")) {
    return undefined;
  }
  const ro = ownValueOf(value, "ro");
  const ru = ownValueOf(value, "ru");
  return isTextOrNull(ro) && isTextOrNull(ru) ? { ro, ru } : undefined;
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || isTextWithinBound(value);
}

/** A text the application stored or showed: never longer than the bound. */
function isTextWithinBound(value: unknown): value is string {
  return (
    typeof value === "string" &&
    Array.from(value).length <= MAX_TEXT_CODE_POINTS
  );
}

/**
 * A text a person typed. It may run past the bound by up to double, so that admission answers `too-long` with its own closed
 * code instead of the route answering a nameless `400`; the body's byte bound is what stops anything larger.
 */
function isTypedText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    Array.from(value).length <= TYPED_TEXT_CODE_POINTS
  );
}

const TYPED_TEXT_CODE_POINTS = 2 * MAX_TEXT_CODE_POINTS;

function isRevisionText(value: unknown): value is string {
  return typeof value === "string" && isRevisionShape(value);
}

function isWholeCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isPositiveWholeNumber(value: unknown): value is number {
  return isWholeCount(value) && value >= 1;
}

function isPageText(value: string): boolean {
  return /^[1-9][0-9]{0,5}$/.test(value) && Number(value) <= MAX_PAGE;
}

function isGroupFilter(value: string): value is GroupId | "all" {
  return value === "all" || GROUP_IDS.some((group) => group === value);
}

function isStatusFilter(value: string): value is TranslationStatusFilter {
  return TRANSLATION_STATUS_FILTERS.some((status) => status === value);
}

function isSourceFilter(value: string): value is TranslationSourceFilter {
  return TRANSLATION_SOURCE_FILTERS.some((source) => source === value);
}

/** A row id is a deployed key or an e-mail family's name; anything else asks for a row that does not exist. */
function isEditableRowId(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
}

function isPlainObject(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function ownValueOf(
  container: Readonly<Record<string, unknown>>,
  name: string,
): unknown {
  return Object.hasOwn(container, name) ? container[name] : undefined;
}
