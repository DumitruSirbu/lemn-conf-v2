import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { drainAfterTasks } from "../../../support/after-queue";
import {
  PUBLIC_ORIGIN,
  accountRequest,
  captureConsole,
  jsonOf,
  wireOf,
  type OrganizationAwareAccountWorld,
} from "../../../support/account-world";
import { serveRequestsFrom } from "../../../support/request-world";
import {
  HOST_OF_A,
  HOST_OF_B,
  ORGANIZATION_A,
  ORGANIZATION_B,
  accountRowsOf,
  aTokenValue,
  emptyTheMailbox,
  mailbox,
  plantClient,
  plantPendingEmailChange,
  plantUndoLink,
  worldOfAAndB,
  type PlantedClient,
} from "./two-organization-account-fixtures";

const flag = vi.hoisted(() => ({ on: false }));

vi.mock("@/account/profile/email-change-enabled", () => ({
  get EMAIL_CHANGE_ENABLED() {
    return flag.on;
  },
}));
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);
vi.mock("next/server", async (original) => {
  const queue = await import("../../../support/after-queue");
  return queue.nextServerModule(await original<typeof import("next/server")>());
});
vi.mock("@/lib/server/mail/create-customer-mail-sender", () =>
  import("./two-organization-account-fixtures").then((fixtures) =>
    fixtures.customerMailSenderOfMailbox(),
  ),
);
vi.mock("@/lib/server/account/breached-password", () => ({
  isBreachedPassword: () => Promise.resolve("not-breached" as const),
}));

const { POST: confirmChange } = await import(
  "@/app/api/account/email-change/confirm/route"
);
const { POST: revertChange } = await import(
  "@/app/api/account/email-change/revert/route"
);

/**
 * M18 W4b-11 (f) and (g), with the W4b-10 getter-honesty assertions for the two entry points. A and B share one
 * database; B's tokens are planted through B's stores, and the request goes to A's host. A is handed B's real
 * identifiers (the tokens, which are globally unique in the expand window), so each case asserts A's ordinary answer,
 * B's rows byte-identical, and no mail. The positive control is the same request on B's host. No still-global key is
 * planted in both organizations.
 */

const B_OWNER_ADDRESS = "b-owner@example.test";
const B_NEW_ADDRESS = "b-moved@example.test";
const NEW_PASSWORD = "a brand new passphrase 77";

let world: OrganizationAwareAccountWorld;
let ownerOfB: PlantedClient;

beforeEach(async () => {
  flag.on = true;
  world = worldOfAAndB();
  emptyTheMailbox();
  captureConsole();
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", PUBLIC_ORIGIN);
  ownerOfB = await plantClient(world, ORGANIZATION_B.id, B_OWNER_ADDRESS);
});

