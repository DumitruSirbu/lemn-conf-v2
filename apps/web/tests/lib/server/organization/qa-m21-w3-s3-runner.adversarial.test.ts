import { EVERY } from "@lemnaria/persistence";
import type { Organization, OrganizationId } from "@lemnaria/persistence";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { runForListedOrganizations } from "@/lib/server/organization/run-for-listed-organizations";

import { ACME, BETA, LEMNARIA } from "./directory-for-tests";

/**
 * M21 W3 S3, adversarial: `runForListedOrganizations` is the one place the failure rule is written, and it is generic on
 * the outcome. `run-for-listed-organizations.test.ts` always names the failing outcome `failed`. This file runs the
 * rule with outcomes of other words and shapes, and over swept listings.
 */
const SEED = 20_261_225;
const FILTER = { kinds: ["consumer"], statuses: EVERY } as const;
const ids = [LEMNARIA.id, ACME.id, BETA.id] as const;

function listedAs(id: OrganizationId): Organization {
  return {
    id,
    slug: `org-${String(id)}`,
    kind: "consumer",
    displayName: "x",
    status: "active",
  };
}

function nightOf<Outcome extends { readonly status: string }>(options: {
  listed: readonly OrganizationId[];
  runFor: (organization: OrganizationId) => Promise<Outcome>;
  outcomeWhenRunThrows: Outcome;
}) {
  return runForListedOrganizations({
    directory: {
      listOrganizations: () => Promise.resolve(options.listed.map(listedAs)),
    },
    filter: FILTER,
    runFor: options.runFor,
    outcomeWhenRunThrows: options.outcomeWhenRunThrows,
    reportUnavailable: () => undefined,
  });
}

describe("runForListedOrganizations: a run that throws makes the night failed, whatever word its outcome uses", () => {
  it("fails the night when runFor rejects and the caller's outcome for a rejection says errored, not failed", async () => {
    const night = await nightOf({
      listed: [ACME.id],
      runFor: () => Promise.reject(new Error("the store is down")),
      outcomeWhenRunThrows: { status: "errored" },
    });

    expect(night.organizations.map(({ status }) => status)).toEqual([
      "errored",
    ]);
    expect(night.hasFailed).toBe(true);
  });
});

describe("runForListedOrganizations: the rule over swept listings", () => {
  const outcomeWords = fc.constantFrom("done", "failed", "FAILED", "skipped");

  it("fails the night exactly when nothing was listed, an organization's run rejected, or an outcome said failed, and runs each listed organization once in order", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            id: fc.constantFrom(...ids),
            word: outcomeWords,
            rejects: fc.boolean(),
          }),
          { maxLength: 6 },
        ),
        async (plan) => {
          const ran: OrganizationId[] = [];
          let position = 0;
          const night = await nightOf({
            listed: plan.map(({ id }) => id),
            runFor: (organization) => {
              ran.push(organization);
              const step = plan[position];
              position += 1;
              return step?.rejects
                ? Promise.reject(new Error("down"))
                : Promise.resolve({ status: step?.word ?? "done" });
            },
            outcomeWhenRunThrows: { status: "failed" },
          });

          expect(ran).toEqual(plan.map(({ id }) => id));
          expect(
            night.organizations.map(({ organizationId }) => organizationId),
          ).toEqual(plan.map(({ id }) => id));
          expect(night.hasFailed).toBe(
            plan.length === 0 ||
              plan.some(({ rejects, word }) => rejects || word === "failed"),
          );
        },
      ),
      { seed: SEED, numRuns: 300 },
    );
  });
});

describe("runForListedOrganizations: what an outcome may and may not do", () => {
  it("keeps the extra fields of an outcome and puts the listed organization's id over any id the outcome claims", async () => {
    const night = await nightOf<{
      readonly status: string;
      readonly removedAtLeast?: number;
      readonly organizationId?: OrganizationId;
    }>({
      listed: [ACME.id],
      runFor: () =>
        Promise.resolve({
          status: "done",
          removedAtLeast: 4,
          organizationId: BETA.id,
        }),
      outcomeWhenRunThrows: { status: "failed" },
    });

    expect(night.organizations).toEqual([
      { status: "done", removedAtLeast: 4, organizationId: ACME.id },
    ]);
  });

  it("gives each rejected organization its own copy of the outcome for a rejection, never one shared object", async () => {
    const shared = { status: "failed", removedAtLeast: 0 };
    const night = await nightOf({
      listed: [ACME.id, BETA.id],
      runFor: () => Promise.reject(new Error("down")),
      outcomeWhenRunThrows: shared,
    });

    const [first, second] = night.organizations;
    expect(first).not.toBe(second);
    expect(first).not.toBe(shared);
    expect(shared).toEqual({ status: "failed", removedAtLeast: 0 });
  });

  it.each([
    ["a string", "the store is down"],
    ["undefined", undefined],
    ["null", null],
    ["a number", 503],
    ["an object with no message", {}],
  ])(
    "answers a run that rejects with %s as that organization's failure and runs the next",
    async (_label, reason) => {
      const ran: OrganizationId[] = [];
      const night = await nightOf({
        listed: [ACME.id, BETA.id],
        runFor: (organization) => {
          ran.push(organization);
          return organization === ACME.id
            ? // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a run may reject with anything.
              Promise.reject(reason)
            : Promise.resolve({ status: "done" });
        },
        outcomeWhenRunThrows: { status: "failed" },
      });

      expect(ran).toEqual([ACME.id, BETA.id]);
      expect(night.hasFailed).toBe(true);
    },
  );

  it("runs the organizations one after another, never two at once, since each opens its own connection", async () => {
    let inFlight = 0;
    let mostAtOnce = 0;
    await nightOf({
      listed: [LEMNARIA.id, ACME.id, BETA.id],
      runFor: async () => {
        inFlight += 1;
        mostAtOnce = Math.max(mostAtOnce, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        inFlight -= 1;
        return { status: "done" };
      },
      outcomeWhenRunThrows: { status: "failed" },
    });

    expect(mostAtOnce).toBe(1);
  });

  it("runs an organization the directory lists twice twice, and answers both, since the directory owns uniqueness", async () => {
    const ran: OrganizationId[] = [];
    const night = await nightOf({
      listed: [ACME.id, ACME.id],
      runFor: (organization) => {
        ran.push(organization);
        return Promise.resolve({ status: "done" });
      },
      outcomeWhenRunThrows: { status: "failed" },
    });

    expect(ran).toEqual([ACME.id, ACME.id]);
    expect(night.organizations).toHaveLength(2);
  });
});
