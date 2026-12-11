"use client";

// The editor's "Camera ta" card (frames C3 and C4 of `docs/design/mockups/Camera - forme 3D.dc.html`, ADR 0190): the
// room this design was built for, a way back to Step 1 with that room filled in, and a way to start a new kitchen from
// an empty Step 1. Desktop draws it over the scene; the phone draws it in the sheet its *Înapoi* opens (`RoomSheet`).
import {
  cornerDirectionOf,
  type DesignRoom,
} from "@lemnaria/configurator-domain";
import { useTranslations } from "next-intl";
import { type MouseEvent, useState } from "react";

import { Link } from "@/i18n/navigation";
import {
  DECORATIVE_IMAGE_ALT,
  PICTURE_ASPECT_HEIGHT,
  PICTURE_ASPECT_WIDTH,
  roomShapePicture,
} from "@/room/room-shape-pictures";
import { parsedRoomLengthsOf } from "@/room/room-url-state";
import { registerHandleClearanceRegion } from "@/scene/handle-clearance-region";

import styles from "./room-card.module.css";

export interface RoomCardActions {
  /** Step 1 with this room filled in. */
  readonly changeHref: string;
  /** Called on *Modifică camera*; it may stop the link to ask first. */
  readonly onChange: (event: MouseEvent<HTMLAnchorElement>) => void;
  /** *De la zero*: always asks before anything is left. */
  readonly onStartOver: (event: MouseEvent<HTMLButtonElement>) => void;
}

/** Frame C3 over the desktop scene, which the customer can fold down to a chip (the room's picture and name) to see
 *  more of the kitchen, and open again from it. Held for the visit, not stored: nothing else here is. */
export function RoomCardOverScene({
  room,
  actions,
}: {
  readonly room: DesignRoom;
  readonly actions: RoomCardActions;
}) {
  const [isCollapsed, setIsCollapsed] = useState(false);

  return (
    <div
      ref={registerHandleClearanceRegion}
      className={styles.overScene}
      data-collapsed={isCollapsed}
      data-over-scene="true"
    >
      {isCollapsed ? (
        <CollapsedRoomCard
          room={room}
          onExpand={() => {
            setIsCollapsed(false);
          }}
        />
      ) : (
        <RoomCard
          room={room}
          testId="room-card"
          actions={actions}
          onCollapse={() => {
            setIsCollapsed(true);
          }}
        />
      )}
    </div>
  );
}

function CollapsedRoomCard({
  room,
  onExpand,
}: {
  readonly room: DesignRoom;
  readonly onExpand: () => void;
}) {
  const translate = useTranslations("configure.roomCard");
  const picture = roomShapePicture(room.shape, cornerDirectionOf(room));

  return (
    <button
      type="button"
      className={styles.chip}
      onClick={onExpand}
      aria-expanded={false}
      aria-label={translate("expand")}
      title={translate("expand")}
      data-testid="room-card-expand"
    >
      <img
        className={styles.chipThumbnail}
        src={picture.thumbnailUrl}
        alt={DECORATIVE_IMAGE_ALT}
        width={PICTURE_ASPECT_WIDTH}
        height={PICTURE_ASPECT_HEIGHT}
        decoding="async"
      />
      <span className={styles.chipTitle}>{useRoomTitle(room)}</span>
      <ChevronGlyph isPointingUp />
    </button>
  );
}

