import type { AttemptFailureFact } from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SIGNUP_LOG_LABEL,
  writePlatformHostLinkReachedProvisioning,
  writeProvisioningAttemptFailure,
  reportProvisioningUnsettled,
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

const SMUGGLED = {
  email: "visitor@personal-marker.example",
  slug: "marker-slug",
  displayName: "Marker SRL",
  token: "marker-token",
  host: "marker.example",
  message: "ERROR-TEXT-MARKER",
  cause: new Error("ERROR-TEXT-MARKER"),
};

function writtenFields(write: () => void): unknown[][] {
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  write();
  return error.mock.calls;
}

describe("the provisioning lines", () => {
  const LINES: readonly [string, SignUpLine, Record<string, unknown>][] = [
    [
      "an attempt that failed",
      {
        event: "provisioning-attempt-failed",
        stage: "send",
        errorType: "NeonDbError",
        sqlState: "23505",
      },
      {
        event: "provisioning-attempt-failed",
        stage: "send",
        errorType: "NeonDbError",
        sqlState: "23505",
      },
    ],
    [
      "a call that rejected",
      {
        event: "provisioning-unsettled",
        operation: "read-link",
        errorType: "TypeError",
      },
      {
        event: "provisioning-unsettled",
        operation: "read-link",
        errorType: "TypeError",
      },
    ],
    [
      "a link of the platform's own host",
      { event: "platform-host-link-reached-provisioning" },
      { event: "platform-host-link-reached-provisioning" },
    ],
    [
      "a malformed setting",
      { event: "surface-misconfigured", variable: "TENANT_APEX" },
      { event: "surface-misconfigured", variable: "TENANT_APEX" },
    ],
  ];

  it.each(LINES)(
    "writes %s under the [signup] label with its fields and nothing else",
    (_name, line, fields) => {
      const calls = writtenFields(() => {
        writeSignUpLine(line);
      });

      expect(calls).toEqual([["[signup]", fields]]);
    },
  );

  it.each(LINES)(
    "writes no value cast onto the line of %s",
    (_name, line, fields) => {
      const smuggled = { ...line, ...SMUGGLED } as unknown as SignUpLine;

      const calls = writtenFields(() => {
        writeSignUpLine(smuggled);
      });

      expect(calls).toEqual([["[signup]", fields]]);
      expect(JSON.stringify(calls)).not.toMatch(/marker/i);
    },
  );

  it("writes nothing for a line of an event it was not taught, and does not throw", () => {
    const unknown = { event: "something-else", ...SMUGGLED } as never;

    const calls = writtenFields(() => {
      writeSignUpLine(unknown);
    });

    expect(calls).toEqual([]);
  });

  it("keeps a missing SQLSTATE as a field that is undefined", () => {
    const calls = writtenFields(() => {
      writeSignUpLine({
        event: "provisioning-attempt-failed",
        stage: "read",
        errorType: "ProvisioningDatabaseUrlMissingError",
        sqlState: undefined,
      });
    });

    expect(calls).toEqual([
      [
        "[signup]",
        {
          event: "provisioning-attempt-failed",
          stage: "read",
          errorType: "ProvisioningDatabaseUrlMissingError",
          sqlState: undefined,
        },
      ],
    ]);
  });
});

