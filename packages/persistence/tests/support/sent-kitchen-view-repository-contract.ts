import { randomBytes } from "node:crypto";

import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
  canonicalSerializeDesign,
} from "@lemnaria/configurator-domain";
import type { Design } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import type { OrganizationId } from "../../src/organization-directory.js";
import { SentKitchenViewRepositoryError } from "../../src/sent-kitchen-view-repository.js";
import type {
  SentKitchenViewRepository,
  SentKitchenViewToRecord,
} from "../../src/sent-kitchen-view-repository.js";
import { rejectionOf } from "./rejection-of.js";

export interface SentKitchenViewRepositoryContractSubject {
  readonly createRepository: () => SentKitchenViewRepository;
  /** A client request id the repository's reference accepts: a stored request for the Neon one. */
  readonly newStoredClientRequestId: () => Promise<string>;
}

/** Its own value, so a repository that answered the first kitchen for the second, or the reverse, would show. */
export const ANOTHER_KITCHEN: Design = {
  ...KITCHEN_L_DESIGN,
  presetId: "sent-kitchen-view-contract-another",
};

/** A random digest's shape, never reused: a collision with a row of another run is the hash space's, 2^-256. */
export function newTokenHash(): string {
  return randomBytes(32).toString("hex");
}

export function aViewOf(
  clientRequestId: string,
  design: Design = KITCHEN_L_DESIGN,
): SentKitchenViewToRecord {
  return {
    tokenHash: newTokenHash(),
    clientRequestId,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    document: canonicalSerializeDesign(design),
  };
}

/** A shape the shared check refuses, one part at a time, each beside an otherwise valid view. */
export const REFUSED_VIEWS: readonly (readonly [
  string,
  Partial<Record<keyof SentKitchenViewToRecord, unknown>>,
])[] = [
  ["a token hash that is not a digest", { tokenHash: "not-a-digest" }],
  ["an upper-case token hash", { tokenHash: "A".repeat(64) }],
  ["an empty token hash", { tokenHash: "" }],
  [
    "a client request id with a space",
    { clientRequestId: "a request id 0001" },
  ],
  ["a client request id of 15 characters", { clientRequestId: "a".repeat(15) }],
  ["a client request id of 65 characters", { clientRequestId: "a".repeat(65) }],
  ["schema version 0", { schemaVersion: 0 }],
  [
    "a schema version past the current one",
    { schemaVersion: CURRENT_SCHEMA_VERSION + 1 },
  ],
  ["a fractional schema version", { schemaVersion: 1.5 }],
  [
    "a schema version given as text",
    { schemaVersion: String(CURRENT_SCHEMA_VERSION) },
  ],
  ["a document that is not JSON", { document: "{not json" }],
  ["a document that is a JSON list", { document: "[]" }],
  ["a document that is JSON null", { document: "null" }],
  ["a document encoded twice", { document: JSON.stringify("{}") }],
  ["a document holding a NUL", { document: '{"a":"\u0000"}' }],
  ["a document given as an object", { document: {} }],
];

