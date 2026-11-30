"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { AppLocale } from "@/i18n/routing";
import type { GroupId } from "@/translations/catalogue-groups";
import type {
  PanelBadgesWire,
  PanelCountsWire,
  PanelPageWire,
  PanelRowWire,
  TranslationSourceFilter,
  TranslationStatusFilter,
} from "@/translations/panel-wire";

import { raiseStaffSessionExpired } from "../staff-session-expiry";
import type { StaffReadFailure } from "../staff-read-request";
import {
  readPanelPage,
  readPanelRow,
  type PanelQuery,
  type ReadOutcome,
} from "./translations-requests";

// **The page's list**: one page of rows for the filters the person set, read from `GET /api/staff/translations`.
// A filter, a search or a page number reads again; the search waits for the person to stop typing. A write is followed by
// a read of the one row it changed (`refreshRow`), so the next save names the state the row is in now, and by a read of
// the list behind the page after a publish or a restore, which never draws the loading frame over the list shown.

export type TranslationsListState =
  | { readonly phase: "loading" }
  | { readonly phase: "failed"; readonly failure: StaffReadFailure }
  /** `403`: a session that does not hold `translation.edit`. */
  | { readonly phase: "forbidden" }
  | { readonly phase: "ready"; readonly page: PanelPageWire };

export interface TranslationsFilters {
  readonly group: GroupId | "all";
  readonly status: TranslationStatusFilter;
  readonly source: TranslationSourceFilter;
  /** What was typed, shown in the box at once. */
  readonly searchInput: string;
  readonly page: number;
}

export interface TranslationsListing {
  readonly state: TranslationsListState;
  readonly filters: TranslationsFilters;
  readonly setGroup: (group: GroupId | "all") => void;
  readonly setStatus: (status: TranslationStatusFilter) => void;
  readonly setSource: (source: TranslationSourceFilter) => void;
  readonly setSearchInput: (text: string) => void;
  readonly goToPage: (page: number) => void;
  readonly retry: () => void;
  /** Reads the one row again and swaps it in; the answer says whether the row is now the server's. */
  readonly refreshRow: (rowId: string) => Promise<boolean>;
  /** Reads the list again behind the page, as after a publish. */
  readonly reloadInPlace: () => Promise<boolean>;
}

/** How long the box waits after the last key before the list is read for what was typed. */
export const SEARCH_SETTLE_MS = 300;

const LOADING: TranslationsListState = { phase: "loading" };
const FIRST_PAGE = 1;

