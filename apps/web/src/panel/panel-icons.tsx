import type { ReactNode } from "react";

import type { SheetSectionKind } from "./panel-model";

// Decorative glyphs for the phone sheet's dock, the extension pill and the header's bin and ✓: every button they sit in
// already carries its name, so each is `aria-hidden` and holds no `<title>` (a title would enter the button's text).

interface IconProps {
  readonly className: string | undefined;
}

const ICON_VIEWBOX = "0 0 24 24";
const ICON_STROKE_WIDTH = 1.8;

function Glyph({
  className,
  viewBox = ICON_VIEWBOX,
  strokeWidth = ICON_STROKE_WIDTH,
  children,
}: IconProps & {
  readonly viewBox?: string;
  readonly strokeWidth?: number;
  readonly children: ReactNode;
}) {
  return (
    <svg
      className={className}
      viewBox={viewBox}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

function ReplaceIcon({ className }: IconProps) {
  return (
    <Glyph className={className}>
      <path d="M4 8h13l-3-3M20 16H7l3 3" />
    </Glyph>
  );
}

function FinishIcon({ className }: IconProps) {
  return (
    <Glyph className={className}>
      <path d="M12 3.5c3.5 4.2 6 7.4 6 10.5a6 6 0 0 1-12 0c0-3.1 2.5-6.3 6-10.5z" />
    </Glyph>
  );
}

function HandleIcon({ className }: IconProps) {
  return (
    <Glyph className={className}>
      <rect x="5" y="3" width="14" height="18" rx="1.5" />
      <path d="M15 8v8" />
    </Glyph>
  );
}

/** The double arrow between two end stops: the width section's icon. */
function WidthIcon({ className }: IconProps) {
  return (
    <Glyph className={className}>
      <path d="M3 12h18M6.5 8.5 3 12l3.5 3.5M17.5 8.5 21 12l-3.5 3.5M3 5v14M21 5v14" />
    </Glyph>
  );
}

/** A wide, open double arrow under the extension pill's amount (owner, 2026-12-12: about twice the drawn glyph). Its
 *  viewBox is the 32 × 11 box the stylesheet draws it in, so the stroke runs edge to edge at one unit per pixel. */
const EXTEND_ARROW_VIEWBOX = "0 0 32 11";

export function ExtendArrowIcon({ className }: IconProps) {
  return (
    <Glyph className={className} viewBox={EXTEND_ARROW_VIEWBOX}>
      <path d="M1 5.5h30M5.5 1.5 1 5.5l4.5 4M26.5 1.5 31 5.5l-4.5 4" />
    </Glyph>
  );
}

/** The header's remove button: a bin, frame C's own drawing. */
export function RemoveIcon({ className }: IconProps) {
  return (
    <Glyph className={className}>
      <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6" />
    </Glyph>
  );
}

/** A padlock: the mark on a cabinet row the visitor may not add. Beside the cabinet's name, which the row's text names. */
export function LockIcon({ className }: IconProps) {
  return (
    <Glyph className={className}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 018 0v3" />
    </Glyph>
  );
}

/** Frame C draws the ✓ heavier than the other glyphs: it is white on the one green fill, and reads as the button. */
const DONE_STROKE_WIDTH = 2.4;

/** The header's done button: a check mark (*Gata*). */
export function DoneIcon({ className }: IconProps) {
  return (
    <Glyph className={className} strokeWidth={DONE_STROKE_WIDTH}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Glyph>
  );
}

const SECTION_ICONS: Readonly<
  Record<SheetSectionKind, (props: IconProps) => ReactNode>
> = {
  replace: ReplaceIcon,
  finish: FinishIcon,
  handle: HandleIcon,
  width: WidthIcon,
};

export function SectionIcon({
  kind,
  className,
}: IconProps & { readonly kind: SheetSectionKind }) {
  const Icon = SECTION_ICONS[kind];
  return <Icon className={className} />;
}