/** One behaviour for both repositories: what the Neon one does on the live test database, the fake does in memory. */
export function describeSentKitchenViewRepositoryContract({
  createRepository,
  newStoredClientRequestId,
}: SentKitchenViewRepositoryContractSubject): void {
  describe("the sent kitchen view repository contract", () => {
    it("loads the kitchen a recorded view holds", async () => {
      const repository = createRepository();
      const view = aViewOf(await newStoredClientRequestId());

      expect(await repository.record(view)).toBe("recorded");

      expect(await repository.load(view.tokenHash)).toEqual({
        kind: "found",
        design: KITCHEN_L_DESIGN,
      });
    });

    it("answers none for a hash no view was recorded under", async () => {
      expect(await createRepository().load(newTokenHash())).toEqual({
        kind: "none",
      });
    });

    it("answers none for a hash of the wrong shape, rather than refusing it", async () => {
      expect(await createRepository().load("not-a-digest")).toEqual({
        kind: "none",
      });
    });

    it("answers recorded again for the same hash and request, and keeps the first copy", async () => {
      const repository = createRepository();
      const first = aViewOf(await newStoredClientRequestId());
      await repository.record(first);

      const again = await repository.record({
        ...first,
        document: canonicalSerializeDesign(ANOTHER_KITCHEN),
      });

      expect(again).toBe("recorded");
      expect(await repository.load(first.tokenHash)).toEqual({
        kind: "found",
        design: KITCHEN_L_DESIGN,
      });
    });

    it("answers taken for a hash another request holds, and leaves that request's copy as it was", async () => {
      const repository = createRepository();
      const held = aViewOf(await newStoredClientRequestId());
      await repository.record(held);

      const outcome = await repository.record({
        ...aViewOf(await newStoredClientRequestId(), ANOTHER_KITCHEN),
        tokenHash: held.tokenHash,
      });

      expect(outcome).toBe("taken");
      expect(await repository.load(held.tokenHash)).toEqual({
        kind: "found",
        design: KITCHEN_L_DESIGN,
      });
    });

    it("keeps each of two links minted for one request, each opening its own copy", async () => {
      const repository = createRepository();
      const clientRequestId = await newStoredClientRequestId();
      const first = aViewOf(clientRequestId);
      const second = aViewOf(clientRequestId, ANOTHER_KITCHEN);

      await repository.record(first);
      await repository.record(second);

      expect(await repository.load(first.tokenHash)).toEqual({
        kind: "found",
        design: KITCHEN_L_DESIGN,
      });
      expect(await repository.load(second.tokenHash)).toEqual({
        kind: "found",
        design: ANOTHER_KITCHEN,
      });
    });

    it.each(REFUSED_VIEWS)(
      "refuses %s with its own refusal, not the repository error, and stores nothing",
      async (_label, change) => {
        const repository = createRepository();
        const view = {
          ...aViewOf(await newStoredClientRequestId()),
          ...change,
        } as SentKitchenViewToRecord;

        const refusal = await rejectionOf(repository.record(view));

        expect(refusal).toBeInstanceOf(Error);
        expect(refusal).not.toBeInstanceOf(SentKitchenViewRepositoryError);
        expect((refusal as Error).message).toMatch(
          /^Refusing to record a sent kitchen view: /,
        );
        if (typeof view.tokenHash === "string") {
          expect(await repository.load(view.tokenHash)).toEqual({
            kind: "none",
          });
        }
      },
    );

    it("refuses a view that is not an object", async () => {
      const refusal = await rejectionOf(
        createRepository().record(null as unknown as SentKitchenViewToRecord),
      );

      expect(refusal).not.toBeInstanceOf(SentKitchenViewRepositoryError);
      expect((refusal as Error).message).toMatch(/the view must be an object/);
    });
  });
}

/** A `contact_submission_views` row as the owner credential reads it, whichever organization stamped it. */
export interface RawViewRow {
  readonly organizationId: number;
  readonly clientRequestId: string;
  readonly schemaVersion: number;
  readonly document: unknown;
  readonly isRevoked: boolean;
  /** The server's clock for the row; absent where the arm has none. Two reads are equal exactly when nothing wrote it. */
  readonly createdAt: string | undefined;
}

/**
 * What A's repository answers when it names a token hash B holds together with B's own request id (A-13). The Neon
 * statement's arbiter skips the row before the reference to the request is checked, so it answers `taken`; the fake
 * checks the request first and refuses it as the repository error.
 */
export type HashOfBNamingBsRequest = "is-taken" | "is-refused";

