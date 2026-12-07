// What one move reads, gathered once so each step of it takes this and one other argument.
import type { BodyLabel } from "../catalog.js";
import type { Design } from "../design.js";
import type { BodyCatalog, Column, PlacementRecord } from "../void-engine.js";
import type { MoveSide } from "./rejection.js";

export interface MoveContext {
  readonly design: Design;
  readonly catalog: BodyCatalog;
  readonly columns: ReadonlyMap<string, Column>;
  /** The design's own placement records, derived once, before the move. */
  readonly records: readonly PlacementRecord[];
  /** The body the customer selected. */
  readonly record: PlacementRecord;
  readonly label: BodyLabel;
  readonly towards: MoveSide;
  readonly occurredAt: string;
}
