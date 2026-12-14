import { describe, expect, it, vi } from "vitest";

import { invalidBodyResponse } from "../../../src/lib/server/design-errors";
import { ACME_ORGANIZATION } from "../../support/test-organizations";

/** A rejection must say it rejected and nothing more (ADR 0014, S2), and must cost the same
 *  whatever body provoked it. */
describe("invalidBodyResponse", () => {
  const ZOD_REASON =
    '[{"expected":"object","code":"invalid_type","path":["room"],"message":"Invalid input"}]';

  it("does not disclose the validation reason to the client", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const body = JSON.stringify(
      await invalidBodyResponse({
        organizationId: ACME_ORGANIZATION,
        reason: ZOD_REASON,
      }).json(),
    );

    // Asserted on the serialised body rather than one field, so a future change that adds a
    // `details` or `issues` key alongside `error` still fails this test.
    for (const disclosure of ["expected", "invalid_type", "path", "room"]) {
      expect(body).not.toContain(disclosure);
    }
  });

  it("logs the reason so a genuine client bug is still diagnosable", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    invalidBodyResponse({
      organizationId: ACME_ORGANIZATION,
      reason: "3 issue(s): room:invalid_type",
    });

    // A structured line rather than a second string argument: `emitDesignLogLine` is the one place
    // this route family chooses a transport, and a rejection logged past it would be invisible to an
    // error tracker dropped in there while looking, in the source, as logged as its neighbours.
    expect(warn).toHaveBeenCalledWith("[designs]", {
      event: "design-payload-rejected",
      organizationId: ACME_ORGANIZATION,
      operation: "save",
      reason: "3 issue(s): room:invalid_type",
    });
  });

  it("caps what one rejection can write to the log", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    invalidBodyResponse({
      organizationId: ACME_ORGANIZATION,
      reason: "x".repeat(500_000),
    });

    // One cheap request must not buy a large log write on a free tier with hard caps.
    const logged = loggedReason(warn);
    expect(logged.length).toBeLessThan(400);
  });

  it("strips control characters, so a caller cannot forge a log line", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    invalidBodyResponse({
      organizationId: ACME_ORGANIZATION,
      reason: "key_\n[migrate] executed 0001 against prod\r\ndone",
    });

    const logged = loggedReason(warn);
    expect(logged).not.toContain("\n");
    expect(logged).not.toContain("\r");
  });
});

/** The free-text field of the first structured line the spy was handed. Read through the line's
 *  shape rather than through `String(call[1])`, which on an object answers `"[object Object]"` — a
 *  value that is short and control-character-free whatever the caller sent, so the two bounds above
 *  would have passed over a line that carried the payload verbatim. */
function loggedReason(spy: ReturnType<typeof vi.spyOn>): string {
  const line = spy.mock.calls[0]?.[1] as { reason?: unknown } | undefined;
  return String(line?.reason);
}
