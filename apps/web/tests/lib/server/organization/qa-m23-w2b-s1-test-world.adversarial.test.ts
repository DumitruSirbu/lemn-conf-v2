import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeOrganization,
  FakeOrganizationDirectoryContents,
  OrganizationId,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getOrganizationEntries } from "@/lib/server/organization/organization-directory-instance";
import {
  HOST_DIRECTORY_SNAPSHOT_KEY,
  SnapshotOrganizationDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";

import {
  currentOrganizationDirectory,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { ACME, BETA, LEMNARIA, SUSPENDED } from "./directory-for-tests";

/**
 * M23 W2b S1, adversarial pass. The shared test mock of `getOrganizationEntries` (`tests/support/vitest.setup.ts`) is the
 * world every later mail test runs in. It is held to the real snapshot's answers, for the same contents and the same
 * ids: not only equal, but as editable (nothing) and as told apart, so a mail path that passes in a test cannot be one
 * that throws, or reads a different value, in production.
 */
const NO_SUCH_ORGANIZATION = 99 as OrganizationId;
const UNREADABLE = {
  ...ACME,
  id: 9 as OrganizationId,
  slug: "unreadable",
  kind: "tenant" as never,
};

const WORLD_WITH_EVERY_KIND_OF_ROW: FakeOrganizationDirectoryContents = {
  organizations: [
    { ...LEMNARIA } satisfies FakeOrganization,
    ACME,
    BETA,
    SUSPENDED,
    UNREADABLE,
  ],
  domains: [
    { host: "acme.example", organizationId: ACME.id, isCanonical: true },
    { host: "www.acme.example", organizationId: ACME.id },
    { host: "beta.example", organizationId: BETA.id },
    {
      host: "suspended.example",
      organizationId: SUSPENDED.id,
      isCanonical: true,
    },
    {
      host: "broken.example",
      organizationId: UNREADABLE.id,
      isCanonical: true,
    },
  ],
};

const IDS_TO_ASK = [
  -1,
  0,
  1,
  LEMNARIA.id,
  ACME.id,
  BETA.id,
  SUSPENDED.id,
  UNREADABLE.id,
  NO_SUCH_ORGANIZATION,
] as OrganizationId[];

function clearSlot(): void {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
}

beforeEach(clearSlot);
afterEach(clearSlot);

/** The part of an answer a caller can edit: every object in it that is not frozen, named by its path. */
function unfrozenPartsOf(value: unknown, path = "answer"): string[] {
  if (typeof value !== "object" || value === null) return [];
  const own = Object.isFrozen(value) ? [] : [path];
  return [
    ...own,
    ...Object.entries(value).flatMap(([key, part]) =>
      unfrozenPartsOf(part, `${path}.${key}`),
    ),
  ];
}

describe("the test world's getOrganizationEntries, against the snapshot's own answer for the same contents", () => {
  it.each(IDS_TO_ASK.map((id) => [id]))(
    "answers what the real snapshot answers for id %s",
    async (id) => {
      const directory = new FakeOrganizationDirectory(
        WORLD_WITH_EVERY_KIND_OF_ROW,
      );
      useOrganizationDirectory(directory);
      const fromTheWorld =
        await getOrganizationEntries().entryOfOrganization(id);
      clearSlot();

      const fromTheSnapshot = await new SnapshotOrganizationDirectory(
        directory,
      ).entryOfOrganization(id);

      expect(fromTheWorld).toEqual(fromTheSnapshot);
    },
  );

  it("answers, for every id, as nothing a caller can edit, as the real snapshot does: a mail path that edits an entry throws in production and must throw here", async () => {
    const directory = new FakeOrganizationDirectory(
      WORLD_WITH_EVERY_KIND_OF_ROW,
    );
    useOrganizationDirectory(directory);
    const unfrozenByWorld: Record<string, string[]> = {};
    const unfrozenBySnapshot: Record<string, string[]> = {};

    for (const id of IDS_TO_ASK) {
      unfrozenByWorld[String(id)] = unfrozenPartsOf(
        await getOrganizationEntries().entryOfOrganization(id),
      );
      clearSlot();
      unfrozenBySnapshot[String(id)] = unfrozenPartsOf(
        await new SnapshotOrganizationDirectory(directory).entryOfOrganization(
          id,
        ),
      );
      clearSlot();
    }

    expect(Object.values(unfrozenBySnapshot).flat()).toEqual([]);
    expect(unfrozenByWorld).toEqual(unfrozenBySnapshot);
  });

  it("answers the default world, Lemnaria the fallback with a few mapped hosts, as the snapshot does for every id of it", async () => {
    const defaultWorld = currentOrganizationDirectory();
    if (!(defaultWorld instanceof FakeOrganizationDirectory)) {
      throw new Error("the default world is a fake directory");
    }
    for (const id of IDS_TO_ASK) {
      clearSlot();
      const fromTheSnapshot = await new SnapshotOrganizationDirectory(
        defaultWorld,
      ).entryOfOrganization(id);

      expect(await getOrganizationEntries().entryOfOrganization(id)).toEqual(
        fromTheSnapshot,
      );
    }
  });

  it("follows the test's own directory when it is replaced, and never answers an earlier one", async () => {
    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [LEMNARIA, ACME],
        domains: [
          { host: "acme.example", organizationId: ACME.id, isCanonical: true },
        ],
      }),
    );
    const before = await getOrganizationEntries().entryOfOrganization(ACME.id);
    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [LEMNARIA, ACME],
        domains: [{ host: "acme.example", organizationId: ACME.id }],
      }),
    );

    const after = await getOrganizationEntries().entryOfOrganization(ACME.id);

    expect(before).toMatchObject({ canonical: { kind: "host" } });
    expect(after).toMatchObject({ canonical: { kind: "none" } });
  });
});
