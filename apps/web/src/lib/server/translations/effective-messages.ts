import "server-only";

import {
  jobFailureCauseOf,
  NeonPriceBookStore,
  NeonTranslationStore,
  TranslationStoreError,
  type NeonStatement,
  type NewestTranslationVersion,
  OrganizationDirectoryError,
  type OrganizationId,
  type ScopedExecutor,
  type TranslationStore,
} from "@lemnaria/persistence";
import { connection } from "next/server";
import { cache } from "react";

import type { AppLocale } from "@/i18n/routing";
import type { UsableMailDisplayName } from "@/mail/usable-mail-display-name";
import {
  UNRESOLVED_ORGANIZATION,
  type LineOrganization,
} from "@/lib/server/organization/log-organization";
import { perOrganization } from "@/lib/server/organization/per-organization";
import type roMessages from "@/messages/ro.json";
import { PLATFORM_NAME } from "@/signup/platform-name";
import { isRecord } from "@/translations/is-record";
import { isInCreatedRowNamespace } from "@/translations/created-row-keys";
import { mergeCreatedRowTexts } from "@/translations/created-row-overlay";
import { mergeTexts } from "@/translations/text-overlay";

import { isFilesOnlyMode, type FilesOnlyEnvironment } from "./files-only-flag";
import {
  readActiveCreatedRows,
  type ActiveCreatedRows,
} from "./translation-created-rows";
import { getTranslationStore } from "./translation-stores";

// **The one loader of the catalogue a customer reads: the newest published version's texts over the deploy's files**
// (ADR 0188 D3, R2). The files are the baseline and the fallback: a translation failure never changes a page's
// status code and never breaks a page, it serves the files and writes one line of its cause.
//
// **Everything mutable is per organization** (ADR 0197): the version memo, in-flight texts, back-offs and log throttle
// of one organization are its own, so one organization's failure never puts another on the files.
//
// What a request costs. Each request reads only the newest version's id (250 ms deadline, once per request). On a miss of
// the organization's memo it also fetches that version's `texts` and nothing else of the row, **as one in-flight promise
// shared by every request at that version id**: fifty requests that arrive at a new version cause one
// read. The memo keeps the newest two versions, each with its merged catalogue per locale (versions are immutable, so a
// memoised merge never goes stale).
//
// What a failure costs. A rejected fetch is evicted from the memo and starts a back-off, during which no request reads
// the store. A request that passes the fetch's own deadline serves the files while the fetch completes for the requests
// after it, and that lapse **does not** start the back-off: only a failure does. A fallback to the files is never
// memoised, so a version whose texts are available is served from them on the next request.
//
// Catalog-created rows (ADR 0188 R6). Their published words are injected under a reserved namespace, for the rows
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
  "misconfigured",
] as const;

export type OverlayFailureCause = (typeof OVERLAY_FAILURE_CAUSES)[number];

/** The fields of the line written whenever the overlay was not used, whoever's it was. */
interface FallbackLine extends LineOrganization {
  readonly event: "translations-fell-back-to-files";
  readonly cause: OverlayFailureCause;
}

/** What the loader writes when it falls back to the files. */
export interface OverlayFallbackLine extends FallbackLine {
  /** The organization whose overlay was not used. */
  readonly organizationId: OrganizationId;
}

/** What is written when the request's organization could not be learnt: the same line, naming no organization. */
export interface DirectoryFallbackLine extends FallbackLine {
  readonly organizationId: typeof UNRESOLVED_ORGANIZATION;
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

/**
 * How long a job waits for each of its words reads (the newest version's id, the created rows, the texts) before it
 * fails the organization, never serving the files: a refusal of the job's context that arrives later than a request
 * would wait must still reach the job, so the job's deadline is long, and it is closed, because a read that never answers
 * must not hold the run. Three reads of an organization at this figure, nine seconds, are the most its words can cost;
 * the digest bounds the whole run of an organization besides (`DIGEST_ORGANIZATION_BUDGET_MS`), under its route's
 * `maxDuration`.
 */
export const JOB_WORDS_READ_DEADLINE_MS = 3_000;

export const DEFAULT_OVERLAY_TIMINGS: OverlayTimings = Object.freeze({
  newestVersionDeadlineMs: 250,
  textsDeadlineMs: 1_000,
  backoffMs: 5_000,
  logThrottleMs: 60_000,
});

/** How many versions each organization's memo keeps: the live one, and the one a request that read the id just before a
 *  publish needs. */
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
  /**
   * Whether a failure of a read must reach the caller instead of being served as the files: a job's refusal of its
   * context (`jobFailureCauseOf`), which means the job cannot tell whose rows it reads, and the lapse of its deadline,
   * which means it cannot tell either. Absent for a request, whose every failure is the files.
   */
  readonly mustReachCaller?: (failure: unknown) => boolean;
}

