import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeOrganizationDirectory } from "../src/fake-organization-directory.js";
import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import { UNMAPPED_HOST } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  BOOL_OID,
  TEXT_OID,
  answerWith,
  coldStartReply,
  driverRequests,
  installScriptedFetch,
  neverAnswers,
  requestSignals,
  resetScriptedFetch,
  restoreFetch,
  rowsReply,
} from "./support/scripted-neon-fetch.js";
import type { Field } from "./support/scripted-neon-fetch.js";

/**
 * `HostDirectorySource.readHostEntry`'s optional signal (M23 W4b-S3, plan D12): the miss path gives the one-host read a
 * deadline of its own, so an abandoned read must end instead of repeating in the background. Played over the real
 * driver with only its network call replaced, as the provisioning store's deadlines are.
 */
const HOST = "north.example";
const ENTRY_FIELDS: readonly Field[] = [
  ["id", TEXT_OID],
  ["slug", TEXT_OID],
  ["kind", TEXT_OID],
  ["display_name", TEXT_OID],
  ["status", TEXT_OID],
  ["is_fallback_for_unmapped_hosts", BOOL_OID],
  ["host", TEXT_OID],
  ["is_canonical", BOOL_OID],
];
const NORTH_ENTRY_ROWS = rowsReply({
  fields: ENTRY_FIELDS,
  rows: [["3", "north", "manufacturer", "North", "active", "f", HOST, "t"]],
});

function newDirectory(): NeonOrganizationDirectory {
  return new NeonOrganizationDirectory(WELL_FORMED_UNREACHABLE_VALUE);
}

beforeEach(() => {
  resetScriptedFetch();
  installScriptedFetch();
});

afterEach(() => {
  restoreFetch();
  vi.useRealTimers();
});

describe("NeonOrganizationDirectory.readHostEntry with a signal", () => {
  it("sends the signal with the request, and an abort ends the request in flight", async () => {
    answerWith(neverAnswers());
    const controller = new AbortController();

    const reading = rejectionOf(
      newDirectory().readHostEntry(HOST, controller.signal),
    );
    await vi.waitFor(() => {
      expect(driverRequests()).toHaveLength(1);
    });
    expect(requestSignals[0]?.aborted).toBe(false);
    controller.abort();

    expect(await reading).toBeInstanceOf(Error);
    expect(requestSignals[0]?.aborted).toBe(true);
  });

  it("sends nothing at all when the signal has already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    const failure = await rejectionOf(
      newDirectory().readHostEntry(HOST, controller.signal),
    );

    expect(failure).toBeInstanceOf(Error);
    expect(driverRequests()).toHaveLength(0);
  });

  it("does not repeat a cold-start refusal once the signal has aborted: the wait before the repeat is ended", async () => {
    vi.useFakeTimers();
    answerWith(coldStartReply(), NORTH_ENTRY_ROWS);
    const controller = new AbortController();

    const reading = rejectionOf(
      newDirectory().readHostEntry(HOST, controller.signal),
    );
    await vi.waitFor(() => {
      expect(driverRequests()).toHaveLength(1);
    });
    controller.abort();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(await reading).toBeInstanceOf(Error);
    expect(driverRequests()).toHaveLength(1);
  });

  it("answers the entry as before when the signal never aborts", async () => {
    answerWith(NORTH_ENTRY_ROWS);
    const controller = new AbortController();

    const entry = await newDirectory().readHostEntry(HOST, controller.signal);

    expect(entry).toMatchObject({
      organization: { id: 3, slug: "north" },
      hosts: [HOST],
    });
  });
});

describe("NeonOrganizationDirectory.readHostEntry without a signal", () => {
  it("sends the request with no signal, and repeats a cold-start refusal as it always did", async () => {
    vi.useFakeTimers();
    answerWith(coldStartReply(), NORTH_ENTRY_ROWS);

    const reading = newDirectory().readHostEntry(HOST);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(await reading).toMatchObject({ hosts: [HOST] });
    expect(driverRequests()).toHaveLength(2);
    expect(requestSignals).toEqual([undefined, undefined]);
  });
});

describe("FakeOrganizationDirectory.readHostEntry with a signal", () => {
  const north = {
    id: 3 as OrganizationId,
    slug: "north",
    kind: "manufacturer" as const,
    displayName: "North",
    status: "active",
    isFallbackForUnmappedHosts: false,
  };
  const fake = new FakeOrganizationDirectory({
    organizations: [north],
    domains: [{ host: HOST, organizationId: north.id }],
  });

  it("rejects with the signal's reason once it has aborted, whether or not the host is mapped", async () => {
    const controller = new AbortController();
    controller.abort(new Error("gave up"));

    for (const host of [HOST, "unmapped.example"]) {
      const failure = await rejectionOf(
        fake.readHostEntry(host, controller.signal),
      );
      expect((failure as Error).message).toBe("gave up");
    }
  });

  it("answers as without a signal while it has not aborted", async () => {
    const controller = new AbortController();

    expect(await fake.readHostEntry(HOST, controller.signal)).toEqual(
      await fake.readHostEntry(HOST),
    );
    expect(
      await fake.readHostEntry("unmapped.example", controller.signal),
    ).toBe(UNMAPPED_HOST);
  });
});
