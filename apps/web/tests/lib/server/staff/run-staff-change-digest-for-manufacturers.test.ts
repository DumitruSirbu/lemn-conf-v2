import { fc } from "@fast-check/vitest";
import { UNBOUNDED_NIGHT } from "../../../support/unbounded-night";
import {
  DashboardStoreError,
  EVERY,
  FakeOrganizationDirectory,
} from "@lemnaria/persistence";
import type {
  DigestEligibleKitchen,
  FakeOrganization,
  KitchenChangeStore,
  OrganizationDirectory,
  OrganizationId,
} from "@lemnaria/persistence";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createFakeMailSender,
  type FakeMailSender,
} from "@/lib/server/mail/fake-mail-sender";
import type { StaffChangeDigestPorts } from "@/lib/server/staff/run-staff-change-digest";
import { DIGEST_ORGANIZATION_BUDGET_MS } from "@/lib/server/staff/run-staff-change-digest";
import {
  DIGEST_INVOCATION_MARGIN_MS,
  runStaffChangeDigestForEveryManufacturer,
  type EveryManufacturerDigestOutcome,
  type OrganizationDigestOutcome,
} from "@/lib/server/staff/run-staff-change-digest-for-manufacturers";

import {
  DRIVER_FAILURE_MARKER,
  aDesignId,
  freshAccountWorld,
} from "../../../support/account-world";
import { digestPortsOf } from "../../../support/staff-digest-ports";
import {
  freshSeenWorld,
  freshSeenWorldOfOrganization,
  plantSeenKitchenIn,
  seenWorldOf,
} from "../../../support/staff-seen-world";
import {
  ACME,
  BETA,
  LEMNARIA,
  SUSPENDED,
} from "../organization/directory-for-tests";

/**
 * M18 W5 plan D-1 (fakes): the digest is run once for each manufacturer the directory lists, each over its own store,
 * and one organization's failure leaves the others done. The single-organization run is the unchanged
 * `runStaffChangeDigest`; what is under test is who it is run for, with which ports, and what the day answers.
 */

const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
const RUN_DAY = "2026-10-20";
const SEED = 20_261_213;
const A = ACME;
const B = BETA;
const CONSUMER: FakeOrganization = {
  id: 9 as OrganizationId,
  slug: "consumer",
  kind: "consumer",
  displayName: "consumer",
  status: "active",
  isFallbackForUnmappedHosts: false,
};

let sender: FakeMailSender;
let portsMade: OrganizationId[];
let storeOverrides: Map<OrganizationId, Partial<KitchenChangeStore>>;
let unmakableStores: Set<OrganizationId>;

beforeEach(() => {
  freshAccountWorld();
  freshSeenWorld();
  freshSeenWorldOfOrganization(A.id);
  freshSeenWorldOfOrganization(B.id);
  sender = createFakeMailSender();
  portsMade = [];
  storeOverrides = new Map();
  unmakableStores = new Set();
});

function directoryOf(
  ...organizations: readonly FakeOrganization[]
): OrganizationDirectory {
  return new FakeOrganizationDirectory({ organizations, domains: [] });
}

function portsOf(organization: OrganizationId): StaffChangeDigestPorts {
  portsMade.push(organization);
  return digestPortsOf({
    organizationId: organization,
    openStore: () => {
      if (unmakableStores.has(organization)) {
        throw new Error(DRIVER_FAILURE_MARKER);
      }
      return {
        ...seenWorldOf(organization).port,
        ...storeOverrides.get(organization),
      };
    },
    now: () => RUN_INSTANT,
    sender,
  });
}

function runFor(directory: OrganizationDirectory) {
  return runStaffChangeDigestForEveryManufacturer({
    ...UNBOUNDED_NIGHT,
    directory,
    portsOf,
  });
}

/** A kitchen at revision 6 whose latest request carried revision 5: changed since sent, never seen. */
function plantChangedKitchenOf(organization: OrganizationId): void {
  plantSeenKitchenIn(seenWorldOf(organization), {
    revision: "6",
    customerName: "Ana Popescu",
  });
}

function outcomeOf(
  outcome: EveryManufacturerDigestOutcome,
  organization: OrganizationId,
) {
  return outcome.organizations.find(
    ({ organizationId }) => organizationId === organization,
  );
}

