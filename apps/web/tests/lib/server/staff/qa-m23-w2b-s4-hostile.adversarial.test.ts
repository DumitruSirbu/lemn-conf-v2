/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- the point of these cases is a port that throws or rejects with something that is not an Error */
import { UNBOUNDED_NIGHT } from "../../../support/unbounded-night";
import {
  FakeOrganizationDirectory,
  type KitchenChangeStore,
  type OrganizationId,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createFakeMailSender,
  type FakeMailSender,
} from "@/lib/server/mail/fake-mail-sender";
import type { MailSender } from "@/lib/server/mail/mail-sender";
import {
  DIGEST_FAILURE_CODES,
  type StaffChangeDigestPorts,
} from "@/lib/server/staff/run-staff-change-digest";
import { runStaffChangeDigestForEveryManufacturer } from "@/lib/server/staff/run-staff-change-digest-for-manufacturers";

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
 * M23 W2b S4, attack 6: a port of the digest that throws synchronously, rejects, or throws a value that cannot be read.
 * The second organization of three is the one whose port misbehaves: it answers a failure with the code of its step and
 * nothing of what was thrown, and the first and the third are sent as if nothing had happened.
 */
const NIGHT = new Date("2026-10-20T05:00:00.000Z");
const SECRET = "THROWN-SECRET-MARKER-4471";
const BROKEN = ACME.id;

const HOSTILE_VALUES: readonly (readonly [string, () => unknown])[] = [
  ["an Error carrying a secret", () => new Error(SECRET)],
  ["a string carrying a secret", () => SECRET],
  [
    "an object whose every reading throws",
    () => ({
      get message(): string {
        throw new Error("message");
      },
      get name(): string {
        throw new Error("name");
      },
      toString(): string {
        throw new Error("toString");
      },
    }),
  ],
  [
    "a proxy whose every trap throws",
    () =>
      new Proxy(
        {},
        new Proxy(
          {},
          {
            get: () => () => {
              throw new Error("trap");
            },
          },
        ),
      ),
  ],
  [
    "a revoked proxy",
    () => {
      const { proxy, revoke } = Proxy.revocable({}, {});
      revoke();
      return proxy;
    },
  ],
  ["an object with no prototype", () => Object.create(null) as object],
  ["undefined", () => undefined],
  ["null", () => null],
  ["a symbol", () => Symbol(SECRET)],
  ["a function", () => () => SECRET],
];

type Port =
  | "readIdentity"
  | "createSender"
  | "copy"
  | "openStore"
  | "now"
  | "clockMs"
  | "claim"
  | "list"
  | "record"
  | "send";

const CODE_OF_PORT: Readonly<Record<Port, string>> = {
  readIdentity: "DIGEST_SETTINGS_UNAVAILABLE",
  createSender: "DIGEST_MAIL_UNAVAILABLE",
  copy: "DIGEST_COMPOSE_FAILED",
  openStore: "DIGEST_STORE_UNAVAILABLE",
  now: "DIGEST_STORE_UNAVAILABLE",
  clockMs: "DIGEST_STORE_UNAVAILABLE",
  claim: "DIGEST_CLAIM_FAILED",
  list: "DIGEST_LIST_FAILED",
  record: "DIGEST_RECORD_FAILED",
  send: "DIGEST_SEND_FAILED",
};

type Misbehaviour = "throws-synchronously" | "rejects";

let sender: FakeMailSender;
let unhandled: unknown[];
const onUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};

beforeEach(() => {
  process.on("unhandledRejection", onUnhandled);
  unhandled = [];
  freshAccountWorld();
  freshSeenWorld();
  for (const { id } of [ACME, BETA]) freshSeenWorldOfOrganization(id);
  for (const { id } of [LEMNARIA, ACME, BETA]) {
    plantSeenKitchenIn(seenWorldOf(id), {
      revision: "6",
      customerName: `Customer of ${String(id)}`,
    });
  }
  sender = createFakeMailSender();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  process.off("unhandledRejection", onUnhandled);
  vi.restoreAllMocks();
});

function fail(
  how: Misbehaviour,
  thrown: () => unknown,
): never | Promise<never> {
  if (how === "throws-synchronously") throw thrown();
  return Promise.reject(thrown());
}

function brokenPorts(
  port: Port,
  how: Misbehaviour,
  thrown: () => unknown,
): StaffChangeDigestPorts {
  const world = seenWorldOf(BROKEN);
  const store: KitchenChangeStore = {
    ...world.port,
    claimDigestDay:
      port === "claim"
        ? () => fail(how, thrown)
        : (dayKey) => world.port.claimDigestDay(dayKey),
    listDigestEligible:
      port === "list"
        ? () => fail(how, thrown)
        : (now) => world.port.listDigestEligible(now),
    recordDigested:
      port === "record"
        ? () => fail(how, thrown)
        : (roundId, entries) => world.port.recordDigested(roundId, entries),
  };
  const failingSender: MailSender = {
    send:
      port === "send"
        ? () => fail(how, thrown)
        : (message) => sender.send(message),
  };
  const ports = digestPortsOf({
    organizationId: BROKEN,
    openStore: () => store,
    now: () => NIGHT,
    sender: failingSender,
  });
  return {
    ...ports,
    ...(port === "readIdentity"
      ? { readIdentity: () => fail(how, thrown) }
      : {}),
    ...(port === "createSender"
      ? { createSender: () => fail(how, thrown) as never }
      : {}),
    ...(port === "copy" ? { copy: () => fail(how, thrown) } : {}),
    ...(port === "openStore"
      ? { openStore: () => fail(how, thrown) as never }
      : {}),
    ...(port === "now" ? { now: () => fail(how, thrown) as never } : {}),
    ...(port === "clockMs"
      ? { clockMs: () => fail(how, thrown) as never }
      : {}),
  };
}

