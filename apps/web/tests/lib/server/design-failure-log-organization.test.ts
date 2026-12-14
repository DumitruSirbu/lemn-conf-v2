import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
} from "../../support/test-organizations";

// M18 W7 D3, C3.2, C3.3 and C3.4 for the limit lines of `design-failure-log.ts`: the mint, share write, save, preset
// save and read lines each name the organization they were written for, and a line written once for an organization
// never hides another organization's first line of the same kind.

type Log = typeof import("@/lib/server/design-failure-log");

/** The module keeps its once-sets for the life of the process, so each test reads it from a graph of its own. */
async function freshLog(): Promise<Log> {
  vi.resetModules();
  return import("@/lib/server/design-failure-log");
}

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const REFUSED_OPERATION_KEYS = [
  "event",
  "organizationId",
  "operation",
  "refusalCode",
  "status",
  "policy",
] as const;
const UNAVAILABLE_OPERATION_KEYS = [
  "event",
  "organizationId",
  "operation",
  "refusalCode",
  "status",
  "cause",
] as const;

function linesOf(spy: ReturnType<typeof vi.spyOn>): unknown[] {
  return spy.mock.calls.map(([, line]) => line);
}

function organizationsOf(spy: ReturnType<typeof vi.spyOn>): unknown[] {
  return linesOf(spy).map(
    (line) => (line as { organizationId?: unknown }).organizationId,
  );
}

describe("every limit line of the designs log", () => {
  it("names the organization it was written for, and adds no other value to the line", async () => {
    const log = await freshLog();

    log.reportMintLimit({
      kind: "refused",
      organizationId: ACME_ORGANIZATION,
      policy: "mint-policy",
    });
    log.reportMintLimit({
      kind: "unavailable",
      organizationId: BETA_ORGANIZATION,
      cause: "store-failed",
    });
    log.reportShareWriteLimit({
      kind: "refused",
      organizationId: ACME_ORGANIZATION,
      operation: "share-issue",
      policy: "share-policy",
    });
    log.reportShareWriteLimit({
      kind: "unavailable",
      organizationId: BETA_ORGANIZATION,
      operation: "share-revoke",
      cause: "deadline-passed",
    });
    log.reportSaveLimit({
      kind: "refused",
      organizationId: ACME_ORGANIZATION,
      policy: "save-policy",
    });
    log.reportSaveLimit({
      kind: "unavailable",
      organizationId: BETA_ORGANIZATION,
      cause: "store-failed",
    });
    log.reportPresetSaveLimit({
      kind: "refused",
      organizationId: ACME_ORGANIZATION,
      policy: "preset-policy",
    });
    log.reportPresetSaveLimit({
      kind: "unavailable",
      organizationId: BETA_ORGANIZATION,
      cause: "store-failed",
    });
    log.reportReadLimitOnce({
      kind: "refused",
      organizationId: ACME_ORGANIZATION,
      policy: "read-policy",
    });
    log.reportReadLimitOnce({
      kind: "served-unjudged",
      organizationId: BETA_ORGANIZATION,
      cause: "store-failed",
    });

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
    expect(organizationsOf(error)).toEqual([
      BETA_ORGANIZATION,
      BETA_ORGANIZATION,
      BETA_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
    expect(
      [...linesOf(warn), ...linesOf(error)].map((line) =>
        Object.keys(line as object),
      ),
    ).toEqual([
      [...REFUSED_OPERATION_KEYS],
      [...REFUSED_OPERATION_KEYS],
      [...REFUSED_OPERATION_KEYS],
      [...REFUSED_OPERATION_KEYS],
      ["event", "organizationId", "refusalCode", "status", "policy"],
      ["event", "organizationId", "cause"],
      [...UNAVAILABLE_OPERATION_KEYS],
      [...UNAVAILABLE_OPERATION_KEYS],
      [...UNAVAILABLE_OPERATION_KEYS],
      [...UNAVAILABLE_OPERATION_KEYS],
    ]);
  });

  it("does not compile when a call names no organization", async () => {
    const log = await freshLog();

    // @ts-expect-error a mint line without `organizationId` is refused by the compiler.
    log.reportMintLimit({ kind: "refused", policy: "p" });
    // @ts-expect-error a share write line without `organizationId` is refused by the compiler.
    log.reportShareWriteLimit({
      kind: "refused",
      operation: "share-issue",
      policy: "p",
    });
    // @ts-expect-error a save line without `organizationId` is refused by the compiler.
    log.reportSaveLimit({ kind: "refused", policy: "p" });
    // @ts-expect-error a preset save line without `organizationId` is refused by the compiler.
    log.reportPresetSaveLimit({ kind: "refused", policy: "p" });
    // @ts-expect-error a read line without `organizationId` is refused by the compiler.
    log.reportReadLimitOnce({ kind: "refused", policy: "p" });

    expect(warn).toHaveBeenCalledTimes(5);
  });

  it("writes a mint or share line for every refusal, as before, naming the organization each time", async () => {
    const log = await freshLog();

    for (const organizationId of [ACME_ORGANIZATION, ACME_ORGANIZATION]) {
      log.reportMintLimit({ kind: "refused", organizationId, policy: "p" });
      log.reportShareWriteLimit({
        kind: "refused",
        organizationId,
        operation: "share-issue",
        policy: "p",
      });
    }

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
    ]);
  });
});

