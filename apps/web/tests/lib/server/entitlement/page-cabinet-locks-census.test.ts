// M21 W5 S4 (W5-8): who asks for the lock list and who may read the tier map, found by grep and pinned. Each census is
// paired with a control, a snippet its pattern must recognise, so a pattern that matches nothing cannot read as green
// (engineering-conventions, "Three guards that look thorough and cannot fail").
import { describe, expect, it } from "vitest";

import { sourceFilesMatching } from "../server-source-support";

const CALLS_THE_LOCK_LIST = /\bcabinetLocksOf\(/;
const NAMES_THE_TIER_MAP = /\b(?:cabinetTierOf|tieredBuildIds)\b/;

describe("who asks for the page's lock list", () => {
  it("recognises a call and not a mention", () => {
    expect(
      CALLS_THE_LOCK_LIST.test("await cabinetLocksOf({ organization })"),
    ).toBe(true);
    expect(CALLS_THE_LOCK_LIST.test("// cabinetLocksOf decides")).toBe(false);
  });

  it("is the editor page, the room page, and the function's own definition, and no other file", () => {
    expect(sourceFilesMatching(CALLS_THE_LOCK_LIST).sort()).toEqual([
      "app/[locale]/configurator/room/page.tsx",
      "app/[locale]/d/[id]/page.tsx",
      "lib/server/entitlement/page-cabinet-locks.ts",
    ]);
  });
});

describe("who may read the domain's tier map", () => {
  it("recognises both names", () => {
    expect(NAMES_THE_TIER_MAP.test("import { cabinetTierOf } from")).toBe(true);
    expect(NAMES_THE_TIER_MAP.test("tieredBuildIds()")).toBe(true);
    expect(NAMES_THE_TIER_MAP.test("cabinetTieringOf(design)")).toBe(false);
  });

  it("is two files under lib/server, so no client module can say which type is premium", () => {
    expect(sourceFilesMatching(NAMES_THE_TIER_MAP).sort()).toEqual([
      "lib/server/entitlement/cabinet-tiering.ts",
      "lib/server/entitlement/page-cabinet-locks.ts",
    ]);
  });
});