function healthyPortsOf(organization: OrganizationId): StaffChangeDigestPorts {
  return digestPortsOf({
    organizationId: organization,
    openStore: () => seenWorldOf(organization).port,
    now: () => NIGHT,
    sender,
  });
}

const PORTS: readonly Port[] = [
  "readIdentity",
  "createSender",
  "copy",
  "openStore",
  "now",
  "clockMs",
  "claim",
  "list",
  "record",
  "send",
];

/** `now` and `clockMs` answer a value, not a promise: a rejection is no way for them to fail. */
const SYNCHRONOUS_PORTS: readonly Port[] = ["now", "clockMs"];

const CASES = PORTS.flatMap((port) =>
  (["throws-synchronously", "rejects"] as const)
    .filter(
      (how) =>
        how === "throws-synchronously" || !SYNCHRONOUS_PORTS.includes(port),
    )
    .flatMap((how) =>
      HOSTILE_VALUES.map(
        ([valueName, thrown]) => [port, how, valueName, thrown] as const,
      ),
    ),
);

describe("a port that throws, rejects or throws what cannot be read", () => {
  it.each(CASES)(
    "%s %s %s: the organization fails by its step's code and nothing it threw, the others are sent",
    async (port, how, _valueName, thrown) => {
      const night = await runStaffChangeDigestForEveryManufacturer({
        ...UNBOUNDED_NIGHT,
        directory: new FakeOrganizationDirectory({
          organizations: [LEMNARIA, ACME, BETA],
          domains: [],
        }),
        portsOf: (organization) =>
          organization === BROKEN
            ? brokenPorts(port, how, thrown)
            : healthyPortsOf(organization),
      });
      await new Promise((resolve) => setTimeout(resolve, 0));

      const [first, second, third] = night.organizations;
      expect(first).toMatchObject({ status: "sent" });
      expect(third).toMatchObject({ status: "sent" });
      expect(second).toEqual({
        organizationId: BROKEN,
        status: "failed",
        errorCode: CODE_OF_PORT[port],
      });
      expect(DIGEST_FAILURE_CODES).toContain(CODE_OF_PORT[port]);
      expect(JSON.stringify(night)).not.toContain(SECRET);
      expect(night.status).toBe("failed");
      expect(unhandled).toEqual([]);
    },
  );

  it.each([
    ["null", () => null],
    ["an object with no kind", () => ({})],
    ["an unknown kind", () => ({ kind: "resolved-elsewhere" })],
    ["a resolved outcome with no identity", () => ({ kind: "resolved" })],
  ])(
    "an identity reader that answers %s: no day is claimed, nothing is sent for it, the others are sent",
    async (_name, answer) => {
      const night = await runStaffChangeDigestForEveryManufacturer({
        ...UNBOUNDED_NIGHT,
        directory: new FakeOrganizationDirectory({
          organizations: [LEMNARIA, ACME, BETA],
          domains: [],
        }),
        portsOf: (organization) =>
          organization === BROKEN
            ? {
                ...healthyPortsOf(organization),
                readIdentity: () => Promise.resolve(answer() as never),
              }
            : healthyPortsOf(organization),
      });

      expect(night.organizations[1]).toMatchObject({ status: "failed" });
      expect(night.organizations[0]).toMatchObject({ status: "sent" });
      expect(night.organizations[2]).toMatchObject({ status: "sent" });
      expect(seenWorldOf(BROKEN).store.heldRounds()).toEqual([]);
      expect(sender.sent).toHaveLength(2);
    },
  );

  it("fails the organization whose ports cannot even be made, and goes on", async () => {
    const night = await runStaffChangeDigestForEveryManufacturer({
      ...UNBOUNDED_NIGHT,
      directory: new FakeOrganizationDirectory({
        organizations: [LEMNARIA, ACME, BETA],
        domains: [],
      }),
      portsOf: (organization) => {
        if (organization === BROKEN) throw new Error(SECRET);
        return healthyPortsOf(organization);
      },
    });

    expect(night.organizations[1]).toEqual({
      organizationId: BROKEN,
      status: "failed",
      errorCode: "DIGEST_STORE_UNAVAILABLE",
    });
    expect(JSON.stringify(night)).not.toContain(SECRET);
    expect(sender.sent).toHaveLength(2);
  });
});
