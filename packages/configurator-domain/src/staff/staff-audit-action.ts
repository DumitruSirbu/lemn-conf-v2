import {
  holdsUnknownKey,
  isPlainObject,
  ownValueOf,
} from "../contact/input-checks.js";

import {
  isAbsent,
  isPositiveSafeInteger,
  refused,
  type StaffAuditRefusal,
  type StaffAuditRefusalCode,
} from "./audit-refusal.js";
import {
  DASHBOARD_AUDIT_ACTIONS,
  DASHBOARD_AUDIT_ACTION_NAMES_DESIGN,
  isDashboardAuditAction,
  readDashboardAuditEntry,
  type DashboardAuditEntry,
} from "./dashboard-audit-action.js";
import {
  PRESET_AUDIT_ACTIONS,
  PRESET_AUDIT_ACTION_NAMES_DESIGN,
  isPresetAuditAction,
  readPresetAuditEntry,
  type PresetAuditEntry,
} from "./preset-audit-action.js";
import { isRequestStatus, type RequestStatus } from "./request-status.js";
import {
  STAFF_KITCHEN_PAGE_SIZE,
  isStaffKitchenSegment,
  type StaffKitchenSegment,
} from "./staff-kitchen-query.js";

// What a staff member did, as a code and the few codes that qualify it. The closed list lives here and not in
// the database (ADR 0172 D10). A detail holds codes only, so an address, a name or a note's text has no field
// to be written into.

const KITCHEN_AUDIT_ACTIONS = Object.freeze([
  "kitchen-opened",
  "note-added",
  "status-changed",
  "kitchen-unhidden",
  "kitchens-listed",
  "audit-viewed",
  "kitchen-viewed-3d",
] as const);
type KitchenAuditAction = (typeof KITCHEN_AUDIT_ACTIONS)[number];

/** The kitchen actions, then the price dashboard's, then the presets'. */
export const STAFF_AUDIT_ACTIONS = Object.freeze([
  ...KITCHEN_AUDIT_ACTIONS,
  ...DASHBOARD_AUDIT_ACTIONS,
  ...PRESET_AUDIT_ACTIONS,
] as const);
export type StaffAuditAction = (typeof STAFF_AUDIT_ACTIONS)[number];

/** `from` is `new` when no status had been saved. */
export interface StatusChangedDetail {
  readonly from: RequestStatus;
  readonly to: RequestStatus;
}

/** What one served page of the kitchens list was, as codes and counts: never the search text or a client. */
export interface KitchensListedDetail {
  readonly segment: StaffKitchenSegment;
  readonly status: RequestStatus | null;
  /** From 1. */
  readonly page: number;
  /** Rows on the page, 0 to the page size. */
  readonly rowCount: number;
  readonly hasSearch: boolean;
  /** Optional: a row without it reads as not filtered. */
  readonly onlyChanged?: boolean;
}

/** Rows the audit page shows at most. The persistence package keeps its own page size, which must equal this. */
export const STAFF_AUDIT_PAGE_SIZE = 25;

/** What one served page of the audit log was: which filters were set, never their values. */
export interface AuditViewedDetail {
  /** From 1. */
  readonly page: number;
  /** Rows on the page, 0 to the page size. */
  readonly rowCount: number;
  readonly hasActorFilter: boolean;
  readonly hasActionFilter: boolean;
  readonly hasDateFilter: boolean;
}

/** The copy of a kitchen a staff member viewed in 3D: the one the shop was sent, or the document as it stands. */
export const KITCHEN_VIEWED_3D_VERSIONS = Object.freeze([
  "sent",
  "current",
] as const);
export type KitchenViewed3dVersion =
  (typeof KITCHEN_VIEWED_3D_VERSIONS)[number];

/** The copy actually served, after the fallback to the other copy: never what was asked for. */
export interface KitchenViewed3dDetail {
  readonly version: KitchenViewed3dVersion;
}

