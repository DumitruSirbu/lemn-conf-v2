import "server-only";

import {
  TranslationStoreError,
  type NewestTranslationVersion,
  type TranslationStore,
} from "@lemnaria/persistence";
import { connection } from "next/server";
import { cache } from "react";

import type { AppLocale } from "@/i18n/routing";
import type roMessages from "@/messages/ro.json";
import { mergeCreatedRowTexts } from "@/translations/created-row-overlay";
import { mergeTexts } from "@/translations/text-overlay";

import { isFilesOnlyMode, type FilesOnlyEnvironment } from "./files-only-flag";
import {
  readActiveCreatedRows,
  type ActiveCreatedRows,
} from "./translation-created-rows";
import { getTranslationStore } from "./translation-stores";

// **The one loader of the catalogue a customer reads: the newest published version's texts over the deploy's files**
// (ADR 0188 D3, R2; M14 W3). The files are the baseline and the fallback: a translation failure never changes a page's
// status code and never breaks a page, it serves the files and writes one line of its cause.
//
// What a request costs. Each request reads only the newest version's id (250 ms deadline, once per request). On a miss of
// the per-process memo it also fetches that version's `texts` and nothing else of the row, **as one in-flight promise
// shared by every request at that version id** (security read S3): fifty requests that arrive at a new version cause one
// read. The memo keeps the newest two versions, each with its merged catalogue per locale (versions are immutable, so a
// memoised merge never goes stale).
//
// What a failure costs. A rejected fetch is evicted from the memo and starts a back-off, during which no request reads
// the store. A request that passes the fetch's own deadline serves the files while the fetch completes for the requests
// after it, and that lapse **does not** start the back-off: only a failure does. A fallback to the files is never
// memoised, so a version whose texts are available is served from them on the next request.
//
// Catalog-created rows (M14 W6, ADR 0188 R6). Their published words are injected under a reserved namespace, for the rows
// of the **active price book** only, so a request also reads which rows those are (once, within the newest-version
// deadline). That read is not a translation failure: when it cannot be had, no created row's words are injected, the
// rows show their authored Romanian, and the files' overlay is unaffected. The memoised merge is keyed by the price
// book's version as well as the translation version, so a price publish that renames or deletes a row is never served a
// stale injection.

/** The deploy's own catalogue, which is also the type every reader of the merged one is given. Merging only replaces
 *  string leaves with strings, so the Romanian file's shape is the shape of every merge. */
export type DeployedMessages = typeof roMessages;

type MessageCatalogue = Readonly<Record<string, unknown>>;

/** Why the overlay was not used. Closed: the line is built from one of these and nothing a driver said. */
export const OVERLAY_FAILURE_CAUSES = [
  "timeout",
  "unreachable",
  "unparseable",
  "missing-grant",
] as const;

export type OverlayFailureCause = (typeof OVERLAY_FAILURE_CAUSES)[number];

/** What the loader writes when it falls back to the files. */
export interface OverlayFallbackLine {
  readonly event: "translations-fell-back-to-files";
  readonly cause: OverlayFailureCause;
}

export interface OverlayTimings {
  /** How long a request waits for the newest version's id (ADR 0187 d3's figure). */
  readonly newestVersionDeadlineMs: number;
  /** How long a request waits for a version's `texts` before serving the files. The fetch is not cancelled. */
  readonly textsDeadlineMs: number;
  /** How long after a failure the process reads nothing from the store. Bounds what a slow database costs every page. */
  readonly backoffMs: number;
  /** The least time between two lines of one cause. */
  readonly logThrottleMs: number;
}

export const DEFAULT_OVERLAY_TIMINGS: OverlayTimings = Object.freeze({
  newestVersionDeadlineMs: 250,
  textsDeadlineMs: 1_000,
  backoffMs: 5_000,
  logThrottleMs: 60_000,
});

/** How many versions the memo keeps: the live one, and the one a request that read the id just before a publish needs. */
const MEMOISED_VERSION_COUNT = 2;

