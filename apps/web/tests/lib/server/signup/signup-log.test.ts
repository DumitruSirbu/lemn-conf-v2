import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SIGNUP_LOG_LABEL,
  writeSignUpLine,
} from "@/lib/server/signup/signup-log";
import type { SignUpLine } from "@/lib/server/signup/signup-log";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("writeSignUpLine", () => {
  it("writes the prune's line under the [signup] label as one error with the event and the count", () => {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    writeSignUpLine({ event: "signup-prune-failed", removedAtLeast: 0 });

    expect(SIGNUP_LOG_LABEL).toBe("[signup]");
    expect(error.mock.calls).toEqual([
      ["[signup]", { event: "signup-prune-failed", removedAtLeast: 0 }],
    ]);
  });

  it("writes only the fields of the line's type, so a value cast onto the object is never written", () => {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const smuggled = {
      event: "signup-prune-failed",
      removedAtLeast: 2,
      email: "visitor@personal-marker.example",
      slug: "marker-slug",
      displayName: "Marker SRL",
      token: "marker-token",
      host: "marker.example",
      message: "ERROR-TEXT-MARKER",
    } as unknown as SignUpLine;

    writeSignUpLine(smuggled);

    expect(error.mock.calls).toEqual([
      ["[signup]", { event: "signup-prune-failed", removedAtLeast: 2 }],
    ]);
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/marker/i);
  });

  it("is silent when the transport throws, so a diagnostic never replaces what it reports", () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("the transport is closed");
    });

    expect(() => {
      writeSignUpLine({ event: "signup-prune-failed", removedAtLeast: 0 });
    }).not.toThrow();
  });
});
