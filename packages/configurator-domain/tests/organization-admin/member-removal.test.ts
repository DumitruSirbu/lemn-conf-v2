// Adversarial QA of M20 W0: who may disable whom. Self-removal and the last active administrator are refused, a
// disabled administrator is not one, and a repeated row is not a second one.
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
): OrganizationMember {
  return { accountId, role, isDisabled };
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
      .filter((each) => each.role === "administrator" && !each.isDisabled)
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

  it("is refused before the last-administrator reason, and before the not-a-member one", () => {
    expect(judge("a", "a", [member("a", "administrator", true)])).toBe("self");
    expect(judge("c", "c", [member("c", "client")])).toBe("self");
  });
});

describe("removing someone who is not a removable staff member", () => {
  it("answers not-a-staff-member for an account the organization does not hold", () => {
    expect(judge("a", "ghost", [member("a", "administrator")])).toBe(
      "not-a-staff-member",
    );
  });

  it("answers not-a-staff-member against an empty organization", () => {
    expect(judge("a", "b", [])).toBe("not-a-staff-member");
  });

  it("answers not-a-staff-member for a client, who is not staff", () => {
    expect(
      judge("a", "c", [member("a", "administrator"), member("c", "client")]),
    ).toBe("not-a-staff-member");
  });

  it("answers not-a-staff-member for an operator that is already disabled", () => {
    expect(
      judge("a", "o", [
        member("a", "administrator"),
        member("o", "operator", true),
      ]),
    ).toBe("not-a-staff-member");
  });

  it("answers not-a-staff-member for an administrator that is already disabled, even the last one's partner", () => {
    expect(
      judge("a", "b", [
        member("a", "administrator"),
        member("b", "administrator", true),
      ]),
    ).toBe("not-a-staff-member");
  });

  it("does not take an account id for another by prefix, case or whitespace", () => {
    const members = [member("abc", "operator"), member("a", "administrator")];

    for (const target of ["ab", "ABC", "abc ", " abc", ""]) {
      expect(judge("a", target, members)).toBe("not-a-staff-member");
    }
  });
});

describe("removing an operator", () => {
  it("is allowed when the organization has an administrator", () => {
    expect(
      judge("a", "o", [member("a", "administrator"), member("o", "operator")]),
    ).toBe("allowed");
  });

  it("is allowed even when no administrator is active, because it cannot lower that count", () => {
    expect(
      judge("o1", "o2", [
        member("o1", "operator"),
        member("o2", "operator"),
        member("a", "administrator", true),
      ]),
    ).toBe("allowed");
  });
});

describe("removing an administrator", () => {
  it("is refused when it is the only one", () => {
    expect(
      judge("o", "a", [member("a", "administrator"), member("o", "operator")]),
    ).toBe("last-administrator");
  });

  it("is allowed when another administrator is active", () => {
    expect(
      judge("b", "a", [
        member("a", "administrator"),
        member("b", "administrator"),
      ]),
    ).toBe("allowed");
  });

  it("is refused when the only other administrator is disabled", () => {
    expect(
      judge("o", "a", [
        member("a", "administrator"),
        member("b", "administrator", true),
        member("o", "operator"),
      ]),
    ).toBe("last-administrator");
  });

  it("is refused when every other administrator is disabled, however many there are", () => {
    const disabledAdministrators = Array.from({ length: 25 }, (_, index) =>
      member(`d${String(index)}`, "administrator", true),
    );

    expect(
      judge("o", "a", [
        ...disabledAdministrators,
        member("a", "administrator"),
        member("o", "operator"),
      ]),
    ).toBe("last-administrator");
  });

  it("is refused when the other active staff are operators and clients only", () => {
    expect(
      judge("o", "a", [
        member("a", "administrator"),
        member("o", "operator"),
        member("c", "client"),
      ]),
    ).toBe("last-administrator");
  });

  it("is allowed when one of several others is active, wherever it stands in the list", () => {
    const others = [
      member("d1", "administrator", true),
      member("d2", "administrator", true),
    ];

    expect(
      judge("o", "a", [
        ...others,
        member("a", "administrator"),
        member("b", "administrator"),
      ]),
    ).toBe("allowed");
    expect(
      judge("o", "a", [
        member("b", "administrator"),
        member("a", "administrator"),
        ...others,
      ]),
    ).toBe("allowed");
  });
});

