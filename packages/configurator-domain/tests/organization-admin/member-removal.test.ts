// Who may disable whom. Nobody removes themself, and only an active, confirmed administrator removes anyone,
// so the last one cannot be removed.
import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import type { Role } from "../../src/account/index.js";
import {
  judgeMemberRemoval,
  type MemberRemovalJudgement,
  type OrganizationMember,
} from "../../src/organization-admin/index.js";

function member(
  accountId: string,
  role: Role,
  isDisabled = false,
  isEmailVerified = true,
): OrganizationMember {
  return { accountId, role, isDisabled, isEmailVerified };
}

function judge(
  actorAccountId: string,
  targetAccountId: string,
  members: readonly OrganizationMember[],
): MemberRemovalJudgement {
  return judgeMemberRemoval({ actorAccountId, targetAccountId, members });
}

/** The members as the organization stands once the target is disabled, ids as the table holds them: unique. */
function afterDisabling(
  targetAccountId: string,
  members: readonly OrganizationMember[],
): readonly OrganizationMember[] {
  return members.map((each) =>
    each.accountId === targetAccountId ? { ...each, isDisabled: true } : each,
  );
}

function activeAdministratorCount(members: readonly OrganizationMember[]) {
  return new Set(
    members
      .filter(
        (each) =>
          each.role === "administrator" &&
          each.isEmailVerified &&
          !each.isDisabled,
      )
      .map((each) => each.accountId),
  ).size;
}

describe("removing yourself", () => {
  it("is refused when you are the only administrator", () => {
    expect(judge("a", "a", [member("a", "administrator")])).toBe("self");
  });

  it("is refused when another administrator could take over, so the refusal is not about the last one", () => {
    expect(
      judge("a", "a", [
        member("a", "administrator"),
        member("b", "administrator"),
      ]),
    ).toBe("self");
  });

  it("is refused for an operator", () => {
    expect(judge("o", "o", [member("o", "operator")])).toBe("self");
  });

  it("is refused even when the account is not in the list the caller read", () => {
    expect(judge("a", "a", [])).toBe("self");
    expect(judge("a", "a", [member("b", "administrator")])).toBe("self");
  });

  it("is refused before the actor and the not-a-member reasons", () => {
    expect(judge("a", "a", [member("a", "administrator", true)])).toBe("self");
    expect(judge("c", "c", [member("c", "client")])).toBe("self");
  });
});

describe("removing someone who is not a removable staff member", () => {
  const administrator = member("a", "administrator");

  it.each<[string, readonly OrganizationMember[]]>([
    ["an account the organization does not hold", [administrator]],
    ["a client", [administrator, member("t", "client")]],
    ["a disabled operator", [administrator, member("t", "operator", true)]],
    [
      "a disabled administrator",
      [administrator, member("t", "administrator", true)],
    ],
  ])("answers not-a-staff-member for %s", (_case, members) => {
    expect(judge("a", "t", members)).toBe("not-a-staff-member");
  });

  it("does not take an account id for another by prefix, case or whitespace", () => {
    const members = [member("abc", "operator"), administrator];

    for (const target of ["ab", "ABC", "abc ", " abc", ""]) {
      expect(judge("a", target, members)).toBe("not-a-staff-member");
    }
  });
});

describe("an actor who is not an active administrator", () => {
  const target = member("t", "operator");

  it.each<[string, readonly OrganizationMember[]]>([
    ["is not in the organization", [target]],
    ["is an operator", [member("x", "operator"), target]],
    ["is a client", [member("x", "client"), target]],
    ["is disabled", [member("x", "administrator", true), target]],
    [
      "has not confirmed the address",
      [member("x", "administrator", false, false), target],
    ],
  ])("is refused when the actor %s", (_case, members) => {
    expect(judge("x", "t", members)).toBe("actor-not-an-active-administrator");
  });

  it("is told so before anything about the target", () => {
    expect(judge("x", "ghost", [member("x", "operator")])).toBe(
      "actor-not-an-active-administrator",
    );
  });
});

describe("an active administrator", () => {
  const actor = member("a", "administrator");

  it.each<[string, OrganizationMember]>([
    ["an operator", member("t", "operator")],
    ["another administrator", member("t", "administrator")],
    [
      "an unconfirmed administrator",
      member("t", "administrator", false, false),
    ],
  ])("may remove %s", (_case, target) => {
    expect(judge("a", "t", [actor, target])).toBe("allowed");
  });
});

