// Adversarial QA of M20 W0: what an invitation may still be accepted as, at the expiry's boundary and with numbers
// that are not numbers.
import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  INVITABLE_ROLES,
  STAFF_INVITATION_LIFETIME_MS,
  isInvitableRole,
  staffInvitationStateAt,
  type StaffInvitationMoments,
} from "../../src/organization-admin/index.js";

const SEVEN_DAYS_MS = 604_800_000;
const CREATED_AT_MS = 1_800_000_000_000;
const EXPIRES_AT_MS = CREATED_AT_MS + SEVEN_DAYS_MS;

function pending(expiresAtMs: number): StaffInvitationMoments {
  return { expiresAtMs, acceptedAtMs: undefined, revokedAtMs: undefined };
}

describe("the invitation's lifetime and the roles it may carry", () => {
  it("lasts seven days to the millisecond", () => {
    expect(STAFF_INVITATION_LIFETIME_MS).toBe(SEVEN_DAYS_MS);
  });

  it("carries an operator or an administrator and never a client", () => {
    expect([...INVITABLE_ROLES].sort()).toEqual(["administrator", "operator"]);
    expect(isInvitableRole("operator")).toBe(true);
    expect(isInvitableRole("administrator")).toBe(true);
    expect(isInvitableRole("client")).toBe(false);
  });

  it.each([
    "",
    "Operator",
    "ADMINISTRATOR",
    " operator",
    "operator ",
    "root",
    "constructor",
    "__proto__",
    "toString",
    null,
    undefined,
    0,
    {},
    ["operator"],
  ])("does not take %j for a role that may be invited", (candidate) => {
    expect(isInvitableRole(candidate)).toBe(false);
  });
});

describe("a pending invitation at the exact moment of its expiry", () => {
  it("is live one millisecond before", () => {
    expect(
      staffInvitationStateAt(pending(EXPIRES_AT_MS), EXPIRES_AT_MS - 1),
    ).toBe("live");
  });

  it("is expired at the very millisecond", () => {
    expect(staffInvitationStateAt(pending(EXPIRES_AT_MS), EXPIRES_AT_MS)).toBe(
      "expired",
    );
  });

  it("is expired one millisecond after", () => {
    expect(
      staffInvitationStateAt(pending(EXPIRES_AT_MS), EXPIRES_AT_MS + 1),
    ).toBe("expired");
  });

  it("is live at the moment it was created with the lifetime, and expired exactly one lifetime later", () => {
    const invitation = pending(CREATED_AT_MS + STAFF_INVITATION_LIFETIME_MS);

    expect(staffInvitationStateAt(invitation, CREATED_AT_MS)).toBe("live");
    expect(
      staffInvitationStateAt(
        invitation,
        CREATED_AT_MS + STAFF_INVITATION_LIFETIME_MS - 1,
      ),
    ).toBe("live");
    expect(
      staffInvitationStateAt(
        invitation,
        CREATED_AT_MS + STAFF_INVITATION_LIFETIME_MS,
      ),
    ).toBe("expired");
  });

  it("is expired at the epoch's zero when it expired at zero, and live just before it", () => {
    expect(staffInvitationStateAt(pending(0), 0)).toBe("expired");
    expect(staffInvitationStateAt(pending(0), -1)).toBe("live");
  });
});

describe("an invitation that was accepted or revoked", () => {
  const farFuture = EXPIRES_AT_MS * 2;

  it("is accepted, not live, before its expiry", () => {
    expect(
      staffInvitationStateAt(
        { ...pending(farFuture), acceptedAtMs: CREATED_AT_MS + 1 },
        CREATED_AT_MS + 2,
      ),
    ).toBe("accepted");
  });

  it("is revoked, not live, before its expiry", () => {
    expect(
      staffInvitationStateAt(
        { ...pending(farFuture), revokedAtMs: CREATED_AT_MS + 1 },
        CREATED_AT_MS + 2,
      ),
    ).toBe("revoked");
  });

  it("stays accepted or revoked after its expiry, never turning into expired", () => {
    const late = farFuture + 1;

    expect(
      staffInvitationStateAt(
        { ...pending(farFuture), acceptedAtMs: CREATED_AT_MS },
        late,
      ),
    ).toBe("accepted");
    expect(
      staffInvitationStateAt(
        { ...pending(farFuture), revokedAtMs: CREATED_AT_MS },
        late,
      ),
    ).toBe("revoked");
  });

  it("is accepted when it is both: an acceptance is not undone by a later revoke", () => {
    expect(
      staffInvitationStateAt(
        {
          expiresAtMs: farFuture,
          acceptedAtMs: CREATED_AT_MS,
          revokedAtMs: CREATED_AT_MS + 5,
        },
        CREATED_AT_MS + 10,
      ),
    ).toBe("accepted");
  });

  it("counts a moment of zero as a moment, not as a missing one", () => {
    expect(
      staffInvitationStateAt({ ...pending(farFuture), acceptedAtMs: 0 }, 1),
    ).toBe("accepted");
    expect(
      staffInvitationStateAt({ ...pending(farFuture), revokedAtMs: 0 }, 1),
    ).toBe("revoked");
  });
});

