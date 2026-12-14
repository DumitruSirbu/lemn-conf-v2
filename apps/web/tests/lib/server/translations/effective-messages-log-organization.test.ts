import {
  OrganizationDirectoryError,
  type OrganizationId,
} from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";
import {
  createDirectoryFailureReporter,
  createEffectiveMessagesLoader,
  DEFAULT_OVERLAY_TIMINGS,
  type DirectoryFallbackLine,
  type EffectiveMessagesDependencies,
  type OverlayFallbackLine,
} from "@/lib/server/translations/effective-messages";
import roMessages from "@/messages/ro.json";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

// M18 W7 D3, C3.2 and C3.3 for the translation overlay's one line (`[translations]`): a line written for A names A; the
// line written because the directory could not say which organization the request is of names `"unresolved"`, which no
// overlay line may say; a line naming neither does not compile; and the directory's throttle is not an organization's.

const ORGANIZATION_A = LEMNARIA_ORGANIZATION_ID;
const ORGANIZATION_B = 3 as OrganizationId;
const WRITTEN_KEYS = ["cause", "event", "organizationId"];

/** An overlay of `organization` whose store is down, so the loader falls back to the files and writes its line. */
function loaderOfDownStore(
  organization: OrganizationId,
  lines: OverlayFallbackLine[],
  now: () => number,
) {
  const dependencies: EffectiveMessagesDependencies = {
    store: () => ({
      readNewestVersionId: () => Promise.reject(new Error("down")),
      readTexts: () => Promise.reject(new Error("down")),
    }),
    environment: () => ({}),
    deployedMessages: () => Promise.resolve(roMessages),
    now,
    createdRows: () => Promise.resolve({ bookVersionId: "book", rows: [] }),
    writeLine: (line) => lines.push(line),
    requestScoped: (compute) => compute,
    timings: DEFAULT_OVERLAY_TIMINGS,
  };
  return createEffectiveMessagesLoader(organization, dependencies);
}

describe("the translation overlay's fallback line", () => {
  it("names the organization it was written for, and carries nothing else beside the event and its cause", async () => {
    const lines: OverlayFallbackLine[] = [];

    await loaderOfDownStore(ORGANIZATION_B, lines, () => 0).load("ro");

    expect(lines).toEqual([
      {
        event: "translations-fell-back-to-files",
        cause: "unreachable",
        organizationId: ORGANIZATION_B,
      },
    ]);
    expect(Object.keys(lines[0] ?? {}).sort()).toEqual(WRITTEN_KEYS);
  });

  it("names the unresolved organization when the directory could not say which one the request is of, and no organization's id", () => {
    const lines: DirectoryFallbackLine[] = [];
    const report = createDirectoryFailureReporter({
      now: () => 0,
      writeLine: (line) => lines.push(line),
      logThrottleMs: DEFAULT_OVERLAY_TIMINGS.logThrottleMs,
    });

    report(new OrganizationDirectoryError("database"));

    expect(lines.map(({ organizationId }) => organizationId)).toEqual([
      UNRESOLVED_ORGANIZATION,
    ]);
    expect(Object.keys(lines[0] ?? {}).sort()).toEqual(WRITTEN_KEYS);
  });

  it("does not compile a line that names no organization, or names the wrong kind of one", () => {
    const overlayLines: OverlayFallbackLine[] = [];
    const directoryLines: DirectoryFallbackLine[] = [];
    const neverCalled = () => {
      // @ts-expect-error -- a directory line must name an organization, and the unresolved one is the name it has.
      directoryLines.push({
        event: "translations-fell-back-to-files",
        cause: "timeout",
      });
      directoryLines.push({
        event: "translations-fell-back-to-files",
        cause: "timeout",
        // @ts-expect-error -- the directory could not tell which organization it is, so it may not name one.
        organizationId: ORGANIZATION_A,
      });
      overlayLines.push({
        event: "translations-fell-back-to-files",
        cause: "timeout",
        // @ts-expect-error -- only a line written because the organization is unknown may say "unresolved".
        organizationId: UNRESOLVED_ORGANIZATION,
      });
    };

    expect(neverCalled).toBeTypeOf("function");
  });

  it("keeps an organization's line of a cause from hiding the directory's line of that cause, and still suppresses the directory's second", async () => {
    const overlayLines: OverlayFallbackLine[] = [];
    const directoryLines: DirectoryFallbackLine[] = [];
    const reportDirectoryFailure = createDirectoryFailureReporter({
      now: () => 0,
      writeLine: (line) => directoryLines.push(line),
      logThrottleMs: DEFAULT_OVERLAY_TIMINGS.logThrottleMs,
    });
    const directoryIsDown = new OrganizationDirectoryError("database");

    await loaderOfDownStore(ORGANIZATION_A, overlayLines, () => 0).load("ro");
    reportDirectoryFailure(directoryIsDown);
    reportDirectoryFailure(directoryIsDown);

    expect(overlayLines.map(({ cause }) => cause)).toEqual(["unreachable"]);
    expect(directoryLines.map(({ cause }) => cause)).toEqual(["unreachable"]);
  });
});
