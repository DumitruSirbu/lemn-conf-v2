import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import {
  EVERY,
  UNMAPPED_HOST,
  isUnmappedHost,
} from "../src/organization-directory.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  createTestOrganizations,
  randomSlugSuffix,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file adds two organizations of its own marker and asserts on those and on ids 1 and 2 only, never on a
// whole-table count.
holdSharedTestSchemaLock();

const SUITE_NAME = "organization directory listing (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const SLUG_MARKER = "w1b-list-live-";
const ENTRY_SLUG_MARKER = "w4b-entry-live-";
const CONSUMER_ORGANIZATION_ID = 1;
const OTHER_STATUS = "suspended";
const FALLBACK_ORGANIZATION_ID = 2;

/**
 * `listOrganizations` and `readHostDirectory` against the test database: what a fake and a mocked driver cannot show,
 * that the statements' array parameters, flags and join select the rows the contract names. Two organizations are made
 * here (ids from 3); the second is given another status, and the first is mapped to three hosts. Nothing else is
 * written, and `afterAll` removes those two and their hosts (ADR 0151).
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  const hostSuffix = randomSlugSuffix();
  // `-`, `.` and `_` in the order of a code unit; a collation may order them another way, and the answer must not.
  const MAPPED_HOSTS_IN_ORDER = [
    `${hostSuffix}-a.example`,
    `${hostSuffix}.b.example`,
    `${hostSuffix}_c.example`,
  ];
  const directory = () => new NeonOrganizationDirectory(liveTestDatabaseUrl);
  const idsListed = async (
    filter: Parameters<NeonOrganizationDirectory["listOrganizations"]>[0],
  ) => (await directory().listOrganizations(filter)).map(({ id }) => id);

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
    await neon(liveTestDatabaseUrl)`
      update organizations set status = ${OTHER_STATUS} where id = ${organizations.b}
    `;
    await neon(liveTestDatabaseUrl)`
      insert into organization_domains (host, organization_id, kind)
      select host, ${organizations.a}, 'custom' from unnest(${[...MAPPED_HOSTS_IN_ORDER].reverse()}::text[]) as host
    `;
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER);
  });

  it("lists every organization, the consumer platform and a suspended one included, in id order, under EVERY", async () => {
    const ids = await idsListed({ kinds: EVERY, statuses: EVERY });

    expect(ids).toEqual([...ids].sort((left, right) => left - right));
    expect(ids).toEqual(
      expect.arrayContaining([
        CONSUMER_ORGANIZATION_ID,
        LEMNARIA_ORGANIZATION,
        organizations.a,
        organizations.b,
      ]),
    );
  });

  it("names kinds: manufacturers include organization 2 and the test pair, and not the consumer platform", async () => {
    const ids = await idsListed({ kinds: ["manufacturer"], statuses: EVERY });

    expect(ids).toEqual(
      expect.arrayContaining([
        LEMNARIA_ORGANIZATION,
        organizations.a,
        organizations.b,
      ]),
    );
    expect(ids).not.toContain(CONSUMER_ORGANIZATION_ID);
  });

  it("names statuses: the suspended test organization is listed when its status is named and not otherwise", async () => {
    const suspended = await idsListed({
      kinds: EVERY,
      statuses: [OTHER_STATUS],
    });
    const active = await idsListed({ kinds: EVERY, statuses: ["active"] });

    expect(suspended).toContain(organizations.b);
    expect(suspended).not.toContain(organizations.a);
    expect(active).toContain(organizations.a);
    expect(active).not.toContain(organizations.b);
  });

  it("answers nothing for an empty list, never everything", async () => {
    expect(await idsListed({ kinds: [], statuses: EVERY })).toEqual([]);
    expect(await idsListed({ kinds: EVERY, statuses: [] })).toEqual([]);
  });

  it("answers the fields of a row as the table holds them", async () => {
    const listed = await directory().listOrganizations({
      kinds: EVERY,
      statuses: [OTHER_STATUS],
    });

    expect(listed.find(({ id }) => id === organizations.b)).toMatchObject({
      kind: "manufacturer",
      displayName: "M18 live test",
      status: OTHER_STATUS,
    });
  });

  describe("readHostDirectory", () => {
    const entryOf = async (id: number) =>
      (await directory().readHostDirectory()).find(
        ({ organization }) =>
          organization !== "unreadable" && organization.id === id,
      );

    it("answers every organization in id order, the consumer platform, the fallback and a suspended one included", async () => {
      const ids = (await directory().readHostDirectory()).map(
        ({ organization }) =>
          organization === "unreadable" ? undefined : organization.id,
      );

      expect(ids).toEqual(
        [...ids].sort((left, right) => (left ?? 0) - (right ?? 0)),
      );
      expect(ids).toEqual(
        expect.arrayContaining([
          CONSUMER_ORGANIZATION_ID,
          FALLBACK_ORGANIZATION_ID,
          organizations.a,
          organizations.b,
        ]),
      );
    });

    it("answers the hosts of a mapped organization in code-unit order, and none for an organization nobody mapped", async () => {
      expect((await entryOf(organizations.a))?.hosts).toEqual(
        MAPPED_HOSTS_IN_ORDER,
      );
      expect((await entryOf(organizations.b))?.hosts).toEqual([]);
    });

    it("answers a suspended organization with its status untouched, and the fallback flag as the table holds it", async () => {
      expect((await entryOf(organizations.b))?.organization).toMatchObject({
        status: OTHER_STATUS,
      });
      expect(
        (await entryOf(FALLBACK_ORGANIZATION_ID))?.isFallbackForUnmappedHosts,
      ).toBe(true);
      expect((await entryOf(organizations.a))?.isFallbackForUnmappedHosts).toBe(
        false,
      );
    });

    it("answers the consumer platform as an organization of its own that is not the fallback, and the fallback organization as the one with the flag", async () => {
      expect(
        (await entryOf(CONSUMER_ORGANIZATION_ID))?.organization,
      ).toMatchObject({ kind: "consumer" });
      expect(
        (await entryOf(CONSUMER_ORGANIZATION_ID))?.isFallbackForUnmappedHosts,
      ).toBe(false);
      expect(
        (await entryOf(FALLBACK_ORGANIZATION_ID))?.organization,
      ).toMatchObject({ slug: "lemnaria" });
    });

    // Plan section 9, S1: "no fallback" and "a suspended fallback" are not arms of this file. Only organization 2 can hold
    // the flag (a unique index), and ADR 0151 keeps every test away from organization 2, so a live arm would have to
    // edit it. Both are answered offline, by `host-directory-agreement.test.ts` for the Neon and fake directories.

    it("answers the fields of the organizations it names as listOrganizations does (the pair, 1 and 2 alone: other suites add organizations beside this one)", async () => {
      const named = [
        CONSUMER_ORGANIZATION_ID,
        FALLBACK_ORGANIZATION_ID,
        organizations.a,
        organizations.b,
      ];
      const isNamed = ({ id }: { id: number }) => named.includes(id);
      const listed = await directory().listOrganizations({
        kinds: EVERY,
        statuses: EVERY,
      });
      const fromTheHostDirectory = (
        await directory().readHostDirectory()
      ).flatMap(({ organization }) =>
        organization === "unreadable" ? [] : [organization],
      );

      expect(fromTheHostDirectory.filter(isNamed)).toEqual(
        listed.filter(isNamed),
      );
    });
  });
  /**
   * `readHostEntry` against the test database: the one statement's joins return the whole entry of the organization
   * that maps the asked host, a suspended organization keeps its status, and a host nothing maps is absent although
   * organization 2 is the fallback. The pair is this describe's own (marker `w4b-entry-live-`), so the pair above stays
   * unmapped for its own assertions; `afterAll` removes it and its hosts.
   */
  describe("readHostEntry", () => {
    let entryOrganizations: TestOrganizationPair;
    const entryHostSuffix = randomSlugSuffix();
    const CANONICAL_HOST = `canonical-${entryHostSuffix}.example`;
    const OTHER_HOST = `www-${entryHostSuffix}.example`;
    const SUSPENDED_HOST = `suspended-${entryHostSuffix}.example`;
    const UNMAPPED_CANDIDATE = `unmapped-${entryHostSuffix}.example`;

    beforeAll(async () => {
      entryOrganizations = await createTestOrganizations(
        liveTestDatabaseUrl,
        ENTRY_SLUG_MARKER,
      );
      const sql = neon(liveTestDatabaseUrl);
      await sql`
        update organizations set status = ${OTHER_STATUS} where id = ${entryOrganizations.b}
      `;
      await sql`
        insert into organization_domains (host, organization_id, kind, is_canonical)
        values (${CANONICAL_HOST}, ${entryOrganizations.a}, 'custom', true),
               (${OTHER_HOST}, ${entryOrganizations.a}, 'custom', false),
               (${SUSPENDED_HOST}, ${entryOrganizations.b}, 'custom', false)
      `;
    });

    afterAll(async () => {
      if (!isLiveTestDatabaseConfigured) return;
      await removeMarkedOrganizations(liveTestDatabaseUrl, ENTRY_SLUG_MARKER);
    });

    it("answers the whole entry of the organization, all its hosts and its canonical one, when a host that is not canonical is asked", async () => {
      const entry = await directory().readHostEntry(OTHER_HOST);

      expect(entry).toMatchObject({
        organization: { id: entryOrganizations.a, status: "active" },
        hosts: [CANONICAL_HOST, OTHER_HOST],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "host", host: CANONICAL_HOST },
      });
    });

    it("answers a suspended organization with its status untouched", async () => {
      expect(await directory().readHostEntry(SUSPENDED_HOST)).toMatchObject({
        organization: { id: entryOrganizations.b, status: OTHER_STATUS },
        hosts: [SUSPENDED_HOST],
      });
    });

    it("answers UNMAPPED_HOST for an unmapped host, a slug and a first label, though organization 2 is the fallback, and agrees with the fallback-answering read it differs from", async () => {
      const slugOfA = (
        await directory().listOrganizations({ kinds: EVERY, statuses: EVERY })
      ).find(({ id }) => id === entryOrganizations.a)?.slug;

      expect(await directory().readHostEntry(UNMAPPED_CANDIDATE)).toBe(
        UNMAPPED_HOST,
      );
      expect(
        isUnmappedHost(await directory().readHostEntry(slugOfA ?? "")),
      ).toBe(true);
      expect(
        isUnmappedHost(
          await directory().readHostEntry(`canonical-${entryHostSuffix}`),
        ),
      ).toBe(true);
      expect(await directory().resolveHost(UNMAPPED_CANDIDATE)).toMatchObject({
        id: FALLBACK_ORGANIZATION_ID,
      });
    });

    it("answers UNMAPPED_HOST for a host that is not of the stored shape (upper case, a port)", async () => {
      expect(
        await directory().readHostEntry(CANONICAL_HOST.toUpperCase()),
      ).toBe(UNMAPPED_HOST);
      expect(await directory().readHostEntry(`${CANONICAL_HOST}:443`)).toBe(
        UNMAPPED_HOST,
      );
    });
  });
});
