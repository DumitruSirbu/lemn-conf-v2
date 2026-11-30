import type { TranslationStore } from "@lemnaria/persistence";

import { routing, type AppLocale } from "@/i18n/routing";
import {
  groupOfKey,
  isAccountMailRow,
  rowIdOfKey,
  type GroupId,
} from "@/translations/catalogue-groups";
import {
  PANEL_PAGE_SIZE,
  type ByLanguage,
  type PanelBadgesWire,
  type PanelKeyWire,
  type PanelPageWire,
  type PanelPendingChangeWire,
  type PanelPendingWire,
  type PanelReviewWire,
  type PanelRowWire,
  type PanelVersionsWire,
  type TranslationSourceFilter,
  type TranslationStatusFilter,
} from "@/translations/panel-wire";
import {
  badgeCountsOf,
  countPublishableChanges,
  deriveRowStatus,
  effectiveTextsOf,
  unionOfBadges,
  type RowBadges,
  type RowStatusInput,
} from "@/translations/text-status";
import type { DeployedMessages } from "@/lib/server/translations/effective-messages";

import { DEPLOYED_KEY_LIST } from "./translation-deployed";
import { rowStatusInputOf } from "./translation-key-state";
import { readSnapshot, type TranslationSnapshot } from "./translation-snapshot";
import { draftChangesOf, emptyDraftState } from "./translation-state";

// **The panel's read model** (M14 W4 item 3; §4 rules 1 to 7, §2.5). It iterates the deployed keys, never the stored ones
// (security read B2), and is the one place that computes a row's texts, badges, review blocks and counts, so the page owns
// no rule. What it adds to the pure status code is the layout (a key's row, a row's group), the filters and the words
// of the labels, which it is given.

const LOCALES: readonly AppLocale[] = routing.locales;

/** The panel's own words the read model composes into a row: the group names and each namespace's place. */
export interface PanelLabels {
  readonly groups: Readonly<Record<GroupId, string>>;
  /** `<group> › <place>` is composed here from these. */
  readonly places: Readonly<Record<string, string>>;
  /** The „Cine" of version 1, which no account published. */
  readonly versionOneWho: string;
}

export function panelLabelsOf(messages: DeployedMessages): PanelLabels {
  const copy = messages.staffTranslations;
  return {
    groups: copy.groups,
    places: copy.where,
    versionOneWho: copy.versions.initialWho,
  };
}

/** The e-mail each account id resolves to, as the audit page shows an actor; `null` for an account that is gone. */
export interface AccountDirectory {
  emailsOf(
    accountIds: readonly string[],
  ): Promise<ReadonlyMap<string, string | null>>;
}

export interface PanelQuery {
  readonly group: GroupId | "all";
  readonly status: TranslationStatusFilter;
  readonly source: TranslationSourceFilter;
  /** Folded for matching; empty for none. */
  readonly search: string;
  /** From 1. */
  readonly page: number;
  /** The row a side-panel read asks for, by id. */
  readonly row?: string;
}

export type PanelReadStore = Pick<
  TranslationStore,
  | "readNewestVersionId"
  | "readTexts"
  | "readReviews"
  | "readDraft"
  | "listVersions"
>;

/** The rows, in the Romanian file's key order, with an e-mail's keys gathered into one. */
const ROW_LAYOUT: ReadonlyMap<string, readonly string[]> = (() => {
  const layout = new Map<string, string[]>();
  for (const key of DEPLOYED_KEY_LIST) {
    const id = rowIdOfKey(key);
    layout.set(id, [...(layout.get(id) ?? []), key]);
  }
  return layout;
})();

export async function readTranslationPage(
  store: PanelReadStore,
  labels: PanelLabels,
  query: PanelQuery,
): Promise<PanelPageWire> {
  const snapshot = await readSnapshot(store);
  const rows = [...ROW_LAYOUT]
    .filter(([id]) => query.row === undefined || id === query.row)
    .map(([id, keys]) => rowOf({ id, keys, snapshot, labels }));
  const searched = rows.filter(
    (row) => isInGroupAndSource(row, query) && matchesSearch(row, query.search),
  );
  const matching = searched.filter((row) =>
    isOfStatus(row.badges, query.status),
  );
  const first = (query.page - 1) * PANEL_PAGE_SIZE;
  return {
    draftRevision: snapshot.draftRevision,
    newestSequenceNumber: snapshot.newest.sequenceNumber,
    pendingCount: countPublishableChanges(draftChangesOf(snapshot.draft)),
    counts: badgeCountsOf(searched.map((row) => row.badges)),
    total: matching.length,
    page: query.page,
    pageSize: PANEL_PAGE_SIZE,
    rows: matching.slice(first, first + PANEL_PAGE_SIZE),
  };
}

