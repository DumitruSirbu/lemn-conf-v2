"use client";

// The line beside *Continuă* (frame C1): what is still to fill in, or the room in one line once the domain accepts
// it. After *Continuă* is pressed over empty fields it names them in red, so the button says what is missing rather
// than only looking grey. It is not a live region: it changes on every keystroke, and the press that turns it red
// moves focus to the first empty field, which is described by this line.
import type { DesignRoom } from "@lemnaria/configurator-domain";
import { useTranslations } from "next-intl";

import { useRoomSummaryText } from "./generation-steps";
import type { RoomLengthField } from "./room-draft";
import styles from "./room.module.css";

export interface RoomStatusLineProps {
  readonly id: string;
  /** The room the draft reads as, once the domain accepts it. */
  readonly room: DesignRoom | undefined;
  /** The fields the shape asks for that do not yet read as a length, in field order. */
  readonly missingFields: readonly RoomLengthField[];
  /** Whether *Continuă* was pressed while those fields were empty. */
  readonly isRequested: boolean;
}

const MISSING_FIELD_NAME = {
  wallA: "room.status.field.wallA",
  wallB: "room.status.field.wallB",
  wallC: "room.status.field.wallC",
  height: "room.status.field.height",
} as const satisfies Readonly<Record<RoomLengthField, string>>;

/** A list's separator, the same in both locales the configurator speaks. */
const FIELD_NAME_SEPARATOR = ", ";

export function RoomStatusLine({
  id,
  room,
  missingFields,
  isRequested,
}: RoomStatusLineProps) {
  return (
    <p
      id={id}
      className={styles.statusLine}
      data-requested={isRequested && missingFields.length > 0}
      data-testid="room-status-line"
    >
      {room === undefined ? (
        <MissingFields fields={missingFields} isRequested={isRequested} />
      ) : (
        <AcceptedRoom room={room} />
      )}
    </p>
  );
}

function MissingFields({
  fields,
  isRequested,
}: {
  readonly fields: readonly RoomLengthField[];
  readonly isRequested: boolean;
}) {
  const translate = useTranslations();
  if (fields.length === 0) return null;
  const names = fields
    .map((field) => translate(MISSING_FIELD_NAME[field]))
    .join(FIELD_NAME_SEPARATOR);
  return translate(
    isRequested ? "room.status.required" : "room.status.remaining",
    {
      fields: names,
    },
  );
}

function AcceptedRoom({ room }: { readonly room: DesignRoom }) {
  return useRoomSummaryText(room);
}