/** `initialSearch` is the search a link to a row arrives with (Catalog's link to a created row's texts). */
export function useTranslationsList(
  locale: AppLocale,
  initialSearch = "",
): TranslationsListing {
  const [state, setState] = useState<TranslationsListState>(LOADING);
  const [filters, setFilters] = useState<TranslationsFilters>({
    group: "all",
    status: "all",
    source: "all",
    searchInput: initialSearch,
    page: FIRST_PAGE,
  });
  const [search, setSearch] = useState(initialSearch.trim());
  const controllerRef = useRef<AbortController | undefined>(undefined);
  const hasScreenGoneRef = useRef(false);

  const query: PanelQuery = {
    group: filters.group,
    status: filters.status,
    source: filters.source,
    search,
    page: filters.page,
    uiLocale: locale,
  };
  const queryRef = useRef(query);
  queryRef.current = query;

  const showAnswer = useCallback(
    (outcome: ReadOutcome<PanelPageWire>, askAgain: () => void): void => {
      if (outcome.kind === "unauthenticated") {
        raiseStaffSessionExpired({ askAgain });
      } else if (outcome.kind === "forbidden") {
        setState({ phase: "forbidden" });
      } else if (outcome.kind === "read") {
        setState({ phase: "ready", page: outcome.body });
      }
    },
    [],
  );

  const fetchList = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const outcome = await readPanelPage(queryRef.current, controller.signal);
    return { outcome, signal: controller.signal };
  }, []);

  /** Reads the list behind the loading frame: a failure is the page's state. */
  const showList = useCallback(
    async function showList(): Promise<void> {
      const { outcome, signal } = await fetchList();
      if (outcome.kind === "failed") {
        setState({ phase: "failed", failure: outcome.failure });
        return;
      }
      showAnswer(outcome, () => {
        if (!signal.aborted) void showList();
      });
    },
    [fetchList, showAnswer],
  );

  /** Reads the list over the one shown: a failure leaves what is shown, and the answer says whether it is now the server's. */
  const reloadInPlace = useCallback(
    async function reloadInPlace(): Promise<boolean> {
      const { outcome, signal } = await fetchList();
      showAnswer(outcome, () => {
        if (!signal.aborted) void reloadInPlace();
      });
      return outcome.kind === "read";
    },
    [fetchList, showAnswer],
  );

  useEffect(() => {
    hasScreenGoneRef.current = false;
    void showList();
  }, [
    showList,
    filters.group,
    filters.status,
    filters.source,
    filters.page,
    search,
  ]);

  useEffect(
    () => () => {
      hasScreenGoneRef.current = true;
      controllerRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch((current) => {
        const next = filters.searchInput.trim();
        return current === next ? current : next;
      });
    }, SEARCH_SETTLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [filters.searchInput]);

  const refreshRow = useCallback(
    async (rowId: string): Promise<boolean> => {
      if (hasScreenGoneRef.current) return false;
      const outcome = await readPanelRow(
        rowId,
        locale,
        new AbortController().signal,
      );
      if (outcome.kind !== "read") {
        applyRowRefusal(outcome, setState);
        return false;
      }
      const fresh = outcome.body.rows[0];
      if (fresh === undefined) return false;
      setState((current) =>
        current.phase === "ready"
          ? {
              phase: "ready",
              page: withFreshRow(current.page, outcome.body, fresh),
            }
          : current,
      );
      return true;
    },
    [locale],
  );

  const retry = useCallback(() => {
    setState(LOADING);
    void showList();
  }, [showList]);

  const changeFilter = (change: Partial<TranslationsFilters>) => {
    setFilters((current) => ({ ...current, page: FIRST_PAGE, ...change }));
  };

  return {
    state,
    filters,
    setGroup: (group) => {
      changeFilter({ group });
    },
    setStatus: (status) => {
      changeFilter({ status });
    },
    setSource: (source) => {
      changeFilter({ source });
    },
    setSearchInput: (searchInput) => {
      setFilters((current) => ({ ...current, searchInput, page: FIRST_PAGE }));
    },
    goToPage: (page) => {
      setFilters((current) => ({ ...current, page }));
    },
    retry,
    refreshRow,
    reloadInPlace,
  };
}

function applyRowRefusal(
  outcome: ReadOutcome<PanelPageWire>,
  setState: (state: TranslationsListState) => void,
): void {
  if (outcome.kind === "unauthenticated") raiseStaffSessionExpired();
  if (outcome.kind === "forbidden") setState({ phase: "forbidden" });
}

/**
 * The page with one row replaced by the server's, its „Publică (N)" and draft revision taken from the same answer, and the
 * status counts moved by what the row's badges did. A row read carries the counts of that one row, never the list's, so the
 * list's are adjusted and not replaced.
 */
function withFreshRow(
  page: PanelPageWire,
  answer: PanelPageWire,
  fresh: PanelRowWire,
): PanelPageWire {
  const stale = page.rows.find((row) => row.id === fresh.id);
  return {
    ...page,
    draftRevision: answer.draftRevision,
    pendingCount: answer.pendingCount,
    counts:
      stale === undefined
        ? page.counts
        : countsAfter(page.counts, stale.badges, fresh.badges),
    rows: page.rows.map((row) => (row.id === fresh.id ? fresh : row)),
  };
}

/** The status counts after one row's badges changed from `before` to `after`. */
export function countsAfter(
  counts: PanelCountsWire,
  before: PanelBadgesWire,
  after: PanelBadgesWire,
): PanelCountsWire {
  const moved = (was: boolean, is: boolean): number => Number(is) - Number(was);
  return {
    all: counts.all,
    unpublished:
      counts.unpublished + moved(before.isUnpublished, after.isUnpublished),
    review:
      counts.review +
      moved(before.reviewReasons.length > 0, after.reviewReasons.length > 0),
    missing: counts.missing + moved(before.isMissing, after.isMissing),
  };
}
