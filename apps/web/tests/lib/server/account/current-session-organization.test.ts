import type { OrganizationId } from "@lemnaria/persistence";
import { SESSION_TOUCH_INTERVAL_SECONDS } from "@lemnaria/persistence";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
  type OrganizationSignedInAccount,
} from "../../../support/account-world";
import { ACME, BETA } from "../organization/directory-for-tests";

// The session is read under the organization the caller names (W4b-9, W4b-10). A and B share one database; a session
// planted in B is B's alone, and a call that names the wrong organization must not find it.

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);

const {
  readCurrentSession,
  readCurrentSessionOrThrow,
  readSeenSessionOrThrow,
  touchCurrentSession,
} = await import("@/lib/server/account/current-session");

const SECONDS_PER_MILLISECOND = 1000;
const NOT_HELD_ORGANIZATION = 99 as OrganizationId;

let world: OrganizationAwareAccountWorld;
let accountOfB: OrganizationSignedInAccount;

function cookiesCarrying({ value }: OrganizationSignedInAccount) {
  return {
    get: (name: string) =>
      name === "__Host-lemnaria_session" ? { value } : undefined,
  };
}

beforeEach(async () => {
  world = freshOrganizationAwareAccountWorld([ACME.id, BETA.id]);
  accountOfB = await seedSignedInAccountOf(BETA.id, "b-customer@example.test");
});

describe("readCurrentSession", () => {
  it("reads a session planted in B as signed in under B", async () => {
    const session = await readCurrentSession(
      BETA.id,
      cookiesCarrying(accountOfB),
    );

    expect(session).toMatchObject({
      kind: "signed-in",
      accountId: accountOfB.accountId,
    });
  });

  it("reads the same cookie as anonymous under A, whose partition holds no such session", async () => {
    const session = await readCurrentSession(
      ACME.id,
      cookiesCarrying(accountOfB),
    );

    expect(session).toEqual({ kind: "anonymous" });
  });

  it("asks the session store of the organization it was given, and of no other", async () => {
    await readCurrentSession(ACME.id, cookiesCarrying(accountOfB));

    expect(world.asked.sessions).toEqual([ACME.id]);
  });

  it("reads as anonymous, not as a throw, when the organization's store cannot be had", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const session = await readCurrentSession(
      NOT_HELD_ORGANIZATION,
      cookiesCarrying(accountOfB),
    );

    expect(session).toEqual({ kind: "anonymous" });
  });
});

describe("readCurrentSessionOrThrow", () => {
  it("reads the session under the organization it was given", async () => {
    const underB = await readCurrentSessionOrThrow(
      BETA.id,
      cookiesCarrying(accountOfB),
    );
    const underA = await readCurrentSessionOrThrow(
      ACME.id,
      cookiesCarrying(accountOfB),
    );

    expect(underB.kind).toBe("signed-in");
    expect(underA.kind).toBe("anonymous");
  });

  it("throws, and does not read as anonymous, when the organization's store cannot be had", async () => {
    await expect(
      readCurrentSessionOrThrow(
        NOT_HELD_ORGANIZATION,
        cookiesCarrying(accountOfB),
      ),
    ).rejects.toThrow(/does not hold/);
  });
});

describe("readSeenSessionOrThrow", () => {
  it("returns the last-seen time of a session under its own organization, and none under another", async () => {
    const underB = await readSeenSessionOrThrow(
      BETA.id,
      cookiesCarrying(accountOfB),
    );
    const underA = await readSeenSessionOrThrow(
      ACME.id,
      cookiesCarrying(accountOfB),
    );

    expect(underB.lastSeenAt).toBeInstanceOf(Date);
    expect(underA.lastSeenAt).toBeUndefined();
  });
});

describe("touchCurrentSession", () => {
  async function lastSeenUnderB(): Promise<Date | undefined> {
    const seen = await readSeenSessionOrThrow(
      BETA.id,
      cookiesCarrying(accountOfB),
    );
    return seen.lastSeenAt;
  }

  function passTouchInterval(): void {
    world.advance(
      (SESSION_TOUCH_INTERVAL_SECONDS + 1) * SECONDS_PER_MILLISECOND,
    );
  }

  it("marks a session seen under its own organization", async () => {
    const before = await lastSeenUnderB();
    passTouchInterval();

    await touchCurrentSession(BETA.id, cookiesCarrying(accountOfB));

    expect((await lastSeenUnderB())?.getTime()).toBeGreaterThan(
      before?.getTime() ?? Number.POSITIVE_INFINITY,
    );
  });

  it("leaves B's session unmarked when the touch names A", async () => {
    const before = await lastSeenUnderB();
    passTouchInterval();

    await touchCurrentSession(ACME.id, cookiesCarrying(accountOfB));

    expect((await lastSeenUnderB())?.getTime()).toBe(before?.getTime());
  });
});
