import { EVERY, OrganizationDirectoryError } from "@lemnaria/persistence";
import type { OrganizationFilter, OrganizationId } from "@lemnaria/persistence";
import { describe, expect, it, vi } from "vitest";

import { runForListedOrganizations } from "@/lib/server/organization/run-for-listed-organizations";
import type { OrganizationsUnavailable } from "@/lib/server/organization/run-for-listed-organizations";

import { ACME, BETA, LEMNARIA } from "./directory-for-tests";

/**
 * The failure rule of a night that runs for the organizations a directory lists: one organization's failure leaves the
 * others run and fails the night; a night that lists nobody, or cannot list, has run for nobody and is failed.
 */
const FILTER: OrganizationFilter = { kinds: ["manufacturer"], statuses: EVERY };
const DONE = { status: "done" } as const;
const FAILED = { status: "failed" } as const;

function nightOf(
  listing: () => Promise<readonly (typeof ACME)[]>,
  runFor: (
    organization: OrganizationId,
  ) => Promise<typeof DONE | typeof FAILED>,
) {
  const unavailable: OrganizationsUnavailable[] = [];
  const listOrganizations = vi.fn(listing);
  const run = () =>
    runForListedOrganizations({
      directory: { listOrganizations },
      filter: FILTER,
      runFor,
      outcomeWhenRunThrows: FAILED,
      reportUnavailable: (line) => unavailable.push(line),
    });
  return { run, unavailable, listOrganizations };
}

describe("runForListedOrganizations: who it runs for", () => {
  it("asks the directory once, with the filter it was given, and runs for each organization in the order listed", async () => {
    const ran: OrganizationId[] = [];
    const { run, listOrganizations } = nightOf(
      () => Promise.resolve([LEMNARIA, ACME, BETA]),
      (organization) => {
        ran.push(organization);
        return Promise.resolve(DONE);
      },
    );

    const night = await run();

    expect(listOrganizations).toHaveBeenCalledExactlyOnceWith(FILTER);
    expect(ran).toEqual([LEMNARIA.id, ACME.id, BETA.id]);
    expect(night).toEqual({
      hasFailed: false,
      organizations: [LEMNARIA, ACME, BETA].map(({ id }) => ({
        status: "done",
        organizationId: id,
      })),
    });
  });
});

describe("runForListedOrganizations: one organization's failure", () => {
  it("runs for the organizations after one whose run rejects, and fails the night", async () => {
    const ran: OrganizationId[] = [];
    const { run } = nightOf(
      () => Promise.resolve([LEMNARIA, ACME, BETA]),
      (organization) => {
        ran.push(organization);
        return organization === ACME.id
          ? Promise.reject(new Error("the store is down"))
          : Promise.resolve(DONE);
      },
    );

    const night = await run();

    expect(ran).toEqual([LEMNARIA.id, ACME.id, BETA.id]);
    expect(night.hasFailed).toBe(true);
    expect(
      night.organizations.map(({ organizationId, status }) => [
        organizationId,
        status,
      ]),
    ).toEqual([
      [LEMNARIA.id, "done"],
      [ACME.id, "failed"],
      [BETA.id, "done"],
    ]);
  });

  it("runs for the organizations after one whose run throws before it returns a promise", async () => {
    const { run } = nightOf(
      () => Promise.resolve([ACME, BETA]),
      (organization) => {
        if (organization === ACME.id) throw new Error("no store");
        return Promise.resolve(DONE);
      },
    );

    const night = await run();

    expect(night.hasFailed).toBe(true);
    expect(night.organizations.map(({ status }) => status)).toEqual([
      "failed",
      "done",
    ]);
  });

  it("fails the night for an outcome that says failed without throwing", async () => {
    const { run } = nightOf(
      () => Promise.resolve([ACME]),
      () => Promise.resolve(FAILED),
    );

    expect((await run()).hasFailed).toBe(true);
  });
});

describe("runForListedOrganizations: a night with nobody to run for", () => {
  it("is failed, not done, when no organization is listed, and says so once", async () => {
    const run = vi.fn(() => Promise.resolve(DONE));
    const night = nightOf(() => Promise.resolve([]), run);

    const outcome = await night.run();

    expect(outcome).toEqual({ hasFailed: true, organizations: [] });
    expect(night.unavailable).toEqual([{ cause: "none-listed" }]);
    expect(run).not.toHaveBeenCalled();
  });

  it("is failed, not an exception, when the directory cannot list, and says so with the closed kind", async () => {
    const night = nightOf(
      () => Promise.reject(new OrganizationDirectoryError("misconfigured")),
      () => Promise.resolve(DONE),
    );

    const outcome = await night.run();

    expect(outcome).toEqual({ hasFailed: true, organizations: [] });
    expect(night.unavailable).toEqual([
      {
        cause: "list-failed",
        directoryFailure: "misconfigured",
        variable: "DATABASE_URL",
      },
    ]);
  });

  it("adds no field of a failure that is not the directory's own, so no error text reaches the line", async () => {
    const night = nightOf(
      () => Promise.reject(new Error("postgres://user:LIST-MARKER-1@host/db")),
      () => Promise.resolve(DONE),
    );

    await night.run();

    expect(night.unavailable).toEqual([{ cause: "list-failed" }]);
  });

  it("is failed when the directory throws at once, before it returns a promise", async () => {
    const night = nightOf(
      () => {
        throw new Error("no connection string");
      },
      () => Promise.resolve(DONE),
    );

    expect((await night.run()).hasFailed).toBe(true);
    expect(night.unavailable).toEqual([{ cause: "list-failed" }]);
  });
});