describe("the store's hooks", () => {
  it("writes an attempt failure from the fact's three fields, and no field the fact carries beyond them", () => {
    const fact = {
      stage: "draw",
      errorType: "NeonDbError",
      sqlState: "42501",
      ...SMUGGLED,
    } as AttemptFailureFact;

    const calls = writtenFields(() => {
      writeProvisioningAttemptFailure(fact);
    });

    expect(calls).toEqual([
      [
        "[signup]",
        {
          event: "provisioning-attempt-failed",
          stage: "draw",
          errorType: "NeonDbError",
          sqlState: "42501",
        },
      ],
    ]);
  });

  it("writes the platform-host line with no field", () => {
    const calls = writtenFields(() => {
      writePlatformHostLinkReachedProvisioning();
    });

    expect(calls).toEqual([
      ["[signup]", { event: "platform-host-link-reached-provisioning" }],
    ]);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    [
      "a fact whose field throws when read",
      {
        get stage(): never {
          throw new Error("a getter that throws");
        },
      },
    ],
  ])("never throws when handed %s", (_name, fact) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => {
      writeProvisioningAttemptFailure(fact as unknown as AttemptFailureFact);
    }).not.toThrow();
  });

  it("never throws when the transport does", () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("the transport is closed");
    });

    expect(() => {
      writeProvisioningAttemptFailure({
        stage: "send",
        errorType: "NeonDbError",
        sqlState: undefined,
      });
      writePlatformHostLinkReachedProvisioning();
    }).not.toThrow();
  });

  it("writes only stage, errorType and sqlState for any fact (property)", () => {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    fc.assert(
      fc.property(
        fc.constantFrom("read", "draw", "send"),
        fc.string({ maxLength: 40 }),
        fc.option(fc.string({ maxLength: 5 }), { nil: undefined }),
        fc.dictionary(fc.string({ maxLength: 8 }), fc.string({ maxLength: 8 })),
        (stage, errorType, sqlState, extra) => {
          error.mockClear();

          writeProvisioningAttemptFailure({
            ...extra,
            stage,
            errorType,
            sqlState,
          } as AttemptFailureFact);

          expect(error).toHaveBeenCalledTimes(1);
          const written = error.mock.calls[0] as [string, object];
          expect(written[0]).toBe("[signup]");
          expect(Object.keys(written[1]).sort()).toEqual([
            "errorType",
            "event",
            "sqlState",
            "stage",
          ]);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("the lines about what could not be judged or answered", () => {
  type LogModule = typeof import("@/lib/server/signup/signup-log");
  let log: LogModule;

  beforeEach(async () => {
    vi.resetModules();
    log = await import("@/lib/server/signup/signup-log");
  });

  it("writes a ceiling that could not be judged with its purpose and cause, and nothing else", () => {
    const calls = writtenFields(() => {
      log.writeSignUpLine({
        ...SMUGGLED,
        event: "signup-ceiling-unavailable",
        purpose: "signup-availability-by-block",
        cause: "store-failed",
      } as unknown as SignUpLine);
    });

    expect(calls).toEqual([
      [
        "[signup]",
        {
          event: "signup-ceiling-unavailable",
          purpose: "signup-availability-by-block",
          cause: "store-failed",
        },
      ],
    ]);
  });

  it("writes that the platform's share of sign-up mails is spent as its event alone, and nothing a cast added", () => {
    const calls = writtenFields(() => {
      log.writeSignUpLine({
        ...SMUGGLED,
        event: "signup-platform-ceiling-reached",
      } as unknown as SignUpLine);
    });

    expect(calls).toEqual([
      ["[signup]", { event: "signup-platform-ceiling-reached" }],
    ]);
    expect(JSON.stringify(calls)).not.toMatch(/marker/i);
  });

  it("writes that the platform's share is spent once for the process, apart from the ceilings' own faults", () => {
    const calls = writtenFields(() => {
      for (let again = 0; again < 5; again += 1) {
        log.reportPlatformCeilingReached();
      }
      log.reportCeilingUnavailable("signup-submit-by-platform", "store-failed");
    });

    expect(calls.map(([, fields]) => fields)).toEqual([
      { event: "signup-platform-ceiling-reached" },
      {
        event: "signup-ceiling-unavailable",
        purpose: "signup-submit-by-platform",
        cause: "store-failed",
      },
    ]);
  });

  it("writes a ceiling's failure once for the process and for each purpose and cause", () => {
    const calls = writtenFields(() => {
      for (let again = 0; again < 5; again += 1) {
        log.reportCeilingUnavailable(
          "signup-availability-by-block",
          "store-failed",
        );
      }
      log.reportCeilingUnavailable(
        "signup-availability-by-block",
        "deadline-passed",
      );
      log.reportCeilingUnavailable("signup-verify-by-block", "store-failed");
    });

    expect(calls.map(([, fields]) => fields)).toEqual([
      {
        event: "signup-ceiling-unavailable",
        purpose: "signup-availability-by-block",
        cause: "store-failed",
      },
      {
        event: "signup-ceiling-unavailable",
        purpose: "signup-availability-by-block",
        cause: "deadline-passed",
      },
      {
        event: "signup-ceiling-unavailable",
        purpose: "signup-verify-by-block",
        cause: "store-failed",
      },
    ]);
  });

  it("writes an unanswerable availability with the question and the error's type name, never its message", () => {
    class SecretCarryingError extends Error {
      constructor() {
        super("postgres://user:SECRET-7731@host/db refused");
        this.name = "NeonDbError";
      }
    }

    const calls = writtenFields(() => {
      log.reportAvailabilityUnanswerable({
        question: "live-directory",
        kind: "thrown",
        thrown: new SecretCarryingError(),
      });
    });

    expect(calls).toEqual([
      [
        "[signup]",
        {
          event: "availability-unanswerable",
          question: "live-directory",
          errorType: "NeonDbError",
        },
      ],
    ]);
    expect(JSON.stringify(calls)).not.toContain("SECRET");
  });

  it("writes `late` for a question that did not answer in time", () => {
    const calls = writtenFields(() => {
      log.reportAvailabilityUnanswerable({
        question: "sign-up-store",
        kind: "late",
      });
    });

    expect(calls).toEqual([
      [
        "[signup]",
        {
          event: "availability-unanswerable",
          question: "sign-up-store",
          errorType: "late",
        },
      ],
    ]);
  });

  it.each([
    [
      "a name with spaces and a secret",
      Object.assign(new Error("m"), { name: "x y SECRET-7731" }),
    ],
    ["a name that is not text", Object.assign(new Error("m"), { name: 7 })],
    [
      "a name of 65 letters",
      Object.assign(new Error("m"), { name: "A".repeat(65) }),
    ],
  ])("clamps %s to UnknownError", (_name, thrown) => {
    const calls = writtenFields(() => {
      log.reportAvailabilityUnanswerable({
        question: "sign-up-store",
        kind: "thrown",
        thrown,
      });
    });

    expect(calls).toEqual([
      [
        "[signup]",
        {
          event: "availability-unanswerable",
          question: "sign-up-store",
          errorType: "UnknownError",
        },
      ],
    ]);
  });

  it("names what is not an error by its typeof, and writes once for each question and type", () => {
    const calls = writtenFields(() => {
      for (let again = 0; again < 4; again += 1) {
        log.reportAvailabilityUnanswerable({
          question: "sign-up-store",
          kind: "thrown",
          thrown: "a text SECRET-7731",
        });
      }
      log.reportAvailabilityUnanswerable({
        question: "live-directory",
        kind: "thrown",
        thrown: "a text SECRET-7731",
      });
    });

    expect(calls.map(([, fields]) => fields)).toEqual([
      {
        event: "availability-unanswerable",
        question: "sign-up-store",
        errorType: "string",
      },
      {
        event: "availability-unanswerable",
        question: "live-directory",
        errorType: "string",
      },
    ]);
  });

  it("never throws, whatever it is handed or the transport does", () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("the transport is closed");
    });
    const hostile = new Proxy(
      {},
      {
        getPrototypeOf() {
          throw new Error("a proxy that refuses every read");
        },
      },
    );

    expect(() => {
      log.reportCeilingUnavailable("signup-page-by-block", "judgement-failed");
      log.reportAvailabilityUnanswerable({
        question: "sign-up-store",
        kind: "thrown",
        thrown: hostile,
      });
    }).not.toThrow();
  });
});

describe("the submit route's two lines", () => {
  const REASONS = [
    "no-sender",
    "not-built",
    "not-queued",
    "send-failed",
  ] as const;

  it.each(REASONS)(
    "writes `verification-mail-not-sent` for %s as an event and the closed word, and nothing a cast added",
    (reason) => {
      const calls = writtenFields(() => {
        writeSignUpLine({
          event: "verification-mail-not-sent",
          reason,
          ...SMUGGLED,
        } as unknown as SignUpLine);
      });

      expect(calls).toEqual([
        ["[signup]", { event: "verification-mail-not-sent", reason }],
      ]);
      expect(JSON.stringify(calls)).not.toMatch(/marker/i);
    },
  );

  it("writes `hold-reply-lost` as its event alone, and nothing a cast added", () => {
    const calls = writtenFields(() => {
      writeSignUpLine({
        event: "hold-reply-lost",
        ...SMUGGLED,
      } as unknown as SignUpLine);
    });

    expect(calls).toEqual([["[signup]", { event: "hold-reply-lost" }]]);
    expect(JSON.stringify(calls)).not.toMatch(/marker/i);
  });

  it("writes `submission-failed` as its four fields alone, and nothing a cast added", () => {
    const calls = writtenFields(() => {
      writeSignUpLine({
        event: "submission-failed",
        stage: "hold",
        errorType: "NeonDbError",
        sqlState: "23505",
        ...SMUGGLED,
      } as unknown as SignUpLine);
    });

    expect(calls).toEqual([
      [
        "[signup]",
        {
          event: "submission-failed",
          stage: "hold",
          errorType: "NeonDbError",
          sqlState: "23505",
        },
      ],
    ]);
    expect(JSON.stringify(calls)).not.toMatch(/marker/i);
  });
});

describe("the confirmation routes' line, once for each step and type name", () => {
  function written(report: () => void): unknown[][] {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    report();
    return error.mock.calls;
  }

  it("writes the step and the type name of what failed and never its message", () => {
    const failure = Object.assign(new Error("ERROR-TEXT-MARKER a@b.example"), {
      name: "StepOneBoom",
    });

    const calls = written(() => {
      reportProvisioningUnsettled("hash", failure);
    });

    expect(calls).toEqual([
      [
        "[signup]",
        {
          event: "provisioning-unsettled",
          operation: "hash",
          errorType: "StepOneBoom",
        },
      ],
    ]);
    expect(JSON.stringify(calls)).not.toMatch(/marker/i);
  });

  it("writes a step and type name once, and each other pair of its own", () => {
    const boom = (name: string) => Object.assign(new Error("m"), { name });

    const calls = written(() => {
      reportProvisioningUnsettled("provision", boom("RepeatedBoom"));
      reportProvisioningUnsettled("provision", boom("RepeatedBoom"));
      reportProvisioningUnsettled("read-link", boom("RepeatedBoom"));
      reportProvisioningUnsettled("provision", boom("OtherBoom"));
    });

    expect(calls.map(([, fields]) => fields)).toEqual([
      {
        event: "provisioning-unsettled",
        operation: "provision",
        errorType: "RepeatedBoom",
      },
      {
        event: "provisioning-unsettled",
        operation: "read-link",
        errorType: "RepeatedBoom",
      },
      {
        event: "provisioning-unsettled",
        operation: "provision",
        errorType: "OtherBoom",
      },
    ]);
  });

  it("names a type that is no identifier as unknown, and never throws for a hostile value", () => {
    const hostile = new Proxy(
      {},
      {
        get: () => {
          throw new Error("trap");
        },
      },
    );

    const calls = written(() => {
      reportProvisioningUnsettled(
        "read-link",
        Object.assign(new Error("m"), {
          name: "not an identifier; echo secret",
        }),
      );
      expect(() => {
        reportProvisioningUnsettled("hash", hostile);
      }).not.toThrow();
    });

    expect(calls[0]?.[1]).toEqual({
      event: "provisioning-unsettled",
      operation: "read-link",
      errorType: "UnknownError",
    });
  });
});
