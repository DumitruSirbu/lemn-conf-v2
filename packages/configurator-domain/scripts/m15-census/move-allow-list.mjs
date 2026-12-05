// The only refusals an ordinary move may meet (plan §9, "Move"; one the census classes as *occupied and aligned* or
// *empty column*): a hood that would overlap, and a column off the whole-millimetre grid. Kept apart
// from `moves-census.mjs` so the aggregate can read it without importing the domain.
export const ALLOWED_REFUSAL_CODES = [
  "MOVE_HOOD_OVERLAPS",
  "NON_INTEGER_MILLIMETRES",
];