describe("numbers that are not numbers", () => {
  it("expires an invitation whose expiry is NaN, whatever the time", () => {
    for (const nowMs of [0, CREATED_AT_MS, Number.MAX_SAFE_INTEGER]) {
      expect(staffInvitationStateAt(pending(Number.NaN), nowMs)).toBe(
        "expired",
      );
    }
  });

  it("expires every invitation when the time is NaN", () => {
    expect(staffInvitationStateAt(pending(EXPIRES_AT_MS), Number.NaN)).toBe(
      "expired",
    );
  });

  it("expires an invitation whose expiry is -Infinity", () => {
    expect(staffInvitationStateAt(pending(-Infinity), CREATED_AT_MS)).toBe(
      "expired",
    );
  });

  it("expires every invitation when the time is +Infinity", () => {
    expect(staffInvitationStateAt(pending(EXPIRES_AT_MS), Infinity)).toBe(
      "expired",
    );
    expect(staffInvitationStateAt(pending(Infinity), Infinity)).toBe("expired");
  });

  // `nowMs < Infinity` is true, so without a finiteness check an expiry of +Infinity never expires. The persistence
  // package reads a stamp of `infinity` as the latest instant a `Date` holds (a finite 8.64e15), which this function
  // cannot tell from a real far-future expiry: bounding the stored expiry is the database's job (W6).
  it("does not keep an invitation live whose expiry is +Infinity", () => {
    expect(staffInvitationStateAt(pending(Infinity), CREATED_AT_MS)).not.toBe(
      "live",
    );
  });

  // `-Infinity < expiresAtMs` is true for every finite expiry, so without the check a clock that reads -Infinity
  // sees every invitation as live.
  it("does not call an invitation live when the time is -Infinity", () => {
    expect(staffInvitationStateAt(pending(EXPIRES_AT_MS), -Infinity)).not.toBe(
      "live",
    );
  });

  const NON_FINITE = [Number.NaN, Infinity, -Infinity];

  it.each(
    NON_FINITE.flatMap((expiresAtMs) =>
      NON_FINITE.map((nowMs) => [expiresAtMs, nowMs] as const),
    ),
  )(
    "is never live when the expiry is %f and the time is %f",
    (expiresAtMs, nowMs) => {
      expect(staffInvitationStateAt(pending(expiresAtMs), nowMs)).not.toBe(
        "live",
      );
    },
  );
});

describe("over finite moments", () => {
  const moment = fc.integer({ min: -1_000, max: 1_000 });
  const optionalMoment = fc.option(moment, { nil: undefined });

  propertyTest.prop([moment, optionalMoment, optionalMoment, moment], {
    numRuns: 500,
  })(
    "answers accepted over revoked over expired over live, and live exactly when it is pending and early",
    (expiresAtMs, acceptedAtMs, revokedAtMs, nowMs) => {
      const state = staffInvitationStateAt(
        { expiresAtMs, acceptedAtMs, revokedAtMs },
        nowMs,
      );

      const expected =
        acceptedAtMs !== undefined
          ? "accepted"
          : revokedAtMs !== undefined
            ? "revoked"
            : nowMs < expiresAtMs
              ? "live"
              : "expired";
      expect(state).toBe(expected);
    },
  );

  propertyTest.prop([moment, moment, fc.integer({ min: 0, max: 50 })], {
    numRuns: 300,
  })(
    "once expired it stays expired as time moves on",
    (expiresAtMs, nowMs, later) => {
      fc.pre(nowMs >= expiresAtMs);

      expect(staffInvitationStateAt(pending(expiresAtMs), nowMs + later)).toBe(
        "expired",
      );
    },
  );
});