export interface EffectiveMessagesLoader {
  /** Never rejects because of the store; rejects only if the deploy's own file cannot be loaded. */
  load(locale: AppLocale): Promise<DeployedMessages>;
}

/** A words read that did not answer within its deadline. A job's loader throws it; a request's serves the files. */
export class OverlayDeadlineExceeded extends Error {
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
  | ({ readonly kind: "version" } & NewestVersionRead);

interface NewestVersionRead {
  readonly version: NewestTranslationVersion;
  readonly store: ReadableStore;
}

const SERVE_FILES: NewestOutcome = { kind: "files" };

/** A version's `texts` document, and whether any entry of it is a created row's: only then is the price book read. */
interface VersionTexts {
  readonly documents: MessageCatalogue;
  readonly holdsCreatedRowTexts: boolean;
}

interface MemoisedVersion {
  readonly sequenceNumber: number;
  /** The validated `texts` document; rejects on the failures `causeOf` names. */
  readonly texts: Promise<VersionTexts>;
  /** The files with this version's texts over them, and nothing of a created row: complete when the version holds none. */
  readonly filesMergedByLocale: Map<AppLocale, MessageCatalogue>;
  readonly mergedByLocale: Map<AppLocale, MemoisedMerge>;
}

/** A merged catalogue and the price book version whose created rows are in it. */
interface MemoisedMerge {
  readonly bookVersionId: string;
  readonly messages: MessageCatalogue;
}

/** A window after a failure during which the process asks its source nothing. */
interface BackOff {
  isActive(): boolean;
  start(): void;
}

function createBackOff(now: () => number, windowMs: number): BackOff {
  let until = Number.NEGATIVE_INFINITY;
  return {
    isActive: () => now() < until,
    start: () => {
      until = now() + windowMs;
    },
  };
}

/** Every failure of the overlay, reported by cause and at most once per throttle window; the store's back-off starts. */
function createFailureReporter(
  overlayOrganization: OrganizationId,
  dependencies: EffectiveMessagesDependencies,
  storeBackOff: BackOff,
  isRefusal: (failure: unknown) => boolean,
) {
  const lastLineAtByCause = new Map<OverlayFailureCause, number>();

  function report(cause: OverlayFailureCause): void {
    const now = dependencies.now();
    const last = lastLineAtByCause.get(cause);
    if (last !== undefined && now - last < dependencies.timings.logThrottleMs) {
      return;
    }
    lastLineAtByCause.set(cause, now);
    dependencies.writeLine({
      event: "translations-fell-back-to-files",
      cause,
      organizationId: overlayOrganization,
    });
  }

  function fail(failure: unknown): void {
    // A refusal is thrown to the job by the read that met it; the loader's line would call it unreachable.
    if (isRefusal(failure)) return;
    storeBackOff.start();
    report(causeOf(failure));
  }

  return { report, fail };
}

/** The newest versions' texts, one fetch per version id however many requests ask while it runs. */
function createVersionMemo(onFetchFailure: (failure: unknown) => void) {
  const memo = new Map<string, MemoisedVersion>();

  function versionOf({ version, store }: NewestVersionRead): MemoisedVersion {
    const existing = memo.get(version.versionId);
    if (existing !== undefined) return existing;
    const created: MemoisedVersion = {
      sequenceNumber: version.sequenceNumber,
      texts: fetchTexts(store, version.versionId),
      filesMergedByLocale: new Map(),
      mergedByLocale: new Map(),
    };
    memo.set(version.versionId, created);
    evictOldVersions();
    // Attached when the promise is made, so a fetch that fails after the request that started it gave up and served the
    // files is still evicted and still reported, and is never an unhandled rejection.
    created.texts.catch((failure: unknown) => {
      if (memo.get(version.versionId) === created) {
        memo.delete(version.versionId);
      }
      onFetchFailure(failure);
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

  return { versionOf };
}

interface MergeParts {
  readonly version: MemoisedVersion;
  readonly texts: VersionTexts;
  readonly locale: AppLocale;
  readonly deployed: DeployedMessages;
  readonly created: ActiveCreatedRows | undefined;
}

/**
 * The files with the version's texts over them, and the active book's created rows' words when the version holds any and
 * the book was read. A merge is memoised per version and language (and per book version for the rows' share), because a
 * version is immutable. Throws what the merge throws.
 */
function mergedCatalogueOf(parts: MergeParts): DeployedMessages {
  const { version, texts, created } = parts;
  if (!texts.holdsCreatedRowTexts || created === undefined) {
    return filesMergeOf(parts) as DeployedMessages;
  }
  const memoised = version.mergedByLocale.get(parts.locale);
  if (memoised?.bookVersionId === created.bookVersionId) {
    return memoised.messages as DeployedMessages;
  }
  const { messages } = mergeCreatedRowTexts({
    messages: filesMergeOf(parts),
    storedTexts: texts.documents,
    locale: parts.locale,
    rows: created.rows,
  });
  version.mergedByLocale.set(parts.locale, {
    bookVersionId: created.bookVersionId,
    messages,
  });
  return messages as DeployedMessages;
}

function filesMergeOf(parts: MergeParts): MessageCatalogue {
  const { version, texts, locale, deployed } = parts;
  const memoised = version.filesMergedByLocale.get(locale);
  if (memoised !== undefined) return memoised;
  const { messages } = mergeTexts(deployed, texts.documents, locale);
  version.filesMergedByLocale.set(locale, messages);
  return messages;
}

/** The loader of `overlayOrganization`'s overlay, with the state of that organization alone. */
export function createEffectiveMessagesLoader(
  overlayOrganization: OrganizationId,
  dependencies: EffectiveMessagesDependencies,
): EffectiveMessagesLoader {
  const { timings } = dependencies;
  const storeBackOff = createBackOff(dependencies.now, timings.backoffMs);
  // The price store's own window, apart from the files': a slow price store costs one deadline per window and not one per
  // request, and it never stops the overlay of the files.
  const createdRowsBackOff = createBackOff(dependencies.now, timings.backoffMs);
  const isRefusal = dependencies.mustReachCaller ?? (() => false);
  const { report, fail } = createFailureReporter(
    overlayOrganization,
    dependencies,
    storeBackOff,
    isRefusal,
  );
  const versions = createVersionMemo(fail);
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
    const version = versions.versionOf(newest);
    const texts = await textsWithinDeadline(version);
    if (texts === undefined) return undefined;
    // The book is read only for a version that has a created row's words to inject.
    const created = texts.holdsCreatedRowTexts
      ? await createdRowsOfRequest()
      : undefined;
    try {
      return mergedCatalogueOf({ version, texts, locale, deployed, created });
    } catch {
      fail(new OverlayUnparseable());
      return undefined;
    }
  }

  /** The rows of the active book, or `undefined` when they cannot be had in time: never a failure of the overlay. */
  async function readCreatedRows(): Promise<ActiveCreatedRows | undefined> {
    if (createdRowsBackOff.isActive()) return undefined;
    try {
      return await withDeadline(
        dependencies.createdRows(),
        timings.newestVersionDeadlineMs,
      );
    } catch (failure) {
      if (isRefusal(failure)) throw failure;
      createdRowsBackOff.start();
      return undefined;
    }
  }

  async function readNewestOutcome(): Promise<NewestOutcome> {
    if (storeBackOff.isActive()) return SERVE_FILES;
    try {
      const store = dependencies.store();
      const version = await withDeadline(
        store.readNewestVersionId(),
        timings.newestVersionDeadlineMs,
      );
      return { kind: "version", version, store };
    } catch (failure) {
      if (isRefusal(failure)) throw failure;
      fail(failure);
      return SERVE_FILES;
    }
  }

  async function textsWithinDeadline(
    version: MemoisedVersion,
  ): Promise<VersionTexts | undefined> {
    try {
      return await withDeadline(version.texts, timings.textsDeadlineMs);
    } catch (failure) {
      if (isRefusal(failure)) throw failure;
      // A fetch that rejected was reported and evicted by its own handler; only the lapse is this request's to report.
      if (failure instanceof OverlayDeadlineExceeded) report("timeout");
      return undefined;
    }
  }

  return { load };
}

async function fetchTexts(
  store: ReadableStore,
  versionId: string,
): Promise<VersionTexts> {
  const result = await store.readTexts(versionId);
  if (result.kind !== "found" || !isRecord(result.texts)) {
    throw new OverlayUnparseable();
  }
  return {
    documents: result.texts,
    holdsCreatedRowTexts: holdsCreatedRowTexts(result.texts),
  };
}

/** Whether any language of the document has an entry under a created row's reserved namespace. */
function holdsCreatedRowTexts(documents: MessageCatalogue): boolean {
  return Object.values(documents).some(
    (entries) =>
      typeof entries === "object" &&
      entries !== null &&
      Object.keys(entries).some(isInCreatedRowNamespace),
  );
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

/** Whether a failure is a words read's lapse, which a job answers with the cause `wording-timeout`. */
export function isWordingTimeout(
  failure: unknown,
): failure is OverlayDeadlineExceeded {
  return failure instanceof OverlayDeadlineExceeded;
}

const FALLBACK_LOG_LABEL = "[translations]";

/** A diagnostic that can fail must not replace the answer it explains, so a transport that throws is silent. */
function writeLineToConsole(line: FallbackLine): void {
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

/**
 * One loader per organization, made on first use: the module-scope map of every organization's overlay state, with at
 * most one entry per organization the directory issued.
 */
export function createEffectiveMessagesLoaders(
  dependenciesOf: (
    overlayOrganization: OrganizationId,
  ) => EffectiveMessagesDependencies,
): (overlayOrganization: OrganizationId) => EffectiveMessagesLoader {
  return perOrganization((overlayOrganization) =>
    createEffectiveMessagesLoader(
      overlayOrganization,
      dependenciesOf(overlayOrganization),
    ),
  );
}

const loaderOf = createEffectiveMessagesLoaders((overlayOrganization) => ({
  store: () => getTranslationStore(overlayOrganization),
  environment: () => process.env,
  deployedMessages: (locale) => DEPLOYED_MESSAGES[locale](),
  now: () => Date.now(),
  createdRows: () => readActiveCreatedRows(overlayOrganization),
  writeLine: writeLineToConsole,
  requestScoped: (compute) => cache(compute),
  timings: DEFAULT_OVERLAY_TIMINGS,
}));

/**
 * The catalogue of `locale` as a customer reads it, with the texts published under `overlayOrganization` over the files,
 * or the files. Free of the request (it never calls `connection()`), so a mail composed inside `after()`, the shop's
 * notice and a cron route use it.
 */
export function loadEffectiveMessages(
  overlayOrganization: OrganizationId,
  locale: AppLocale,
): Promise<DeployedMessages> {
  return loaderOf(overlayOrganization).load(locale);
}

/**
 * `loadEffectiveMessages` for a job: the same overlay over the same files, but the translation store, and the price book
 * read for created rows' words, are built over `executor`, the job's one executor of this organization (the one its other
 * stores use, so a refusal of the context latches every later step of the organization). The reads carry the guard and
 * the echo like the job's other statements, and no request-path getter is used. A refusal of the context, and a read that
 * outlasts `JOB_WORDS_READ_DEADLINE_MS`, are thrown to the job and never served as the files: a deadline that fell back
 * to the files would let a refusal arriving late go unseen and the organization be sent. Any other failure is the files,
 * as for a request. The loader is made for this call and not held, so its memo, back-off and throttle are one call's.
 * The one state that outlives it is `readActiveCreatedRows`' memo of parsed price books, keyed by organization and by
 * the book's version. `loadEffectiveMessages` itself, and so every request, is unchanged.
 */
export function loadEffectiveMessagesOverJobExecutor(
  overlayOrganization: OrganizationId,
  locale: AppLocale,
  executor: ScopedExecutor<NeonStatement>,
): Promise<DeployedMessages> {
  return createEffectiveMessagesLoader(overlayOrganization, {
    mustReachCaller: (failure) =>
      jobFailureCauseOf(failure) !== undefined || isWordingTimeout(failure),
    store: () => new NeonTranslationStore(executor),
    environment: () => process.env,
    deployedMessages: (deployedLocale) => DEPLOYED_MESSAGES[deployedLocale](),
    now: () => Date.now(),
    createdRows: () =>
      readActiveCreatedRows(overlayOrganization, () =>
        Promise.resolve({ priceBook: new NeonPriceBookStore(executor) }),
      ),
    writeLine: writeLineToConsole,
    requestScoped: onceOf,
    timings: {
      ...DEFAULT_OVERLAY_TIMINGS,
      newestVersionDeadlineMs: JOB_WORDS_READ_DEADLINE_MS,
      textsDeadlineMs: JOB_WORDS_READ_DEADLINE_MS,
    },
  }).load(locale);
}

/**
 * What a job's mail is written from: the organization, its language, the name its sender is written with (the resolved
 * identity's, so the `{brand}` and the From cannot come from two reads), and the job's one executor of it.
 */
interface JobMailMessagesRequest {
  readonly overlayOrganization: OrganizationId;
  readonly locale: AppLocale;
  readonly displayName: UsableMailDisplayName;
  readonly executor: ScopedExecutor<NeonStatement>;
}

/**
 * `loadEffectiveMessagesOverJobExecutor` for a mail a job writes, with `brand` naming the organization as it does on
 * the request path (`withOrganizationBrand`). Lemnaria's `brand` is the files' text, so its words are unchanged.
 */
export async function loadJobMailMessages(
  request: JobMailMessagesRequest,
): Promise<DeployedMessages> {
  const { overlayOrganization, locale, displayName, executor } = request;
  const messages = await loadEffectiveMessagesOverJobExecutor(
    overlayOrganization,
    locale,
    executor,
  );
  return withBrandOfFiles(messages, locale, displayName);
}

/** `compute`, run on the first call and answered again after: a job has no request to scope it to, so one run. */
function onceOf<T>(compute: () => Promise<T>): () => Promise<T> {
  let computed: Promise<T> | undefined;
  return () => (computed ??= compute());
}

/**
 * The same catalogue for the request config. `connection()` first, so a route that reads copy cannot be prerendered with
 * the files' text frozen into it: Next stops a static render at that call (`next/dist/server/request/connection.js:74-77`
 * for the legacy prerender this app builds with). It is not in `loadEffectiveMessages`, because it throws inside `after()`
 * (`:25-26`), inside a build-time generator (`:59-60`) and with no request at all (`:101`).
 *
 * `displayName` is the request's organization's name, which `brand` then reads (`withOrganizationBrand`). A mail reads
 * `loadMailMessages` and a job's mail `loadJobMailMessages`, which put the name in the same way.
 */
export async function loadEffectiveMessagesForRequest(
  overlayOrganization: OrganizationId,
  locale: AppLocale,
  displayName: string,
): Promise<DeployedMessages> {
  await connection();
  return loadEffectiveMessages(overlayOrganization, locale).then((messages) =>
    withBrandOfFiles(messages, locale, displayName),
  );
}

/**
 * The catalogue of a mail the server writes outside a request (`after()`, a route): the overlay over the files with
 * `brand` naming the organization, so no mail of another organization says "Lemnaria". Free of the request, like
 * `loadEffectiveMessages`. The name is the resolved identity's, never a string a caller made: it is the very name the
 * mail's sender is written with.
 */
export async function loadMailMessages(
  overlayOrganization: OrganizationId,
  locale: AppLocale,
  displayName: UsableMailDisplayName,
): Promise<DeployedMessages> {
  const messages = await loadEffectiveMessages(overlayOrganization, locale);
  return withBrandOfFiles(messages, locale, displayName);
}

async function withBrandOfFiles(
  messages: DeployedMessages,
  locale: AppLocale,
  displayName: string,
): Promise<DeployedMessages> {
  return withOrganizationBrand({
    messages,
    fileBrand: (await DEPLOYED_MESSAGES[locale]()).brand,
    displayName,
  });
}

/** What `withOrganizationBrand` is given: a catalogue, the files' own `brand` text for its language, and the name. */
interface OrganizationBrandInput {
  readonly messages: DeployedMessages;
  readonly fileBrand: string;
  readonly displayName: string;
}

/**
 * The catalogue with `brand` naming the organization, so no page says "Lemnaria" for another organization. Lemnaria's
 * own `brand` is the files' text, so what it reads is unchanged. A published override of `brand` wins, told by `brand`
 * differing from the files' text; the test is made on the merged catalogue, because placing the name beneath the
 * overlay would make every override of `brand` stale for an organization whose name is not the file's. A copy is made:
 * the memoised catalogue that mail and jobs share is never touched.
 */
export function withOrganizationBrand(
  input: OrganizationBrandInput,
): DeployedMessages {
  const { messages, fileBrand, displayName } = input;
  if (messages.brand !== fileBrand) return messages;
  const brand = brandMessageOf(displayName);
  if (brand === messages.brand) return messages;
  // The type is derived from the files' literal strings (`global.d.ts`), `brand`'s among them; a name is any string.
  return { ...messages, brand } as DeployedMessages;
}

/** An apostrophe that, followed by one of these, the message reader takes for an escape. */
const ICU_ESCAPE_PAIR = /'[{}<#|']/;
const ICU_OPENS_AN_ARGUMENT_OR_TAG = /[{<]/;
/** Not `>`: next-intl's production build does not compile for `'>`, so a quotation opened there would be shown. */
const ICU_QUOTABLE = /[{}<]/;

/**
 * `name` as the text of a message that reads back as exactly `name`. A name is data and never ICU, but `brand` is a
 * message: next-intl returns one with no `{`, `<` or escape pair as written and compiles every other. So it is left
 * alone when it would not be compiled (doubling an apostrophe there would show both), and otherwise every apostrophe is
 * doubled and everything from the first character that could read as syntax is quoted.
 */
function brandMessageOf(name: string): string {
  const isCompiled =
    ICU_OPENS_AN_ARGUMENT_OR_TAG.test(name) || ICU_ESCAPE_PAIR.test(name);
  if (!isCompiled) return name;
  const doubled = name.replaceAll("'", "''");
  const firstSyntax = doubled.search(ICU_QUOTABLE);
  if (firstSyntax === -1) return doubled;
  return `${doubled.slice(0, firstSyntax)}'${doubled.slice(firstSyntax)}`;
}

/**
 * Whether a failure is an outage of the organization directory: it could not be asked or did not answer (`unavailable`,
 * `database`, `misconfigured`). That is the one case the request config answers with the deploy's files (ADR 0188 D3
 * step 4), and a text-only page renders through it. `unexpected-answer` is not an outage: the directory answered, and a
 * row it holds cannot be read, so the request ends and no other organization's words are shown. Asked here, in a
 * server-only module, so the request config imports nothing but types from the persistence package.
 */
export function isDirectoryOutage(
  failure: unknown,
): failure is OrganizationDirectoryError {
  return (
    failure instanceof OrganizationDirectoryError &&
    failure.failure !== "unexpected-answer"
  );
}

/**
 * The deploy's own catalogue, under no organization: what the request config serves when the directory cannot say which
 * organization the host names. That is a failure of the overlay and never of the page (ADR 0188 R2); it writes one line
 * of its cause, throttled like the overlay's own. The name shown is the platform's: the files' `brand` is one shop's, and
 * the host may be another's (M23 Q-S6-1). It needs no `connection()`: it is reached only after the request's
 * headers were read, which already keeps the route from being prerendered.
 */
export async function loadDeployedMessagesAfterDirectoryFailure(
  failure: OrganizationDirectoryError,
  locale: AppLocale,
): Promise<DeployedMessages> {
  reportDirectoryFailure(failure);
  const deployed = await DEPLOYED_MESSAGES[locale]();
  return { ...deployed, brand: PLATFORM_NAME as string } as DeployedMessages;
}

/**
 * Throttles per cause, so a directory that is down costs one line a window and not one per page. The line is written
 * because the organization could not be told, so it names none and no organization is part of the throttle's key.
 */
export function createDirectoryFailureReporter(dependencies: {
  readonly now: () => number;
  readonly writeLine: (line: DirectoryFallbackLine) => void;
  readonly logThrottleMs: number;
}): (failure: OrganizationDirectoryError) => void {
  const lastLineAtByCause = new Map<OverlayFailureCause, number>();
  return (failure) => {
    const cause = directoryCauseOf(failure);
    const now = dependencies.now();
    const last = lastLineAtByCause.get(cause);
    if (last !== undefined && now - last < dependencies.logThrottleMs) return;
    lastLineAtByCause.set(cause, now);
    dependencies.writeLine({
      event: "translations-fell-back-to-files",
      cause,
      organizationId: UNRESOLVED_ORGANIZATION,
    });
  };
}

/** The closed code of a directory failure, as `causeOf` gives one for the store's. */
function directoryCauseOf(
  failure: OrganizationDirectoryError,
): OverlayFailureCause {
  if (failure.failure === "unavailable") return "missing-grant";
  if (failure.failure === "unexpected-answer") return "unparseable";
  if (failure.failure === "misconfigured") return "misconfigured";
  return "unreachable";
}

const reportDirectoryFailure = createDirectoryFailureReporter({
  now: () => Date.now(),
  writeLine: writeLineToConsole,
  logThrottleMs: DEFAULT_OVERLAY_TIMINGS.logThrottleMs,
});
