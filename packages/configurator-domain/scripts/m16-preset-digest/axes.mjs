// The axes the digest sweeps: the ceilings every room is entered at, and the cabinet depths every preset is saved at.
// Plain node with no `.ts` import, so `digest-tool.mjs` can read them too. The ceilings are the four the milestone
// names for "preset rooms" (`M16-...md` §9, W1b): 2599 is one millimetre under the line a tall column's top cabinet
// needs, 2600 is on it, 2900 is above the grid.
export const CEILINGS_MM = [2500, 2599, 2600, 2900];
export const CABINET_DEPTHS_MM = [600, 700];
export const OCCURRED_AT = "2026-12-05T10:00:00.000Z";
