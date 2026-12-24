import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
  type OrganizationSignedInAccount,
} from "../../../support/account-world";
import { ACME, BETA } from "../organization/directory-for-tests";

// Starting and ending a session names its organization (W4b-9, W4b-10). A and B share one database; ending a session of
// one must leave the other's alone, and a session started under A is A's alone.

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);

const { endAllSessions, endSession, startSession } = await import(
  "@/lib/server/account/session-lifecycle"
);
const { readCurrentSessionOrThrow } = await import(
  "@/lib/server/account/current-session"
);

let world: OrganizationAwareAccountWorld;
let accountOfA: OrganizationSignedInAccount;
let accountOfB: OrganizationSignedInAccount;

function cookiesCarrying({ value }: OrganizationSignedInAccount) {
  return {
    get: (name: string) =>
      name === "__Host-lemnaria_session" ? { value } : undefined,
  };
}

const NO_COOKIES = { get: () => undefined };

async function kindOfSession(
  organization: typeof ACME.id,
  account: OrganizationSignedInAccount,
) {
  return (
    await readCurrentSessionOrThrow(organization, cookiesCarrying(account))
  ).kind;
}

beforeEach(async () => {
  world = freshOrganizationAwareAccountWorld([ACME.id, BETA.id]);
  accountOfA = await seedSignedInAccountOf(ACME.id, "a-customer@example.test");
  accountOfB = await seedSignedInAccountOf(BETA.id, "b-customer@example.test");
});

describe("startSession", () => {
  it("stores the session under the organization it was given, so it is live there and not under another", async () => {
    const response = NextResponse.json({});

    const outcome = await startSession({
      organization: ACME.id,
      response,
      accountId: accountOfA.accountId,
      role: "client",
      expectedPasswordHash: accountOfA.passwordHash,
      presentedCookies: NO_COOKIES,
    });

    const startedValue = response.cookies.get("__Host-lemnaria_session")?.value;
    expect(outcome).toBe("started");
    expect(startedValue).toBeDefined();
    const started = {
      ...accountOfA,
      value: startedValue ?? "",
    };
    expect(await kindOfSession(ACME.id, started)).toBe("signed-in");
    expect(await kindOfSession(BETA.id, started)).toBe("anonymous");
  });

  it("asks the session store of its organization only", async () => {
    await startSession({
      organization: ACME.id,
      response: NextResponse.json({}),
      accountId: accountOfA.accountId,
      role: "client",
      expectedPasswordHash: accountOfA.passwordHash,
      presentedCookies: cookiesCarrying(accountOfA),
    });

    expect(new Set(world.asked.sessions)).toEqual(new Set([ACME.id]));
  });

  it("revokes the session it was presented under its own organization, and leaves B's session alone when A is presented B's cookie", async () => {
    await startSession({
      organization: ACME.id,
      response: NextResponse.json({}),
      accountId: accountOfA.accountId,
      role: "client",
      expectedPasswordHash: accountOfA.passwordHash,
      presentedCookies: cookiesCarrying(accountOfB),
    });

    expect(await kindOfSession(BETA.id, accountOfB)).toBe("signed-in");
  });

  it("revokes a presented session of its own organization once the new one is stored", async () => {
    await startSession({
      organization: ACME.id,
      response: NextResponse.json({}),
      accountId: accountOfA.accountId,
      role: "client",
      expectedPasswordHash: accountOfA.passwordHash,
      presentedCookies: cookiesCarrying(accountOfA),
    });

    expect(await kindOfSession(ACME.id, accountOfA)).toBe("anonymous");
  });
});

describe("endSession", () => {
  it("ends the session it was presented under its own organization", async () => {
    await endSession({
      organization: BETA.id,
      response: NextResponse.json({}),
      presentedCookies: cookiesCarrying(accountOfB),
    });

    expect(await kindOfSession(BETA.id, accountOfB)).toBe("anonymous");
  });

  it("leaves B's session live when it is presented to A", async () => {
    await endSession({
      organization: ACME.id,
      response: NextResponse.json({}),
      presentedCookies: cookiesCarrying(accountOfB),
    });

    expect(await kindOfSession(BETA.id, accountOfB)).toBe("signed-in");
  });

  it("asks no store when the request carries no session", async () => {
    await endSession({
      organization: ACME.id,
      response: NextResponse.json({}),
      presentedCookies: NO_COOKIES,
    });

    expect(world.asked.sessions).toEqual([]);
  });
});

describe("endAllSessions", () => {
  it("ends every session of the account under its own organization and leaves the other organization's alone", async () => {
    await endAllSessions({
      organization: BETA.id,
      response: NextResponse.json({}),
      accountId: accountOfB.accountId,
    });

    expect(await kindOfSession(BETA.id, accountOfB)).toBe("anonymous");
    expect(await kindOfSession(ACME.id, accountOfA)).toBe("signed-in");
  });

  it("ends nothing of B when it names A, even with B's account id", async () => {
    await endAllSessions({
      organization: ACME.id,
      response: NextResponse.json({}),
      accountId: accountOfB.accountId,
    });

    expect(await kindOfSession(BETA.id, accountOfB)).toBe("signed-in");
  });
});