describe("a row that appears twice", () => {
  it("does not make the last administrator two: the target repeated is still the last", () => {
    expect(
      judge("o", "a", [
        member("a", "administrator"),
        member("a", "administrator"),
        member("o", "operator"),
      ]),
    ).toBe("last-administrator");
  });

  it("does not make a disabled administrator active by repeating it", () => {
    expect(
      judge("o", "a", [
        member("a", "administrator"),
        member("b", "administrator", true),
        member("b", "administrator", true),
        member("o", "operator"),
      ]),
    ).toBe("last-administrator");
  });

  it("does not count the actor as the target's replacement when the actor is listed twice and disabled", () => {
    expect(
      judge("x", "a", [
        member("a", "administrator"),
        member("x", "administrator", true),
        member("x", "administrator", true),
      ]),
    ).toBe("last-administrator");
  });

  it("still allows the removal when the other administrator is repeated", () => {
    expect(
      judge("o", "a", [
        member("a", "administrator"),
        member("b", "administrator"),
        member("b", "administrator"),
        member("o", "operator"),
      ]),
    ).toBe("allowed");
  });
});

describe("two administrators removing each other, one request after the other", () => {
  it("lets the first through and refuses the second once it is re-read as disabled", () => {
    const first = [member("a", "administrator"), member("b", "administrator")];

    expect(judge("a", "b", first)).toBe("allowed");

    const afterFirst = afterDisabling("b", first);
    expect(judge("b", "a", afterFirst)).toBe("last-administrator");
    expect(judge("a", "b", afterFirst)).toBe("not-a-staff-member");
  });

  it("says the rule cannot see a request that read the same snapshot, which is why the caller locks (documented limit)", () => {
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
    fc.record({ accountId, role, isDisabled: fc.boolean() }),
    { selector: (each) => each.accountId, maxLength: 5 },
  );
  const personOrStranger = fc.constantFrom(...ACCOUNT_POOL, "stranger");

  propertyTest.prop([organization, personOrStranger, personOrStranger], {
    numRuns: 1_000,
  })(
    "an allowed removal is never the actor's own, never of a non-staff account, and keeps an active administrator when there was one",
    (members, actor, target) => {
      const verdict = judge(actor, target, members);
      if (verdict !== "allowed") return;

      const targetRow = members.find((each) => each.accountId === target);
      expect(actor).not.toBe(target);
      expect(targetRow).toBeDefined();
      expect(targetRow?.isDisabled).toBe(false);
      expect(targetRow?.role).not.toBe("client");
      const before = activeAdministratorCount(members);
      expect(activeAdministratorCount(afterDisabling(target, members))).toBe(
        before === 0
          ? 0
          : Math.max(1, before - (targetRow?.role === "administrator" ? 1 : 0)),
      );
    },
  );

  propertyTest.prop([organization, personOrStranger, personOrStranger], {
    numRuns: 1_000,
  })(
    "refuses exactly when it must: self, not removable staff, or the only active administrator",
    (members, actor, target) => {
      const row = members.find((each) => each.accountId === target);
      const isRemovableStaff =
        row !== undefined && !row.isDisabled && row.role !== "client";
      const isOnlyActiveAdministrator =
        row?.role === "administrator" &&
        activeAdministratorCount(members) === 1;

      const expected = (): MemberRemovalJudgement => {
        if (actor === target) return "self";
        if (!isRemovableStaff) return "not-a-staff-member";
        return isOnlyActiveAdministrator ? "last-administrator" : "allowed";
      };

      expect(judge(actor, target, members)).toBe(expected());
    },
  );

  it("reaches all four verdicts in the generated sample, so the properties above are not vacuous", () => {
    const sample = fc.sample(
      fc.tuple(organization, personOrStranger, personOrStranger),
      { numRuns: 2_000, seed: 20_261_227 },
    );

    const verdicts = new Set(
      sample.map(([members, actor, target]) => judge(actor, target, members)),
    );

    expect([...verdicts].sort()).toEqual([
      "allowed",
      "last-administrator",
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
