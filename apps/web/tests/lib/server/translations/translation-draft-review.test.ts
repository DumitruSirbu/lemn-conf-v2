import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  DEPLOYED_ONLY_CATALOGUE,
  deployedTextOf,
} from "@/lib/server/translations/translation-deployed";
import {
  planDraftChange,
  type DraftCommand,
} from "@/lib/server/translations/translation-draft-plan";
import { rowStatusInputOf } from "@/lib/server/translations/translation-key-state";
import {
  documentsAfterPublish,
  draftChangesOf,
  draftStateOf,
  draftDocumentOf,
  emptyDraftState,
  publishedStateOf,
  type DraftState,
  type PublishedState,
} from "@/lib/server/translations/translation-state";
import {
  countPublishableChanges,
  deriveRowStatus,
  isStandaloneReviewChange,
} from "@/translations/text-status";

// §4 rule 5 and ADR 0188 R3, at the level of the pure draft plan: the draft keeps one reference per key, and taking one
// change back must leave exactly the reference the remaining changes would have written, a confirm counts as one change
// whatever else the key holds, and the flag lands on the language that was not looked at.

const KEY = "room.title";
const FILE = {
  ro: deployedTextOf("ro", KEY) ?? "",
  ru: deployedTextOf("ru", KEY) ?? "",
};

interface World {
  readonly published: PublishedState;
  readonly draft: DraftState;
  readonly step: number;
}

function emptyWorld(): World {
  return {
    published: publishedStateOf({}, {}),
    draft: emptyDraftState(),
    step: 0,
  };
}

function after(world: World, command: DraftCommand): World {
  const step = world.step + 1;
  const plan = planDraftChange(
    {
      published: world.published,
      draft: world.draft,
      authorship: {
        by: "account",
        at: new Date(Date.UTC(2026, 10, 30, 12, 0, step)).toISOString(),
      },
      catalogue: DEPLOYED_ONLY_CATALOGUE,
    },
    command,
  );
  if (plan.kind === "refused") {
    throw new Error(`the plan refused ${command.kind}: ${plan.code}`);
  }
  return { ...world, draft: plan.draft, step };
}

function published(world: World): World {
  const documents = documentsAfterPublish(world.published, world.draft);
  return {
    ...world,
    published: publishedStateOf(documents.texts, documents.reviews),
    draft: emptyDraftState(),
  };
}

const set = (locale: "ro" | "ru", text: string): DraftCommand => ({
  kind: "set",
  locale,
  key: KEY,
  text,
});
const confirm = (locale: "ro" | "ru"): DraftCommand => ({
  kind: "confirm",
  locale,
  key: KEY,
});

function countOf(world: World): number {
  return countPublishableChanges(draftChangesOf(world.draft));
}

function badgesOf(world: World, locale: "ro" | "ru") {
  return deriveRowStatus(
    rowStatusInputOf(
      KEY,
      world.published,
      world.draft,
      DEPLOYED_ONLY_CATALOGUE,
    ),
    locale,
  );
}

/** Romanian edited and published: the Russian row of the key is flagged for review. */
function withRussianFlagged(): World {
  return published(after(emptyWorld(), set("ro", "Alpha")));
}

describe("a confirm is one change, whatever the key holds beside it", () => {
  it("counts a confirm beside a text change of the same key (confirm, then a text change)", () => {
    const world = after(
      after(withRussianFlagged(), set("ro", "Beta")),
      confirm("ru"),
    );

    expect(countOf(world)).toBe(2);
    expect(badgesOf(world, "ru").isUnpublished).toBe(true);
    expect(badgesOf(world, "ru").reviewReasons).toEqual([]);
  });

  it("keeps the count of a confirm when the other language is then edited", () => {
    const confirmed = after(withRussianFlagged(), confirm("ru"));
    expect(countOf(confirmed)).toBe(1);

    const edited = after(confirmed, set("ro", "Gamma"));

    expect(countOf(edited)).toBe(2);
    const marker = edited.draft.reviews.get(KEY);
    expect(marker && !("kind" in marker) && marker.confirm?.locale).toBe("ru");
  });

  it("survives its draft being written and read back", () => {
    const world = after(
      after(withRussianFlagged(), set("ro", "Beta")),
      confirm("ru"),
    );

    const reread = draftStateOf(draftDocumentOf(world.draft));

    expect(countPublishableChanges(draftChangesOf(reread))).toBe(2);
  });

  it("is not read back from a marker naming a language that is not declared", () => {
    const document = draftDocumentOf(
      after(withRussianFlagged(), confirm("ru")).draft,
    ) as { reviews: Record<string, unknown> };
    document.reviews[KEY] = {
      ro: "a",
      ru: "b",
      by: "account",
      at: "t",
      confirm: { locale: "en", at: "t" },
    };

    expect(draftStateOf(document).reviews.size).toBe(0);
  });
});

