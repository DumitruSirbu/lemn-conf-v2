import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import type { AccountStore } from "../../src/account-store.js";

export type Side = "a" | "b";

/** The six methods of the e-mail change, which are all this contract asks of an account store. */
export type EmailChangeOperations = Pick<
  AccountStore,
  | "issueEmailChangeToken"
  | "retireEmailChangeTokens"
  | "confirmEmailChange"
  | "revertEmailChange"
  | "findRevertAddress"
  | "isAddressReserved"
>;

export interface PlantedAccount {
  readonly accountId: string;
  readonly email: string;
  readonly passwordHash: string;
}

/** What one arm (the fake, or the database) provides: two organizations over one database. */
export interface EmailChangeWorld {
  operations(side: Side): EmailChangeOperations;
  /** A verified account of `side` holding `email`, with whatever else a verified account has on this arm. */
  plantAccount(side: Side, email: string): Promise<PlantedAccount>;
  /** Every account and token row `side` holds, one text each, ordered: equal texts mean byte-identical rows. */
  snapshot(side: Side): Promise<readonly string[]>;
  /** The organization the row under `tokenHash` belongs to, whichever organization holds it. */
  organizationOfToken(tokenHash: string): Promise<Side | undefined>;
  /** What a confirmation raises when the undo-link hash it names is already held: the key violation, not `invalid`. */
  readonly heldRevertHashFailure: new (...args: never[]) => Error;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const HASH_BYTES = 32;
const RUN_BYTES = 4;

const runMarker = randomBytes(RUN_BYTES).toString("hex");
let counter = 0;

function anAddress(label: string): string {
  counter += 1;
  return `${label}-${runMarker}-${String(counter)}@example.invalid`;
}

function aHash(): string {
  return randomBytes(HASH_BYTES).toString("hex");
}

function inADay(): Date {
  return new Date(Date.now() + ONE_DAY_MS);
}

/** An undo link the caller mints once, as the route does. */
function aRevertLink() {
  return { revertTokenHash: aHash(), revertExpiresAt: inADay() };
}

async function issueChange(
  operations: EmailChangeOperations,
  account: PlantedAccount,
  newEmail: string,
  tokenHash = aHash(),
): Promise<string> {
  const outcome = await operations.issueEmailChangeToken({
    accountId: account.accountId,
    verifiedPasswordHash: account.passwordHash,
    newEmail,
    newEmailNormalForm: newEmail,
    tokenHash,
    expiresAt: inADay(),
  });
  if (outcome.kind !== "issued") throw new Error("the token was not issued");
  return tokenHash;
}

/** The account changes its address; the undo link it leaves behind names the address it held. */
async function moveTo(
  operations: EmailChangeOperations,
  account: PlantedAccount,
  newEmail: string,
): Promise<string> {
  const tokenHash = await issueChange(operations, account, newEmail);
  const link = aRevertLink();
  const outcome = await operations.confirmEmailChange({ tokenHash, ...link });
  if (outcome.kind !== "changed") throw new Error("the change was refused");
  return link.revertTokenHash;
}

/** What organization B holds: an account that left `reservedAddress` (so no account holds it and B's undo link names it). */
interface PlantedB {
  readonly mover: PlantedAccount;
  readonly bystander: PlantedAccount;
  readonly reservedAddress: string;
  readonly revertHash: string;
  readonly pendingHash: string;
}

async function plantB(world: EmailChangeWorld): Promise<PlantedB> {
  const operations = world.operations("b");
  const reservedAddress = anAddress("b-reserved");
  const mover = await world.plantAccount("b", reservedAddress);
  const bystander = await world.plantAccount("b", anAddress("b-bystander"));
  const revertHash = await moveTo(operations, mover, anAddress("b-moved"));
  const pendingHash = await issueChange(
    operations,
    mover,
    anAddress("b-pending"),
  );
  return { mover, bystander, reservedAddress, revertHash, pendingHash };
}

/**
 * Two organizations over one database, and the e-mail change of one of them (W4b-4, W4b-5, W4b-6). Organization B is
 * planted first, with an undo link that reserves an address no account holds, so a predicate that reads the whole table
 * would answer A differently. A is then handed B's real account id, token hashes and reserved address, and every answer
 * must be the ordinary one, with B's rows byte-identical and every row A writes carrying A's organization. No case
 * plants B with a value of a global key that A also uses (M18 section 7, the expand window).
 */
export function describeEmailChangeTwoOrganizationContract(
  arm: string,
  newWorld: () => Promise<EmailChangeWorld>,
): void {
  describe(`${arm}: the e-mail change under two organizations`, () => {
    it("plants a B that the later cases can tell from nothing: its rows are there and its reservation bites inside B", async () => {
      const world = await newWorld();
      const b = await plantB(world);

      expect((await world.snapshot("b")).length).toBeGreaterThanOrEqual(4);
      const insideB = world.operations("b");
      expect(
        await insideB.isAddressReserved({
          emailNormalForm: b.reservedAddress,
          exceptAccountId: b.bystander.accountId,
        }),
      ).toBe(true);
      const bystanderToken = await issueChange(
        insideB,
        b.bystander,
        b.reservedAddress,
      );
      expect(
        await insideB.confirmEmailChange({
          tokenHash: bystanderToken,
          ...aRevertLink(),
        }),
      ).toEqual({ kind: "invalid" });
    });

    it("lets A change to an address B's undo link reserves, and leaves B byte-identical", async () => {
      const world = await newWorld();
      const b = await plantB(world);
      const a = await world.plantAccount("a", anAddress("a-holder"));
      const operations = world.operations("a");
      const heldByB = await world.snapshot("b");

      const tokenHash = await issueChange(operations, a, b.reservedAddress);
      const link = aRevertLink();
      const outcome = await operations.confirmEmailChange({
        tokenHash,
        ...link,
      });

      expect(outcome).toMatchObject({
        kind: "changed",
        accountId: a.accountId,
      });
      expect(await world.snapshot("b")).toEqual(heldByB);
      expect(await world.organizationOfToken(tokenHash)).toBe("a");
      expect(await world.organizationOfToken(link.revertTokenHash)).toBe("a");
    });

    it("answers A that B's reserved address is not reserved against it", async () => {
      const world = await newWorld();
      const b = await plantB(world);
      const a = await world.plantAccount("a", anAddress("a-holder"));

      expect(
        await world.operations("a").isAddressReserved({
          emailNormalForm: b.reservedAddress,
          exceptAccountId: a.accountId,
        }),
      ).toBe(false);
    });

    it("finds and spends A's undo link to an address B's undo link also names, and leaves B byte-identical", async () => {
      const world = await newWorld();
      const b = await plantB(world);
      const heldByB = await world.snapshot("b");
      const operations = world.operations("a");
      // B's account left this address, so no account holds it: A may hold it now.
      const a = await world.plantAccount("a", b.reservedAddress);
      const revertHash = await moveTo(operations, a, anAddress("a-moved"));

      const found = await operations.findRevertAddress(revertHash);
      const reverted = await operations.revertEmailChange({
        tokenHash: revertHash,
        passwordHash: a.passwordHash,
      });

      expect(found).toEqual({
        kind: "found",
        accountId: a.accountId,
        email: b.reservedAddress,
      });
      expect(reverted).toMatchObject({
        kind: "reverted",
        accountId: a.accountId,
        email: b.reservedAddress,
      });
      expect(await world.snapshot("b")).toEqual(heldByB);
    });

    describe("handed B's identifiers", () => {
      async function plantBoth() {
        const world = await newWorld();
        const b = await plantB(world);
        const a = await world.plantAccount("a", anAddress("a-holder"));
        return { world, b, a, heldByB: await world.snapshot("b") };
      }

      it("refuses to issue a token for B's account", async () => {
        const { world, b, heldByB } = await plantBoth();
        const tokenHash = aHash();

        const outcome = await world.operations("a").issueEmailChangeToken({
          accountId: b.bystander.accountId,
          verifiedPasswordHash: b.bystander.passwordHash,
          newEmail: anAddress("a-wants"),
          newEmailNormalForm: anAddress("a-wants"),
          tokenHash,
          expiresAt: inADay(),
        });

        expect(outcome).toEqual({ kind: "refused" });
        expect(await world.organizationOfToken(tokenHash)).toBeUndefined();
        expect(await world.snapshot("b")).toEqual(heldByB);
      });

      it("refuses to issue A's token under the hash B's token holds (the key is global), and leaves B's row as it was", async () => {
        const { world, b, a, heldByB } = await plantBoth();

        const outcome = await world.operations("a").issueEmailChangeToken({
          accountId: a.accountId,
          verifiedPasswordHash: a.passwordHash,
          newEmail: anAddress("a-wants"),
          newEmailNormalForm: anAddress("a-wants"),
          tokenHash: b.pendingHash,
          expiresAt: inADay(),
        });

        expect(outcome).toEqual({ kind: "refused" });
        expect(await world.organizationOfToken(b.pendingHash)).toBe("b");
        expect(await world.snapshot("b")).toEqual(heldByB);
      });

      it("retires none of B's tokens", async () => {
        const { world, b, heldByB } = await plantBoth();

        await world.operations("a").retireEmailChangeTokens(b.mover.accountId);

        expect(await world.snapshot("b")).toEqual(heldByB);
      });

      it("answers invalid to B's pending change token, and to B's undo link, and none to its lookup", async () => {
        const { world, b, heldByB } = await plantBoth();
        const operations = world.operations("a");

        const confirmed = await operations.confirmEmailChange({
          tokenHash: b.pendingHash,
          ...aRevertLink(),
        });
        const reverted = await operations.revertEmailChange({
          tokenHash: b.revertHash,
          passwordHash: b.mover.passwordHash,
        });
        const found = await operations.findRevertAddress(b.revertHash);

        expect(confirmed).toEqual({ kind: "invalid" });
        expect(reverted).toEqual({ kind: "invalid" });
        expect(found).toEqual({ kind: "none" });
        expect(await world.snapshot("b")).toEqual(heldByB);
      });

      it("raises the key violation, and consumes nothing of A's, when A's confirmation names an undo-link hash B holds", async () => {
        const { world, b, a, heldByB } = await plantBoth();
        const operations = world.operations("a");
        const tokenHash = await issueChange(
          operations,
          a,
          anAddress("a-wants"),
        );
        const heldByA = await world.snapshot("a");

        await expect(
          operations.confirmEmailChange({
            tokenHash,
            revertTokenHash: b.revertHash,
            revertExpiresAt: inADay(),
          }),
        ).rejects.toBeInstanceOf(world.heldRevertHashFailure);

        expect(await world.snapshot("a")).toEqual(heldByA);
        expect(await world.snapshot("b")).toEqual(heldByB);
        expect(await world.organizationOfToken(b.revertHash)).toBe("b");
        expect(
          await operations.confirmEmailChange({ tokenHash, ...aRevertLink() }),
        ).toMatchObject({ kind: "changed", accountId: a.accountId });
      });
    });
  });
}
