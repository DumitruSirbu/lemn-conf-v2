import type { KitchenChangeStore } from "@lemnaria/persistence";
import { beforeEach, describe, expect, it } from "vitest";

import {
  createFakeMailSender,
  type FakeMailSender,
} from "@/lib/server/mail/fake-mail-sender";
import { DEPLOYMENT_SHOP_ADDRESSING } from "@/lib/server/mail/mail-identity";
import type { MailIdentityOutcome } from "@/lib/server/organization/organization-mail-identity";
import {
  DIGEST_SEND_RESERVE_MS,
  runStaffChangeDigest,
  type DigestWordsRequest,
  type StaffChangeDigestPorts,
} from "@/lib/server/staff/run-staff-change-digest";

import { freshAccountWorld } from "../../../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  DIGEST_TEST_ORIGIN,
  digestPortsOf,
  lemnariaIdentity,
  resolvedOutcomeOf,
  usableNameOf,
} from "../../../support/staff-digest-ports";
import {
  currentSeenWorld,
  freshSeenWorld,
  plantSeenKitchen,
} from "../../../support/staff-seen-world";

/**
 * What the digest does with the identity it reads before it claims the day: which organizations are not
 * mailed and why, the order in which the reasons are reported, and that nothing of the day is used up for any of them.
 */
const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
const NEXT_DAY_INSTANT = new Date("2026-10-21T05:00:00.000Z");
const OWN_ADDRESS = {
  recipient: { kind: "address", address: "desk@shop.example" },
  identity: {
    kind: "organization",
    displayName: usableNameOf("Shop"),
    replyTo: "desk@shop.example",
  },
} as const;
const NO_ADDRESS = {
  recipient: { kind: "none" },
  identity: { kind: "deployment" },
} as const;
const NO_ORIGIN = { status: "none", reason: "no-origin" } as const;
const DEPLOYMENT_ORIGIN_UNSET = {
  status: "none",
  reason: "deployment-origin-unset",
} as const;

let sender: FakeMailSender;
let storeCalls: string[];
let now: Date;
let clockMs: number;

beforeEach(() => {
  freshAccountWorld();
  freshSeenWorld();
  sender = createFakeMailSender();
  storeCalls = [];
  now = RUN_INSTANT;
  clockMs = 1_000_000;
});

function tracedStore(delayClaimByMs = 0): KitchenChangeStore {
  const port = currentSeenWorld().port;
  return {
    ...port,
    claimDigestDay: (dayKey) => {
      storeCalls.push("claim");
      clockMs += delayClaimByMs;
      return port.claimDigestDay(dayKey);
    },
    listDigestEligible: (at) => {
      storeCalls.push("list");
      return port.listDigestEligible(at);
    },
    recordDigested: (roundId, entries) => {
      storeCalls.push("record");
      return port.recordDigested(roundId, entries);
    },
  };
}

function portsOver(
  overrides: Partial<StaffChangeDigestPorts> = {},
  store: KitchenChangeStore = tracedStore(),
): StaffChangeDigestPorts {
  return digestPortsOf(
    {
      organizationId: LEMNARIA_ORGANIZATION_ID,
      openStore: () => store,
      now: () => now,
      sender,
    },
    { clockMs: () => clockMs, ...overrides },
  );
}

function identityAnswering(outcome: MailIdentityOutcome) {
  return { readIdentity: () => Promise.resolve(outcome) };
}

