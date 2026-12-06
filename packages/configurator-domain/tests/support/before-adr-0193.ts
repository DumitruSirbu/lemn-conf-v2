// The generator as it stood before ADR 0193: the wall body owed over a tall column is read as absent, so only the
// freestanding fridge's remains. A test file installs the mock
//
//     vi.mock("../../src/wall-body-over-it.js", async (importOriginal) => {
//       const { withTheColumnDeclarationSwitchable } = await import("../support/before-adr-0193.js");
//       return withTheColumnDeclarationSwitchable(await importOriginal());
//     });
//
// and wraps one generation in `beforeAdr0193(generate)`. Synchronous only; it throws without the mock.
import type * as WallBodyOverIt from "../../src/wall-body-over-it.js";

let isTheMockInstalled = false;
let isTheColumnDeclarationRead = true;

/** The declaration's module under the mock: the real reader while the columns' declaration is read; while it is not, a
 *  body is owed only where the row also builds it deep, which only the freestanding fridge does. */
export function withTheColumnDeclarationSwitchable(
  real: typeof WallBodyOverIt,
): typeof WallBodyOverIt {
  isTheMockInstalled = true;
  return {
    ...real,
    isAWallBodyOwedOver: (definition) =>
      real.isAWallBodyOwedOver(definition) &&
      (isTheColumnDeclarationRead ||
        real.declaresADeepWallBodyOver(definition)),
  };
}

/** `generate`'s answer from the generator as it stood before ADR 0193, and the switch left as it was found.
 *  **Synchronous `generate` only**: a promise would settle after the switch is back on, so it is refused. Throws
 *  where the mock is not installed, since the answer would silently be the live one. */
export function beforeAdr0193<T>(generate: () => T): T {
  refuseWhereTheMockIsNotInstalled();
  const wasRead = isTheColumnDeclarationRead;
  isTheColumnDeclarationRead = false;
  try {
    const answer = generate();
    refuseAnAnswerStillInFlight(answer);
    return answer;
  } finally {
    isTheColumnDeclarationRead = wasRead;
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
