// The walls 1C can mark, and why: the issue model produces these marks, and the room picture's pins turn red from
// them (ADR 0189 decision 3).

export type RoomWallId = "A" | "B" | "C";

/** Frame 1C's short reasons for a wall (*"B prea scurt"*): the leaves a marked wall may name. */
export type WallIssueLabelKey =
  | "room.planWallIssue.tooShort"
  | "room.planWallIssue.tooLong";

/** A wall the domain refused, and the reason for it. */
export interface MarkedWall {
  readonly wall: RoomWallId;
  readonly labelKey: WallIssueLabelKey;
}
