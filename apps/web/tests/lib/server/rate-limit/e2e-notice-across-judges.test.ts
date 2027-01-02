import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { E2E_MINT_POLICY_NOTICE } from "@/lib/server/design-failure-log";
import {
  E2E_RATE_LIMIT_POLICY_FLAG,
  type PolicyPurpose,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import { LEMNARIA_ORGANIZATION } from "../../../support/test-organizations";

const FAKE_SECRET =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";

/** The judges, from a module graph of their own: the notice is written once for a process, so a test that reads it
 *  must start with a process that wrote none. Reads have no twin, and are asked under a named source, as they are. */
async function freshJudges() {
  vi.resetModules();
  const { judgeMintRequest } = await import(
    "@/lib/server/rate-limit/judge-mint-request"
  );
  const { judgeShareWrite } = await import(
    "@/lib/server/rate-limit/judge-share-write"
  );
  const { judgeReadRequest } = await import(
    "@/lib/server/rate-limit/judge-read-request"
  );
  const { judgeCspReport } = await import("@/lib/server/csp/judge-csp-report");
  const headers = new Headers({ "x-forwarded-for": "192.0.2.77" });
  const askers: Record<PolicyPurpose, () => Promise<unknown>> = {
    mint: () => judgeMintRequest(LEMNARIA_ORGANIZATION, headers),
    "share-write": () => judgeShareWrite(LEMNARIA_ORGANIZATION, headers),
    read: () => judgeReadRequest(LEMNARIA_ORGANIZATION, headers),
    "csp-report": () => judgeCspReport(LEMNARIA_ORGANIZATION, headers),
    "save-by-block": () => Promise.resolve(undefined),
    "save-by-credential": () => Promise.resolve(undefined),
    "preset-creation": () => Promise.resolve(undefined),
    // Reads of presets have no twin (the same policy under the flag), so no e2e notice is asked of them.
    "preset-read": () => Promise.resolve(undefined),
    "staff-changed-count": () => Promise.resolve(undefined),
    "contact-every-by-block": () => Promise.resolve(undefined),
    "contact-new-by-block-hour": () => Promise.resolve(undefined),
    "contact-new-by-block-day": () => Promise.resolve(undefined),
    "contact-new-by-visitor": () => Promise.resolve(undefined),
    "contact-new-by-address": () => Promise.resolve(undefined),
    "contact-tries-by-request": () => Promise.resolve(undefined),
    "account-register-by-block-hour": () => Promise.resolve(undefined),
    "account-register-by-block-day": () => Promise.resolve(undefined),
    "account-login-by-block": () => Promise.resolve(undefined),
    "account-login-by-address-quarter-hour": () => Promise.resolve(undefined),
    "account-login-by-address-day": () => Promise.resolve(undefined),
    "account-reset-request-by-block": () => Promise.resolve(undefined),
    "account-token-complete-by-block": () => Promise.resolve(undefined),
    "account-register-mail-by-address": () => Promise.resolve(undefined),
    "account-reset-mail-by-address": () => Promise.resolve(undefined),
    "account-login-resend-by-address": () => Promise.resolve(undefined),
    "account-claim-by-account": () => Promise.resolve(undefined),
    "save-by-account": () => Promise.resolve(undefined),
    "account-password-check-by-account-hour": () => Promise.resolve(undefined),
    "account-password-check-by-account-day": () => Promise.resolve(undefined),
    "account-profile-by-account": () => Promise.resolve(undefined),
    "account-email-change-mail-by-address": () => Promise.resolve(undefined),
    "account-email-change-by-account": () => Promise.resolve(undefined),
    "account-export-by-account": () => Promise.resolve(undefined),
    "duplicate-by-account": () => Promise.resolve(undefined),
    "payment-checkout-by-account": () => Promise.resolve(undefined),
    "staff-kitchens-list-by-account": () => Promise.resolve(undefined),
    "staff-kitchen-open-by-account": () => Promise.resolve(undefined),
    "staff-audit-page-by-account": () => Promise.resolve(undefined),
    "staff-price-usage-by-account": () => Promise.resolve(undefined),
    "staff-presets-list-by-account": () => Promise.resolve(undefined),
    "staff-preset-image-by-account": () => Promise.resolve(undefined),
    "staff-preset-visibility-by-account": () => Promise.resolve(undefined),
    "staff-preset-move-by-account": () => Promise.resolve(undefined),
    "staff-preset-update-by-account": () => Promise.resolve(undefined),
    "staff-preset-working-copy-by-account": () => Promise.resolve(undefined),
    "staff-preset-delete-by-account": () => Promise.resolve(undefined),
    "staff-preset-delete-by-account-day": () => Promise.resolve(undefined),
    "staff-preset-from-kitchen-by-account": () => Promise.resolve(undefined),
    "staff-translations-read-by-account": () => Promise.resolve(undefined),
    "staff-translation-draft-by-account": () => Promise.resolve(undefined),
    "staff-translation-publish-by-account": () => Promise.resolve(undefined),
    "staff-translation-restore-by-account": () => Promise.resolve(undefined),
    "staff-translation-preview-by-account": () => Promise.resolve(undefined),
  };
  return askers;
}

function noticesWritten(warn: ReturnType<typeof vi.spyOn>): number {
  return warn.mock.calls.filter(
    ([, line]) =>
      (line as { message?: string }).message === E2E_MINT_POLICY_NOTICE,
  ).length;
}

beforeEach(() => {
  vi.stubEnv("DIGEST_SECRET", FAKE_SECRET);
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, undefined);
  vi.stubEnv(E2E_RATE_LIMIT_POLICY_FLAG, "1");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the e2e notice: written when any twin first decides, once for a process", () => {
  it.each(["mint", "share-write"] as const)(
    "is written when the %s's twin first decides, and not again",
    async (purpose) => {
      const warn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);
      const askers = await freshJudges();

      await askers[purpose]();
      await askers[purpose]();
      await askers[purpose]();

      expect(noticesWritten(warn)).toBe(1);
    },
  );

  it("is written once when the mint's twin and the share's twin both decide in one process", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const askers = await freshJudges();

    await askers.mint();
    await askers["share-write"]();

    expect(noticesWritten(warn)).toBe(1);
  });

  it("is not written for a read, which has no twin, even with the flag set", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, undefined);
    const askers = await freshJudges();

    await askers.read();

    expect(noticesWritten(warn)).toBe(0);
  });

  it("is not written for a policy report, which has no twin, even with the flag set", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, undefined);
    const askers = await freshJudges();

    await askers["csp-report"]();

    expect(noticesWritten(warn)).toBe(0);
  });

  it.each(["mint", "share-write"] as const)(
    "is not written for the production policy of %s: the flag absent",
    async (purpose) => {
      const warn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);
      vi.stubEnv(E2E_RATE_LIMIT_POLICY_FLAG, undefined);
      const askers = await freshJudges();

      await askers[purpose]();

      expect(noticesWritten(warn)).toBe(0);
    },
  );

  it("is not written when the flag beside a source makes the policy unavailable, since no twin decided", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
    const askers = await freshJudges();

    await askers.mint();

    expect(noticesWritten(warn)).toBe(0);
  });

  it("says nothing a twin could make false: no figure and no name of a twin", () => {
    expect(E2E_MINT_POLICY_NOTICE.replace(/e2e/gi, "")).not.toMatch(
      /[0-9]|mint|share|save|day|hour/i,
    );
  });
});