describe("a day's digest for every manufacturer", () => {
  it("claims a round of its own for each manufacturer on the same day and sends each its e-mail", async () => {
    plantChangedKitchenOf(A.id);
    plantChangedKitchenOf(B.id);

    const outcome = await runFor(directoryOf(A, B));

    expect(outcome).toEqual({
      status: "done",
      organizations: [
        { organizationId: A.id, status: "sent", kitchenCount: 1 },
        { organizationId: B.id, status: "sent", kitchenCount: 1 },
      ],
    });
    for (const { id } of [A, B]) {
      expect(
        seenWorldOf(id)
          .store.heldRounds()
          .map((round) => round.dayKey),
      ).toEqual([RUN_DAY]);
    }
    expect(sender.sent.map((message) => message.key)).toEqual([
      `staff-change-digest/${String(A.id)}/${RUN_DAY}`,
      `staff-change-digest/${String(B.id)}/${RUN_DAY}`,
    ]);
  });

  it("answers nothing-to-send for a manufacturer with no changed kitchen, and the day is still done", async () => {
    plantChangedKitchenOf(A.id);

    const outcome = await runFor(directoryOf(A, B));

    expect(outcome.status).toBe("done");
    expect(outcomeOf(outcome, A.id)).toMatchObject({ status: "sent" });
    expect(outcomeOf(outcome, B.id)).toMatchObject({
      status: "nothing-to-send",
    });
  });

  it("is done on a second fire of the day: already-claimed is not a failure", async () => {
    plantChangedKitchenOf(A.id);
    const directory = directoryOf(A, B);

    await runFor(directory);
    const second = await runFor(directory);

    expect(second).toEqual({
      status: "done",
      organizations: [
        { organizationId: A.id, status: "already-claimed" },
        { organizationId: B.id, status: "already-claimed" },
      ],
    });
    expect(sender.sent).toHaveLength(1);
  });

  it("asks the directory for manufacturers of every status, and makes no ports for a consumer organization", async () => {
    const directory = directoryOf(LEMNARIA, A, CONSUMER);
    const listed = vi.spyOn(directory, "listOrganizations");

    const outcome = await runFor(directory);

    expect(listed).toHaveBeenCalledExactlyOnceWith({
      kinds: ["manufacturer"],
      statuses: EVERY,
    });
    expect(portsMade).toEqual([LEMNARIA.id, A.id]);
    expect(
      outcome.organizations.map(({ organizationId }) => organizationId),
    ).toEqual([LEMNARIA.id, A.id]);
  });

  it("runs for a suspended manufacturer too", async () => {
    freshSeenWorldOfOrganization(SUSPENDED.id);

    const outcome = await runFor(directoryOf(A, SUSPENDED));

    expect(portsMade).toEqual([A.id, SUSPENDED.id]);
    expect(outcome.status).toBe("done");
  });
});

describe("one organization's failure", () => {
  it("leaves the next organization done when its store cannot be made, and fails the day", async () => {
    plantChangedKitchenOf(B.id);
    unmakableStores.add(A.id);

    const outcome = await runFor(directoryOf(A, B));

    expect(outcome).toEqual({
      status: "failed",
      organizations: [
        {
          organizationId: A.id,
          status: "failed",
          errorCode: "DIGEST_STORE_UNAVAILABLE",
        },
        { organizationId: B.id, status: "sent", kitchenCount: 1 },
      ],
    });
  });

  it("leaves the next organization done when its claim throws, and fails the day", async () => {
    plantChangedKitchenOf(B.id);
    storeOverrides.set(A.id, {
      claimDigestDay: () => Promise.reject(new Error(DRIVER_FAILURE_MARKER)),
    });

    const outcome = await runFor(directoryOf(A, B));

    expect(outcome.status).toBe("failed");
    expect(outcomeOf(outcome, A.id)).toEqual({
      organizationId: A.id,
      status: "failed",
      errorCode: "DIGEST_CLAIM_FAILED",
    });
    expect(outcomeOf(outcome, B.id)).toMatchObject({ status: "sent" });
  });

  it("leaves the next organization done when its run throws instead of answering", async () => {
    plantChangedKitchenOf(B.id);
    const portsOfFailingFirst = (organization: OrganizationId) => {
      if (organization === A.id) throw new Error(DRIVER_FAILURE_MARKER);
      return portsOf(organization);
    };

    const outcome = await runStaffChangeDigestForEveryManufacturer({
      ...UNBOUNDED_NIGHT,
      directory: directoryOf(A, B),
      portsOf: portsOfFailingFirst,
    });

    expect(outcome.status).toBe("failed");
    expect(outcomeOf(outcome, A.id)).toMatchObject({ status: "failed" });
    expect(outcomeOf(outcome, B.id)).toMatchObject({ status: "sent" });
  });

  it("reads a claim the second organization's store rejects as that organization's claim failure, never as an already-claimed day", async () => {
    plantChangedKitchenOf(A.id);
    plantChangedKitchenOf(B.id);
    storeOverrides.set(B.id, {
      claimDigestDay: () =>
        Promise.reject(
          new DashboardStoreError("claim a digest day", "unexpected-answer"),
        ),
    });

    const outcome = await runFor(directoryOf(A, B));

    expect(outcome.status).toBe("failed");
    expect(outcomeOf(outcome, A.id)).toMatchObject({ status: "sent" });
    expect(outcomeOf(outcome, B.id)).toEqual({
      organizationId: B.id,
      status: "failed",
      errorCode: "DIGEST_CLAIM_FAILED",
    });
    expect(
      seenWorldOf(A.id)
        .store.heldRounds()
        .map((round) => round.dayKey),
    ).toEqual([RUN_DAY]);
    expect(seenWorldOf(B.id).store.heldRounds()).toEqual([]);
  });

  it("carries the organization's id and code and no cause text in what it answers", async () => {
    unmakableStores.add(A.id);
    storeOverrides.set(B.id, {
      claimDigestDay: () => Promise.reject(new Error(DRIVER_FAILURE_MARKER)),
    });

    const outcome = await runFor(directoryOf(A, B));

    expect(outcome.status).toBe("failed");
    expect(JSON.stringify(outcome)).not.toContain(DRIVER_FAILURE_MARKER);
  });
});

