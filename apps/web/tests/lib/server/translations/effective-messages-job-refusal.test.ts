import { jobFailureCauseOf } from "@lemnaria/persistence";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createEffectiveMessagesLoader,
  DEFAULT_OVERLAY_TIMINGS,
  type EffectiveMessagesDependencies,
  type OverlayFallbackLine,
} from "@/lib/server/translations/effective-messages";
import { CREATED_ROW_NAMESPACE } from "@/translations/created-row-keys";
import roMessages from "@/messages/ro.json";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

// M18 W7 C1.3/C1.5: a job's words read that meets the refusal of the job's context is thrown to the job, never served as
// the files, so the organization fails with its cause instead of being sent a mail from a read it could not vouch for. A
// request keeps its fallback, and so does every other failure of a job's read.

const NEWEST = { versionId: "v".repeat(21), sequenceNumber: 1 } as const;
const PLAIN_TEXTS = { ro: {} };
const TEXTS_OF_A_CREATED_ROW = {
  ro: { [`${CREATED_ROW_NAMESPACE}.row`]: "x" },
};

/** What the persistence package's executor throws when a job's transaction does not read back its organization. */
function refusedContext(): Error {
  return Object.assign(new Error("not this organization's"), {
    name: "JobContextMismatchError",
    code: "CONTEXT_MISMATCH",
  });
}

afterEach(() => {
  vi.useRealTimers();
});

const SLOWER_THAN_EVERY_REQUEST_DEADLINE_MS = 5_000;

interface Reads {
  readonly newest?: () => Promise<typeof NEWEST>;
  readonly texts?: () => Promise<{ kind: "found"; texts: unknown }>;
  readonly createdRows?: () => Promise<never>;
}

function loaderOf(reads: Reads, options: { readonly isJob: boolean }) {
  const timings = options.isJob
    ? {
        ...DEFAULT_OVERLAY_TIMINGS,
        newestVersionDeadlineMs: undefined,
        textsDeadlineMs: undefined,
      }
    : DEFAULT_OVERLAY_TIMINGS;
  const lines: OverlayFallbackLine[] = [];
  const dependencies: EffectiveMessagesDependencies = {
    store: () => ({
      readNewestVersionId: reads.newest ?? (() => Promise.resolve(NEWEST)),
      readTexts:
        reads.texts ??
        (() => Promise.resolve({ kind: "found", texts: PLAIN_TEXTS })),
    }),
    environment: () => ({}),
    deployedMessages: () => Promise.resolve(roMessages),
    now: () => 0,
    createdRows:
      reads.createdRows ??
      (() => Promise.resolve({ bookVersionId: "book", rows: [] })),
    writeLine: (line) => lines.push(line),
    requestScoped: (compute) => compute,
    timings,
    ...(options.isJob
      ? { isRefusal: (failure) => jobFailureCauseOf(failure) !== undefined }
      : {}),
  };
  return {
    lines,
    loader: createEffectiveMessagesLoader(
      LEMNARIA_ORGANIZATION_ID,
      dependencies,
    ),
  };
}

const REFUSING_READS: readonly (readonly [string, Reads])[] = [
  [
    "the newest version's id",
    { newest: () => Promise.reject(refusedContext()) },
  ],
  ["the version's texts", { texts: () => Promise.reject(refusedContext()) }],
  [
    "the price book's created rows",
    {
      texts: () =>
        Promise.resolve({ kind: "found", texts: TEXTS_OF_A_CREATED_ROW }),
      createdRows: () => Promise.reject(refusedContext()),
    },
  ],
];

describe("the overlay of a job (isRefusal)", () => {
  it.each(REFUSING_READS)(
    "throws the refusal of the context met by %s, and writes no line that calls it unreachable",
    async (_read, reads) => {
      const { loader, lines } = loaderOf(reads, { isJob: true });

      await expect(loader.load("ro")).rejects.toSatisfy(
        (failure) => jobFailureCauseOf(failure) === "context-mismatch",
      );
      expect(lines).toEqual([]);
    },
  );

  it.each(REFUSING_READS)(
    "still answers, without throwing, for a request that meets the same failure in %s",
    async (_read, reads) => {
      const { loader } = loaderOf(reads, { isJob: false });

      await expect(loader.load("ro")).resolves.toMatchObject({
        brand: roMessages.brand,
      });
    },
  );

  it("still serves the files, and says so, for a failure of a job's read that is not a refusal", async () => {
    const { loader, lines } = loaderOf(
      { newest: () => Promise.reject(new Error("down")) },
      { isJob: true },
    );

    await expect(loader.load("ro")).resolves.toBe(roMessages);
    expect(lines).toHaveLength(1);
  });
});

describe("the overlay's deadlines", () => {
  function afterTheDeadlines<T>(read: () => Promise<T>): () => Promise<T> {
    return () =>
      new Promise<T>((settle, reject) => {
        setTimeout(() => {
          read().then(settle, reject);
        }, SLOWER_THAN_EVERY_REQUEST_DEADLINE_MS);
      });
  }

  it("still serves a request the files when the newest version's id is slower than its deadline", async () => {
    vi.useFakeTimers();
    const { loader, lines } = loaderOf(
      { newest: afterTheDeadlines(() => Promise.resolve(NEWEST)) },
      { isJob: false },
    );

    const loaded = loader.load("ro");
    await vi.advanceTimersByTimeAsync(
      DEFAULT_OVERLAY_TIMINGS.newestVersionDeadlineMs ?? 0,
    );

    await expect(loaded).resolves.toBe(roMessages);
    expect(lines).toHaveLength(1);
  });

  it("awaits a job's read past every request deadline, and throws the refusal that arrives then", async () => {
    vi.useFakeTimers();
    const { loader } = loaderOf(
      { newest: afterTheDeadlines(() => Promise.reject(refusedContext())) },
      { isJob: true },
    );

    const loaded = expect(loader.load("ro")).rejects.toSatisfy(
      (failure) => jobFailureCauseOf(failure) === "context-mismatch",
    );
    await vi.advanceTimersByTimeAsync(SLOWER_THAN_EVERY_REQUEST_DEADLINE_MS);

    await loaded;
  });
});
