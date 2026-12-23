import {
  MESSAGE_LOADERS,
  type AllowlistEntry,
  type EntryReader,
} from "./organization-census-allowlist";
import {
  MESSAGE_PROVIDER_KEY,
  NO_RESOLUTIONS,
  keyOf,
  resolutionsOfAll,
  type EntrySource,
  type Resolutions,
} from "./organization-census-calls";

/**
 * The judge of the organization census. Every entry file is in exactly one class:
 *
 * 1. resolves: the file calls `resolveRequestOrganization` or a named entry reader, or hands one on as its method or
 *    default export. An import with no call is nothing;
 * 2. through its messages: the file calls `getTranslations` or `getMessages` of `next-intl/server` in its own body, or
 *    renders the server provider with no messages of its own (a layout, which protects no page: see the scanner's head).
 *    `i18n/request.ts` resolves the organization for both;
 * 3. allowlisted, with a reason.
 *
 * A pure function over `{ path, source }`, so every plant lives in memory and none touches `src`.
 */

export type FileClass = "resolves" | "messages" | "allowlisted";

export interface Verdict {
  readonly classOf: ReadonlyMap<string, FileClass>;
  /** The readers each entry file calls or hands on, as `module#name`. */
  readonly readersOf: ReadonlyMap<string, readonly string[]>;
  readonly problems: readonly string[];
}

export interface CensusRules {
  readonly readers: readonly EntryReader[];
  readonly allowlist: readonly AllowlistEntry[];
}

export function judgeCensus(
  files: readonly EntrySource[],
  rules: CensusRules,
): Verdict {
  const problems = allowlistProblems(files, rules.allowlist);
  const allowed = new Set(rules.allowlist.map((entry) => entry.path));
  const readerKeys = new Set(rules.readers.map((r) => keyOf(r.module, r.name)));
  const classOf = new Map<string, FileClass>();
  const readersOf = new Map<string, readonly string[]>();
  const resolutionsByPath = resolutionsOfAll(files);

  for (const file of files) {
    const resolutions = resolutionsByPath.get(file.path) ?? NO_RESOLUTIONS;
    const readersCalled = [
      ...resolutions.calls,
      ...resolutions.handedOn,
    ].filter((key) => readerKeys.has(key));
    readersOf.set(file.path, readersCalled);
    const own = ownClassOf(file.path, readersCalled.length > 0, resolutions);
    const fileClass = classOfFile(own, allowed.has(file.path));
    if (fileClass === "none") {
      problems.push(
        `${file.path}: forgets the organization (no resolver call, no message load, not allowlisted)`,
      );
    } else if (fileClass === "redundant") {
      problems.push(
        `allowlist entry ${file.path}: redundant, the file resolves or loads messages already`,
      );
    } else {
      classOf.set(file.path, fileClass);
    }
  }
  problems.push(...unusedReaderProblems(rules.readers, readersOf));
  return { classOf, readersOf, problems };
}

const LAYOUT_FILE = /(^|\/)layout\.(tsx?|jsx?)$/;

/** What the file does for itself: a reader called, or the request's messages loaded. Rendering the provider loads them for
 *  a layout only: a page can render it beside its own content, which nothing then holds back. */
function ownClassOf(
  path: string,
  callsAReader: boolean,
  { calls, renders }: Resolutions,
): "resolves" | "messages" | undefined {
  if (callsAReader) return "resolves";
  const messageKeys = MESSAGE_LOADERS.map((m) => keyOf(m.module, m.name));
  const loadsMessages =
    messageKeys.some((key) => calls.has(key)) ||
    (LAYOUT_FILE.test(path) && renders.has(MESSAGE_PROVIDER_KEY));
  return loadsMessages ? "messages" : undefined;
}

/** What the file does for itself wins; an allowlist entry on such a file is redundant, and one on a file that does nothing stands. */
function classOfFile(
  own: "resolves" | "messages" | undefined,
  isAllowlisted: boolean,
): FileClass | "none" | "redundant" {
  if (own !== undefined) return isAllowlisted ? "redundant" : own;
  return isAllowlisted ? "allowlisted" : "none";
}

function allowlistProblems(
  files: readonly EntrySource[],
  allowlist: readonly AllowlistEntry[],
): string[] {
  const problems: string[] = [];
  const entryPaths = new Set(files.map((file) => file.path));
  const seen = new Set<string>();
  for (const entry of allowlist) {
    if (entry.reason.trim() === "") {
      problems.push(`allowlist entry ${entry.path}: has no reason`);
    }
    if (seen.has(entry.path)) {
      problems.push(`allowlist entry ${entry.path}: listed twice`);
    }
    if (!entryPaths.has(entry.path)) {
      problems.push(`allowlist entry ${entry.path}: no such entry file`);
    }
    seen.add(entry.path);
  }
  return problems;
}

function unusedReaderProblems(
  readers: readonly EntryReader[],
  readersOf: ReadonlyMap<string, readonly string[]>,
): string[] {
  const used = new Set([...readersOf.values()].flat());
  return readers
    .filter((reader) => !used.has(keyOf(reader.module, reader.name)))
    .map((reader) => `reader ${reader.name}: called by no entry file`);
}
