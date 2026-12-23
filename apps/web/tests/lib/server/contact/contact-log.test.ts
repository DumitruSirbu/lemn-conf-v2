import { afterEach, describe, expect, it, vi } from "vitest";

import { MAIL_FAILURE_KINDS } from "@/lib/server/mail/mail-sender";
import { UNAVAILABLE_CAUSES } from "@/lib/server/rate-limit/enforce-rate-limit";
import { ALL_LIMIT_POLICIES } from "@/lib/server/rate-limit/limit-policy";

import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
} from "../../../support/test-organizations";
import { readSource } from "../server-source-support";

const A_REFERENCE = "LM-7K3QWXY2";
const MARKER = "FORBIDDEN-VALUE-MARKER-8830";
/** A text no reference can be, which the table's shape refuses (it takes upper case, digits and hyphens only). */
const UNSHAPED = "forbidden value, not a reference 8830";

/** The log from a module graph of its own: what it has written is kept for the process, so a test that reads the lines
 *  must start with a process that wrote none. */
async function freshLog() {
  vi.resetModules();
  const log = await import("@/lib/server/contact/contact-log");
  const responses = await import("@/lib/server/contact/contact-responses");
  return {
    ...log,
    ...responses,
    warn: vi.spyOn(console, "warn").mockImplementation(() => undefined),
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a notice with no recipient to be addressed to (M23 W2b S5)", () => {
  it("writes the organization and the event, and nothing else, once for a process and an organization", async () => {
    const { reportContactNoticeRecipientMissing, warn } = await freshLog();

    for (let request = 0; request < 50; request += 1) {
      reportContactNoticeRecipientMissing({
        organizationId: ACME_ORGANIZATION,
      });
    }
    reportContactNoticeRecipientMissing({ organizationId: BETA_ORGANIZATION });

    expect(warn.mock.calls).toEqual([
      [
        "[contact]",
        {
          event: "contact-notice-recipient-missing",
          organizationId: ACME_ORGANIZATION,
        },
      ],
      [
        "[contact]",
        {
          event: "contact-notice-recipient-missing",
          organizationId: BETA_ORGANIZATION,
        },
      ],
    ]);
  });
});

