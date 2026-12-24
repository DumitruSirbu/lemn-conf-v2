import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  judgeAccountSubject,
  type AddressedPurpose,
} from "@/lib/server/rate-limit/judge-account-request";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
  LEMNARIA_ORGANIZATION,
} from "../../../support/test-organizations";

/**
 * M18 W1b T-1's named case (review M4): an e-mail locked out of sign-in in one organization is not locked out in another,
 * and the same holds for every purpose counted by address. Asked of the judge the routes ask, over the setup's fake
 * counters (one fake store for each organization over shared tables), with the same address from the same network, so
 * the organization is the only thing that differs. The figures are not restated: each organization is driven until it
 * refuses, and the others are shown to have refused at the same count, and to have been allowed at the start.
 */
const ADDRESS = "someone@example.com";
const NETWORK = new Headers({ "x-forwarded-for": "192.0.2.10" });
const MOST_ATTEMPTS = 500;
const ADDRESSED_PURPOSES: readonly AddressedPurpose[] = [
  "login",
  "register",
  "password-reset-request",
];

async function decisionOf(
  organization: OrganizationId,
  purpose: AddressedPurpose,
): Promise<string> {
  const { decision } = await judgeAccountSubject({
    organization,
    purpose,
    headers: NETWORK,
    address: ADDRESS,
  });
  return decision.kind;
}

/** How many attempts an organization is allowed before it refuses: the first refusal's place, minus one. */
async function attemptsAllowed(
  organization: OrganizationId,
  purpose: AddressedPurpose,
): Promise<number> {
  for (let attempt = 1; attempt <= MOST_ATTEMPTS; attempt += 1) {
    if ((await decisionOf(organization, purpose)) !== "allow") {
      return attempt - 1;
    }
  }
  throw new Error(`${purpose} never refused in ${String(MOST_ATTEMPTS)} tries`);
}

beforeEach(() => {
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  for (const method of ["debug", "error", "info", "log", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation(() => undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(ADDRESSED_PURPOSES)("an address counted for %s", (purpose) => {
  it("is refused in the organization that reached its figure and allowed from the start in each other", async () => {
    const lockedOut = await attemptsAllowed(ACME_ORGANIZATION, purpose);

    expect(lockedOut).toBeGreaterThan(0);
    expect(await decisionOf(ACME_ORGANIZATION, purpose)).toBe("refuse");
    expect(await decisionOf(BETA_ORGANIZATION, purpose)).toBe("allow");
    expect(await decisionOf(LEMNARIA_ORGANIZATION, purpose)).toBe("allow");
  });

  it("has the same figure in every organization, whichever was driven first and however often the others were", async () => {
    const first = await attemptsAllowed(BETA_ORGANIZATION, purpose);
    const second = await attemptsAllowed(ACME_ORGANIZATION, purpose);
    const third = await attemptsAllowed(LEMNARIA_ORGANIZATION, purpose);

    expect([second, third]).toEqual([first, first]);
  });

  it("stays refused in the locked organization while the others are used", async () => {
    await attemptsAllowed(ACME_ORGANIZATION, purpose);
    await decisionOf(BETA_ORGANIZATION, purpose);
    await decisionOf(LEMNARIA_ORGANIZATION, purpose);

    expect(await decisionOf(ACME_ORGANIZATION, purpose)).toBe("refuse");
  });
});