describe("taking a text change back leaves the reference the remaining changes write", () => {
  it("keeps a confirm when the Romanian change beside it is set back to the published text", () => {
    const world = after(
      after(after(withRussianFlagged(), set("ro", "Beta")), confirm("ru")),
      set("ro", "Alpha"),
    );

    expect(world.draft.texts.ro.size).toBe(0);
    expect(countOf(world)).toBe(1);
    expect(badgesOf(world, "ru").reviewReasons).toEqual([]);
    expect(badgesOf(world, "ru").isUnpublished).toBe(true);
  });

  it("flags the language that was not edited, not the one that remains edited", () => {
    const edited = after(
      after(emptyWorld(), set("ro", "Alpha")),
      set("ru", "Альфа"),
    );
    expect(badgesOf(edited, "ro").reviewReasons).toEqual([]);
    expect(badgesOf(edited, "ru").reviewReasons).toEqual([]);

    const reverted = after(edited, set("ro", FILE.ro));

    expect(badgesOf(reverted, "ro").reviewReasons).toEqual(["other-language"]);
    expect(badgesOf(reverted, "ru").reviewReasons).toEqual([]);
  });

  it("removes the reference with the change when nothing is left to explain it", () => {
    const reverted = after(
      after(emptyWorld(), set("ro", "Alpha")),
      set("ro", FILE.ro),
    );

    expect(reverted.draft.reviews.size).toBe(0);
    expect(countOf(reverted)).toBe(0);
  });

  it("drops a confirm whose flag went with the change that raised it", () => {
    const raised = after(emptyWorld(), set("ro", "Alpha"));
    const confirmed = after(raised, confirm("ru"));
    expect(countOf(confirmed)).toBe(2);

    const reverted = after(confirmed, set("ro", FILE.ro));

    expect(countOf(reverted)).toBe(0);
    expect(reverted.draft.reviews.size).toBe(0);
  });
});

describe("whatever sequence of commands was given, taking every text change back leaves only confirms", () => {
  const TEXTS = {
    ro: ["Alpha", "Beta", "Gamma delta"],
    ru: ["Альфа", "Бета", "Гамма дельта"],
  } as const;
  const commandArbitrary: fc.Arbitrary<DraftCommand | "publish"> = fc.oneof(
    {
      weight: 4,
      arbitrary: fc.constantFrom(...TEXTS.ro).map((text) => set("ro", text)),
    },
    {
      weight: 4,
      arbitrary: fc.constantFrom(...TEXTS.ru).map((text) => set("ru", text)),
    },
    {
      weight: 2,
      arbitrary: fc.constantFrom("ro", "ru").map((locale) => confirm(locale)),
    },
    {
      weight: 1,
      arbitrary: fc
        .constantFrom("ro", "ru")
        .map((locale): DraftCommand => ({ kind: "reset", locale, key: KEY })),
    },
    { weight: 1, arbitrary: fc.constant("publish" as const) },
  );

  function applied(world: World, command: DraftCommand | "publish"): World {
    if (command === "publish") return published(world);
    const plan = planDraftChange(
      {
        published: world.published,
        draft: world.draft,
        authorship: {
          by: "account",
          at: new Date(
            Date.UTC(2026, 10, 30, 12, 0, world.step + 1),
          ).toISOString(),
        },
        catalogue: DEPLOYED_ONLY_CATALOGUE,
      },
      command,
    );
    return plan.kind === "planned"
      ? { ...world, draft: plan.draft, step: world.step + 1 }
      : { ...world, step: world.step + 1 };
  }

  function withEveryTextChangeTakenBack(world: World): World {
    let current = world;
    for (const locale of ["ro", "ru"] as const) {
      if (!current.draft.texts[locale].has(KEY)) continue;
      const held = current.published.texts[locale].get(KEY);
      current = applied(
        current,
        held === undefined
          ? { kind: "reset", locale, key: KEY }
          : set(locale, held.text),
      );
    }
    return current;
  }

  it("holds no reference that is not a confirm's, and counts exactly the confirms", () => {
    fc.assert(
      fc.property(fc.array(commandArbitrary, { maxLength: 14 }), (commands) => {
        const reverted = withEveryTextChangeTakenBack(
          commands.reduce(applied, emptyWorld()),
        );

        expect(
          reverted.draft.texts.ro.size + reverted.draft.texts.ru.size,
        ).toBe(0);
        for (const change of reverted.draft.reviews.values()) {
          expect(
            isStandaloneReviewChange(change, false) &&
              !("kind" in change) &&
              change.confirm !== undefined,
          ).toBe(true);
        }
        expect(countOf(reverted)).toBe(reverted.draft.reviews.size);
      }),
      { numRuns: 300 },
    );
  });

  it("never leaves a pending change that publishes nothing: the draft is empty or changes the documents", () => {
    fc.assert(
      fc.property(fc.array(commandArbitrary, { maxLength: 14 }), (commands) => {
        const world = commands.reduce(applied, emptyWorld());

        const isEmpty = countOf(world) === 0;
        const documents = documentsAfterPublish(world.published, world.draft);
        const unchanged =
          JSON.stringify(documents) ===
          JSON.stringify(
            documentsAfterPublish(world.published, emptyDraftState()),
          );
        expect(isEmpty).toBe(
          world.draft.texts.ro.size +
            world.draft.texts.ru.size +
            world.draft.reviews.size ===
            0,
        );
        expect(unchanged).toBe(isEmpty);
      }),
      { numRuns: 300 },
    );
  });
});
