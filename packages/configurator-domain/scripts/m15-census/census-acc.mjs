// The accumulator one slice writes to its JSON, and `aggregate.mjs` sums across slices. Every field is a number, a
// string list, or a flat tally of counts, because the aggregation adds those three shapes and nothing deeper.

/** @typedef {import("./spans.mjs").Tally} Tally */

/**
 * @typedef {object} CensusAccumulator
 * @property {number} rooms
 * @property {number} composed
 * @property {number} refused
 * @property {number} thrown
 * @property {string[]} thrownExamples
 * @property {number} placements
 * @property {Tally} placementsByWall
 * @property {number} placementWithoutColumn
 * @property {Tally} coordinateMismatch
 * @property {Tally} moveClass
 * @property {Tally} moveClassByDir
 * @property {Tally} blockedSub
 * @property {string[]} blockedExamples
 * @property {string[]} holeExamples
 * @property {Tally} occupiedColumns
 * @property {Tally} misalignedColumns
 * @property {Tally} hoodOnlyMisaligned
 * @property {string[]} misalignedExamples
 * @property {number} recordedPublishedSizeDiffers
 * @property {Tally} overlapMaskedByCorner
 * @property {Tally} extindeGate
 * @property {Tally} extindeGateByKind
 * @property {number} withOffer
 * @property {Tally} offerByKind
 * @property {Tally} offerCount
 * @property {Tally} addedMm
 * @property {number} cappedOffers
 * @property {number} steppedDownOffers
 * @property {number} offersWithGapsBothSides
 * @property {Tally} offerByBuildId
 * @property {Tally} extindeGateByBuildId
 * @property {Tally} touchingGapByBuildId
 * @property {Tally} mayExtendNoOfferByKind
 * @property {Tally} touchingGapNoStep
 * @property {Tally} kindCount
 * @property {Record<string, string>} fingerprints
 * @property {Tally} extindeGapRegions §13 addition 1: the funded gap column's regions (mm), per offer
 * @property {Tally} extindeUnderStrip §13 addition 1: the offering body's band, the gap's reach and the frames under the strip
 * @property {string[]} floorGapExamples offers of 200 mm or more whose gap reaches the floor
 * @property {number} growthNotOffered G-Q5: placements whose +50 mm is not a legal width
 * @property {number} growthAttempted G-Q5: +50 mm growths handed to `setWidth`
 * @property {number} growthRefused
 * @property {Tally} growthRefusedByCode
 * @property {number} growthAccepted
 * @property {number} growthOverlapping G-Q5: accepted growths that left two frames overlapping that did not before
 * @property {Tally} growthOverlappingByLabel
 * @property {string[]} growthOverlapExamples
 * @property {number} pairsOverlappingBeforeAnyGrowth overlapping frame pairs in the generated designs themselves
 * @property {number} bareRemainders §13 addition 3: run ends with `0 < r < 200`
 * @property {Tally} bareRemainderByCause
 * @property {Tally} bareRemainderByEndBody
 * @property {Tally} bareRemainderByWall
 * @property {Tally} bareRemainderMm
 * @property {string[]} bareRemainderExamples
 * @property {number} remainderAtOrAboveFloor remainders of at least the fill floor left in a composed plan
 * @property {number} remainderNotInBuiltDesign remainders with no empty column of that width in the built design
 * @property {Tally} fillFloorSeen the fill floor (mm), once per composed room
 * @property {number} [seconds] written by the driver
 */

/** @returns {CensusAccumulator} */
export function newAccumulator() {
  return {
    rooms: 0,
    composed: 0,
    refused: 0,
    thrown: 0,
    thrownExamples: [],
    placements: 0,
    placementsByWall: {},
    placementWithoutColumn: 0,
    coordinateMismatch: {},
    moveClass: {},
    moveClassByDir: {},
    blockedSub: {},
    blockedExamples: [],
    holeExamples: [],
    occupiedColumns: {},
    misalignedColumns: {},
    hoodOnlyMisaligned: {},
    misalignedExamples: [],
    recordedPublishedSizeDiffers: 0,
    overlapMaskedByCorner: {},
    extindeGate: {},
    extindeGateByKind: {},
    withOffer: 0,
    offerByKind: {},
    offerCount: {},
    addedMm: {},
    cappedOffers: 0,
    steppedDownOffers: 0,
    offersWithGapsBothSides: 0,
    offerByBuildId: {},
    extindeGateByBuildId: {},
    touchingGapByBuildId: {},
    mayExtendNoOfferByKind: {},
    touchingGapNoStep: {},
    kindCount: {},
    fingerprints: {},
    extindeGapRegions: {},
    extindeUnderStrip: {},
    floorGapExamples: [],
    growthNotOffered: 0,
    growthAttempted: 0,
    growthRefused: 0,
    growthRefusedByCode: {},
    growthAccepted: 0,
    growthOverlapping: 0,
    growthOverlappingByLabel: {},
    growthOverlapExamples: [],
    pairsOverlappingBeforeAnyGrowth: 0,
    bareRemainders: 0,
    bareRemainderByCause: {},
    bareRemainderByEndBody: {},
    bareRemainderByWall: {},
    bareRemainderMm: {},
    bareRemainderExamples: [],
    remainderAtOrAboveFloor: 0,
    remainderNotInBuiltDesign: 0,
    fillFloorSeen: {},
  };
}
