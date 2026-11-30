"use client";

import { endonymOf } from "@/i18n/locale-endonyms";
import { routing, type AppLocale } from "@/i18n/routing";
import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";
import { GROUP_IDS, type GroupId } from "@/translations/catalogue-groups";
import {
  TRANSLATION_SOURCE_FILTERS,
  TRANSLATION_STATUS_FILTERS,
  type PanelCountsWire,
  type TranslationSourceFilter,
  type TranslationStatusFilter,
} from "@/translations/panel-wire";

import styles from "./translations.module.css";
import type { TranslationsFilters } from "./use-translations-list";

// **The filter row** (frame 1): the language that gets the wide column, the search, the group, the status with its counts
// and the source. A filter is a button that is pressed or not, never a colour: the pressed one says so to a screen reader.

const LOCALES: readonly AppLocale[] = routing.locales;

export interface TextsFiltersProps {
  readonly copy: StaffTranslationsCopy;
  readonly filters: TranslationsFilters;
  /** Absent while the list has not been read: the counts are then not known and are not drawn. */
  readonly counts: PanelCountsWire | undefined;
  readonly wideLocale: AppLocale;
  readonly onWideLocale: (locale: AppLocale) => void;
  readonly onSearch: (text: string) => void;
  readonly onGroup: (group: GroupId | "all") => void;
  readonly onStatus: (status: TranslationStatusFilter) => void;
  readonly onSource: (source: TranslationSourceFilter) => void;
}

export function TextsFilters(props: TextsFiltersProps) {
  const { copy, filters, counts, wideLocale } = props;
  const { filters: words } = copy;
  return (
    <div className={styles.filters} data-testid="translations-filters">
      <div className={styles.filterLine}>
        <Search {...props} />
        <label className={styles.groupFilter}>
          <span className={styles.filterName}>{words.groupLabel}</span>
          <select
            className={styles.select}
            value={filters.group}
            onChange={(event) => {
              props.onGroup(event.target.value as GroupId | "all");
            }}
          >
            <option value="all">{words.groupAll}</option>
            {GROUP_IDS.map((group) => (
              <option key={group} value={group}>
                {words.groups[group]}
              </option>
            ))}
          </select>
        </label>
        <Segmented
          name={copy.page.languageGroupLabel}
          options={LOCALES.map((locale) => ({
            value: locale,
            label: endonymOf(locale),
            lang: locale,
          }))}
          selected={wideLocale}
          onSelect={props.onWideLocale}
        />
      </div>
      <div className={styles.filterLine}>
        <span className={styles.filterName}>{words.statusLabel}</span>
        <Segmented
          name={words.statusLabel}
          options={TRANSLATION_STATUS_FILTERS.map((status) => ({
            value: status,
            label: words.status[status],
            count: counts?.[status],
          }))}
          selected={filters.status}
          onSelect={props.onStatus}
        />
        <span className={styles.filterName}>{words.sourceLabel}</span>
        <Segmented
          name={words.sourceLabel}
          options={TRANSLATION_SOURCE_FILTERS.map((source) => ({
            value: source,
            label: words.source[source],
          }))}
          selected={filters.source}
          onSelect={props.onSource}
        />
      </div>
    </div>
  );
}

function Search({ copy, filters, onSearch }: TextsFiltersProps) {
  const { filters: words } = copy;
  return (
    <div className={styles.search}>
      <input
        type="search"
        className={styles.searchInput}
        aria-label={words.searchLabel}
        placeholder={words.searchPlaceholder}
        value={filters.searchInput}
        onChange={(event) => {
          onSearch(event.target.value);
        }}
        autoComplete="off"
        spellCheck={false}
      />
      {filters.searchInput === "" ? null : (
        <button
          type="button"
          className={styles.searchClear}
          aria-label={words.searchClear}
          onClick={() => {
            onSearch("");
          }}
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  );
}

interface SegmentOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly count?: number | undefined;
  readonly lang?: string;
}

function Segmented<Value extends string>({
  name,
  options,
  selected,
  onSelect,
}: {
  readonly name: string;
  readonly options: readonly SegmentOption<Value>[];
  readonly selected: Value;
  readonly onSelect: (value: Value) => void;
}) {
  return (
    <div role="group" aria-label={name} className={styles.segmented}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={styles.segment}
          lang={option.lang}
          aria-pressed={option.value === selected}
          onClick={() => {
            onSelect(option.value);
          }}
        >
          {option.label}
          {option.count === undefined ? null : (
            <span className={styles.segmentCount}>{option.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}
