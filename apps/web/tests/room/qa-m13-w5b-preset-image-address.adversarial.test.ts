import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  presetImagePath,
  presetImageRevisionOf,
  versionedPresetImagePath,
} from "@/preset/preset-summary-wire";
import { fetchPresetListing } from "@/room/preset-listing";

/**
 * M13 W5b, adversarial: Step 1 builds the image address itself. The one thing it takes from a server's `imageUrl` is a
 * revision, and only from the exact shape `/api/presets/{id}/image?v=N` of the same id with N in 1..2147483647.
 * Whatever else arrives (other ids, other paths, absolute or scheme-relative URLs, extra parameters, odd digits,
 * encodings), the listed address is the id's own unversioned one, and nothing a server sent is ever echoed.
 */
const A_PRESET_ID = "P00000000000000000001";
const ANOTHER_PRESET_ID = "Q00000000000000000002";
const MAX_REVISION = 2_147_483_647;
const IMAGE_PATH = presetImagePath(A_PRESET_ID);
const UNVERSIONED = IMAGE_PATH;

afterEach(() => {
  vi.unstubAllGlobals();
});

async function imageUrlListedFor(received: unknown): Promise<string> {
  const item = {
    id: A_PRESET_ID,
    typedName: "Kitchen in L",
    design: { ...KITCHEN_L_DESIGN, presetId: null },
    imageUrl: received,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ presets: [item] }), { status: 200 }),
      ),
    ),
  );
  const listing = await fetchPresetListing({
    room: KITCHEN_L_DESIGN.room,
    signal: new AbortController().signal,
  });
  if (listing.kind !== "listed") throw new Error("the listing was not read");
  const [first] = listing.presets;
  if (first === undefined) throw new Error("the item was not kept");
  return first.imageUrl;
}

describe("a received image address the client never follows", () => {
  it.each([
    ["a scheme-relative host", `//example.test${IMAGE_PATH}?v=2`],
    ["a scheme-relative host replacing the path", `//example.test/x?v=2`],
    ["a character before a multi-digit revision", `x${IMAGE_PATH}?v=23`],
    ["a host before a multi-digit revision", `//h${IMAGE_PATH}?v=1234`],
    ["a javascript URL", `javascript:alert(1)//${IMAGE_PATH}?v=2`],
    ["a data URL", `data:text/html,<script>alert(1)</script>`],
    ["an absolute URL of another origin", `https://evil.test${IMAGE_PATH}?v=2`],
    [
      "an absolute URL of a lookalike path",
      `http://localhost${IMAGE_PATH}?v=2`,
    ],
    ["a backslash path", `\\\\evil.test\\${IMAGE_PATH}?v=2`],
    ["an exponent", `${IMAGE_PATH}?v=1e3`],
    ["a hexadecimal", `${IMAGE_PATH}?v=0x10`],
    ["a plus sign", `${IMAGE_PATH}?v=+2`],
    ["a percent-encoded digit", `${IMAGE_PATH}?v=%31`],
    ["an encoded question mark", `${IMAGE_PATH}%3Fv=1`],
    ["a leading space in the value", `${IMAGE_PATH}?v= 2`],
    ["a trailing space", `${IMAGE_PATH}?v=2 `],
    ["a trailing newline", `${IMAGE_PATH}?v=2\n`],
    ["a trailing carriage return", `${IMAGE_PATH}?v=2\r`],
    ["a leading space on the address", ` ${IMAGE_PATH}?v=2`],
    ["a tab inside the value", `${IMAGE_PATH}?v=2\t3`],
    ["an upper-case parameter name", `${IMAGE_PATH}?V=2`],
    ["a trailing slash on the path", `${IMAGE_PATH}/?v=2`],
    ["a repeated parameter", `${IMAGE_PATH}?v=2&v=3`],
    ["a trailing ampersand", `${IMAGE_PATH}?v=2&`],
    ["a second question mark", `${IMAGE_PATH}?v=2?x`],
    ["an empty value", `${IMAGE_PATH}?v=`],
    ["no value and no equals sign", `${IMAGE_PATH}?v`],
    ["a fragment", `${IMAGE_PATH}?v=2#frag`],
    ["Arabic-Indic digits", `${IMAGE_PATH}?v=٢`],
    ["full-width digits", `${IMAGE_PATH}?v=２`],
    ["zero", `${IMAGE_PATH}?v=0`],
    ["a negative number", `${IMAGE_PATH}?v=-1`],
    ["a leading zero", `${IMAGE_PATH}?v=01`],
    [
      "one past the integer column",
      `${IMAGE_PATH}?v=${String(MAX_REVISION + 1)}`,
    ],
    ["a ten-digit number far past it", `${IMAGE_PATH}?v=9999999999`],
    ["an eleven-digit number", `${IMAGE_PATH}?v=10000000000`],
    ["another preset's id", `/api/presets/${ANOTHER_PRESET_ID}/image?v=2`],
    ["this id with a suffix", `${IMAGE_PATH}x?v=2`],
    ["this id with a prefix path", `/x${IMAGE_PATH}?v=2`],
    ["the staff image address", `/api/staff/presets/${A_PRESET_ID}/image?v=2`],
    ["a path-traversal address", `${IMAGE_PATH}/../image?v=2`],
    ["an empty string", ""],
    ["a number", 7],
    ["null", null],
    ["a list", [`${IMAGE_PATH}?v=2`]],
    ["an object with a toString", { toString: () => `${IMAGE_PATH}?v=2` }],
  ])("builds the unversioned address for %s", async (_name, received) => {
    expect(await imageUrlListedFor(received)).toBe(UNVERSIONED);
  });

  it.each([
    [1, 1],
    [2, 2],
    [9, 9],
    [10, 10],
    [MAX_REVISION - 1, MAX_REVISION - 1],
    [MAX_REVISION, MAX_REVISION],
  ])("keeps the revision %i the address names", async (revision) => {
    expect(await imageUrlListedFor(`${IMAGE_PATH}?v=${String(revision)}`)).toBe(
      `${IMAGE_PATH}?v=${String(revision)}`,
    );
  });

  it("sweeps the edges at 0 and at the integer column's maximum through the listing", async () => {
    const edges = [0, 1, MAX_REVISION, MAX_REVISION + 1].map(String);

    const listed = await Promise.all(
      edges.map((edge) => imageUrlListedFor(`${IMAGE_PATH}?v=${edge}`)),
    );

    expect(listed).toEqual([
      UNVERSIONED,
      `${IMAGE_PATH}?v=1`,
      `${IMAGE_PATH}?v=${String(MAX_REVISION)}`,
      UNVERSIONED,
    ]);
  });
});