type ReadableStore = Pick<
  TranslationStore,
  "readNewestVersionId" | "readTexts"
>;

export interface EffectiveMessagesDependencies {
  /** May throw: a store that cannot be made is a failure of the overlay, never of the page. */
  readonly store: () => ReadableStore;
  readonly environment: () => FilesOnlyEnvironment;
  readonly deployedMessages: (locale: AppLocale) => Promise<DeployedMessages>;
  readonly now: () => number;
  /** The created rows of the active price book. May throw: the rows then show their authored words. */
  readonly createdRows: () => Promise<ActiveCreatedRows>;
  readonly writeLine: (line: OverlayFallbackLine) => void;
  /** Makes `compute` run once per request: React's `cache` in the application. */
  readonly requestScoped: <T>(compute: () => Promise<T>) => () => Promise<T>;
  readonly timings: OverlayTimings;
}

export interface EffectiveMessagesLoader {
  /** Never rejects because of the store; rejects only if the deploy's own file cannot be loaded. */
  load(locale: AppLocale): Promise<DeployedMessages>;
}

class OverlayDeadlineExceeded extends Error {
  constructor() {
    super("The translation overlay did not answer in time.");
    this.name = "OverlayDeadlineExceeded";
  }
}

class OverlayUnparseable extends Error {
  constructor() {
    super("The translation overlay's answer is not a document of texts.");
    this.name = "OverlayUnparseable";
  }
}

type NewestOutcome =
  | { readonly kind: "files" }
  | {
      readonly kind: "version";
      readonly version: NewestTranslationVersion;
      readonly store: ReadableStore;
    };

const SERVE_FILES: NewestOutcome = { kind: "files" };

interface MemoisedVersion {
  readonly sequenceNumber: number;
  /** The validated `texts` document; rejects on the failures `causeOf` names. */
  readonly texts: Promise<MessageCatalogue>;
  readonly mergedByLocale: Map<AppLocale, MemoisedMerge>;
}

/** A merged catalogue and the price book version whose created rows are in it. */
interface MemoisedMerge {
  readonly bookVersionId: string;
  readonly messages: MessageCatalogue;
}

