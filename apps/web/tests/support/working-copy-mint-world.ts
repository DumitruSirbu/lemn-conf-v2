import type { Design } from "@lemnaria/configurator-domain";
import type { MintDesign } from "@lemnaria/persistence";

import { aDesignId, sha256Hex } from "./account-world";

// The repository behind the working-copy route's mint, faked: a test mocks `@/lib/server/repository` with
// `mintRepositoryModule()` and calls `freshMintWorld()` in `beforeEach`. Every design minted is kept with exactly what
// the route handed to `mint`, so a test can compare the stored document, the owner account and the ids. Each design
// also has the visitor hash that owns it, and a mint that rotates moves every row of the old hash to the new one, as
// the repository's transaction does (ADR 0114 Amendment H1).

export interface MintedRecord {
  readonly id: string;
  readonly request: MintDesign;
}

export const mintWorld: {
  minted: MintedRecord[];
  /** Makes the next `mint` reject with this error, once. */
  failNextMintWith: Error | undefined;
  /** The visitor hash that owns each design, planted or minted. */
  visitorHashOf: Map<string, string>;
} = { minted: [], failNextMintWith: undefined, visitorHashOf: new Map() };

export function freshMintWorld(): void {
  mintWorld.minted = [];
  mintWorld.failNextMintWith = undefined;
  mintWorld.visitorHashOf = new Map();
}

/** The design every mint stored, in order. */
export function mintedDesigns(): readonly Design[] {
  return mintWorld.minted.map(({ request }) => request.design);
}

/** A design some browser already owns, held under the visitor value that browser carries. Answers its id. */
export function plantDesignOwnedBy(visitorValue: string): string {
  const id = aDesignId();
  mintWorld.visitorHashOf.set(id, sha256Hex(visitorValue));
  return id;
}

/** Whether a browser carrying `visitorValue` owns the design now. */
export function isOwnedBy(designId: string, visitorValue: string): boolean {
  return mintWorld.visitorHashOf.get(designId) === sha256Hex(visitorValue);
}

export function mintRepositoryModule() {
  return {
    getRepository: () => ({
      mint: (request: MintDesign) => {
        const failure = mintWorld.failNextMintWith;
        if (failure !== undefined) {
          mintWorld.failNextMintWith = undefined;
          return Promise.reject(failure);
        }
        const id = aDesignId();
        rotateOwnership(request);
        mintWorld.visitorHashOf.set(id, request.visitor.visitorHash);
        mintWorld.minted.push({ id, request });
        return Promise.resolve({ id, revision: "1" });
      },
    }),
  };
}

function rotateOwnership({ visitor }: MintDesign): void {
  if (visitor.kind !== "rotate") return;
  for (const [designId, hash] of mintWorld.visitorHashOf) {
    if (hash === visitor.fromVisitorHash) {
      mintWorld.visitorHashOf.set(designId, visitor.visitorHash);
    }
  }
}