describe("a limit line written once for a process", () => {
  it("keeps A's first save refusal from hiding B's, and still suppresses A's second", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportSaveLimit({ kind: "refused", organizationId, policy: "p" });
    }

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("keeps A's first save refusal of one policy apart from A's first of another policy", async () => {
    const log = await freshLog();

    log.reportSaveLimit({
      kind: "refused",
      organizationId: ACME_ORGANIZATION,
      policy: "block",
    });
    log.reportSaveLimit({
      kind: "refused",
      organizationId: ACME_ORGANIZATION,
      policy: "credential",
    });

    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("writes an unavailable save for every call, whichever organization it names", async () => {
    const log = await freshLog();

    for (const organizationId of [ACME_ORGANIZATION, ACME_ORGANIZATION]) {
      log.reportSaveLimit({
        kind: "unavailable",
        organizationId,
        cause: "store-failed",
      });
    }

    expect(error).toHaveBeenCalledTimes(2);
  });

  it("keeps A's first preset save refusal from hiding B's, and still suppresses A's second", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportPresetSaveLimit({
        kind: "refused",
        organizationId,
        policy: "p",
      });
    }

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("writes an unavailable preset save for every call, whichever organization it names", async () => {
    const log = await freshLog();

    for (const organizationId of [ACME_ORGANIZATION, ACME_ORGANIZATION]) {
      log.reportPresetSaveLimit({
        kind: "unavailable",
        organizationId,
        cause: "store-failed",
      });
    }

    expect(error).toHaveBeenCalledTimes(2);
  });

  it("keeps A's first read refusal from hiding B's, and still suppresses A's second", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportReadLimitOnce({ kind: "refused", organizationId, policy: "p" });
    }

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("keeps A's first read served unjudged of a cause from hiding B's, and still suppresses A's second", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportReadLimitOnce({
        kind: "served-unjudged",
        organizationId,
        cause: "store-failed",
      });
    }

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("keeps A's first read served unjudged of one cause apart from A's first of another cause", async () => {
    const log = await freshLog();

    log.reportReadLimitOnce({
      kind: "served-unjudged",
      organizationId: ACME_ORGANIZATION,
      cause: "store-failed",
    });
    log.reportReadLimitOnce({
      kind: "served-unjudged",
      organizationId: ACME_ORGANIZATION,
      cause: "deadline-passed",
    });

    expect(warn).toHaveBeenCalledTimes(2);
  });
});

// B5b: the failure, refusal, preset read and listing, unreadable and rejected-body lines.

const A_FAILURE = Object.assign(new Error("connection reset"), {
  code: "08006",
});
const A_REFUSAL = { code: "WRITE_FORBIDDEN", status: 403 } as const;

describe("every other line of the designs log", () => {
  it("names the organization it was written for on its failure, refusal, preset, unreadable and rejected-body lines", async () => {
    const log = await freshLog();

    log.reportDesignFailure({
      organizationId: ACME_ORGANIZATION,
      operation: "save",
      error: A_FAILURE,
    });
    log.reportDesignRefusal({
      organizationId: BETA_ORGANIZATION,
      operation: "save",
      refusal: A_REFUSAL,
    });
    log.reportPresetReadFailureOnce({
      organizationId: ACME_ORGANIZATION,
      operation: "preset-list",
      error: A_FAILURE,
    });
    log.reportStaffPresetListTooManyOnce({ organizationId: BETA_ORGANIZATION });
    log.reportUnlistedPresetsOnce({
      organizationId: ACME_ORGANIZATION,
      unreadableCount: 1,
      oversizedCount: 0,
    });
    log.reportUnreadableDesign({
      organizationId: BETA_ORGANIZATION,
      operation: "load",
      reason: "room: invalid_type",
    });
    log.reportRejectedBody({
      organizationId: ACME_ORGANIZATION,
      reason: "request body was not parseable JSON",
    });

    expect(organizationsOf(error)).toEqual([
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
    expect(organizationsOf(warn)).toEqual([
      BETA_ORGANIZATION,
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
    ]);
  });

  it("names 'unresolved' on a line written because the organization could not be told", async () => {
    const log = await freshLog();

    log.reportDesignRefusal({
      organizationId: "unresolved",
      operation: "resume",
      refusal: { code: "ORGANIZATION_UNRESOLVED", status: 307 },
    });
    log.reportPresetReadFailureOnce({
      organizationId: "unresolved",
      operation: "preset-image",
      error: A_FAILURE,
    });

    expect(organizationsOf(warn)).toEqual(["unresolved"]);
    expect(organizationsOf(error)).toEqual(["unresolved"]);
  });

  it("does not compile when a call names no organization", async () => {
    const log = await freshLog();

    // @ts-expect-error a failure line without `organizationId` is refused by the compiler.
    log.reportDesignFailure({ operation: "save", error: A_FAILURE });
    // @ts-expect-error a refusal line without `organizationId` is refused by the compiler.
    log.reportDesignRefusal({ operation: "save", refusal: A_REFUSAL });
    // @ts-expect-error a preset read line without `organizationId` is refused by the compiler.
    log.reportPresetReadFailureOnce({
      operation: "preset-list",
      error: A_FAILURE,
    });
    // @ts-expect-error a listing line without `organizationId` is refused by the compiler.
    log.reportUnlistedPresetsOnce({ unreadableCount: 1, oversizedCount: 0 });
    // @ts-expect-error an unreadable line without `organizationId` is refused by the compiler.
    log.reportUnreadableDesign({ operation: "load", reason: "r" });
    // @ts-expect-error a rejected-body line without `organizationId` is refused by the compiler.
    log.reportRejectedBody({ reason: "r" });

    expect(error.mock.calls.length + warn.mock.calls.length).toBe(6);
  });
});

describe("a failure line written once for a process", () => {
  it("keeps A's first share read failure from hiding B's, and still suppresses A's second", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportDesignFailure({
        organizationId,
        operation: "share-read",
        error: A_FAILURE,
      });
    }

    expect(organizationsOf(error)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("writes a failure of any other operation each time, whichever organization it names", async () => {
    const log = await freshLog();

    for (const organizationId of [ACME_ORGANIZATION, ACME_ORGANIZATION]) {
      log.reportDesignFailure({
        organizationId,
        operation: "share-issue",
        error: A_FAILURE,
      });
    }

    expect(organizationsOf(error)).toEqual([
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
    ]);
  });

  it("keeps A's first preset read failure from hiding B's, and still suppresses A's second", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportPresetReadFailureOnce({
        organizationId,
        operation: "preset-list",
        error: A_FAILURE,
      });
    }

    expect(organizationsOf(error)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("keeps A's first staff preset list overflow from hiding B's, and still suppresses A's second", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportStaffPresetListTooManyOnce({ organizationId });
    }

    expect(organizationsOf(error)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("keeps A's first unlisted preset count from hiding B's, and still suppresses A's second", async () => {
    const log = await freshLog();

    for (const organizationId of [
      ACME_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      BETA_ORGANIZATION,
    ]) {
      log.reportUnlistedPresetsOnce({
        organizationId,
        unreadableCount: 2,
        oversizedCount: 1,
      });
    }

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("writes nothing for a listing with no unreadable and no oversized preset", async () => {
    const log = await freshLog();

    log.reportUnlistedPresetsOnce({
      organizationId: ACME_ORGANIZATION,
      unreadableCount: 0,
      oversizedCount: 0,
    });

    expect(warn).not.toHaveBeenCalled();
  });
});