describe("a day with no manufacturer to run for", () => {
  it("fails, never done, when the directory lists none, and makes no ports", async () => {
    const outcome = await runFor(directoryOf(CONSUMER));

    expect(outcome).toEqual({
      status: "failed",
      errorCode: "DIGEST_NO_MANUFACTURER_LISTED",
      organizations: [],
    });
    expect(portsMade).toEqual([]);
  });

  it("fails when the directory cannot be asked, and carries nothing the directory said", async () => {
    const directory = {
      listOrganizations: () => Promise.reject(new Error(DRIVER_FAILURE_MARKER)),
    };

    const outcome = await runFor(directory as unknown as OrganizationDirectory);

    expect(outcome).toEqual({
      status: "failed",
      errorCode: "DIGEST_ORGANIZATIONS_UNAVAILABLE",
      organizations: [],
    });
    expect(portsMade).toEqual([]);
  });
});

type Injected = "ok" | "nothing" | "claim-fails" | "store-fails";

describe("over any list of manufacturers (seeded property)", () => {
  it("answers failed exactly when the list is empty or any organization failed, and names each listed organization once, in order", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.constantFrom<Injected>(
            "ok",
            "nothing",
            "claim-fails",
            "store-fails",
          ),
          { maxLength: 6 },
        ),
        async (injections) => {
          const organizations = injections.map((_injected, index) =>
            manufacturerNumbered(index),
          );
          const outcome = await runStaffChangeDigestForEveryManufacturer({
            ...UNBOUNDED_NIGHT,
            directory: directoryOf(...organizations),
            portsOf: (organization) =>
              portsInjecting(
                injections[organization - FIRST_ID] ?? "nothing",
                organization,
              ),
          });

          const hasFailure = injections.some(
            (injected) =>
              injected === "claim-fails" || injected === "store-fails",
          );
          expect(outcome.status).toBe(
            injections.length === 0 || hasFailure ? "failed" : "done",
          );
          expect(
            outcome.organizations.map(({ organizationId }) => organizationId),
          ).toEqual(organizations.map(({ id }) => id));
        },
      ),
      { seed: SEED, numRuns: 100 },
    );
  });
});

const FIRST_ID = 20;

function manufacturerNumbered(index: number): FakeOrganization {
  return {
    ...A,
    id: (FIRST_ID + index) as OrganizationId,
    slug: `manufacturer-${String(index)}`,
  };
}

