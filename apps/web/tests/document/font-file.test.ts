// The font the PDF embeds is the file the owner approved, byte for byte: Noto Sans Regular 2.015 under the SIL Open Font
// License. A replaced font changes what is drawn and which licence applies, so both files and the note that names their
// source are pinned together.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const FONT_FOLDER = join(import.meta.dirname, "../../public/fonts");

const NOTO_SANS_REGULAR_SHA256 =
  "478c558ea716033cd60c03438f628dfa75694dcf6b5f6d505a2f05fd2b4f3823";
const NOTO_SANS_REGULAR_BYTES = 621_572;
const OFL_SHA256 =
  "cee9892f9f0cc8fe882c9e9537ee6a89621d86ee7ceaf70b02e2b2b1c25c061a";

function sha256Of(fileName: string): string {
  return createHash("sha256")
    .update(readFileSync(join(FONT_FOLDER, fileName)))
    .digest("hex");
}

describe("the embedded font", () => {
  it("is the approved Noto Sans Regular, byte for byte", () => {
    expect(sha256Of("NotoSans-Regular.ttf")).toBe(NOTO_SANS_REGULAR_SHA256);
    expect(readFileSync(join(FONT_FOLDER, "NotoSans-Regular.ttf")).length).toBe(
      NOTO_SANS_REGULAR_BYTES,
    );
  });

  it("travels with the licence it is distributed under, byte for byte", () => {
    expect(sha256Of("OFL.txt")).toBe(OFL_SHA256);
    expect(readFileSync(join(FONT_FOLDER, "OFL.txt"), "utf8")).toContain(
      "SIL Open Font License, Version 1.1",
    );
  });

  it("has a note that gives the same two hashes and says where the files came from", () => {
    const note = readFileSync(join(FONT_FOLDER, "README.md"), "utf8");

    expect(note).toContain(NOTO_SANS_REGULAR_SHA256);
    expect(note).toContain(OFL_SHA256);
    expect(note).toContain("927c66893c0e66891357875a401c6191729a8883");
    expect(note).toContain("NotoSans-v2.015");
  });
});
