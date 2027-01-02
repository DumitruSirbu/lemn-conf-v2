import { parse } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";

import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";
import {
  cldrPluralCategories,
  crossLocaleSignature,
  isExactValueSwitch,
  keywordBranchesOf,
  pluralNodesOf,
} from "@/translations/icu-shape";

import { catalogueLeaves, CATALOGUES } from "../support/catalogues";

/** How many grammatical plural leaves each catalogue ships, so the category sweep below cannot pass
 *  by walking nothing. Raise it deliberately when a plural is added — never lower it to make a run
 *  green.
 *
 *  Seven before the account screens, plus the four they added: `accountForm.fieldSummary`, `claimDialog.question`,
 *  `claimDialog.claimedTitle` and `accountKitchens.count`. Commit de0aa867 (Lot 1, wave L13b.1) raised it from 7 to 8 for
 *  the first of them; it was not raised for the other three, and the walk itself counts 11 in both catalogues. The staff
 *  list added three: `staffKitchens.countSent`, `countDrafts` and `countAll`; the staff notes added two:
 *  `staffNotes.count` and `staffNotes.truncated`; the audit page added one: `staffAudit.detailRows`. The M10 copy (wave T1)
 *  added twenty-seven: twenty-three in `priceDashboard`, three in `staffChanges` and one in `replacementSheet`. The
 *  audit log's dashboard details (wave U5) added one: `staffAuditDetail.detailChanges`. The block on deleting a used accessory
 *  added one: `priceDashboard.lifecycle.deleteBlockedAccessoryBody`. The dialogs' words for a switched-off accessory added
 *  one: `priceDashboard.lifecycle.usedByAccessory`. The staff menu's counter of changed kitchens (wave K4b)
 *  added one: `priceDashboard.nav.changedKitchens`. The digest's line about kitchens left for the next e-mail (wave K4)
 *  added one: `staffChanges.digest.moreWaiting`. The staff cabinet list's group count (M12 W6c) added one:
 *  `staffChanges.cabinetGroupCount`. The consumer review's hardware counts (M21 W7 S5) added five:
 *  `review.hardwareCounts.*`. The sign-up verification mail (M23 W5-S4a) added one: `signUp.mail.note`. The checkout's return
 *  page (M22 W3b-E) added one: `accountCredits.addedBody`. */
const PLURAL_NODES_PER_CATALOGUE = 61;

/** A leaf whose Russian `one` arm writes the count as `#` while the Romanian `one` arm does not. */
function russianPoundIn(argument: string) {
  return {
    romanianOnly: [],
    russianOnly: [`root/plural:${argument}/one:pound`],
  } as const;
}

/** A leaf whose Russian `one` arm writes the count as an ungrouped number where the Romanian `one` arm writes none. */
function russianGroupOffNumberIn(argument: string) {
  return {
    romanianOnly: [],
    russianOnly: [
      `root/plural:${argument}/one:number:${argument}:{"type":0,"tokens":[{"stem":"group-off","options":[]}],"parsedOptions":{"useGrouping":false}}`,
    ],
  } as const;
}

const EXPECTED_POUND_DIVERGENCES: Readonly<
  Record<
    string,
    {
      readonly romanianOnly: readonly string[];
      readonly russianOnly: readonly string[];
    }
  >