describe("the digest reads the organization's identity before it claims the day", () => {
  beforeEach(() => {
    plantSeenKitchen({ revision: "6", customerName: "Ana Popescu" });
  });

  it.each<[string, MailIdentityOutcome, object]>([
    [
      "the directory cannot be asked about it",
      { kind: "unreadable", reason: "directory-unavailable" },
      { status: "failed", errorCode: "DIGEST_DIRECTORY_UNAVAILABLE" },
    ],
    [
      "its settings cannot be read",
      { kind: "unreadable", reason: "settings-unreadable" },
      { status: "failed", errorCode: "DIGEST_SETTINGS_UNAVAILABLE" },
    ],
    [
      "its name cannot stand as a sender's",
      {
        kind: "refused",
        reason: "display-name-unusable",
        addressing: NO_ADDRESS,
      },
      { status: "unaddressed", reason: "display-name-unusable" },
    ],
    [
      "it has no address",
      resolvedOutcomeOf(lemnariaIdentity({ addressing: NO_ADDRESS })),
      { status: "unaddressed", reason: "no-recipient" },
    ],
    [
      "it has neither an address nor an origin: the missing address is reported first",
      resolvedOutcomeOf(
        lemnariaIdentity({ addressing: NO_ADDRESS, origin: NO_ORIGIN }),
      ),
      { status: "unaddressed", reason: "no-recipient" },
    ],
    [
      "it has an address and no origin of its own",
      resolvedOutcomeOf(
        lemnariaIdentity({ addressing: OWN_ADDRESS, origin: NO_ORIGIN }),
      ),
      { status: "unaddressed", reason: "no-origin" },
    ],
    [
      "it has an address and a canonical host that cannot be made an origin",
      resolvedOutcomeOf(
        lemnariaIdentity({
          addressing: OWN_ADDRESS,
          origin: { status: "none", reason: "origin-unusable" },
        }),
      ),
      { status: "unaddressed", reason: "origin-unusable" },
    ],
    [
      "it uses the deployment's origin and the deployment has none",
      resolvedOutcomeOf(lemnariaIdentity({ origin: DEPLOYMENT_ORIGIN_UNSET })),
      { status: "failed", errorCode: "DIGEST_ORIGIN_UNAVAILABLE" },
    ],
  ])(
    "claims nothing, lists nothing and sends nothing when %s",
    async (_case, identity, expected) => {
      const outcome = await runStaffChangeDigest(
        portsOver(identityAnswering(identity)),
      );

      expect(outcome).toEqual(expected);
      expect(storeCalls).toEqual([]);
      expect(sender.sent).toEqual([]);
    },
  );

  it("answers a code, not a rejection, when the identity cannot be read at all", async () => {
    const outcome = await runStaffChangeDigest(
      portsOver({
        readIdentity: () => {
          throw new Error("the reader threw");
        },
      }),
    );

    expect(outcome).toEqual({
      status: "failed",
      errorCode: "DIGEST_SETTINGS_UNAVAILABLE",
    });
    expect(storeCalls).toEqual([]);
  });

  it("reports the unconfigured mail before the deployment's missing origin, as it always has", async () => {
    const outcome = await runStaffChangeDigest(
      portsOver({
        ...identityAnswering(
          resolvedOutcomeOf(
            lemnariaIdentity({ origin: DEPLOYMENT_ORIGIN_UNSET }),
          ),
        ),
        createSender: () => ({ kind: "unavailable", variables: [] }),
      }),
    );

    expect(outcome).toEqual({
      status: "failed",
      errorCode: "DIGEST_MAIL_UNAVAILABLE",
    });
    expect(storeCalls).toEqual([]);
  });

  it("builds the sender from the identity's own addressing and writes the words in its default language under its name", async () => {
    const addressings: unknown[] = [];
    const wordsRequests: DigestWordsRequest[] = [];
    const unmodified = portsOver();
    const identity = lemnariaIdentity({
      addressing: OWN_ADDRESS,
      locales: { locales: ["ro", "ru"], defaultLocale: "ru" },
      displayName: usableNameOf("Shop"),
      origin: { status: "origin", origin: DIGEST_TEST_ORIGIN },
    });

    const outcome = await runStaffChangeDigest({
      ...unmodified,
      ...identityAnswering(resolvedOutcomeOf(identity)),
      createSender: (addressing) => {
        addressings.push(addressing);
        return { kind: "sender", sender };
      },
      copy: (request) => {
        wordsRequests.push(request);
        return unmodified.copy(request);
      },
    });

    expect(outcome).toEqual({ status: "sent", kitchenCount: 1 });
    expect(addressings).toEqual([OWN_ADDRESS]);
    expect(addressings[0]).not.toBe(DEPLOYMENT_SHOP_ADDRESSING);
    expect(wordsRequests).toEqual([
      { locale: "ru", displayName: usableNameOf("Shop") },
    ]);
    const [mail] = sender.sent;
    expect(mail?.text).toContain(`${DIGEST_TEST_ORIGIN}/ru/staff/kitchens/`);
    expect(mail?.html).toContain('<html lang="ru"');
  });
});

describe("the digest's send reserve (D12)", () => {
  const BUDGET_MS = 45_000;

  beforeEach(() => {
    plantSeenKitchen({ revision: "6", customerName: "Ana Popescu" });
  });

  it("starts no send when the claim answers late and less than the reserve is left, records nothing, and leaves the kitchens for the next day", async () => {
    const lateByMs = 35_000;
    const store = tracedStore(lateByMs);

    const late = await runStaffChangeDigest(portsOver({}, store));

    expect(late).toEqual({ status: "failed", errorCode: "DIGEST_TIMED_OUT" });
    expect(sender.sent).toEqual([]);
    expect(storeCalls).toEqual(["claim", "list"]);
    expect(currentSeenWorld().store.heldRounds()).toHaveLength(1);
    expect(currentSeenWorld().store.heldDigestEntries()).toEqual([]);

    now = NEXT_DAY_INSTANT;
    const nextDay = await runStaffChangeDigest(portsOver());
    expect(nextDay).toEqual({ status: "sent", kitchenCount: 1 });
  });

  it.each([
    ["exactly the reserve is left", BUDGET_MS - DIGEST_SEND_RESERVE_MS, true],
    [
      "a millisecond less than the reserve is left",
      BUDGET_MS - DIGEST_SEND_RESERVE_MS + 1,
      false,
    ],
    ["the whole budget has passed", BUDGET_MS + 1, false],
  ])(
    "with the claim answering when %s, a send is made: %s",
    async (_case, elapsedMs, isSent) => {
      const outcome = await runStaffChangeDigest(
        portsOver({}, tracedStore(elapsedMs)),
      );

      expect(sender.sent).toHaveLength(isSent ? 1 : 0);
      expect(outcome).toEqual(
        isSent
          ? { status: "sent", kitchenCount: 1 }
          : { status: "failed", errorCode: "DIGEST_TIMED_OUT" },
      );
    },
  );
});
