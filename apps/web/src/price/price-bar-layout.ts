// **Why the price bar cannot cover the selected cabinet**, expressed as the one number both the
// stylesheet and the 390 × 844 gate read.
//
// The hard constraint (M6 acceptance criteria, frame 2A's own caption — *"Bara de preț nu acoperă
// corpul selectat"*) is met **structurally, not by tuning**: the bar is a flow sibling of the
// stage, never an overlay on it. Whatever height it takes, the scene's box is what is left above
// it, so the two boxes cannot intersect. A future edit that gives the bar `position: absolute` over
// the stage is what would break the constraint, and it would break this file's premise first.
//
// The band below is a **reserve**, not a ceiling: the flagged-total warning (ADR 0065 decision 7b)
// wraps on a narrow viewport and the bar grows. Growing only shrinks the scene further, which is
// why the gate can assert against a reserve and stay honest.

/** The bar's minimum height in CSS pixels, published to the stylesheet as `--price-bar-height` by
 *  `price-bar.tsx` — a stylesheet cannot import a constant, and `price-bar-layout.test.ts` pins the
 *  hop so the number cannot be re-inlined into the CSS.
 *
 *  Sized from the phone's compact bar, owner's ruling of 2026-12-13 (M19 W2b, *"i want this block to take
 *  maximum less height from the screen"*): a 17 px figure inside 10 px / 4 px padding and the 1 px rule — measured
 *  32 px at 390 × 844. Frame 2A's 92 px reserve is superseded by its owner. */
export const PRICE_BAR_RESERVED_HEIGHT_PX = 32;