interface KitchenAuditDetailByAction {
  readonly "kitchen-opened": null;
  readonly "note-added": null;
  readonly "status-changed": StatusChangedDetail;
  readonly "kitchen-unhidden": null;
  readonly "kitchens-listed": KitchensListedDetail;
  readonly "audit-viewed": AuditViewedDetail;
  readonly "kitchen-viewed-3d": KitchenViewed3dDetail;
}

type KitchenAuditEntry = {
  readonly [Action in KitchenAuditAction]: {
    readonly action: Action;
    readonly detail: KitchenAuditDetailByAction[Action];
  };
}[KitchenAuditAction];

export type StaffAuditEntry =
  | KitchenAuditEntry
  | DashboardAuditEntry
  | PresetAuditEntry;

export type { StaffAuditRefusalCode };

export type StaffAuditEntryReading =
  | { readonly ok: true; readonly entry: StaffAuditEntry }
  | StaffAuditRefusal;

const STATUS_CHANGE_KEYS = Object.freeze(["from", "to"]);
const KITCHENS_LISTED_KEYS = Object.freeze([
  "segment",
  "status",
  "page",
  "rowCount",
  "hasSearch",
  "onlyChanged",
]);

const KITCHEN_VIEWED_3D_KEYS = Object.freeze(["version"]);

const AUDIT_VIEWED_KEYS = Object.freeze([
  "page",
  "rowCount",
  "hasActorFilter",
  "hasActionFilter",
  "hasDateFilter",
]);

/** Whether the row names a design. A new action must be classified here before it compiles. */
export const STAFF_AUDIT_ACTION_NAMES_DESIGN: Readonly<
  Record<StaffAuditAction, boolean>
> = Object.freeze({
  "kitchen-opened": true,
  "note-added": true,
  "status-changed": true,
  "kitchen-unhidden": true,
  "kitchens-listed": false,
  "audit-viewed": false,
  "kitchen-viewed-3d": true,
  ...DASHBOARD_AUDIT_ACTION_NAMES_DESIGN,
  ...PRESET_AUDIT_ACTION_NAMES_DESIGN,
});

export function auditActionNamesDesign(action: StaffAuditAction): boolean {
  return STAFF_AUDIT_ACTION_NAMES_DESIGN[action];
}

/** A row names a design exactly when its action does (`STAFF_AUDIT_ACTION_NAMES_DESIGN`). */
export function auditActionAcceptsDesignId(
  action: StaffAuditAction,
  designId: string | null,
): boolean {
  return auditActionNamesDesign(action) === (designId !== null);
}

export function isStaffAuditAction(value: unknown): value is StaffAuditAction {
  return STAFF_AUDIT_ACTIONS.some((action) => action === value);
}

function isKitchenAuditAction(value: unknown): value is KitchenAuditAction {
  return KITCHEN_AUDIT_ACTIONS.some((action) => action === value);
}

/** An action and its detail as one entry: what a store may write, and what it may read back from a row. */
export function readStaffAuditEntry(
  action: unknown,
  detail: unknown,
): StaffAuditEntryReading {
  if (isDashboardAuditAction(action)) {
    return readDashboardAuditEntry(action, detail);
  }
  if (isPresetAuditAction(action)) return readPresetAuditEntry(action, detail);
  if (!isKitchenAuditAction(action)) return refused("UNKNOWN_ACTION");
  switch (action) {
    case "status-changed":
      return readStatusChangedEntry(detail);
    case "kitchens-listed":
      return readKitchensListedEntry(detail);
    case "audit-viewed":
      return readAuditViewedEntry(detail);
    case "kitchen-viewed-3d":
      return readKitchenViewed3dEntry(detail);
    default:
      return isAbsent(detail)
        ? { ok: true, entry: { action, detail: null } }
        : refused("INVALID_DETAIL");
  }
}

function readStatusChangedEntry(detail: unknown): StaffAuditEntryReading {
  if (!isPlainObject(detail) || holdsUnknownKey(detail, STATUS_CHANGE_KEYS)) {
    return refused("INVALID_DETAIL");
  }
  const from = ownValueOf(detail, "from");
  const to = ownValueOf(detail, "to");
  if (!isRequestStatus(from) || !isRequestStatus(to)) {
    return refused("INVALID_DETAIL");
  }
  return {
    ok: true,
    entry: { action: "status-changed", detail: Object.freeze({ from, to }) },
  };
}