export function createEffectiveMessagesLoader(
  dependencies: EffectiveMessagesDependencies,
): EffectiveMessagesLoader {
  const { timings } = dependencies;
  const memo = new Map<string, MemoisedVersion>();
  const lastLineAtByCause = new Map<OverlayFailureCause, number>();
  let backoffUntil = Number.NEGATIVE_INFINITY;
  let createdRowsBackoffUntil = Number.NEGATIVE_INFINITY;

  const newestOfRequest = dependencies.requestScoped(readNewestOutcome);
  const createdRowsOfRequest = dependencies.requestScoped(readCreatedRows);

  async function load(locale: AppLocale): Promise<DeployedMessages> {
    const deployed = await dependencies.deployedMessages(locale);
    if (isFilesOnlyMode(dependencies.environment())) return deployed;
    return (await overlayOf(locale, deployed)) ?? deployed;
  }

  async function overlayOf(
    locale: AppLocale,
    deployed: DeployedMessages,
  ): Promise<DeployedMessages | undefined> {
    const newest = await newestOfRequest();
    if (newest.kind === "files") return undefined;
    const version = memoisedVersionOf(newest);
    const texts = await textsWithinDeadline(version);
    if (texts === undefined) return undefined;
    return mergedCatalogueOf({
      version,
      texts,
      locale,
      deployed,
      created: await createdRowsOfRequest(),
    });
  }

  /** The rows of the active book, or `undefined` when they cannot be had in time: never a failure of the overlay. */
  async function readCreatedRows(): Promise<ActiveCreatedRows | undefined> {
    // Its own back-off, apart from the files': a price store that is slow costs one deadline per window and not one per
    // request (security read S3), and it never stops the files' overlay.
    if (dependencies.now() < createdRowsBackoffUntil) return undefined;
    try {
      return await withDeadline(
        dependencies.createdRows(),
        timings.newestVersionDeadlineMs,
      );
    } catch {
      createdRowsBackoffUntil = dependencies.now() + timings.backoffMs;
      return undefined;
    }
  }

  async function readNewestOutcome(): Promise<NewestOutcome> {
    if (dependencies.now() < backoffUntil) return SERVE_FILES;
    try {
      const store = dependencies.store();
      const version = await withDeadline(
        store.readNewestVersionId(),
        timings.newestVersionDeadlineMs,
      );
      return { kind: "version", version, store };
    } catch (failure) {
      fail(failure);
      return SERVE_FILES;
    }
  }

  function memoisedVersionOf({
    version,
    store,
  }: {
    readonly version: NewestTranslationVersion;
    readonly store: ReadableStore;
  }): MemoisedVersion {
    const existing = memo.get(version.versionId);
    if (existing !== undefined) return existing;
    const created: MemoisedVersion = {
      sequenceNumber: version.sequenceNumber,
      texts: fetchTexts(store, version.versionId),
      mergedByLocale: new Map(),
    };
    memo.set(version.versionId, created);
    evictOldVersions();
    // Attached when the promise is made, so a fetch that fails after the request that started it gave up and served the
    // files is still evicted and still reported, and is never an unhandled rejection.
    created.texts.catch((failure: unknown) => {
      if (memo.get(version.versionId) === created)
        memo.delete(version.versionId);
      fail(failure);
    });
    return created;
  }

  function evictOldVersions(): void {
    while (memo.size > MEMOISED_VERSION_COUNT) {
      const [oldestId] = [...memo.entries()].reduce((oldest, entry) =>
        entry[1].sequenceNumber < oldest[1].sequenceNumber ? entry : oldest,
      );
      memo.delete(oldestId);
    }
  }

  async function textsWithinDeadline(
    version: MemoisedVersion,
  ): Promise<MessageCatalogue | undefined> {
    try {
      return await withDeadline(version.texts, timings.textsDeadlineMs);
    } catch (failure) {
      // A fetch that rejected was reported and evicted by its own handler; only the lapse is this request's to report.
      if (failure instanceof OverlayDeadlineExceeded) report("timeout");
      return undefined;
    }
  }

  function mergedCatalogueOf(parts: {
    readonly version: MemoisedVersion;
    readonly texts: MessageCatalogue;
    readonly locale: AppLocale;
    readonly deployed: DeployedMessages;
    readonly created: ActiveCreatedRows | undefined;
  }): DeployedMessages | undefined {
    const { version, texts, locale, deployed, created } = parts;
    const memoised = version.mergedByLocale.get(locale);
    if (
      created !== undefined &&
      memoised?.bookVersionId === created.bookVersionId
    ) {
      return memoised.messages as DeployedMessages;
    }
    try {
      const { messages: ofFiles } = mergeTexts(deployed, texts, locale);
      // Without the book's rows nothing of a created row is injected, and that merge is never memoised.
      if (created === undefined) return ofFiles as DeployedMessages;
      const { messages } = mergeCreatedRowTexts({
        messages: ofFiles,
        storedTexts: texts,
        locale,
        rows: created.rows,
      });
      version.mergedByLocale.set(locale, {
        bookVersionId: created.bookVersionId,
        messages,
      });
      return messages as DeployedMessages;
    } catch {
      fail(new OverlayUnparseable());
      return undefined;
    }
  }

  function fail(failure: unknown): void {
    backoffUntil = dependencies.now() + timings.backoffMs;
    report(causeOf(failure));
  }

  function report(cause: OverlayFailureCause): void {
    const now = dependencies.now();
    const last = lastLineAtByCause.get(cause);
    if (last !== undefined && now - last < timings.logThrottleMs) return;
    lastLineAtByCause.set(cause, now);
    dependencies.writeLine({ event: "translations-fell-back-to-files", cause });
  }

  return { load };
}

