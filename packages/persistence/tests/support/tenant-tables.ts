import {
  M18_PLATFORM_TABLES,
  M18_TENANT_TABLES,
  M18_TENANT_TABLES_BY_FAMILY,
} from "./m18-tables.js";

/**
 * The live tenant tables, by family: M18's 27 (frozen in `m18-tables.ts`) and the tables later milestones add, each in
 * a family of its own and last, because the insert probes and the grant comparisons depend on the order. Tests of a
 * rule that must cover every table read these; tests that describe M18 read the frozen lists.
 */
export const TENANT_TABLES_BY_FAMILY = {
  ...M18_TENANT_TABLES_BY_FAMILY,
  settings: ["organization_settings"],
} as const;

export const TENANT_TABLES: readonly string[] = Object.values(
  TENANT_TABLES_BY_FAMILY,
).flat();

/** The live tenant tables a migration after M18 added: not in `0054`'s text, and forced by their own migration. */
export const TENANT_TABLES_ADDED_AFTER_M18: readonly string[] =
  TENANT_TABLES.filter((table) => !M18_TENANT_TABLES.includes(table));

/**
 * The tables that carry no organization (ADR 0197 decisions 9 and 13): the three M18 left, and the platform rate-limit
 * counter `0058` adds, which no tenant list names and the isolation rule exempts.
 */
export const PLATFORM_TABLES: readonly string[] = [
  ...M18_PLATFORM_TABLES,
  "platform_rate_limit_counters",
];