/** Ports whose store is a stub that does what `injected` says, with a sender that accepts. */
function portsInjecting(
  injected: Injected,
  organization: OrganizationId,
): StaffChangeDigestPorts {
  const eligible: DigestEligibleKitchen = {
    designId: aDesignId(),
    customerName: "Ana Popescu",
    sentAt: new Date("2026-10-18T09:00:00.000Z"),
    updatedAt: new Date("2026-10-19T12:00:00.000Z"),
    revision: "6",
  };
  const store: KitchenChangeStore = {
    markSeen: () => Promise.reject(new Error("not asked")),
    claimDigestDay: (dayKey) =>
      injected === "claim-fails"
        ? Promise.reject(new Error(DRIVER_FAILURE_MARKER))
        : Promise.resolve({ kind: "claimed", roundId: dayKey }),
    listDigestEligible: () =>
      Promise.resolve(injected === "ok" ? [eligible] : []),
    recordDigested: () => Promise.resolve(),
  };
  return digestPortsOf({
    organizationId: organization,
    openStore: () => {
      if (injected === "store-fails") throw new Error(DRIVER_FAILURE_MARKER);
      return store;
    },
    now: () => RUN_INSTANT,
    sender,
  });
}

describe("a night with less of the invocation left than an organization needs", () => {
  const NEEDED_MS = DIGEST_ORGANIZATION_BUDGET_MS + DIGEST_INVOCATION_MARGIN_MS;

  function runWithTimeLeft(
    msLeft: () => number,
    directory: OrganizationDirectory,
    landed: OrganizationDigestOutcome[] = [],
  ) {
    return runStaffChangeDigestForEveryManufacturer({
      directory,
      portsOf,
      msLeft,
      onOutcome: (outcome) => {
        landed.push(outcome);
      },
    });
  }

  it("is exactly one budget and one margin: an organization starts with that much left", async () => {
    plantChangedKitchenOf(A.id);

    const outcome = await runWithTimeLeft(() => NEEDED_MS, directoryOf(A));

    expect(outcomeOf(outcome, A.id)).toMatchObject({ status: "sent" });
    expect(outcome.status).toBe("done");
  });

  it("does not start an organization with one millisecond less, makes no ports for it, claims and sends nothing, and fails the night", async () => {
    plantChangedKitchenOf(A.id);

    const outcome = await runWithTimeLeft(() => NEEDED_MS - 1, directoryOf(A));

    expect(outcome.status).toBe("failed");
    expect(outcome.organizations).toEqual([
      {
        organizationId: A.id,
        status: "failed",
        errorCode: "DIGEST_NOT_REACHED",
      },
    ]);
    expect(portsMade).toEqual([]);
    expect(sender.sent).toEqual([]);
    expect(seenWorldOf(A.id).store.heldRounds()).toEqual([]);
  });

  it("asks for the time before each organization, runs the ones that fit and names every one after them", async () => {
    const left = [NEEDED_MS + 5_000, NEEDED_MS, NEEDED_MS - 1, 0];

    const outcome = await runWithTimeLeft(
      () => left.shift() ?? 0,
      directoryOf(A, B, LEMNARIA, SUSPENDED),
    );

    const [first, second, third, fourth] = outcome.organizations;
    expect(first).not.toMatchObject({ errorCode: "DIGEST_NOT_REACHED" });
    expect(second).not.toMatchObject({ errorCode: "DIGEST_NOT_REACHED" });
    for (const unreached of [third, fourth]) {
      expect(unreached).toMatchObject({
        status: "failed",
        errorCode: "DIGEST_NOT_REACHED",
      });
    }
    expect(portsMade).toEqual(
      [first, second].map((each) => each?.organizationId),
    );
    expect(outcome.status).toBe("failed");
  });

  it("tells of each outcome as it lands, before the next organization is started", async () => {
    const events: string[] = [];
    const directory = directoryOf(A, B);

    await runStaffChangeDigestForEveryManufacturer({
      directory,
      portsOf: (organization) => {
        events.push(`ports ${String(organization)}`);
        return portsOf(organization);
      },
      msLeft: () => NEEDED_MS,
      onOutcome: ({ organizationId }) => {
        events.push(`outcome ${String(organizationId)}`);
      },
    });

    expect(events).toEqual([
      `ports ${String(A.id)}`,
      `outcome ${String(A.id)}`,
      `ports ${String(B.id)}`,
      `outcome ${String(B.id)}`,
    ]);
  });

  it("still runs every one of many organizations that each take no time, however long the list", async () => {
    const manufacturers = Array.from({ length: 40 }, (_, index) =>
      manufacturerNumbered(index),
    );
    for (const { id } of manufacturers) freshSeenWorldOfOrganization(id);
    const landed: OrganizationDigestOutcome[] = [];

    const outcome = await runWithTimeLeft(
      () => NEEDED_MS,
      directoryOf(...manufacturers),
      landed,
    );

    expect(outcome.status).toBe("done");
    expect(portsMade).toHaveLength(40);
    expect(landed).toHaveLength(40);
  });
});