function readKitchensListedEntry(detail: unknown): StaffAuditEntryReading {
  if (!isPlainObject(detail) || holdsUnknownKey(detail, KITCHENS_LISTED_KEYS)) {
    return refused("INVALID_DETAIL");
  }
  const segment = ownValueOf(detail, "segment");
  const status = ownValueOf(detail, "status");
  const page = ownValueOf(detail, "page");
  const rowCount = ownValueOf(detail, "rowCount");
  const hasSearch = ownValueOf(detail, "hasSearch");
  const isOnlyChangedNamed = Object.hasOwn(detail, "onlyChanged");
  const onlyChanged = ownValueOf(detail, "onlyChanged");
  if (
    !isStaffKitchenSegment(segment) ||
    !(status === null || isRequestStatus(status)) ||
    !isPositiveSafeInteger(page) ||
    !isRowCountUpTo(rowCount, STAFF_KITCHEN_PAGE_SIZE) ||
    typeof hasSearch !== "boolean" ||
    !isBooleanWhereNamed(isOnlyChangedNamed, onlyChanged)
  ) {
    return refused("INVALID_DETAIL");
  }
  return {
    ok: true,
    entry: {
      action: "kitchens-listed",
      detail: Object.freeze({
        segment,
        status,
        page,
        rowCount,
        hasSearch,
        ...(typeof onlyChanged === "boolean" ? { onlyChanged } : {}),
      }),
    },
  };
}

/** A member that may be left out but, once named, is a boolean: a named `undefined` is a wrong detail, not an absent one. */
function isBooleanWhereNamed(isNamed: boolean, value: unknown): boolean {
  return !isNamed || typeof value === "boolean";
}

function readAuditViewedEntry(detail: unknown): StaffAuditEntryReading {
  if (!isPlainObject(detail) || holdsUnknownKey(detail, AUDIT_VIEWED_KEYS)) {
    return refused("INVALID_DETAIL");
  }
  const page = ownValueOf(detail, "page");
  const rowCount = ownValueOf(detail, "rowCount");
  const hasActorFilter = ownValueOf(detail, "hasActorFilter");
  const hasActionFilter = ownValueOf(detail, "hasActionFilter");
  const hasDateFilter = ownValueOf(detail, "hasDateFilter");
  if (
    !isPositiveSafeInteger(page) ||
    !isRowCountUpTo(rowCount, STAFF_AUDIT_PAGE_SIZE) ||
    typeof hasActorFilter !== "boolean" ||
    typeof hasActionFilter !== "boolean" ||
    typeof hasDateFilter !== "boolean"
  ) {
    return refused("INVALID_DETAIL");
  }
  return {
    ok: true,
    entry: {
      action: "audit-viewed",
      detail: Object.freeze({
        page,
        rowCount,
        hasActorFilter,
        hasActionFilter,
        hasDateFilter,
      }),
    },
  };
}

function readKitchenViewed3dEntry(detail: unknown): StaffAuditEntryReading {
  if (
    !isPlainObject(detail) ||
    holdsUnknownKey(detail, KITCHEN_VIEWED_3D_KEYS)
  ) {
    return refused("INVALID_DETAIL");
  }
  const version = ownValueOf(detail, "version");
  if (!isKitchenViewed3dVersion(version)) return refused("INVALID_DETAIL");
  return {
    ok: true,
    entry: {
      action: "kitchen-viewed-3d",
      detail: Object.freeze({ version }),
    },
  };
}

/** Whether the value is one of the two copies a 3D view can serve. */
export function isKitchenViewed3dVersion(
  value: unknown,
): value is KitchenViewed3dVersion {
  return KITCHEN_VIEWED_3D_VERSIONS.some((version) => version === value);
}

function isRowCountUpTo(value: unknown, pageSize: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= pageSize
  );
}
