import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  DEPLOYMENT_MAIL_IDENTITY,
  DEPLOYMENT_MAIL_RECIPIENT,
  isUsableMailDisplayName,
} from "@/lib/server/mail/mail-identity";

/** One witness list per refused class, so each class keeps at least one case of its own. */
const REFUSED_CHARACTERS = {
  control: ["\u0000", "\t", "\n", "\r", "\u001b", "\u007f", "\u0085"],
  format: [
    "\u202e",
    "\u202a",
    "\u2066",
    "\u200b",
    "\u200d",
    "\ufeff",
    "\u00ad",
  ],
  lineSeparator: ["\u2028"],
  paragraphSeparator: ["\u2029"],
} as const;

const USABLE_NAMES = [
  "Acme",
  "A, B <x@y.z>",
  '"Q"',
  "Мебель Плюс",
  "Bücher & Söhne",
  "Ünter\\strich",
  "漢字 😀",
  "a".repeat(120),
  "Д".repeat(120),
];

describe("isUsableMailDisplayName", () => {
  it.each(USABLE_NAMES)("accepts %s", (name) => {
    expect(isUsableMailDisplayName(name)).toBe(true);
  });

  it.each(Object.entries(REFUSED_CHARACTERS))(
    "refuses a name holding a %s character, wherever it stands",
    (_class, characters) => {
      for (const character of characters) {
        for (const name of [
          `${character}Acme`,
          `Ac${character}me`,
          `Acme${character}`,
          character,
        ]) {
          expect(isUsableMailDisplayName(name)).toBe(false);
        }
      }
    },
  );

  it("refuses a header line break written out, as a smuggled Bcc would be", () => {
    expect(isUsableMailDisplayName("a\r\nBcc: v@x.md")).toBe(false);
  });

  it.each(["", " ", "   ", "\u00a0", "\u3000"])(
    "refuses the blank name %j, which the library writes as the bare address",
    (name) => {
      expect(isUsableMailDisplayName(name)).toBe(false);
    },
  );

  it("refuses any usable name with one refused character inserted anywhere", () => {
    const refused = Object.values(REFUSED_CHARACTERS).flat();
    fc.assert(
      fc.property(
        fc.constantFrom(...USABLE_NAMES),
        fc.constantFrom(...refused),
        fc.nat(),
        (name, character, position) => {
          const at = position % (name.length + 1);
          const hostile = `${name.slice(0, at)}${character}${name.slice(at)}`;

          expect(isUsableMailDisplayName(hostile)).toBe(false);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe("the deployment's recipient and identity", () => {
  it("are told apart by their kind and cannot be changed by a holder", () => {
    expect(DEPLOYMENT_MAIL_RECIPIENT).toEqual({ kind: "deployment" });
    expect(DEPLOYMENT_MAIL_IDENTITY).toEqual({ kind: "deployment" });
    expect(Object.isFrozen(DEPLOYMENT_MAIL_RECIPIENT)).toBe(true);
    expect(Object.isFrozen(DEPLOYMENT_MAIL_IDENTITY)).toBe(true);
  });
});
