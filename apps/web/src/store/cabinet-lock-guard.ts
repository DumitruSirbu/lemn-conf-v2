import { entryLabel, refuse } from "@lemnaria/configurator-domain";
import type {
  BodyCatalog,
  CommandResult,
  Design,
} from "@lemnaria/configurator-domain";

import { lockedTypeAddedBy } from "@/entitlement/cabinet-locks";

export interface LockGuardInput {
  readonly result: CommandResult;
  /** The design on screen, which the result would replace. */
  readonly before: Design;
  /** The page's list of cabinet types this visitor may not add. */
  readonly lockedTypes: readonly string[];
  /** The catalogue at the result's own depth. */
  readonly catalog: BodyCatalog;
}

/**
 * The result the store applies: the command's own, unless it adds a cabinet type the visitor may not, in which case a
 * refusal that names the type and leaves the design as it was. A refusal passes through untouched, so its own reason
 * survives. It reads the design alone, so every command that can change the bodies is held to it, a direct insert
 * included, and none needs to know about it.
 */
export function refusedWhenLockedTypeAdded({
  result,
  before,
  lockedTypes,
  catalog,
}: LockGuardInput): CommandResult {
  if (!result.ok) return result;
  const added = lockedTypeAddedBy(
    { before, after: result.design },
    lockedTypes,
    catalog,
  );
  if (added === undefined) return result;
  return refuse(before, {
    code: "CABINET_TYPE_LOCKED",
    params: { label: entryLabel(added) },
  });
}