describe("the e2e notice for a subject's bucket, which no policy of a subject has a twin for today", () => {
  async function judgeOneSubjectUnder(twinOrProduction: "twin" | "production") {
    vi.resetModules();
    const { judgeSubjectBucket } = await import(
      "@/lib/server/rate-limit/judge-block-bucket"
    );
    const { subjectOfVisitorHash } = await import(
      "@/lib/server/rate-limit/bucket-subject"
    );
    const { E2E_MINT_POLICY, MINT_POLICY } = await import(
      "@/lib/server/rate-limit/limit-policy"
    );
    const { readDigester } = await import("@/lib/server/digest/digest-secret");
    const { getRateLimitStore } = await import(
      "@/lib/server/rate-limit/rate-limit-store-instance"
    );
    return judgeSubjectBucket(
      {
        organization: LEMNARIA_ORGANIZATION,
        network: {
          status: "known",
          block: { kind: "shared", subject: "" },
        },
        policy: {
          status: "chosen",
          policy: twinOrProduction === "twin" ? E2E_MINT_POLICY : MINT_POLICY,
        },
        digester: readDigester({ DIGEST_SECRET: FAKE_SECRET }),
        store: getRateLimitStore(LEMNARIA_ORGANIZATION),
        instant: new Date("2026-07-15T12:20:00Z"),
        deadlineMs: 3000,
      },
      () => subjectOfVisitorHash("ab".repeat(32)),
    );
  }

  it("is written when a subject is counted under a twin, which is true the day one gains one", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await judgeOneSubjectUnder("twin");

    expect(noticesWritten(warn)).toBe(1);
  });

  it("is not written for a production policy", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await judgeOneSubjectUnder("production");

    expect(noticesWritten(warn)).toBe(0);
  });
});
