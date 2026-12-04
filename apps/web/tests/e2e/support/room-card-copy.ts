// The editor's room card and start-over question, as the catalogue words them (ADR 0190), so a spec asserts the
// shipped text rather than a copy of it.
import { readFileSync } from "node:fs";

interface RoomCardCatalogue {
  readonly configure: {
    readonly roomCard: {
      readonly label: string;
      readonly title: { readonly LLeft: string };
    };
    readonly startOver: { readonly title: string };
  };
}

const ro = JSON.parse(
  readFileSync(
    new URL("../../../src/messages/ro.json", import.meta.url),
    "utf8",
  ),
) as RoomCardCatalogue;

export const ROOM_CARD_COPY = {
  label: ro.configure.roomCard.label,
  leftCornerLTitle: ro.configure.roomCard.title.LLeft,
  startOverTitle: ro.configure.startOver.title,
} as const;

/** `/ro/configurator/room` with no query: Step 1 over its default room. */
export const EMPTY_STEP_ONE_PATH = "/ro/configurator/room";
