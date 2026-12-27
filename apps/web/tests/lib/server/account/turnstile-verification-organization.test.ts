import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PUBLIC_ORIGIN_MISSING_LINE,
  SECRET_MISSING_LINE,
  TEST_SECRET_REFUSED_LINE,
  TURNSTILE_SECRET_KEY_VARIABLE,
  verifyTurnstile,
} from "@/lib/server/account/turnstile-verification";
import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
} from "../../../support/test-organizations";

// M18 W7 D3 for the Turnstile verdict: the three constant lines that say a deployment cannot judge a challenge are written
// for the organization whose attempt met the gap, beside the account event that already names it.

const DOCUMENTED_TEST_SECRET = "1x0000000000000000000000000000000AA";
const ORDINARY_SECRET = "a-secret-that-is-not-a-documented-test-one";
const REQUEST = {
  expectedHost: { kind: "public-origin" },
  token: "a-token",
  expectedAction: "register",
} as const;

let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, "");
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** The organization each time the constant line was written, so a line that names none is a `undefined`. */
function organizationsOfLine(line: string): unknown[] {
  return error.mock.calls
    .filter(([first]) => first === line)
    .map(
      ([, fields]) =>
        (fields as { organizationId?: unknown } | undefined)?.organizationId,
    );
}

describe("verifyTurnstile's lines of a deployment that cannot judge a challenge", () => {
  it.each([
    ["no secret", SECRET_MISSING_LINE, undefined],
    [
      "a documented test secret outside the e2e environment",
      TEST_SECRET_REFUSED_LINE,
      DOCUMENTED_TEST_SECRET,
    ],
    ["no usable public origin", PUBLIC_ORIGIN_MISSING_LINE, ORDINARY_SECRET],
  ])(
    "names the organization it was written for when it finds %s",
    async (_gap, line, secret) => {
      if (secret !== undefined) {
        vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, secret);
      }

      const first = await verifyTurnstile({
        ...REQUEST,
        scope: ACME_ORGANIZATION,
      });
      const second = await verifyTurnstile({
        ...REQUEST,
        scope: BETA_ORGANIZATION,
      });

      expect([first, second]).toEqual(["not-configured", "not-configured"]);
      expect(organizationsOfLine(line)).toEqual([
        ACME_ORGANIZATION,
        BETA_ORGANIZATION,
      ]);
    },
  );
});
