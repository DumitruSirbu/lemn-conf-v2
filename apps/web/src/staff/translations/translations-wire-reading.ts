import type {
  PanelPageWire,
  PanelPendingWire,
  PanelVersionsWire,
} from "@/translations/panel-wire";

import { ownValueOf } from "../staff-kitchens-wire-reading";

// **Reading what the panel's routes answered** (M14 W5). The answers are the server's own and typed by `panel-wire.ts`, but
// a body is data from the network until something has looked at it: a page built from a body that is not the shape would
// fail far from the cause. These guards check the members the screen reads, one level at a time, and stop there.

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isReading(value: unknown): boolean {
  return value === "icu" || value === "raw";
}

function isTextsByLanguage(value: unknown): boolean {
  return (
    isRecord(value) &&
    isTextOrNull(ownValueOf(value, "ro")) &&
    isTextOrNull(ownValueOf(value, "ru"))
  );
}

function isKey(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const reference = ownValueOf(value, "reference");
  return (
    typeof ownValueOf(value, "key") === "string" &&
    isReading(ownValueOf(value, "reading")) &&
    isTextsByLanguage(ownValueOf(value, "texts")) &&
    isTextsByLanguage(ownValueOf(value, "deployed")) &&
    (reference === null || isTextsByLanguage(reference)) &&
    isRecord(ownValueOf(value, "badges")) &&
    isRecord(ownValueOf(value, "review"))
  );
}

function isRow(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const keys = ownValueOf(value, "keys");
  const kind = ownValueOf(value, "kind");
  return (
    typeof ownValueOf(value, "id") === "string" &&
    (kind === "text" || kind === "mail") &&
    typeof ownValueOf(value, "group") === "string" &&
    typeof ownValueOf(value, "where") === "string" &&
    isRecord(ownValueOf(value, "badges")) &&
    Array.isArray(keys) &&
    keys.length > 0 &&
    keys.every(isKey)
  );
}

export function isPanelPage(body: unknown): body is PanelPageWire {
  const rows = ownValueOf(body, "rows");
  const counts = ownValueOf(body, "counts");
  return (
    typeof ownValueOf(body, "draftRevision") === "string" &&
    isWholeNumber(ownValueOf(body, "newestSequenceNumber")) &&
    isWholeNumber(ownValueOf(body, "pendingCount")) &&
    isWholeNumber(ownValueOf(body, "total")) &&
    isWholeNumber(ownValueOf(body, "page")) &&
    isWholeNumber(ownValueOf(body, "pageSize")) &&
    isRecord(counts) &&
    ["all", "unpublished", "review", "missing"].every((name) =>
      isWholeNumber(ownValueOf(counts, name)),
    ) &&
    Array.isArray(rows) &&
    rows.every(isRow)
  );
}

export function isPanelPending(body: unknown): body is PanelPendingWire {
  const changes = ownValueOf(body, "changes");
  return (
    typeof ownValueOf(body, "draftRevision") === "string" &&
    isWholeNumber(ownValueOf(body, "newestSequenceNumber")) &&
    isWholeNumber(ownValueOf(body, "count")) &&
    Array.isArray(changes) &&
    changes.every(isPendingChange)
  );
}

function isPendingChange(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const kind = ownValueOf(value, "kind");
  const locale = ownValueOf(value, "locale");
  return (
    (kind === "text" || kind === "confirm") &&
    typeof ownValueOf(value, "key") === "string" &&
    (locale === "ro" || locale === "ru") &&
    isTextOrNull(ownValueOf(value, "before") ?? null) &&
    isTextOrNull(ownValueOf(value, "after") ?? null) &&
    isTextOrNull(ownValueOf(value, "who") ?? null)
  );
}

export function isPanelVersions(body: unknown): body is PanelVersionsWire {
  const versions = ownValueOf(body, "versions");
  return (
    typeof ownValueOf(body, "draftRevision") === "string" &&
    isWholeNumber(ownValueOf(body, "newestSequenceNumber")) &&
    isWholeNumber(ownValueOf(body, "pendingCount")) &&
    isWholeNumber(ownValueOf(body, "total")) &&
    isWholeNumber(ownValueOf(body, "pageSize")) &&
    Array.isArray(versions) &&
    versions.every(isVersion)
  );
}

function isVersion(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof ownValueOf(value, "versionId") === "string" &&
    isWholeNumber(ownValueOf(value, "sequenceNumber")) &&
    typeof ownValueOf(value, "publishedAt") === "string" &&
    isTextOrNull(ownValueOf(value, "who") ?? null) &&
    isWholeNumber(ownValueOf(value, "changeCount")) &&
    typeof ownValueOf(value, "isNewest") === "boolean"
  );
}
