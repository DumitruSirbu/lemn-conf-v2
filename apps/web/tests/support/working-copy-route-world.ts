import { expect } from "vitest";

import { STAFF_PRESET_WORKING_COPY_BY_ACCOUNT_POLICY } from "@/lib/server/rate-limit/limit-policy";

import { accountRequest, setCookieLinesOf } from "./account-world";
import { currentStaffPresetWorld } from "./staff-preset-world";
import { signedInAs } from "./staff-world";
import { mintWorld } from "./working-copy-mint-world";

// What the tests of `POST /api/staff/presets/{id}/working-copy` share. The `vi.mock` calls stay in each test file
// (they are hoisted per file): `@/lib/server/account/session-store-instance`, `@/lib/server/staff/staff-preset-store-
// instance` and `@/lib/server/repository` (`mintRepositoryModule()`).

export const WORKING_COPY_POLICY_NAME =
  STAFF_PRESET_WORKING_COPY_BY_ACCOUNT_POLICY.name;
export const WRITE_TOKEN_COOKIE_PREFIX = "lemnaria_write_token_";
export const VISITOR_COOKIE_NAME = "__Host-lemnaria_visitor";
export const WELL_FORMED_VISITOR = "c".repeat(43);

export interface WorkingCopyAsk {
  readonly cookie?: string;
  readonly secFetchSite?: string | null;
  readonly headers?: Record<string, string>;
  readonly search?: string;
  readonly json?: unknown;
}

export async function startWorkingCopy(
  presetId: string,
  ask: WorkingCopyAsk = {},
) {
  const { POST } = await import(
    "@/app/api/staff/presets/[id]/working-copy/route"
  );
  return POST(
    accountRequest(
      `/api/staff/presets/${encodeURIComponent(presetId)}/working-copy`,
      {
        method: "POST",
        headers: { "x-forwarded-for": "192.0.2.10", ...ask.headers },
        ...ask,
      },
    ),
    { params: Promise.resolve({ id: presetId }) },
  );
}

export function administrator(email = "administrator@example.test") {
  return signedInAs({ role: "administrator" }, email);
}

export function expectNoCookieSet(answer: Response): void {
  expect(setCookieLinesOf(answer)).toEqual([]);
}

export function expectNothingMintedOrBound(): void {
  expect(mintWorld.minted).toEqual([]);
  expect(currentStaffPresetWorld().fake.heldWorkingCopies()).toEqual([]);
}
