import {
  holdsUnknownKey,
  isPlainObject,
  ownValueOf,
  type PlainObject,
} from "../contact/input-checks.js";
import { isDesignId } from "../repository.js";

import {
  isPositiveSafeInteger,
  refused,
  type StaffAuditRefusal,
} from "./audit-refusal.js";

// What an administrator did to a preset. A detail names the preset by id and a position by number, so no name, text or
// image has a field to be written into, and a key outside a list refuses the whole detail. They are spread into
// `STAFF_AUDIT_ACTIONS`, and `readStaffAuditEntry` defers to `readPresetAuditEntry` here, so the audit page's labels
// and filter, which are exhaustive records over that list, name each of them.

export const PRESET_AUDIT_ACTIONS = Object.freeze([
  "preset-hidden",
  "preset-shown",
  "preset-moved",
  "preset-edited",
  "preset-deleted",
  "preset-made-from-kitchen",
] as const);
export type PresetAuditAction = (typeof PRESET_AUDIT_ACTIONS)[number];

/** Whether the row names a design: a preset made from a customer's kitchen names that kitchen, every other action names
 *  only the preset, in its detail, never in `design_id`. */
export const PRESET_AUDIT_ACTION_NAMES_DESIGN: Readonly<
  Record<PresetAuditAction, boolean>
> = Object.freeze({
  "preset-hidden": false,
  "preset-shown": false,
  "preset-moved": false,
  "preset-edited": false,
  "preset-deleted": false,
  "preset-made-from-kitchen": true,
});

/** The detail of a hide, a show, an edit and a preset made from a kitchen. */
export interface PresetNamedDetail {
  readonly presetId: string;
}

/** Positions are the staff list's `#n`, from 1. */
export interface PresetMovedDetail extends PresetNamedDetail {
  readonly from: number;
  readonly to: number;
}

export interface PresetDeletedDetail extends PresetNamedDetail {
  /** The preset's `#n` when it was deleted. */
  readonly from: number;
}

interface PresetAuditDetailByAction {
  readonly "preset-hidden": PresetNamedDetail;
  readonly "preset-shown": PresetNamedDetail;
  readonly "preset-moved": PresetMovedDetail;
  readonly "preset-edited": PresetNamedDetail;
  readonly "preset-deleted": PresetDeletedDetail;
  readonly "preset-made-from-kitchen": PresetNamedDetail;
}

export type PresetAuditEntry = {
  readonly [Action in PresetAuditAction]: {
    readonly action: Action;
    readonly detail: PresetAuditDetailByAction[Action];
  };
}[PresetAuditAction];

export type PresetAuditEntryReading =
  | { readonly ok: true; readonly entry: PresetAuditEntry }
  | StaffAuditRefusal;

const NAMED_KEYS = Object.freeze(["presetId"]);
const MOVED_KEYS = Object.freeze(["presetId", "from", "to"]);
const DELETED_KEYS = Object.freeze(["presetId", "from"]);

export function isPresetAuditAction(
  value: unknown,
): value is PresetAuditAction {
  return PRESET_AUDIT_ACTIONS.some((action) => action === value);
}

/** Whether an entry of the staff audit list is a preset's; the one test of "a preset row" for every reader. */
export function isPresetAuditEntry<Entry extends { readonly action: string }>(
  entry: Entry,
): entry is Extract<Entry, PresetAuditEntry> {
  return isPresetAuditAction(entry.action);
}

/** An action and its detail as one entry: what a store may write, and what it may read back from a row. */
export function readPresetAuditEntry(
  action: unknown,
  detail: unknown,
): PresetAuditEntryReading {
  if (!isPresetAuditAction(action)) return refused("UNKNOWN_ACTION");
  if (!isPlainObject(detail)) return refused("INVALID_DETAIL");
  switch (action) {
    case "preset-moved":
      return readMovedEntry(detail);
    case "preset-deleted":
      return readDeletedEntry(detail);
    default:
      return readNamedEntry(action, detail);
  }
}

function readNamedEntry(
  action: Exclude<PresetAuditAction, "preset-moved" | "preset-deleted">,
  detail: PlainObject,
): PresetAuditEntryReading {
  if (holdsUnknownKey(detail, NAMED_KEYS)) return refused("INVALID_DETAIL");
  const presetId = presetIdOf(detail);
  if (presetId === undefined) return refused("INVALID_DETAIL");
  return {
    ok: true,
    entry: { action, detail: Object.freeze({ presetId }) },
  };
}

function readMovedEntry(detail: PlainObject): PresetAuditEntryReading {
  if (holdsUnknownKey(detail, MOVED_KEYS)) return refused("INVALID_DETAIL");
  const presetId = presetIdOf(detail);
  const from = ownValueOf(detail, "from");
  const to = ownValueOf(detail, "to");
  if (
    presetId === undefined ||
    !isPositiveSafeInteger(from) ||
    !isPositiveSafeInteger(to)
  ) {
    return refused("INVALID_DETAIL");
  }
  return {
    ok: true,
    entry: {
      action: "preset-moved",
      detail: Object.freeze({ presetId, from, to }),
    },
  };
}

function readDeletedEntry(detail: PlainObject): PresetAuditEntryReading {
  if (holdsUnknownKey(detail, DELETED_KEYS)) return refused("INVALID_DETAIL");
  const presetId = presetIdOf(detail);
  const from = ownValueOf(detail, "from");
  if (presetId === undefined || !isPositiveSafeInteger(from)) {
    return refused("INVALID_DETAIL");
  }
  return {
    ok: true,
    entry: {
      action: "preset-deleted",
      detail: Object.freeze({ presetId, from }),
    },
  };
}

function presetIdOf(detail: PlainObject): string | undefined {
  const presetId = ownValueOf(detail, "presetId");
  return typeof presetId === "string" && isDesignId(presetId)
    ? presetId
    : undefined;
}