export function RoomCard({
  room,
  actions,
  testId,
  labelId,
  onCollapse,
}: {
  readonly room: DesignRoom;
  readonly actions: RoomCardActions;
  readonly testId: string;
  /** The label's id, for a sheet that is named by it. */
  readonly labelId?: string;
  /** Offered over the scene only: the phone's sheet closes as a whole. */
  readonly onCollapse?: () => void;
}) {
  const translate = useTranslations();

  return (
    <div className={styles.card} data-testid={testId}>
      <div className={styles.header}>
        <span id={labelId} className={styles.label}>
          {translate("configure.roomCard.label")}
        </span>
        {onCollapse && (
          <button
            type="button"
            className={styles.collapse}
            onClick={onCollapse}
            aria-expanded={true}
            aria-label={translate("configure.roomCard.collapse")}
            title={translate("configure.roomCard.collapse")}
            data-testid="room-card-collapse"
          >
            <ChevronGlyph isPointingUp={false} />
          </button>
        )}
      </div>
      <RoomIdentity room={room} />
      <div className={styles.actions}>
        <Link
          className={styles.change}
          href={actions.changeHref}
          onClick={actions.onChange}
          data-testid="room-card-change"
        >
          {translate("configure.roomCard.change")}
        </Link>
        <button
          type="button"
          className={styles.startOver}
          onClick={actions.onStartOver}
          data-testid="room-card-start-over"
        >
          <StartOverGlyph />
          {translate("configure.roomCard.startOver")}
        </button>
      </div>
    </div>
  );
}

function RoomIdentity({ room }: { readonly room: DesignRoom }) {
  const picture = roomShapePicture(room.shape, cornerDirectionOf(room));

  return (
    <div className={styles.identity}>
      <img
        className={styles.thumbnail}
        src={picture.thumbnailUrl}
        alt={DECORATIVE_IMAGE_ALT}
        width={PICTURE_ASPECT_WIDTH}
        height={PICTURE_ASPECT_HEIGHT}
        decoding="async"
      />
      <span className={styles.text}>
        <span className={styles.title} data-testid="room-card-title">
          {useRoomTitle(room)}
        </span>
        <span className={styles.lengths} data-testid="room-card-lengths">
          {useRoomLengths(room)}
        </span>
      </span>
    </div>
  );
}

type Translate = ReturnType<typeof useTranslations<"configure.roomCard">>;

/** A `Record` over the shape, so a shape the domain adds is a compile error here. Only an L names its corner: a
 *  straight room has none, and a U's two corners are its shape. */
const ROOM_TITLE = {
  linear: (translate) => translate("title.linear"),
  L: (translate, room) =>
    cornerDirectionOf(room) === "left"
      ? translate("title.LLeft")
      : translate("title.LRight"),
  U: (translate) => translate("title.U"),
} as const satisfies Readonly<
  Record<
    DesignRoom["shape"],
    (translate: Translate, room: DesignRoom) => string
  >
>;

/** The lengths by wall letter, in whole millimetres as Step 1's own summary prints them (ADR 0126). Wall C comes
 *  through the one `DesignRoom` mapping (`parsedRoomLengthsOf`), which refuses a U that carries none. */
const ROOM_LENGTHS = {
  linear: (translate, room) =>
    translate("lengthsLinear", {
      wallA: room.widthMm,
      height: room.heightMm,
    }),
  L: (translate, room) =>
    translate("lengths", {
      wallA: room.widthMm,
      wallB: room.depthMm,
      height: room.heightMm,
    }),
  U: (translate, room) =>
    translate("lengthsU", {
      wallA: room.widthMm,
      wallB: room.depthMm,
      wallC: wallCOf(room),
      height: room.heightMm,
    }),
} as const satisfies Readonly<
  Record<
    DesignRoom["shape"],
    (translate: Translate, room: DesignRoom) => string
  >
>;

function useRoomTitle(room: DesignRoom): string {
  return ROOM_TITLE[room.shape](useTranslations("configure.roomCard"), room);
}

function useRoomLengths(room: DesignRoom): string {
  return ROOM_LENGTHS[room.shape](useTranslations("configure.roomCard"), room);
}

function wallCOf(room: DesignRoom): number {
  const wallC = parsedRoomLengthsOf(room).find(
    (length) => length.field === "wallC",
  );
  if (wallC === undefined) {
    throw new Error("the room card read a U room with no wall C");
  }
  return wallC.millimetres;
}

function ChevronGlyph({ isPointingUp }: { readonly isPointingUp: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d={isPointingUp ? "M3.5 10l4.5-4.5 4.5 4.5" : "M3.5 6l4.5 4.5 4.5-4.5"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function StartOverGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2.5 8a5.5 5.5 0 1 0 1.7-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M4.5 1v3.3H1.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
