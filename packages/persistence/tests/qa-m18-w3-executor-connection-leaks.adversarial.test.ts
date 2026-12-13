import { neonConfig } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openDatabase } from "../src/open-database.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import {
  openScopedExecutor,
  ScopedExecutorError,
} from "../src/scoped-executor.js";
import { markersFoundOn } from "./support/leaked-connection-markers.js";
import {
  QA_MARKERS,
  markersReachableFrom,
} from "./support/qa-8b-connection-values.js";
import { ODD_CHARACTERS, sweptValues } from "./support/qa-8b-swept-values.js";

/**
 * M18 W3, ADR 0146's consumer lesson ("an accepted verdict proves nothing until the accepted value is used by every
 * consumer downstream"). `openScopedExecutor` is a new consumer of the connection strings `openApplicationDatabase`
 * accepts, and it reaches the driver by `sql.transaction`, whose request is built differently from the tagged template
 * `qa-8b-query-through.adversarial.test.ts` drives. That file never sends a transaction, so no existing test shows what
 * a refused request on this path carries.
 *
 * Every swept string `openDatabase` accepts is handed to `openScopedExecutor`; a read and a write are sent through it
 * with only the socket replaced; neither failure may carry any part of the string, on any surface a logger or a catch
 * block reads.
 */
const SOCKET_REPLACED = "the socket was replaced by the test";
const ORGANIZATION = parseOrganizationId(3);
const FIXED_MESSAGE =
  "The scoped executor could not run its statements: database.";
const SHORTEST_PART_WORTH_LOOKING_FOR = 5;

function fetchWithoutASocket(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<never> {
  new Request(input, init);
  return Promise.reject(new TypeError(SOCKET_REPLACED));
}

const driverDefaults = {
  fetchFunction: neonConfig.fetchFunction as unknown,
};

beforeEach(() => {
  neonConfig.fetchFunction = fetchWithoutASocket;
  vi.stubGlobal("fetch", fetchWithoutASocket);
});

afterEach(() => {
  vi.unstubAllGlobals();
  neonConfig.fetchFunction = driverDefaults.fetchFunction;
});

function isAccepted(open: (value: string) => unknown, value: string): boolean {
  try {
    open(value);
    return true;
  } catch {
    return false;
  }
}

/** The whole string, each credential and host in it as written and decoded, and the fake markers. */
function partsOf(value: string): string[] {
  const credentialsAndHost = (() => {
    try {
      const { username, password, hostname } = new URL(
        `http:${value.substring(new URL(value).protocol.length)}`,
      );
      return [username, password, hostname];
    } catch {
      return [];
    }
  })();
  const decoded = (part: string): string => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  };
  return [value, value.trim(), ...credentialsAndHost, ...QA_MARKERS]
    .flatMap((part) => [part, decoded(part)])
    .filter((part) => part.length >= SHORTEST_PART_WORTH_LOOKING_FOR);
}

async function failureOf(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  return undefined;
}

type Send = (value: string) => Promise<unknown>;

const SENDS: readonly [string, Send][] = [
  [
    "a read",
    (value) =>
      openScopedExecutor(ORGANIZATION, value).queryOne(
        (scope) => scope.sql`select 1`,
      ),
  ],
  [
    "a write of several statements",
    (value) =>
      openScopedExecutor(ORGANIZATION, value).queryAll((scope) => [
        scope.sql`insert into designs (organization_id, id) values (${scope.organizationId}::bigint, ${"x"})`,
        scope.sql`select 1`,
      ]),
  ],
];

async function faultsOf(value: string, send: Send): Promise<string[]> {
  const error = await failureOf(() => send(value));
  const shown = JSON.stringify(value);
  if (!(error instanceof ScopedExecutorError)) {
    return [`${shown} -> threw ${String(error)}, not the executor's own error`];
  }
  const faults: string[] = [];
  if (error.message !== FIXED_MESSAGE) faults.push(`says ${error.message}`);
  if (error.failure !== "database") faults.push(`failed as ${error.failure}`);
  const parts = partsOf(value);
  for (const found of [
    ...markersReachableFrom(error, parts),
    ...markersFoundOn(error, parts),
  ]) {
    faults.push(`carries ${JSON.stringify(found)}`);
  }
  return faults.map((fault) => `${shown} -> ${fault}`);
}

describe("every swept string the opener accepts, sent through the executor with only the socket replaced", () => {
  it.each(SENDS)(
    "fails %s as the executor's own fixed error and carries nothing of the string",
    async (_what, send) => {
      const accepted = sweptValues().filter((value) =>
        isAccepted(openDatabase, value),
      );
      const faults: string[] = [];

      for (const value of accepted)
        faults.push(...(await faultsOf(value, send)));

      expect(faults).toEqual([]);
      expect(accepted.length).toBeGreaterThan(200);
      expect(
        accepted.filter((value) =>
          ODD_CHARACTERS.some((character) => value.includes(character)),
        ).length,
      ).toBeGreaterThan(50);
    },
  );
});

describe("the harness itself", () => {
  const VALUE =
    "postgres://fakeuser_QA8B:FAKEPASSWORD_QA8B@fakehost-qa8b.invalid/lemn-fake-db";

  it("reports a failure whose cause or text holds the connection string", async () => {
    const leakingInCause = () =>
      Promise.reject(
        new ScopedExecutorError("database", { cause: { name: VALUE } }),
      );
    const leakingInMessage = () => {
      const error = new ScopedExecutorError("database");
      error.message = `${error.message} ${VALUE}`;
      return Promise.reject(error);
    };

    expect(await faultsOf(VALUE, leakingInCause)).not.toEqual([]);
    expect(await faultsOf(VALUE, leakingInMessage)).not.toEqual([]);
  });

  it("reports an error that is not the executor's own", async () => {
    expect(
      await faultsOf(VALUE, () =>
        Promise.reject(new TypeError("fetch failed")),
      ),
    ).toHaveLength(1);
  });
});