> = {
  "globalSettings.appliesTo": {
    romanianOnly: [],
    russianOnly: ["root/plural:bodyCount/one:pound"],
  },
  // Russian `one` also covers 21, 31, 101, so its arm carries the number; Romanian's `one` is only 1 and says "o ..." / "un ...".
  "priceDashboard.nav.changedKitchens": russianPoundIn("count"),
  "priceDashboard.cabinet.summaryDoor": russianPoundIn("doorCount"),
  "priceDashboard.cabinet.doorsFromHere": russianPoundIn("doorCount"),
  "priceDashboard.lifecycle.usedBy": russianGroupOffNumberIn("count"),
  "priceDashboard.lifecycle.deleteBlockedBody":
    russianGroupOffNumberIn("count"),
  "priceDashboard.lifecycle.deleteBlockedAccessoryBody":
    russianGroupOffNumberIn("count"),
  "priceDashboard.lifecycle.usedByAccessory": russianGroupOffNumberIn("count"),
  "priceDashboard.publish.subtitleMobile": russianPoundIn("count"),
  "priceDashboard.publish.publishAction": russianPoundIn("count"),
  "priceDashboard.publish.confirmBody": russianPoundIn("count"),
  "priceDashboard.history.detailSubtitle": russianPoundIn("count"),
  "priceDashboard.history.restoreDialogBody": russianPoundIn("count"),
  "staffChanges.toolbarCount": russianPoundIn("count"),
  "staffChanges.digest.title": russianPoundIn("count"),
  "staffChanges.digest.moreWaiting": russianPoundIn("count"),
  "staffChanges.digest.footer": russianPoundIn("days"),
  "replacementSheet.chooserAppliesTo": russianPoundIn("bodyCount"),
  "signUp.mail.note": russianPoundIn("hours"),
};

function multisetDifference(
  source: readonly string[],
  against: readonly string[],
): readonly string[] {
  const unmatched = [...against];
  return source.filter((node) => {
    const matchIndex = unmatched.indexOf(node);
    if (matchIndex === -1) return true;
    unmatched.splice(matchIndex, 1);
    return false;
  });
}

describe("translation catalogue structural parity", () => {
  const romanian = catalogueLeaves(ro);
  const russian = catalogueLeaves(ru);

  it("has the same complete ordered key set and no blank leaves", () => {
    expect(russian.map(([key]) => key)).toEqual(romanian.map(([key]) => key));
    for (const [key, value] of [...romanian, ...russian]) {
      expect(value.trim(), key).not.toBe("");
    }
  });

  it("has identical ICU argument types and select/plural branches", () => {
    for (let index = 0; index < romanian.length; index += 1) {
      const roEntry = romanian[index];
      const ruEntry = russian[index];
      if (roEntry === undefined || ruEntry === undefined) {
        throw new Error(`Missing catalogue entry at index ${String(index)}`);
      }
      const [key, roMessage] = roEntry;
      const [, ruMessage] = ruEntry;
      const romanianSignature = [
        ...crossLocaleSignature(parse(roMessage)),
      ].sort();
      const russianSignature = [
        ...crossLocaleSignature(parse(ruMessage)),
      ].sort();
      expect(
        {
          romanianOnly: multisetDifference(romanianSignature, russianSignature),
          russianOnly: multisetDifference(russianSignature, romanianSignature),
        },
        key,
      ).toEqual(
        EXPECTED_POUND_DIVERGENCES[key] ?? {
          romanianOnly: [],
          russianOnly: [],
        },
      );
    }
    expect(Object.keys(EXPECTED_POUND_DIVERGENCES)).toEqual(
      romanian
        .map(([key]) => key)
        .filter((key) => Object.hasOwn(EXPECTED_POUND_DIVERGENCES, key)),
    );
  });

  // Gate O2's structural half, and the one claim the leaf-against-leaf comparison above cannot make:
  // a category set is right or wrong against its **own** locale's CLDR rules, not against the source
  // language's. Russian resolves 5 to `many`; a Russian leaf with no `many` renders through `other`,
  // which in Russian is the fractional form — right for `5 шкафов` only by coincidence.
  it.each(CATALOGUES)(
    "declares exactly %s's own CLDR plural categories on every plural leaf",
    (locale, messages) => {
      let pluralNodesSeen = 0;
      for (const [key, message] of catalogueLeaves(messages)) {
        for (const node of pluralNodesOf(parse(message))) {
          const branches = Object.keys(node.options).sort();
          if (isExactValueSwitch(branches)) continue;
          pluralNodesSeen += 1;
          expect(keywordBranchesOf(branches), `${locale} ${key}`).toEqual(
            cldrPluralCategories(locale, node.pluralType),
          );
        }
      }
      expect(pluralNodesSeen).toBe(PLURAL_NODES_PER_CATALOGUE);
    },
  );
});