afterEach(() => {
  flag.on = false;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function confirmOn(host: string, token: string): Promise<Response> {
  serveRequestsFrom(host);
  return confirmChange(
    accountRequest("/api/account/email-change/confirm", {
      method: "POST",
      json: { token },
    }),
  );
}

function revertOn(host: string, token: string): Promise<Response> {
  serveRequestsFrom(host);
  return revertChange(
    accountRequest("/api/account/email-change/revert", {
      method: "POST",
      json: { token, newPassword: NEW_PASSWORD },
    }),
  );
}

function rowsOfB(): string {
  return accountRowsOf(world.storesOf(ORGANIZATION_B.id));
}

function rowsOfA(): string {
  return accountRowsOf(world.storesOf(ORGANIZATION_A.id));
}

async function mailSentAfterTheResponse(): Promise<number> {
  await drainAfterTasks();
  return mailbox.sender.sent.length;
}

describe("(f) the e-mail-change confirm link", () => {
  it("answers B's live token on A's host as it answers a token no one holds, leaves B byte-identical and sends no mail", async () => {
    const tokenOfB = await plantPendingEmailChange(
      world,
      ownerOfB,
      B_NEW_ADDRESS,
    );
    const rowsOfBBefore = rowsOfB();
    const rowsOfABefore = rowsOfA();
    const ordinary = await confirmOn(HOST_OF_A, aTokenValue());

    const answer = await confirmOn(HOST_OF_A, tokenOfB);

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({ status: "link-invalid" });
    expect(await wireOf(answer)).toBe(await wireOf(ordinary));
    expect(rowsOfB()).toBe(rowsOfBBefore);
    expect(rowsOfA()).toBe(rowsOfABefore);
    expect(await mailSentAfterTheResponse()).toBe(0);
  });

  it("asks A's account store for it and no other, and never asks the session store, since nothing changed", async () => {
    const tokenOfB = await plantPendingEmailChange(
      world,
      ownerOfB,
      B_NEW_ADDRESS,
    );

    await confirmOn(HOST_OF_A, tokenOfB);

    expect(world.asked.accounts).toEqual([ORGANIZATION_A.id]);
    expect(world.asked.sessions).toEqual([]);
  });

  describe("on B's host (the positive control)", () => {
    it("changes B's address, ends B's sessions and queues the undo link to the address B left", async () => {
      const tokenOfB = await plantPendingEmailChange(
        world,
        ownerOfB,
        B_NEW_ADDRESS,
      );
      const rowsOfBBefore = rowsOfB();

      const answer = await confirmOn(HOST_OF_B, tokenOfB);
      const sent = await mailSentAfterTheResponse();

      expect(answer.status).toBe(200);
      expect(await jsonOf(answer)).toEqual({ status: "email-changed" });
      expect(rowsOfB()).not.toBe(rowsOfBBefore);
      expect(
        await world
          .storesOf(ORGANIZATION_B.id)
          .accounts.findByNormalForm(B_NEW_ADDRESS),
      ).toMatchObject({ kind: "found", account: { id: ownerOfB.accountId } });
      expect(sent).toBe(1);
      expect(mailbox.sender.sent[0]?.recipient).toBe(B_OWNER_ADDRESS);
    });

    it("asks B's account store and B's session store, and no other", async () => {
      const tokenOfB = await plantPendingEmailChange(
        world,
        ownerOfB,
        B_NEW_ADDRESS,
      );

      await confirmOn(HOST_OF_B, tokenOfB);

      expect(new Set(world.asked.accounts)).toEqual(
        new Set([ORGANIZATION_B.id]),
      );
      expect(new Set(world.asked.sessions)).toEqual(
        new Set([ORGANIZATION_B.id]),
      );
    });
  });
});

describe("(f) the e-mail-change revert link", () => {
  it("answers B's live undo token on A's host as it answers a token no one holds, leaves B byte-identical and sends no mail", async () => {
    const undoOfB = await plantUndoLink(world, ownerOfB, B_NEW_ADDRESS);
    const rowsOfBBefore = rowsOfB();
    const rowsOfABefore = rowsOfA();
    const ordinary = await revertOn(HOST_OF_A, aTokenValue());

    const answer = await revertOn(HOST_OF_A, undoOfB.value);

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({ status: "link-invalid" });
    expect(await wireOf(answer)).toBe(await wireOf(ordinary));
    expect(rowsOfB()).toBe(rowsOfBBefore);
    expect(rowsOfA()).toBe(rowsOfABefore);
    expect(await mailSentAfterTheResponse()).toBe(0);
  });

  it("asks A's account store for it and no other, and never asks the session store, since nothing was reverted", async () => {
    const undoOfB = await plantUndoLink(world, ownerOfB, B_NEW_ADDRESS);

    await revertOn(HOST_OF_A, undoOfB.value);

    expect(new Set(world.asked.accounts)).toEqual(new Set([ORGANIZATION_A.id]));
    expect(world.asked.sessions).toEqual([]);
  });

  describe("on B's host (the positive control)", () => {
    it("restores B's address and password, and queues both notices", async () => {
      const undoOfB = await plantUndoLink(world, ownerOfB, B_NEW_ADDRESS);
      const rowsOfBBefore = rowsOfB();

      const answer = await revertOn(HOST_OF_B, undoOfB.value);
      const sent = await mailSentAfterTheResponse();

      expect(answer.status).toBe(200);
      expect(await jsonOf(answer)).toEqual({ status: "email-reverted" });
      expect(rowsOfB()).not.toBe(rowsOfBBefore);
      expect(
        await world
          .storesOf(ORGANIZATION_B.id)
          .accounts.findByNormalForm(B_OWNER_ADDRESS.toLowerCase()),
      ).toMatchObject({ kind: "found", account: { id: ownerOfB.accountId } });
      expect(sent).toBe(2);
    });

    it("asks B's account store and B's session store, and no other", async () => {
      const undoOfB = await plantUndoLink(world, ownerOfB, B_NEW_ADDRESS);

      await revertOn(HOST_OF_B, undoOfB.value);

      expect(new Set(world.asked.accounts)).toEqual(
        new Set([ORGANIZATION_B.id]),
      );
      expect(new Set(world.asked.sessions)).toEqual(
        new Set([ORGANIZATION_B.id]),
      );
    });
  });
});

describe("a revert whose acknowledgement was lost, on B's host", () => {
  it("is recovered by reading B's account store again, and is answered as the success it is", async () => {
    const undoOfB = await plantUndoLink(world, ownerOfB, B_NEW_ADDRESS);
    const accountsOfB = world.storesOf(ORGANIZATION_B.id).accounts;
    const revertInStore = accountsOfB.revertEmailChange.bind(accountsOfB);
    vi.spyOn(accountsOfB, "revertEmailChange").mockImplementation(
      async (request) => {
        await revertInStore(request);
        throw new Error("the acknowledgement was lost");
      },
    );

    const answer = await revertOn(HOST_OF_B, undoOfB.value);

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ status: "email-reverted" });
    expect(new Set(world.asked.accounts)).toEqual(new Set([ORGANIZATION_B.id]));
  });
});