describe("the address Step 1 lists, over any received text (property)", () => {
  const ADDRESS_SHAPE = new RegExp(
    `^${IMAGE_PATH.replaceAll("/", "\\/")}(\\?v=[1-9][0-9]{0,9})?$`,
  );

  function isOneOfTheTwoOwnAddresses(address: string): boolean {
    if (address === UNVERSIONED) return true;
    const revision = Number(address.slice(`${IMAGE_PATH}?v=`.length));
    return (
      ADDRESS_SHAPE.test(address) &&
      Number.isInteger(revision) &&
      revision >= 1 &&
      revision <= MAX_REVISION
    );
  }

  it("is always the id's own unversioned address or its own with a revision from 1 to the maximum", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string({ maxLength: 40 }),
          fc.string({ maxLength: 12 }).map((tail) => `${IMAGE_PATH}?v=${tail}`),
          fc
            .string({ maxLength: 12 })
            .map((head) => `${head}${IMAGE_PATH}?v=2`),
          fc.jsonValue(),
        ),
        async (received) => {
          const listed = await imageUrlListedFor(received);

          expect(isOneOfTheTwoOwnAddresses(listed)).toBe(true);
        },
      ),
      { seed: 20261116, numRuns: 300 },
    );
  });

  it("reads a revision exactly when the received text is the server's address for that revision (property)", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer({ min: -5, max: MAX_REVISION + 5 }).map(String),
          fc.string({ maxLength: 14 }),
        ),
        (versionText) => {
          const received = `${IMAGE_PATH}?v=${versionText}`;
          const asNumber = Number(versionText);
          const isAWholeRevision =
            /^[1-9][0-9]*$/.test(versionText) &&
            versionText.length <= 10 &&
            asNumber >= 1 &&
            asNumber <= MAX_REVISION;

          expect(presetImageRevisionOf(received, A_PRESET_ID)).toBe(
            isAWholeRevision ? asNumber : undefined,
          );
        },
      ),
      { seed: 20261117, numRuns: 2_000 },
    );
  });

  it("reads back the revision the server's helper wrote, for any id and any revision", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[A-Za-z0-9_-]{21}$/),
        fc.integer({ min: 1, max: MAX_REVISION }),
        (id, revision) => {
          const written = versionedPresetImagePath(id, revision);

          expect(presetImageRevisionOf(written, id)).toBe(revision);
        },
      ),
      { seed: 20261118, numRuns: 1_000 },
    );
  });

  it("reads another id's written address as no revision at all", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[A-Za-z0-9_-]{21}$/),
        fc.stringMatching(/^[A-Za-z0-9_-]{21}$/),
        fc.integer({ min: 1, max: MAX_REVISION }),
        (id, otherId, revision) => {
          fc.pre(id !== otherId);

          expect(
            presetImageRevisionOf(
              versionedPresetImagePath(otherId, revision),
              id,
            ),
          ).toBeUndefined();
        },
      ),
      { seed: 20261119, numRuns: 500 },
    );
  });
});

describe("Step 1 against a server that does not yet version its addresses", () => {
  it("lists the id's own address when the item carries no imageUrl member at all", async () => {
    const item = {
      id: A_PRESET_ID,
      design: { ...KITCHEN_L_DESIGN, presetId: null },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ presets: [item] }), { status: 200 }),
        ),
      ),
    );

    const listing = await fetchPresetListing({
      room: KITCHEN_L_DESIGN.room,
      signal: new AbortController().signal,
    });

    expect(listing.kind).toBe("listed");
    expect(
      listing.kind === "listed" ? listing.presets.map((p) => p.imageUrl) : [],
    ).toEqual([UNVERSIONED]);
  });

  it("lists the old unversioned address as it was, for a server from before the revision", async () => {
    expect(await imageUrlListedFor(UNVERSIONED)).toBe(UNVERSIONED);
  });
});