/** Two repositories, A's and B's, over one database. */
export interface SentKitchenViewWorld {
  readonly organizationOfA: OrganizationId;
  readonly organizationOfB: OrganizationId;
  readonly repositoryOfA: SentKitchenViewRepository;
  readonly repositoryOfB: SentKitchenViewRepository;
  /** A client request id the reference accepts for that organization: a request stamped with it, for the Neon arm. */
  readonly newStoredClientRequestIdOf: (
    organization: "a" | "b",
  ) => Promise<string>;
  /** The row under `tokenHash`, whichever organization holds it. */
  readonly rawViewRow: (tokenHash: string) => Promise<RawViewRow | undefined>;
  /** B's request's whole row as the owner reads it; absent for the fake, which holds no requests. */
  readonly rawRequestRow?: (clientRequestId: string) => Promise<unknown>;
  readonly hashOfBNamingBsRequest: HashOfBNamingBsRequest;
  /** The SQLSTATE the repository error carries as its cause when A names B's request (R7): `"23503"` on Neon, none
   *  for the fake, which refuses before it reaches a database. */
  readonly refusedRequestCauseCode: string | undefined;
}

/** The row's own bytes: asserted held (never an empty set) and handed back for a later read to be compared with. */
async function heldRowOf(
  world: SentKitchenViewWorld,
  tokenHash: string,
): Promise<RawViewRow> {
  const row = await world.rawViewRow(tokenHash);
  if (row === undefined) throw new Error("the planted row is not held");
  return row;
}

/**
 * F-1 and the F-8 analogue (M18 W4a plan R5, R7; criteria A-13 and A-14) for both repositories: a repository bound to A
 * never reads, answers from or changes a row stamped B. The token hash is a global key (ADR 0197 decision 10), so B's
 * row is planted under a hash A then names (the case that fails only if the read-back drops its organization filter),
 * and a request id of B's is named from A: the reference to the request is `(organization, request id)` since `0052`,
 * so both repositories refuse it and store nothing (R7).
 */