describe("a limit refused: once for a process and a policy", () => {
  it("writes the code, the status and the policy's name, and nothing else", async () => {
    const { reportContactLimitRefused, warn } = await freshLog();
    const policy = ALL_LIMIT_POLICIES[0]?.name ?? "";

    reportContactLimitRefused({
      organizationId: ACME_ORGANIZATION,
      policyName: policy,
    });

    expect(warn.mock.calls).toEqual([
      [
        "[contact]",
        {
          organizationId: ACME_ORGANIZATION,
          event: "contact-request-refused",
          refusalCode: "CONTACT_LIMIT_REACHED",
          status: 429,
          policy,
        },
      ],
    ]);
  });

  it("writes one line for a flood of one refusal, and one more for each other policy", async () => {
    const { reportContactLimitRefused, warn } = await freshLog();
    const [first, second] = ALL_LIMIT_POLICIES;

    for (let refusal = 0; refusal < 200; refusal += 1) {
      reportContactLimitRefused({
        organizationId: ACME_ORGANIZATION,
        policyName: first?.name ?? "",
      });
    }
    reportContactLimitRefused({
      organizationId: ACME_ORGANIZATION,
      policyName: second?.name ?? "",
    });
    reportContactLimitRefused({
      organizationId: ACME_ORGANIZATION,
      policyName: second?.name ?? "",
    });

    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("writes a name that is no policy's own as none, once, and never the text", async () => {
    const { reportContactLimitRefused, warn } = await freshLog();

    reportContactLimitRefused({
      organizationId: ACME_ORGANIZATION,
      policyName: MARKER,
    });
    reportContactLimitRefused({
      organizationId: ACME_ORGANIZATION,
      policyName: `${MARKER}-another`,
    });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("MARKER");
    expect(warn.mock.calls[0]?.[1]).toMatchObject({ policy: "none" });
  });

  it("writes the same line again in a new process, which is a fresh module graph", async () => {
    const policy = ALL_LIMIT_POLICIES[0]?.name ?? "";
    const first = await freshLog();
    first.reportContactLimitRefused({
      organizationId: ACME_ORGANIZATION,
      policyName: policy,
    });
    const second = await freshLog();

    second.reportContactLimitRefused({
      organizationId: ACME_ORGANIZATION,
      policyName: policy,
    });

    expect(first.warn.mock.calls).toHaveLength(1);
    expect(second.warn.mock.calls).toHaveLength(1);
  });
});

describe("any other refusal that has a line: once for a process and a code", () => {
  it("writes the code and its status from the one table, for each of the seven", async () => {
    const { CONTACT_REFUSAL_CODES, reportContactRefused, warn } =
      await freshLog();

    for (const code of CONTACT_REFUSAL_CODES)
      reportContactRefused({ organizationId: ACME_ORGANIZATION, code });

    expect(warn.mock.calls.map(([, line]) => line as unknown)).toEqual(
      [
        ["CONTACT_CROSS_SITE", 403],
        ["CONTACT_NOT_JSON", 415],
        ["CONTACT_BODY_TOO_LARGE", 413],
        ["CONTACT_INVALID", 400],
        ["CONTACT_REQUEST_CONFLICT", 409],
        ["CONTACT_DESIGN_NOT_CURRENT", 409],
        ["CONTACT_DESIGN_DOES_NOT_FIT", 422],
      ].map(([refusalCode, status]) => ({
        organizationId: ACME_ORGANIZATION,
        event: "contact-request-refused",
        refusalCode,
        status,
      })),
    );
  });

  it("writes one line for a flood of the three refusals nothing counts, a line for each code and no more", async () => {
    const { reportContactRefused, warn } = await freshLog();

    for (let request = 0; request < 300; request += 1) {
      reportContactRefused({
        organizationId: ACME_ORGANIZATION,
        code: "CONTACT_CROSS_SITE",
      });
      reportContactRefused({
        organizationId: ACME_ORGANIZATION,
        code: "CONTACT_NOT_JSON",
      });
      reportContactRefused({
        organizationId: ACME_ORGANIZATION,
        code: "CONTACT_BODY_TOO_LARGE",
      });
    }

    expect(warn).toHaveBeenCalledTimes(3);
  });

  it.each(["CONTACT_REJECTED", "CONTACT_LIMIT_REACHED", MARKER, ""])(
    "writes no line for %j: the honeypot's and the time's refusal has none, and no code is made up",
    async (code) => {
      const { reportContactRefused, warn, error } = await freshLog();

      reportContactRefused({
        organizationId: ACME_ORGANIZATION,
        code: code as never,
      });

      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    },
  );

  it("reads source: has no function that writes the honeypot's or the time's refusal", () => {
    const code = readSource("lib/server/contact/contact-log.ts")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");

    expect(code).not.toMatch(/CONTACT_REJECTED|honeypot|elapsed/i);
  });
});

describe("unavailable: each time, with a cause from a closed list", () => {
  it("writes the code, the status and the cause, for every cause on the list", async () => {
    const { CONTACT_UNAVAILABLE_CAUSES, reportContactUnavailable, error } =
      await freshLog();

    for (const cause of CONTACT_UNAVAILABLE_CAUSES) {
      reportContactUnavailable({ organizationId: ACME_ORGANIZATION, cause });
    }

    expect(error.mock.calls.map(([, line]) => line as unknown)).toEqual(
      CONTACT_UNAVAILABLE_CAUSES.map((cause) => ({
        organizationId: ACME_ORGANIZATION,
        event: "contact-request-unavailable",
        refusalCode: "CONTACT_UNAVAILABLE",
        status: 503,
        cause,
      })),
    );
  });

  it("is the limiter's seven and six more of its own", async () => {
    const { CONTACT_UNAVAILABLE_CAUSES } = await freshLog();

    expect([...CONTACT_UNAVAILABLE_CAUSES]).toEqual([
      ...UNAVAILABLE_CAUSES,
      "sender-unusable",
      "submission-store-failed",
      "notice-unbuildable",
      "price-book-mismatch",
      "no-price-book",
      "unexpected",
    ]);
  });

  it("writes a line for each, since the store failing is the signal and no caller drives it", async () => {
    const { reportContactUnavailable, error } = await freshLog();

    for (let request = 0; request < 5; request += 1) {
      reportContactUnavailable({
        organizationId: ACME_ORGANIZATION,
        cause: "store-failed",
      });
    }

    expect(error).toHaveBeenCalledTimes(5);
  });

  it.each([
    ["a thrown error", new Error(MARKER)],
    ["a text", MARKER],
    ["an object with a message", { message: MARKER, name: MARKER }],
    ["nothing", undefined],
  ])(
    "writes %s as unexpected, and nothing of what it said, its message, its name or its cause",
    async (_label, thrown) => {
      const { reportContactUnavailable, error } = await freshLog();

      reportContactUnavailable({
        organizationId: ACME_ORGANIZATION,
        cause: thrown as never,
      });

      expect(error.mock.calls[0]?.[1]).toMatchObject({ cause: "unexpected" });
      expect(JSON.stringify(error.mock.calls)).not.toContain("MARKER");
    },
  );
});

describe("a notice not accepted: each time, with the kind, the provider's status and the reference", () => {
  it("writes the code, the status, the mail failure's kind, the status and the reference", async () => {
    const { reportContactNoticeNotSent, error } = await freshLog();

    reportContactNoticeNotSent({
      organizationId: ACME_ORGANIZATION,
      code: "CONTACT_NOTICE_NOT_SENT_RETRY",
      failure: { kind: "mail", failureKind: "busy", providerStatus: 409 },
      reference: A_REFERENCE,
    });

    expect(error.mock.calls).toEqual([
      [
        "[contact]",
        {
          organizationId: ACME_ORGANIZATION,
          event: "contact-notice-not-sent",
          refusalCode: "CONTACT_NOTICE_NOT_SENT_RETRY",
          status: 502,
          mailFailureKind: "busy",
          providerStatus: 409,
          reference: A_REFERENCE,
        },
      ],
    ]);
  });

  it("leaves the provider's status out when there was none, as for a failure that is ours", async () => {
    const { reportContactNoticeNotSent, error } = await freshLog();

    reportContactNoticeNotSent({
      organizationId: ACME_ORGANIZATION,
      code: "CONTACT_NOTICE_NOT_SENT",
      failure: {
        kind: "mail",
        failureKind: "refused",
        providerStatus: undefined,
      },
      reference: A_REFERENCE,
    });

    expect(error.mock.calls[0]?.[1]).not.toHaveProperty("providerStatus");
  });

  it.each([0, 99, 600, 1.5, Number.NaN, -1])(
    "leaves out a provider status of %s, which is no HTTP status",
    async (providerStatus) => {
      const { reportContactNoticeNotSent, error } = await freshLog();

      reportContactNoticeNotSent({
        organizationId: ACME_ORGANIZATION,
        code: "CONTACT_NOTICE_NOT_SENT",
        failure: { kind: "mail", failureKind: "refused", providerStatus },
        reference: A_REFERENCE,
      });

      expect(error.mock.calls[0]?.[1]).not.toHaveProperty("providerStatus");
    },
  );

  it("writes a kind that is not on the list as other, and writes a line each time", async () => {
    const { reportContactNoticeNotSent, error } = await freshLog();

    for (let request = 0; request < 3; request += 1) {
      reportContactNoticeNotSent({
        organizationId: ACME_ORGANIZATION,
        code: "CONTACT_NOTICE_NOT_SENT",
        failure: {
          kind: "mail",
          failureKind: MARKER as never,
          providerStatus: undefined,
        },
        reference: A_REFERENCE,
      });
    }

    expect(error).toHaveBeenCalledTimes(3);
    expect(error.mock.calls[0]?.[1]).toMatchObject({
      mailFailureKind: "other",
    });
    expect(JSON.stringify(error.mock.calls)).not.toContain("MARKER");
  });

  it.each([
    "",
    UNSHAPED,
    "lm-7k3qwxy2",
    "LM-",
    `${A_REFERENCE} `,
    "ana@example.com",
  ])(
    "writes no reference that has not a reference's shape: %j",
    async (reference) => {
      const { reportContactNoticeNotSent, error } = await freshLog();

      reportContactNoticeNotSent({
        organizationId: ACME_ORGANIZATION,
        code: "CONTACT_NOTICE_NOT_SENT",
        failure: {
          kind: "mail",
          failureKind: "refused",
          providerStatus: undefined,
        },
        reference,
      });

      expect(error.mock.calls[0]?.[1]).not.toHaveProperty("reference");
      expect(JSON.stringify(error.mock.calls)).not.toContain("forbidden");
    },
  );
});

describe("a notice not passed on holds a mail failure's kind or a cause, never both and never neither", () => {
  const BASE = {
    code: "CONTACT_NOTICE_NOT_SENT_RETRY",
    reference: A_REFERENCE,
  } as const;

  it("writes the kind and the status of a mail failure, and no cause", async () => {
    const { reportContactNoticeNotSent, error } = await freshLog();

    reportContactNoticeNotSent({
      organizationId: ACME_ORGANIZATION,
      ...BASE,
      failure: { kind: "mail", failureKind: "timed-out", providerStatus: 504 },
    });

    const line = error.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(line).toMatchObject({
      mailFailureKind: "timed-out",
      providerStatus: 504,
    });
    expect(line).not.toHaveProperty("cause");
  });

  it.each(["notice-unbuildable", "price-book-mismatch", "unexpected"] as const)(
    "writes the cause %s of something of ours, and no kind and no status",
    async (cause) => {
      const { reportContactNoticeNotSent, error } = await freshLog();

      reportContactNoticeNotSent({
        organizationId: ACME_ORGANIZATION,
        ...BASE,
        failure: { kind: "cause", cause },
      });

      const line = error.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(line).toMatchObject({ cause, reference: A_REFERENCE });
      expect(line).not.toHaveProperty("mailFailureKind");
      expect(line).not.toHaveProperty("providerStatus");
    },
  );

  it.each([
    ["nothing", undefined],
    ["an object that is neither", { kind: "other" }],
    ["a text", MARKER],
  ])(
    "writes %s as the cause unexpected, never as neither",
    async (_label, failure) => {
      const { reportContactNoticeNotSent, error } = await freshLog();

      reportContactNoticeNotSent({
        organizationId: ACME_ORGANIZATION,
        ...BASE,
        failure: failure as never,
      });

      const line = error.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(line).toMatchObject({ cause: "unexpected" });
      expect(line).not.toHaveProperty("mailFailureKind");
      expect(JSON.stringify(error.mock.calls)).not.toContain("MARKER");
    },
  );
});

describe("a stored request refused for its design: each time, the code and the reference", () => {
  it.each([
    ["CONTACT_DESIGN_NOT_CURRENT", 409],
    ["CONTACT_DESIGN_DOES_NOT_FIT", 422],
  ] as const)(
    "writes %s with its status and the reference, every time it is refused",
    async (code, status) => {
      const { reportContactStoredRequestRefused, error } = await freshLog();

      for (let attempt = 0; attempt < 4; attempt += 1) {
        reportContactStoredRequestRefused({
          organizationId: ACME_ORGANIZATION,
          code,
          reference: A_REFERENCE,
        });
      }

      expect(error).toHaveBeenCalledTimes(4);
      expect(error.mock.calls[0]).toEqual([
        "[contact]",
        {
          organizationId: ACME_ORGANIZATION,
          event: "contact-stored-request-refused",
          refusalCode: code,
          status,
          reference: A_REFERENCE,
        },
      ]);
    },
  );

  it("writes no reference that has not the table's shape, and holds no design's id", async () => {
    const { reportContactStoredRequestRefused, error } = await freshLog();

    reportContactStoredRequestRefused({
      organizationId: ACME_ORGANIZATION,
      code: "CONTACT_DESIGN_NOT_CURRENT",
      reference: UNSHAPED,
    });

    expect(error.mock.calls[0]?.[1]).not.toHaveProperty("reference");
    expect(JSON.stringify(error.mock.calls)).not.toContain("forbidden");
  });
});

describe("a mark that failed after an accepted send: each time, the reference", () => {
  it("writes the reference alone", async () => {
    const { reportContactMarkFailed, error } = await freshLog();

    reportContactMarkFailed({
      organizationId: ACME_ORGANIZATION,
      reference: A_REFERENCE,
    });
    reportContactMarkFailed({
      organizationId: ACME_ORGANIZATION,
      reference: A_REFERENCE,
    });

    expect(error.mock.calls).toEqual([
      [
        "[contact]",
        {
          organizationId: ACME_ORGANIZATION,
          event: "contact-mark-failed",
          reference: A_REFERENCE,
        },
      ],
      [
        "[contact]",
        {
          organizationId: ACME_ORGANIZATION,
          event: "contact-mark-failed",
          reference: A_REFERENCE,
        },
      ],
    ]);
  });

  it("writes no reference of another shape", async () => {
    const { reportContactMarkFailed, error } = await freshLog();

    reportContactMarkFailed({
      organizationId: ACME_ORGANIZATION,
      reference: UNSHAPED,
    });

    expect(error.mock.calls[0]?.[1]).toEqual({
      organizationId: ACME_ORGANIZATION,
      event: "contact-mark-failed",
    });
  });
});

describe("a design whose sent mark could not be made after the request was stored: each time, the reference", () => {
  it("writes the reference alone", async () => {
    const { reportContactSentMarkFailed, error } = await freshLog();

    reportContactSentMarkFailed({
      organizationId: ACME_ORGANIZATION,
      reference: A_REFERENCE,
    });
    reportContactSentMarkFailed({
      organizationId: ACME_ORGANIZATION,
      reference: A_REFERENCE,
    });

    expect(error.mock.calls).toEqual([
      [
        "[contact]",
        {
          organizationId: ACME_ORGANIZATION,
          event: "contact-sent-mark-failed",
          reference: A_REFERENCE,
        },
      ],
      [
        "[contact]",
        {
          organizationId: ACME_ORGANIZATION,
          event: "contact-sent-mark-failed",
          reference: A_REFERENCE,
        },
      ],
    ]);
  });

  it("writes no reference of another shape", async () => {
    const { reportContactSentMarkFailed, error } = await freshLog();

    reportContactSentMarkFailed({
      organizationId: ACME_ORGANIZATION,
      reference: UNSHAPED,
    });

    expect(error.mock.calls[0]?.[1]).toEqual({
      organizationId: ACME_ORGANIZATION,
      event: "contact-sent-mark-failed",
    });
  });
});

describe("a profile that could not be filled after the request was stored: each time, the reference and a cause", () => {
  it.each(["timeout", "store-failed", "unexpected"] as const)(
    "writes the reference and the cause %s, each time",
    async (cause) => {
      const { reportContactProfileFillFailed, error } = await freshLog();

      reportContactProfileFillFailed({
        organizationId: ACME_ORGANIZATION,
        reference: A_REFERENCE,
        cause,
      });
      reportContactProfileFillFailed({
        organizationId: ACME_ORGANIZATION,
        reference: A_REFERENCE,
        cause,
      });

      expect(error.mock.calls).toEqual([
        [
          "[contact]",
          {
            organizationId: ACME_ORGANIZATION,
            event: "contact-profile-fill-failed",
            cause,
            reference: A_REFERENCE,
          },
        ],
        [
          "[contact]",
          {
            organizationId: ACME_ORGANIZATION,
            event: "contact-profile-fill-failed",
            cause,
            reference: A_REFERENCE,
          },
        ],
      ]);
    },
  );

  it("writes a cause outside the list as unexpected and a reference of another shape not at all", async () => {
    const { reportContactProfileFillFailed, error } = await freshLog();

    reportContactProfileFillFailed({
      organizationId: ACME_ORGANIZATION,
      reference: UNSHAPED,
      cause: MARKER as never,
    });

    expect(error.mock.calls[0]?.[1]).toEqual({
      organizationId: ACME_ORGANIZATION,
      event: "contact-profile-fill-failed",
      cause: "unexpected",
    });
  });
});

describe("what no line holds, and a transport that fails", () => {
  it("lets nothing escape when the transport throws, for every kind of line", async () => {
    const {
      reportContactLimitRefused,
      reportContactRefused,
      reportContactUnavailable,
      reportContactNoticeNotSent,
      reportContactMarkFailed,
      reportContactSentMarkFailed,
      reportContactProfileFillFailed,
      warn,
      error,
    } = await freshLog();
    warn.mockImplementation(() => {
      throw new Error("transport down");
    });
    error.mockImplementation(() => {
      throw new Error("transport down");
    });

    expect(() => {
      reportContactLimitRefused({
        organizationId: ACME_ORGANIZATION,
        policyName: ALL_LIMIT_POLICIES[0]?.name ?? "",
      });
      reportContactRefused({
        organizationId: ACME_ORGANIZATION,
        code: "CONTACT_INVALID",
      });
      reportContactUnavailable({
        organizationId: ACME_ORGANIZATION,
        cause: "store-failed",
      });
      reportContactNoticeNotSent({
        organizationId: ACME_ORGANIZATION,
        code: "CONTACT_NOTICE_NOT_SENT",
        failure: { kind: "mail", failureKind: "refused", providerStatus: 503 },
        reference: A_REFERENCE,
      });
      reportContactMarkFailed({
        organizationId: ACME_ORGANIZATION,
        reference: A_REFERENCE,
      });
      reportContactSentMarkFailed({
        organizationId: ACME_ORGANIZATION,
        reference: A_REFERENCE,
      });
      reportContactProfileFillFailed({
        organizationId: ACME_ORGANIZATION,
        reference: A_REFERENCE,
        cause: "timeout",
      });
    }).not.toThrow();
  });

  it("holds no address, id, hash, key or digest in any line, over every function and argument", async () => {
    const log = await freshLog();
    const forbidden = [
      "ana@example.com",
      "abcdefghijklmnopqrstu",
      "0123456789abcdef",
      "ab".repeat(32),
    ];

    for (const text of forbidden) {
      log.reportContactLimitRefused({
        organizationId: ACME_ORGANIZATION,
        policyName: text,
      });
      log.reportContactUnavailable({
        organizationId: ACME_ORGANIZATION,
        cause: text as never,
      });
      log.reportContactRefused({
        organizationId: ACME_ORGANIZATION,
        code: text as never,
      });
      log.reportContactMarkFailed({
        organizationId: ACME_ORGANIZATION,
        reference: text,
      });
      log.reportContactSentMarkFailed({
        organizationId: ACME_ORGANIZATION,
        reference: text,
      });
      log.reportContactProfileFillFailed({
        organizationId: ACME_ORGANIZATION,
        reference: text,
        cause: text as never,
      });
      log.reportContactNoticeNotSent({
        organizationId: ACME_ORGANIZATION,
        code: "CONTACT_NOTICE_NOT_SENT",
        failure: {
          kind: "mail",
          failureKind: text as never,
          providerStatus: undefined,
        },
        reference: text,
      });
    }

    const everything = JSON.stringify([
      log.warn.mock.calls,
      log.error.mock.calls,
    ]);
    for (const text of forbidden) expect(everything).not.toContain(text);
  });

  it("reads source: is handed no request, contact, snapshot or id, and declares no variable of its own", () => {
    const code = readSource("lib/server/contact/contact-log.ts")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");

    expect(code).not.toMatch(
      /clientRequestId|designId|visitor|snapshot|\bemail\b|\baddress\b/i,
    );
    expect(code.match(/^(?:let|var)\s/gm)).toBeNull();
  });
});

describe("the mail's own list of failure kinds", () => {
  it.each(MAIL_FAILURE_KINDS)(
    "writes the mail's own kind %s as itself, so a kind the mail adds is not written as other",
    async (failureKind) => {
      const { reportContactNoticeNotSent, error } = await freshLog();

      reportContactNoticeNotSent({
        organizationId: ACME_ORGANIZATION,
        code: "CONTACT_NOTICE_NOT_SENT",
        failure: { kind: "mail", failureKind, providerStatus: undefined },
        reference: A_REFERENCE,
      });

      expect(error.mock.calls[0]?.[1]).toMatchObject({
        mailFailureKind: failureKind,
      });
    },
  );

  it("reads source: imports the mail's port and neither its adapter nor its fake nor its factory", () => {
    const imports = [
      ...readSource("lib/server/contact/contact-log.ts").matchAll(
        /from "([^"]+)"/g,
      ),
    ].map((match) => match[1]);

    expect(imports.filter((path) => path?.includes("/mail/"))).toEqual([
      "@/lib/server/mail/mail-sender",
    ]);
  });
});

