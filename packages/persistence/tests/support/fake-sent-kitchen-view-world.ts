import { randomBytes } from "node:crypto";

import {
  FakeSentKitchenViewRepository,
  FakeSentKitchenViewTables,
} from "../../src/fake-sent-kitchen-view-repository.js";
import type { SentKitchenViewWorld } from "./sent-kitchen-view-repository-contract.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./fake-organizations.js";

/** A request id of the shape `contact_submissions` accepts, drawn fresh. */
export function newFakeClientRequestId(): string {
  return `fake-view-${randomBytes(8).toString("hex")}`;
}

/** The contract's world, its two repositories typed as the fakes they are, for the reading only a fake has. */
export interface FakeSentKitchenViewWorld extends SentKitchenViewWorld {
  readonly repositoryOfA: FakeSentKitchenViewRepository;
  readonly repositoryOfB: FakeSentKitchenViewRepository;
}

/**
 * The fake's arm of the two-organization contract: A's and B's repositories over one table, each holding a request
 * stored for its own organization only, as the Neon world's `contact_submissions` rows are stamped.
 */
export function newFakeSentKitchenViewWorld(): FakeSentKitchenViewWorld {
  const tables = new FakeSentKitchenViewTables();
  const requestsStored = {
    a: new Set<string>(),
    b: new Set<string>(),
  };
  return {
    organizationOfA: FAKE_ORGANIZATION_A,
    organizationOfB: FAKE_ORGANIZATION_B,
    repositoryOfA: new FakeSentKitchenViewRepository(FAKE_ORGANIZATION_A, {
      tables,
      isRequestStored: (id) => requestsStored.a.has(id),
    }),
    repositoryOfB: new FakeSentKitchenViewRepository(FAKE_ORGANIZATION_B, {
      tables,
      isRequestStored: (id) => requestsStored.b.has(id),
    }),
    newStoredClientRequestIdOf(organization) {
      const id = newFakeClientRequestId();
      requestsStored[organization].add(id);
      return Promise.resolve(id);
    },
    rawViewRow(tokenHash) {
      const row = tables.rawRow(tokenHash);
      return Promise.resolve(
        row === undefined
          ? undefined
          : {
              organizationId: row.organizationId,
              clientRequestId: row.clientRequestId,
              schemaVersion: row.schemaVersion,
              document: JSON.parse(row.document) as unknown,
              isRevoked: row.isRevoked,
              createdAt: undefined,
            },
      );
    },
    hashOfBNamingBsRequest: "is-refused",
    refusedRequestCauseCode: undefined,
  };
}