export function describeSentKitchenViewRepositoryOfTwoOrganizations(
  newWorld: () => Promise<SentKitchenViewWorld>,
): void {
  describe("the sent kitchen view repository, bound to one of two organizations", () => {
    it("opens each organization's views for it alone, and stamps each row with its own organization", async () => {
      const world = await newWorld();
      const ofA = aViewOf(await world.newStoredClientRequestIdOf("a"));
      const ofB = aViewOf(
        await world.newStoredClientRequestIdOf("b"),
        ANOTHER_KITCHEN,
      );

      expect(await world.repositoryOfA.record(ofA)).toBe("recorded");
      expect(await world.repositoryOfB.record(ofB)).toBe("recorded");

      expect((await heldRowOf(world, ofA.tokenHash)).organizationId).toBe(
        world.organizationOfA,
      );
      expect((await heldRowOf(world, ofB.tokenHash)).organizationId).toBe(
        world.organizationOfB,
      );
      expect(await world.repositoryOfA.load(ofA.tokenHash)).toEqual({
        kind: "found",
        design: KITCHEN_L_DESIGN,
      });
      expect(await world.repositoryOfB.load(ofB.tokenHash)).toEqual({
        kind: "found",
        design: ANOTHER_KITCHEN,
      });
      expect(await world.repositoryOfA.load(ofB.tokenHash)).toEqual({
        kind: "none",
      });
      expect(await world.repositoryOfB.load(ofA.tokenHash)).toEqual({
        kind: "none",
      });
    });

    it("leaves B's rows byte-identical across every write A makes", async () => {
      const world = await newWorld();
      const ofB = aViewOf(
        await world.newStoredClientRequestIdOf("b"),
        ANOTHER_KITCHEN,
      );
      await world.repositoryOfB.record(ofB);
      const before = await heldRowOf(world, ofB.tokenHash);

      await world.repositoryOfA.record(
        aViewOf(await world.newStoredClientRequestIdOf("a")),
      );
      await world.repositoryOfA.record(
        aViewOf(await world.newStoredClientRequestIdOf("a")),
      );

      expect(await world.rawViewRow(ofB.tokenHash)).toEqual(before);
    });

    it("answers taken for a hash B holds, opens nothing for A, and leaves B's row as it was", async () => {
      const world = await newWorld();
      const heldByB = aViewOf(
        await world.newStoredClientRequestIdOf("b"),
        ANOTHER_KITCHEN,
      );
      await world.repositoryOfB.record(heldByB);
      const before = await heldRowOf(world, heldByB.tokenHash);

      const outcome = await world.repositoryOfA.record({
        ...aViewOf(await world.newStoredClientRequestIdOf("a")),
        tokenHash: heldByB.tokenHash,
      });

      expect(outcome).toBe("taken");
      expect(await world.repositoryOfA.load(heldByB.tokenHash)).toEqual({
        kind: "none",
      });
      expect(await world.rawViewRow(heldByB.tokenHash)).toEqual(before);
      expect(await world.repositoryOfB.load(heldByB.tokenHash)).toEqual({
        kind: "found",
        design: ANOTHER_KITCHEN,
      });
    });

    describe("naming B's own request id, which A's reference is or is not given", () => {
      async function aHashHeldByBUnderItsRequest() {
        const world = await newWorld();
        const requestOfB = await world.newStoredClientRequestIdOf("b");
        const heldByB = aViewOf(requestOfB, ANOTHER_KITCHEN);
        await world.repositoryOfB.record(heldByB);
        return {
          world,
          requestOfB,
          heldByB,
          viewBefore: await heldRowOf(world, heldByB.tokenHash),
          requestBefore: await world.rawRequestRow?.(requestOfB),
        };
      }

      it("answers taken for B's hash with B's exact request where the arbiter fires before the reference, or refuses the request, as the arm does (A-13)", async () => {
        const { world, requestOfB, heldByB, viewBefore } =
          await aHashHeldByBUnderItsRequest();

        const outcome = await rejectionOrValueOf(
          world.repositoryOfA.record({
            ...aViewOf(requestOfB),
            tokenHash: heldByB.tokenHash,
          }),
        );

        if (world.hashOfBNamingBsRequest === "is-taken") {
          expect(outcome).toBe("taken");
        } else {
          expect(outcome).toBeInstanceOf(SentKitchenViewRepositoryError);
        }
        expect(await world.repositoryOfA.load(heldByB.tokenHash)).toEqual({
          kind: "none",
        });
        expect(await world.rawViewRow(heldByB.tokenHash)).toEqual(viewBefore);
      });

      it("refuses a view stamped A for B's request as the repository error, stores nothing, and leaves B's request and views as they were (R7, A-14)", async () => {
        const { world, requestOfB, heldByB, viewBefore, requestBefore } =
          await aHashHeldByBUnderItsRequest();
        const ofA = aViewOf(requestOfB);

        const outcome = await rejectionOrValueOf(
          world.repositoryOfA.record(ofA),
        );

        expect(outcome).toBeInstanceOf(SentKitchenViewRepositoryError);
        const { refusedRequestCauseCode } = world;
        if (refusedRequestCauseCode !== undefined) {
          expect((outcome as Error).cause).toMatchObject({
            code: refusedRequestCauseCode,
          });
        }
        expect(await world.rawViewRow(ofA.tokenHash)).toBeUndefined();
        expect(await world.repositoryOfA.load(ofA.tokenHash)).toEqual({
          kind: "none",
        });
        expect(await world.rawViewRow(heldByB.tokenHash)).toEqual(viewBefore);
        if (world.rawRequestRow !== undefined) {
          expect(requestBefore, "B's request is held").toBeDefined();
          expect(await world.rawRequestRow(requestOfB)).toEqual(requestBefore);
        }
      });
    });
  });
}

/** What a promise settled with, a rejection included, for an arm whose outcome differs between repositories. */
function rejectionOrValueOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    (value) => value,
    (failure: unknown) => failure,
  );
}
