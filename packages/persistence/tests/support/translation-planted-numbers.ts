/**
 * The sequence numbers a test plants translation versions at while the old key is global: from 500 000 (organization 2
 * holds 1..n), below the table's bound of 1 000 000, and never one twice in a run, so no two cases meet the old key
 * (the plan's D3 c). The same numbers serve the fake, which has no such key, so one contract runs on both.
 */
export const FIRST_PLANTED_SEQUENCE_NUMBER = 500_000;
const LAST_PLANTED_SEQUENCE_NUMBER = 999_999;

export interface PlantedNumbers {
  /** The next number, higher than every one this counter has given. */
  next(): number;
}

export const PLANTED_SEQUENCE_NUMBERS = {
  /** A counter of its own, for a world whose rows no other world shares. */
  counter(): PlantedNumbers {
    return numbersFrom(FIRST_PLANTED_SEQUENCE_NUMBER);
  },
  /** The counter every live world of one test file shares, so no two cases plant one number. */
  shared: numbersFrom(FIRST_PLANTED_SEQUENCE_NUMBER),
};

function numbersFrom(first: number): PlantedNumbers {
  let given = first - 1;
  return {
    next() {
      given += 1;
      if (given > LAST_PLANTED_SEQUENCE_NUMBER) {
        throw new Error("the planted sequence numbers ran out");
      }
      return given;
    },
  };
}