async function fetchTexts(
  store: ReadableStore,
  versionId: string,
): Promise<MessageCatalogue> {
  const result = await store.readTexts(versionId);
  if (result.kind !== "found" || !isTextsDocument(result.texts)) {
    throw new OverlayUnparseable();
  }
  return result.texts;
}

function isTextsDocument(value: unknown): value is MessageCatalogue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The closed code of a failure. Nothing of the failure's message or cause is kept. */
function causeOf(failure: unknown): OverlayFailureCause {
  if (failure instanceof OverlayDeadlineExceeded) return "timeout";
  if (failure instanceof OverlayUnparseable) return "unparseable";
  if (failure instanceof TranslationStoreError) {
    if (failure.failure === "unavailable") return "missing-grant";
    if (failure.failure === "unexpected-answer") return "unparseable";
  }
  return "unreachable";
}

const NOT_AN_ERROR =
  "The translation store failed with a value that is not an Error.";

/** Settles with `work`, or rejects when the deadline passes first. Never leaves a timer running or `work`'s rejection
 *  unhandled. */
function withDeadline<T>(work: Promise<T>, milliseconds: number): Promise<T> {
  return new Promise<T>((settle, reject) => {
    const timer = setTimeout(() => {
      reject(new OverlayDeadlineExceeded());
    }, milliseconds);
    work.then(
      (value) => {
        clearTimeout(timer);
        settle(value);
      },
      (failure: unknown) => {
        clearTimeout(timer);
        // What a store threw is only ever classified (`causeOf`), never kept, so a thrown non-Error needs no fidelity.
        reject(failure instanceof Error ? failure : new Error(NOT_AN_ERROR));
      },
    );
  });
}

const FALLBACK_LOG_LABEL = "[translations]";

/** A diagnostic that can fail must not replace the answer it explains, so a transport that throws is silent. */
function writeLineToConsole(line: OverlayFallbackLine): void {
  try {
    console.error(FALLBACK_LOG_LABEL, line);
  } catch {
    // Nothing is left to report a failed report with.
  }
}

const DEPLOYED_MESSAGES = {
  ro: () => import("@/messages/ro.json").then(({ default: file }) => file),
  // The type of every message is derived from the Romanian source literals (`global.d.ts`); the parity gate keeps the
  // Russian file's shape equal.
  ru: () =>
    import("@/messages/ru.json").then(
      ({ default: file }) => file as DeployedMessages,
    ),
} satisfies Record<AppLocale, () => Promise<DeployedMessages>>;

const processLoader = createEffectiveMessagesLoader({
  store: getTranslationStore,
  environment: () => process.env,
  deployedMessages: (locale) => DEPLOYED_MESSAGES[locale](),
  now: () => Date.now(),
  createdRows: readActiveCreatedRows,
  writeLine: writeLineToConsole,
  requestScoped: (compute) => cache(compute),
  timings: DEFAULT_OVERLAY_TIMINGS,
});

/**
 * The catalogue of `locale` as a customer reads it: the published texts over the files, or the files. Free of the request
 * (it never calls `connection()`), so a mail composed inside `after()`, the shop's notice and a cron route use it.
 */
export function loadEffectiveMessages(
  locale: AppLocale,
): Promise<DeployedMessages> {
  return processLoader.load(locale);
}

/**
 * The same catalogue for the request config. `connection()` first, so a route that reads copy cannot be prerendered with
 * the files' text frozen into it: Next stops a static render at that call (`next/dist/server/request/connection.js:74-77`
 * for the legacy prerender this app builds with). It is not in `loadEffectiveMessages`, because it throws inside `after()`
 * (`:25-26`), inside a build-time generator (`:59-60`) and with no request at all (`:101`).
 */
export async function loadEffectiveMessagesForRequest(
  locale: AppLocale,
): Promise<DeployedMessages> {
  await connection();
  return loadEffectiveMessages(locale);
}
