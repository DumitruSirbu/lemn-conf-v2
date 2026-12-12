import { isDesignThumbnailType } from "@lemnaria/configurator-domain";
import { isDesignRevision } from "./design-revision.js";
import {
  DesignThumbnailStoreError,
  isWellFormedCredential,
  requireStorableThumbnail,
} from "./design-thumbnail-store.js";
import type {
  DesignThumbnailOperation,
  DesignThumbnailStore,
  OwnThumbnailLookup,
  OwnThumbnailRequest,
  ThumbnailStoreOutcome,
  ThumbnailToStore,
} from "./design-thumbnail-store.js";
import {
  loadOwnThumbnailStatement,
  storeThumbnailStatement,
} from "./design-thumbnail-statements.js";
import { isMintedId } from "./dashboard-store-shapes.js";
import { reducedCauseOf } from "./migration-errors.js";
import type { Row } from "./neon-row-guards.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type { NeonStatement, ScopedExecutor } from "./scoped-executor.js";

const STORE: DesignThumbnailOperation = "store a design's thumbnail";
const LOAD: DesignThumbnailOperation = "load an owner's design thumbnail";

const EVEN_LENGTH_LOWERCASE_HEX = /^(?:[0-9a-f]{2})+$/;
const NONE = Object.freeze({ kind: "none" } as const);

/**
 * `DesignThumbnailStore` on Neon Postgres, in `design_thumbnails` (migration `0030`), for the one organization its
 * executor is bound to. Every write is one statement, which is idempotent (a repeat of a held revision writes nothing),
 * so the executor retries a transient failure; a failure is the store error with a built cause and no driver text.
 */
export class NeonDesignThumbnailStore implements DesignThumbnailStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  async storeThumbnail(
    thumbnail: ThumbnailToStore,
  ): Promise<ThumbnailStoreOutcome> {
    requireStorableThumbnail(thumbnail);
    const { designId, credential } = thumbnail;
    if (!isMintedId(designId) || !isWellFormedCredential(credential)) {
      return NONE;
    }
    const rows = await this.rowsOf(STORE, () =>
      this.executor.queryOne((scope) =>
        storeThumbnailStatement(scope, {
          designId,
          credential,
          revision: thumbnail.revision,
          imageHex: Buffer.from(thumbnail.image).toString("hex"),
          imageType: thumbnail.type,
        }),
      ),
    );
    return outcomeOf(onlyRow(rows, STORE));
  }

  async loadOwnThumbnail({
    accountId,
    designId,
  }: OwnThumbnailRequest): Promise<OwnThumbnailLookup> {
    if (!isMintedId(accountId) || !isMintedId(designId)) return NONE;
    const rows = await this.rowsOf(LOAD, () =>
      this.executor.queryOne((scope) =>
        loadOwnThumbnailStatement(scope, { accountId, designId }),
      ),
    );
    if (rows.length === 0) return NONE;
    return foundFrom(onlyRow(rows, LOAD));
  }

  private async rowsOf(
    operation: DesignThumbnailOperation,
    send: () => Promise<readonly Row[]>,
  ): Promise<readonly Row[]> {
    try {
      return await send();
    } catch (failure) {
      throw failureFrom(operation, failure);
    }
  }
}

/** The executor's failures keep their kind and their built cause; anything else is `database`, with a cause built here. */
function failureFrom(
  operation: DesignThumbnailOperation,
  failure: unknown,
): DesignThumbnailStoreError {
  if (failure instanceof ScopedExecutorError) {
    const options = failure.cause === undefined ? {} : { cause: failure.cause };
    return new DesignThumbnailStoreError(operation, failure.failure, options);
  }
  return new DesignThumbnailStoreError(
    operation,
    "database",
    reducedCauseOf(failure),
  );
}

function onlyRow(
  rows: readonly Row[],
  operation: DesignThumbnailOperation,
): Row {
  const [row, ...others] = rows;
  if (row === undefined || others.length > 0) {
    throw new DesignThumbnailStoreError(operation, "unexpected-answer");
  }
  return row;
}

/** Stale is told only when the credential matched, so a design's existence is never an answer to a caller without one. */
function outcomeOf(row: Row): ThumbnailStoreOutcome {
  const { is_matched: isMatched, is_current: isCurrent } = row;
  if (typeof isMatched !== "boolean" || typeof isCurrent !== "boolean") {
    throw new DesignThumbnailStoreError(STORE, "unexpected-answer");
  }
  if (!isMatched) return NONE;
  return isCurrent ? { kind: "stored" } : { kind: "stale" };
}

function foundFrom(row: Row): OwnThumbnailLookup {
  const { image_hex: imageHex, image_type: type, revision } = row;
  if (
    typeof imageHex !== "string" ||
    !EVEN_LENGTH_LOWERCASE_HEX.test(imageHex) ||
    !isDesignThumbnailType(type) ||
    typeof revision !== "string" ||
    !isDesignRevision(revision)
  ) {
    throw new DesignThumbnailStoreError(LOAD, "unexpected-answer");
  }
  return {
    kind: "found",
    image: new Uint8Array(Buffer.from(imageHex, "hex")),
    type,
    revision,
  };
}