/**
 * The publish dialog's list (§4 rule 2): one line per (language, key) text change and one per `confirm`, so its length is
 * „Publică (N)" and the stored `change_count`. Who is the account's e-mail.
 */
export async function readPendingChanges(
  store: PanelReadStore,
  directory: AccountDirectory,
): Promise<PanelPendingWire> {
  const snapshot = await readSnapshot(store);
  const changes = pendingChangesOf(snapshot);
  const emails = await directory.emailsOf([
    ...new Set(changes.map((change) => change.by)),
  ]);
  return {
    draftRevision: snapshot.draftRevision,
    newestSequenceNumber: snapshot.newest.sequenceNumber,
    count: changes.length,
    changes: changes.map(({ by, ...change }) => ({
      ...change,
      who: emails.get(by) ?? null,
    })),
  };
}

export async function readVersionsPage(
  store: PanelReadStore,
  directory: AccountDirectory,
  labels: PanelLabels,
  page: number,
): Promise<PanelVersionsWire> {
  const [listed, snapshot] = await Promise.all([
    store.listVersions({ page }),
    readSnapshot(store),
  ]);
  const publisherIds = listed.versions.flatMap((version) =>
    version.publishedByAccountId === undefined
      ? []
      : [version.publishedByAccountId],
  );
  const emails = await directory.emailsOf([...new Set(publisherIds)]);
  return {
    draftRevision: snapshot.draftRevision,
    newestSequenceNumber: snapshot.newest.sequenceNumber,
    pendingCount: countPublishableChanges(draftChangesOf(snapshot.draft)),
    total: listed.total,
    page: listed.page,
    pageSize: listed.pageSize,
    versions: listed.versions.map((version) => ({
      versionId: version.versionId,
      sequenceNumber: version.sequenceNumber,
      publishedAt: version.publishedAt.toISOString(),
      who:
        version.publishedByAccountId === undefined
          ? labels.versionOneWho
          : (emails.get(version.publishedByAccountId) ?? null),
      changeCount: version.changeCount,
      isNewest: version.isNewest,
    })),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Rows

function rowOf(parts: {
  readonly id: string;
  readonly keys: readonly string[];
  readonly snapshot: TranslationSnapshot;
  readonly labels: PanelLabels;
}): PanelRowWire {
  const { id, keys, snapshot, labels } = parts;
  const views = keys.map((key) => keyViewOf(key, snapshot));
  const group = groupOfKey(keys[0] ?? id);
  const groupLabel = labels.groups[group];
  const place = labels.places[(keys[0] ?? id).split(".")[0] ?? ""] ?? "";
  return {
    id,
    kind: isAccountMailRow(id) ? "mail" : "text",
    group,
    groupLabel,
    where: `${groupLabel} › ${place}`,
    badges: wireBadgesOf(
      unionOfBadges(views.flatMap((view) => view.rowBadges)),
    ),
    keys: views.map((view) => view.wire),
  };
}

interface KeyView {
  readonly wire: PanelKeyWire;
  readonly rowBadges: readonly RowBadges[];
}

function keyViewOf(key: string, snapshot: TranslationSnapshot): KeyView {
  const input = rowStatusInputOf(key, snapshot.published, snapshot.draft);
  const effective = effectiveTextsOf(input);
  const badges = byLanguage((locale) => deriveRowStatus(input, locale));
  return {
    rowBadges: LOCALES.map((locale) => badges[locale]),
    wire: {
      key,
      texts: effective,
      deployed: input.deployed,
      reference: input.reference,
      badges: byLanguage((locale) => wireBadgesOf(badges[locale])),
      review: byLanguage((locale) =>
        reviewBlockOf(input, effective, locale, badges[locale]),
      ),
    },
  };
}

function reviewBlockOf(
  input: RowStatusInput,
  effective: ByLanguage<string | null>,
  locale: AppLocale,
  badges: RowBadges,
): PanelReviewWire | null {
  const { reviewReasons } = badges;
  if (reviewReasons.length === 0) return null;
  const entry = input.entries[locale];
  const other = LOCALES.find((candidate) => candidate !== locale) ?? locale;
  const isFile = reviewReasons.includes("file") && entry !== null;
  return {
    reasons: reviewReasons,
    file: isFile
      ? { before: entry.base, now: input.deployed[locale], mine: entry.text }
      : null,
    other: reviewReasons.includes("other-language")
      ? {
          language: other,
          before: input.reference?.[other] ?? null,
          now: effective[other],
        }
      : null,
  };
}

function wireBadgesOf(badges: RowBadges): PanelBadgesWire {
  return {
    isUnpublished: badges.isUnpublished,
    reviewReasons: badges.reviewReasons,
    isMissing: badges.isMissing,
  };
}

function byLanguage<Value>(
  valueOf: (locale: AppLocale) => Value,
): ByLanguage<Value> {
  return { ro: valueOf("ro"), ru: valueOf("ru") };
}

// ---------------------------------------------------------------------------------------------------------------------
// Filters

function isInGroupAndSource(row: PanelRowWire, query: PanelQuery): boolean {
  const isGroup = query.group === "all" || row.group === query.group;
  // Every row is an interface row until Catalog-created rows join (M14 W6).
  const isSource = query.source !== "catalog";
  return isGroup && isSource;
}

function isOfStatus(
  badges: PanelBadgesWire,
  status: TranslationStatusFilter,
): boolean {
  switch (status) {
    case "all":
      return true;
    case "unpublished":
      return badges.isUnpublished;
    case "review":
      return badges.reviewReasons.length > 0;
    case "missing":
      return badges.isMissing;
  }
}

/** A search term matches the row's id, any of its keys or either language's text, whatever the case or diacritic. */
function matchesSearch(row: PanelRowWire, search: string): boolean {
  if (search === "") return true;
  return searchableTextsOf(row).some((text) =>
    foldedForSearch(text).includes(search),
  );
}

function searchableTextsOf(row: PanelRowWire): readonly string[] {
  return [
    row.id,
    ...row.keys.flatMap((key) => [
      key.key,
      ...LOCALES.flatMap((locale) => key.texts[locale] ?? []),
    ]),
  ];
}

/** Lower case without combining marks: `Ț` and `t`, `й` and `и` match. */
export function foldedForSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

// ---------------------------------------------------------------------------------------------------------------------
// The pending list

/** A pending line before the author's id is resolved to an e-mail. */
type PendingChange = Omit<PanelPendingChangeWire, "who"> & {
  readonly by: string;
};

function pendingChangesOf(
  snapshot: TranslationSnapshot,
): readonly PendingChange[] {
  const { published, draft } = snapshot;
  const publishedEffective = (key: string) =>
    effectiveTextsOf(rowStatusInputOf(key, published, emptyDraftState()));
  const afterEffective = (key: string) =>
    effectiveTextsOf(rowStatusInputOf(key, published, draft));
  const texts = LOCALES.flatMap((locale) =>
    [...draft.texts[locale]].map(
      ([key, change]): PendingChange => ({
        kind: "text",
        key,
        locale,
        before: publishedEffective(key)[locale],
        after: afterEffective(key)[locale],
        by: change.by,
      }),
    ),
  );
  const confirms = [...draft.reviews].flatMap(([key, change]) =>
    "kind" in change || hasTextChange(snapshot, key)
      ? []
      : [confirmOf(key, change.by, snapshot)],
  );
  return [...texts, ...confirms];
}

function confirmOf(
  key: string,
  by: string,
  snapshot: TranslationSnapshot,
): PendingChange {
  const input = rowStatusInputOf(key, snapshot.published, snapshot.draft);
  return {
    kind: "confirm",
    key,
    locale: input.confirmedLocale ?? LOCALES[0] ?? "ro",
    before: null,
    after: null,
    by,
  };
}

function hasTextChange(snapshot: TranslationSnapshot, key: string): boolean {
  return snapshot.draft.texts.ro.has(key) || snapshot.draft.texts.ru.has(key);
}