describe("(g) B's undo link through the revert flow's lookup", () => {
  async function lookupAnsweredBy(
    host: string,
    owner: typeof ORGANIZATION_A,
    token: string,
  ): Promise<unknown> {
    const lookup = vi.spyOn(
      world.storesOf(owner.id).accounts,
      "findRevertAddress",
    );

    await revertOn(host, token);

    expect(lookup).toHaveBeenCalledTimes(1);
    return (await lookup.mock.results[0]?.value) as unknown;
  }

  it("is `none` in A, which the route asked, when the request is on A's host", async () => {
    const undoOfB = await plantUndoLink(world, ownerOfB, B_NEW_ADDRESS);

    const answered = await lookupAnsweredBy(
      HOST_OF_A,
      ORGANIZATION_A,
      undoOfB.value,
    );

    expect(answered).toEqual({ kind: "none" });
  });

  it("does not ask B's store at all from A's host", async () => {
    const undoOfB = await plantUndoLink(world, ownerOfB, B_NEW_ADDRESS);
    const lookupInB = vi.spyOn(
      world.storesOf(ORGANIZATION_B.id).accounts,
      "findRevertAddress",
    );

    await revertOn(HOST_OF_A, undoOfB.value);

    expect(lookupInB).not.toHaveBeenCalled();
  });

  it("finds the address in B, which the route asked, when the request is on B's host (the positive control)", async () => {
    const undoOfB = await plantUndoLink(world, ownerOfB, B_NEW_ADDRESS);

    const answered = await lookupAnsweredBy(
      HOST_OF_B,
      ORGANIZATION_B,
      undoOfB.value,
    );

    expect(answered).toMatchObject({
      kind: "found",
      accountId: ownerOfB.accountId,
      email: B_OWNER_ADDRESS,
    });
  });
});

describe("the expand window: an address another organization's account holds", () => {
  const ADDRESS_HELD_IN_B = B_OWNER_ADDRESS;

  // W8a owes the flip (M18 section 7, "The expand window"). On Neon before `0048` the confirm's update violates the
  // old global address key, the store answers `invalid` and the link reads "link invalid"; the spy stands for that,
  // as the register pin's `address-taken` does. W8a deletes the spy and turns this into `it`.
  it.fails(
    "confirms a change to an address B holds, because A's address space is A's alone",
    async () => {
      const ownerOfA = await plantClient(
        world,
        ORGANIZATION_A.id,
        "a-owner@example.test",
      );
      const tokenOfA = await plantPendingEmailChange(
        world,
        ownerOfA,
        ADDRESS_HELD_IN_B,
      );
      const rowsOfBBefore = rowsOfB();
      vi.spyOn(
        world.storesOf(ORGANIZATION_A.id).accounts,
        "confirmEmailChange",
      ).mockResolvedValue({ kind: "invalid" });

      const answer = await confirmOn(HOST_OF_A, tokenOfA);

      expect(answer.status).toBe(200);
      expect(await jsonOf(answer)).toEqual({ status: "email-changed" });
      expect(
        await world
          .storesOf(ORGANIZATION_A.id)
          .accounts.findByNormalForm(ADDRESS_HELD_IN_B.toLowerCase()),
      ).toMatchObject({ kind: "found", account: { id: ownerOfA.accountId } });
      expect(rowsOfB()).toBe(rowsOfBBefore);
    },
  );
});
