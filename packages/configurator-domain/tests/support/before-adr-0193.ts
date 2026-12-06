// What ADR 0193 changed in a generated kitchen, put back: generation hangs a wall cabinet over every placed tall
// column (`isAWallBodyOwedOver` on `tall-pantry`, `tall-oven-tower`, `tall-fridge-housing`). A baseline of the generator
// as ADR 0183 left it asks for the declaration read as absent on every row that does not build deep, which is every row
// but the freestanding fridge: the fridge's cabinet stays, the columns' attempts are never made, so the log, the commands,
// the placements and their ids are what they were.
//
// **How it is wired**, as `before-adr-0183.ts` wires its switch: a test file installs the mock
//
//     vi.mock("../../src/wall-body-over-it.js", async (importOriginal) => {
//       const { withTheColumnDeclarationSwitchable } = await import("../support/before-adr-0193.js");
//       return withTheColumnDeclarationSwitchable(await importOriginal());
//     });
//
// and wraps one synchronous generation in `beforeAdr0193(generate)`. The file's other tests run on the shipped
// generator, because the switch is on by default.
import type * as WallBodyOverIt from "../../src/wall-body-over-it.js";

let isTheMockInstalled = false;
let areTheColumnsOff = false;

/** The declaration's module under the mock: the real reader while the switch is on; while it is off, a body is owed
 *  only where the row also builds it deep, which only the freestanding fridge does. */
export function withTheColumnDeclarationSwitchable(
  real: typeof WallBodyOverIt,
): typeof WallBodyOverIt {
  isTheMockInstalled = true;
  return {
    ...real,
    isAWallBodyOwedOver: (definition) =>
      real.isAWallBodyOwedOver(definition) &&
      (!areTheColumnsOff || real.declaresADeepWallBodyOver(definition)),
  };
}

/** `generate`'s answer from the generator as it stood before ADR 0193, and the switch left as it was found.
 *  **Synchronous `generate` only**: a promise would settle after the switch is back on, so it is refused. Throws
 *  where the mock is not installed, since the answer would silently be the live one. */
export function beforeAdr0193<T>(generate: () => T): T {
  refuseWhereTheMockIsNotInstalled();
  const wereOff = areTheColumnsOff;
  areTheColumnsOff = true;
  try {
    const answer = generate();
    refuseAnAnswerStillInFlight(answer);
    return answer;
  } finally {
    areTheColumnsOff = wereOff;
  }
}

function refuseAnAnswerStillInFlight(answer: unknown): void {
  if (typeof (answer as { then?: unknown } | null)?.then !== "function") return;
  throw new Error(
    "beforeAdr0193 takes a synchronous generate: a promise would settle after the switch is back on",
  );
}

function refuseWhereTheMockIsNotInstalled(): void {
  if (isTheMockInstalled) return;
  throw new Error(
    "an earlier generator needs the declaration's mock: without it the answer would be the live one",
  );
}
