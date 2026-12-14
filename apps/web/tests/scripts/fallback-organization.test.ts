import { MigrationExecutionError } from "@lemnaria/persistence";
import type { OrganizationDirectory } from "@lemnaria/persistence";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readFallbackOrganizationId } from "../../scripts/fallback-organization";
import {
  LEMNARIA,
  directoryWithFallback,
  directoryWithoutFallback,
} from "../lib/server/organization/directory-for-tests";

// The organization an owner-run command or a live test acts for is the directory's fallback, asked of the database the
// command reached, and never a number written in the command (ADR 0197 decision 6). The directory is a stand-in over
// the fake.

const stand = vi.hoisted(() => ({
  directory: undefined as OrganizationDirectory | undefined,
  connectionUrls: [] as (string | undefined)[],
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@lemnaria/persistence")>()),
  NeonOrganizationDirectory: class {
    constructor(connectionUrl?: string) {
      stand.connectionUrls.push(connectionUrl);
    }

    resolveHost(host: string) {
      return stand.directory?.resolveHost(host);
    }
  },
}));

const CONNECTION_URL = "postgres://stand-in.invalid/the_database";

beforeEach(() => {
  stand.connectionUrls.length = 0;
});

describe("readFallbackOrganizationId", () => {
  it("is the id the directory names the fallback of unmapped hosts, asked over the connection it was given", async () => {
    stand.directory = directoryWithFallback();

    const organization = await readFallbackOrganizationId(CONNECTION_URL);

    expect(organization).toBe(LEMNARIA.id);
    expect(stand.connectionUrls).toEqual([CONNECTION_URL]);
  });

  it("refuses a database whose directory names no fallback, so a command is never aimed at a guess", async () => {
    stand.directory = directoryWithoutFallback();

    await expect(readFallbackOrganizationId(CONNECTION_URL)).rejects.toThrow(
      MigrationExecutionError,
    );
  });
});