describe("the organization a contact line names (M18 W7 D3)", () => {
  function organizationsOf(spy: { mock: { calls: unknown[][] } }): unknown[] {
    return spy.mock.calls.map(
      ([, line]) => (line as { organizationId: unknown }).organizationId,
    );
  }

  it("names the organization it was written for", async () => {
    const log = await freshLog();
    const policyName = ALL_LIMIT_POLICIES[0]?.name ?? "";

    log.reportContactLimitRefused({
      organizationId: ACME_ORGANIZATION,
      policyName,
    });
    log.reportContactRefused({
      organizationId: BETA_ORGANIZATION,
      code: "CONTACT_NOT_JSON",
    });
    log.reportContactUnavailable({
      organizationId: ACME_ORGANIZATION,
      cause: "store-failed",
    });
    log.reportContactNoticeNotSent({
      organizationId: BETA_ORGANIZATION,
      code: "CONTACT_NOTICE_NOT_SENT",
      failure: { kind: "cause", cause: "unexpected" },
      reference: A_REFERENCE,
    });
    log.reportContactStoredRequestRefused({
      organizationId: ACME_ORGANIZATION,
      code: "CONTACT_DESIGN_NOT_CURRENT",
      reference: A_REFERENCE,
    });
    log.reportContactMarkFailed({
      organizationId: BETA_ORGANIZATION,
      reference: A_REFERENCE,
    });
    log.reportContactSentMarkFailed({
      organizationId: ACME_ORGANIZATION,
      reference: A_REFERENCE,
    });
    log.reportContactProfileFillFailed({
      organizationId: BETA_ORGANIZATION,
      reference: A_REFERENCE,
      cause: "timeout",
    });

    expect(organizationsOf(log.warn)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
    expect(organizationsOf(log.error)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("names 'unresolved' on a line written because the organization could not be told", async () => {
    const { reportContactUnavailable, error } = await freshLog();

    reportContactUnavailable({
      organizationId: "unresolved",
      cause: "unexpected",
    });

    expect(organizationsOf(error)).toEqual(["unresolved"]);
  });

  it("keeps A's first limit refusal from hiding B's, and still suppresses A's second", async () => {
    const { reportContactLimitRefused, warn } = await freshLog();
    const policyName = ALL_LIMIT_POLICIES[0]?.name ?? "";

    reportContactLimitRefused({
      organizationId: ACME_ORGANIZATION,
      policyName,
    });
    reportContactLimitRefused({
      organizationId: ACME_ORGANIZATION,
      policyName,
    });
    reportContactLimitRefused({
      organizationId: BETA_ORGANIZATION,
      policyName,
    });
    reportContactLimitRefused({
      organizationId: BETA_ORGANIZATION,
      policyName,
    });

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("keeps A's first refusal of a code from hiding B's, and still suppresses A's second", async () => {
    const { reportContactRefused, warn } = await freshLog();

    reportContactRefused({
      organizationId: ACME_ORGANIZATION,
      code: "CONTACT_CROSS_SITE",
    });
    reportContactRefused({
      organizationId: ACME_ORGANIZATION,
      code: "CONTACT_CROSS_SITE",
    });
    reportContactRefused({
      organizationId: BETA_ORGANIZATION,
      code: "CONTACT_CROSS_SITE",
    });

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("does not compile for a call that names no organization", async () => {
    const { reportContactUnavailable, error } = await freshLog();
    const naming = { cause: "unexpected" } as const;

    // @ts-expect-error `organizationId` is required: a line that names none is refused by the compiler.
    reportContactUnavailable(naming);

    expect(error).toHaveBeenCalledTimes(1);
  });
});
