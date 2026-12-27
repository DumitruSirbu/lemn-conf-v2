import {
  FakeOrganizationDirectory,
  type OrganizationId,
} from "@lemnaria/persistence";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  MAIL_ACCEPTED,
  type MailMessage,
  type MailSender,
} from "@/lib/server/mail/mail-sender";
import {
  runStaffChangeDigestForEveryManufacturer,
  type OrganizationDigestOutcome,
} from "@/lib/server/staff/run-staff-change-digest-for-manufacturers";

import { freshAccountWorld } from "../../../support/account-world";
import { digestPortsOf } from "../../../support/staff-digest-ports";
import {
  freshSeenWorld,
  freshSeenWorldOfOrganization,
  plantSeenKitchenIn,
  seenWorldOf,
} from "../../../support/staff-seen-world";
import { ACME, BETA, LEMNARIA } from "../organization/directory-for-tests";

/**
 * M23 W2b, the fix to S4: the night tells its caller of each outcome as it lands. What the night does when that caller
 * itself fails at that moment is the caller's contract with the night, which the route's own listener never breaks
 * (its line writer swallows a failing console) and an arbitrary listener may.
 */
const NIGHT = new Date("2026-10-20T05:00:00.000Z");
const ORGANIZATIONS = [LEMNARIA, ACME, BETA];

let sentTo: OrganizationId[];

beforeEach(() => {
  freshAccountWorld();
  freshSeenWorld();
  for (const { id } of [ACME, BETA]) freshSeenWorldOfOrganization(id);
  for (const { id } of ORGANIZATIONS) {
    plantSeenKitchenIn(seenWorldOf(id), {
      revision: "6",
      customerName: `Customer of ${String(id)}`,
    });
  }
  sentTo = [];
});

function nightWith(onOutcome: (outcome: OrganizationDigestOutcome) => void) {
  return runStaffChangeDigestForEveryManufacturer({
    msLeft: () => Number.POSITIVE_INFINITY,
    onOutcome,
    directory: new FakeOrganizationDirectory({
      organizations: ORGANIZATIONS,
      domains: [],
    }),
    portsOf: (organization) => {
      const sender: MailSender = {
        send: (message: MailMessage) => {
          void message;
          sentTo.push(organization);
          return Promise.resolve(MAIL_ACCEPTED);
        },
      };
      return digestPortsOf({
        organizationId: organization,
        openStore: () => seenWorldOf(organization).port,
        now: () => NIGHT,
        sender,
      });
    },
  });
}

describe("a listener told of an outcome as it lands", () => {
  it("is told of each organization once, in order, and each before the next one is started", async () => {
    const told: { organization: OrganizationId; sentSoFar: number }[] = [];

    const outcome = await nightWith(({ organizationId }) => {
      told.push({ organization: organizationId, sentSoFar: sentTo.length });
    });

    expect(told.map(({ organization }) => organization)).toEqual(
      ORGANIZATIONS.map(({ id }) => id),
    );
    expect(told.map(({ sentSoFar }) => sentSoFar)).toEqual([1, 2, 3]);
    expect(
      outcome.organizations.map(({ organizationId }) => organizationId),
    ).toEqual(ORGANIZATIONS.map(({ id }) => id));
  });

  it("is never asked how much time is left once the list is empty or unreadable", async () => {
    const msLeft = vi.fn(() => Number.POSITIVE_INFINITY);
    const onOutcome = vi.fn();

    const outcome = await runStaffChangeDigestForEveryManufacturer({
      msLeft,
      onOutcome,
      directory: new FakeOrganizationDirectory({
        organizations: [],
        domains: [],
      }),
      portsOf: () => {
        throw new Error("no ports for nobody");
      },
    });

    expect(outcome.status).toBe("failed");
    expect(msLeft).not.toHaveBeenCalled();
    expect(onOutcome).not.toHaveBeenCalled();
  });

  // Production: `runStaffChangeDigestForEveryManufacturer` calls `request.onOutcome(outcome)` bare inside its loop
  // (run-staff-change-digest-for-manufacturers.ts, in the `for` over the listed manufacturers). A listener that throws
  // for one organization ends the night there: the later organizations are never started, no answer is made, and the
  // organizations already mailed are not reported. Accepted: the port says it must not throw, and the route's own
  // listener cannot.
  it("ends the night at a listener that throws, which is why the route's own must not", async () => {
    const night = nightWith(() => {
      throw new Error("the listener failed");
    });

    await expect(night).rejects.toThrow("the listener failed");
    expect(sentTo).toEqual([ORGANIZATIONS[0]?.id]);
  });

  it("answers a night in which the listener is slow to return, in the order listed", async () => {
    const outcome = await nightWith(() => undefined);

    expect(outcome.status).toBe("done");
    expect(outcome.organizations.map(({ status }) => status)).toEqual([
      "sent",
      "sent",
      "sent",
    ]);
  });
});