describe("two administrators removing each other, one request after the other", () => {
  it("refuses the second once its author is re-read as disabled", () => {
    const first = [member("a", "administrator"), member("b", "administrator")];

    expect(judge("a", "b", first)).toBe("allowed");
    expect(judge("b", "a", afterDisabling("b", first))).toBe(
      "actor-not-an-active-administrator",
    );
  });

  it("cannot see a request that read the same snapshot, which is why the caller locks", () => {
    const snapshot = [
      member("a", "administrator"),
      member("b", "administrator"),
    ];

    expect(judge("a", "b", snapshot)).toBe("allowed");
    expect(judge("b", "a", snapshot)).toBe("allowed");
  });
});

describe("over generated organizations", () => {
  const ACCOUNT_POOL = ["a", "b", "c", "d", "e"] as const;
  const accountId = fc.constantFrom(...ACCOUNT_POOL);
  const role = fc.constantFrom<Role>("client", "operator", "administrator");
  const organization = fc.uniqueArray(
    fc.record({
      accountId,
      role,
      isDisabled: fc.boolean(),
      isEmailVerified: fc.boolean(),
    }),
    { selector: (each) => each.accountId, maxLength: 5 },
  );
  const personOrStranger = fc.constantFrom(...ACCOUNT_POOL, "stranger");

  const isActive = (each: OrganizationMember | undefined) =>
    each !== undefined && !each.isDisabled;

  const expectedVerdict = (
    members: readonly OrganizationMember[],
    actor: string,
    target: string,
  ): MemberRemovalJudgement => {
    if (actor === target) return "self";
    const actorRow = members.find((each) => each.accountId === actor);
    const administers =
      isActive(actorRow) &&
      actorRow?.role === "administrator" &&
      actorRow.isEmailVerified;
    if (!administers) return "actor-not-an-active-administrator";
    const targetRow = members.find((each) => each.accountId === target);
    return isActive(targetRow) && targetRow?.role !== "client"
      ? "allowed"
      : "not-a-staff-member";
  };

  propertyTest.prop([organization, personOrStranger, personOrStranger], {
    numRuns: 1_000,
  })(
    "refuses exactly when it must: self, an actor who does not administer, or a target who is not active staff",
    (members, actor, target) => {
      expect(judge(actor, target, members)).toBe(
        expectedVerdict(members, actor, target),
      );
    },
  );

  it("reaches all four verdicts in the generated sample, so the properties here are not vacuous", () => {
    const sample = fc.sample(
      fc.tuple(organization, personOrStranger, personOrStranger),
      { numRuns: 2_000, seed: 20_261_227 },
    );

    const verdicts = new Set(
      sample.map(([members, actor, target]) => judge(actor, target, members)),
    );

    expect([...verdicts].sort()).toEqual([
      "actor-not-an-active-administrator",
      "allowed",
      "not-a-staff-member",
      "self",
    ]);
  });

  propertyTest.prop(
    [organization, personOrStranger, personOrStranger, fc.nat({ max: 4 })],
    { numRuns: 500 },
  )(
    "does not depend on the order of the rows, nor on a row being listed twice",
    (members, actor, target, repeatedIndex) => {
      const verdict = judge(actor, target, members);
      const repeated =
        members.length > 0
          ? members[repeatedIndex % members.length]
          : undefined;
      const withRepeat =
        repeated === undefined ? members : [...members, repeated];

      expect(judge(actor, target, [...members].reverse())).toBe(verdict);
      expect(judge(actor, target, withRepeat)).toBe(verdict);
    },
  );

  propertyTest.prop(
    [
      organization,
      fc.array(fc.tuple(personOrStranger, personOrStranger), { maxLength: 12 }),
    ],
    { numRuns: 1_000 },
  )(
    "a run of requests, each judged on a fresh read of the organization, never leaves it with no active administrator",
    (initial, requests) => {
      let members: readonly OrganizationMember[] = initial;
      const startedWithAnAdministrator = activeAdministratorCount(initial) > 0;

      for (const [actor, target] of requests) {
        if (judge(actor, target, members) === "allowed") {
          members = afterDisabling(target, members);
        }
      }

      if (startedWithAnAdministrator) {
        expect(activeAdministratorCount(members)).toBeGreaterThanOrEqual(1);
      }
    },
  );
});
