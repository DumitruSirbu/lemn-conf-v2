// **Two readings of an ICU message's shape**, and the one parse both start from.
//
// A shape is everything a message says that is *not* its words: the arguments, their formats, the branch structure around
// them. It is production code (client-safe: it imports no driver, no `next/*`, no React) because translation admission
// compares shapes in the administration panel, in the browser and on the server, and the catalogue parity gate and the
// pseudo-locale's tests read it from here, so that "the same shape" has one meaning wherever it is asked.
//
//  - `fullShapeOf` is **admission's**: the whole tree of one locale's text, every plural arm (Russian `many` included)
//    and every category, compared with the same locale's deployed text. Nothing is allowed to differ but literal words.
//  - `crossLocaleSignature` is **the parity gate's**: it allows the 18 listed ro/ru divergences by leaving a plural's
//    keyword categories out of the comparison. Admission must never call it, and it never calls admission's.
import {
  parse,
  TYPE,
  type MessageFormatElement,
} from "@formatjs/icu-messageformat-parser";

import type { AppLocale } from "@/i18n/routing";

/**
 * A message parsed as the runtime parses it. `use-intl` hands `intl-messageformat` the message and the resolved
 * locale and nothing else, and `intl-messageformat` calls this same parser with its own defaults (skeletons parsed,
 * an `other` clause required, tags recognised). Passing the same options is what makes "admitted" mean "renders".
 * Throws the parser's `SyntaxError` for a message it refuses.
 */
export function parseAsRuntime(
  message: string,
  locale: AppLocale,
): MessageFormatElement[] {
  return parse(message, { locale: new Intl.Locale(locale) });
}

/** The plural categories CLDR declares for a locale, which is what a correct catalogue's plural
 *  branches are — never the source language's set. Russian has `many` (0, 5–20, 25–30, …) where
 *  Romanian has only `one`/`few`/`other`, so a Russian leaf that mirrors Romanian's three branches
 *  is missing a category rather than matching one. */
export function cldrPluralCategories(
  locale: AppLocale,
  type: Intl.PluralRuleType = "cardinal",
): readonly string[] {
  return [
    ...new Intl.PluralRules(locale, { type }).resolvedOptions()
      .pluralCategories,
  ].sort();
}

/** ICU's exact-value branch prefix. `=0` matches the number zero and nothing else, which is a
 *  different mechanism from a grammatical category and is compared as its own list. */
const EXACT_BRANCH_PREFIX = "=";

function exactBranchesOf(branches: readonly string[]): readonly string[] {
  return branches.filter((branch) => branch.startsWith(EXACT_BRANCH_PREFIX));
}

export function keywordBranchesOf(
  branches: readonly string[],
): readonly string[] {
  return branches.filter((branch) => !branch.startsWith(EXACT_BRANCH_PREFIX));
}

/** The categories both shipped locales have, and therefore the only ones whose bodies can be
 *  compared leaf against leaf. `many` has no Romanian counterpart to be compared with. */
const SHARED_PLURAL_BRANCHES: readonly string[] = cldrPluralCategories(
  "ro",
).filter((category) => cldrPluralCategories("ru").includes(category));

/** What a shape reading decides about a plural: which branches its header names, and which arms it descends into. */
interface PluralPolicy {
  readonly headerBranches: (branches: readonly string[]) => readonly string[];
  readonly descendedBranches: (
    options: Readonly<Record<string, unknown>>,
    branches: readonly string[],
  ) => readonly string[];
}

/** **A plural's *category* list is deliberately absent from the cross-locale signature**, and the
 *  per-locale assertion in the parity gate is what replaces it. Requiring the two lists to be equal would have
 *  made a CLDR-correct Russian plural fail parity and a Romanian-mirroring one pass — the gate
 *  certifying the defect it exists to catch. The `=n` branches are not categories and stay in:
 *  they name exact values the product switches on, so both locales owe the same ones. */
const CROSS_LOCALE_POLICY: PluralPolicy = {
  headerBranches: exactBranchesOf,
  descendedBranches: (options, branches) => [
    ...exactBranchesOf(branches),
    ...SHARED_PLURAL_BRANCHES.filter((branch) =>
      Object.hasOwn(options, branch),
    ),
  ],
};

/** One locale against its own deployed text: every category is named in the header and every arm is descended. */
const SAME_LOCALE_POLICY: PluralPolicy = {
  headerBranches: (branches) => branches,
  descendedBranches: (_options, branches) => branches,
};

/** The cross-locale shape: what Romanian and Russian owe each other. Used by the parity gate and nothing else. */
export function crossLocaleSignature(
  elements: readonly MessageFormatElement[],
  context = "root",
): readonly string[] {
  return shapeOf(elements, context, CROSS_LOCALE_POLICY);
}

/**
 * The whole shape of one text, for comparison with the same locale's deployed text: ordered, one entry per argument,
 * `#`, number/date/time (style and skeleton verbatim), tag (name and nesting), select (every branch name) and plural
 * (type, offset, every category and `=n` branch, and the content of every arm). Literal words are not in it.
 */
export function fullShapeOf(
  elements: readonly MessageFormatElement[],
): readonly string[] {
  return shapeOf(elements, "root", SAME_LOCALE_POLICY);
}

function shapeOf(
  elements: readonly MessageFormatElement[],
  context: string,
  policy: PluralPolicy,
): readonly string[] {
  return elements.flatMap((element) => {
    if (element.type === TYPE.literal) return [];
    if (element.type === TYPE.pound) return [`${context}:pound`];
    if (element.type === TYPE.argument)
      return [`${context}:argument:${element.value}`];
    if (element.type === TYPE.number) {
      return [
        `${context}:number:${element.value}:${JSON.stringify(element.style ?? null)}`,
      ];
    }
    if (element.type === TYPE.date) {
      return [
        `${context}:date:${element.value}:${JSON.stringify(element.style ?? null)}`,
      ];
    }
    if (element.type === TYPE.time) {
      return [
        `${context}:time:${element.value}:${JSON.stringify(element.style ?? null)}`,
      ];
    }
    if (element.type === TYPE.tag) {
      return [
        `${context}:tag:${element.value}`,
        ...shapeOf(element.children, `${context}/tag:${element.value}`, policy),
      ];
    }
    return branchingShapeOf(element, context, policy);
  });
}

type BranchingElement = Extract<
  MessageFormatElement,
  { type: TYPE.select | TYPE.plural }
>;

function branchingShapeOf(
  element: BranchingElement,
  context: string,
  policy: PluralPolicy,
): readonly string[] {
  const kind = element.type === TYPE.select ? "select" : "plural";
  const branches: string[] = Object.keys(element.options).sort();
  if (!branches.includes("other"))
    throw new Error(`${kind}:${element.value} has no other branch`);
  const bodyOf = (branch: string): readonly MessageFormatElement[] => {
    const option = element.options[branch];
    if (option === undefined)
      throw new Error(`Missing parsed branch ${branch}`);
    return option.value;
  };
  // A `select`'s branch names are the product's own values — `left`/`right`, a rejection reason —
  // so the list is part of the shape and both locales owe the same one.
  if (element.type === TYPE.select) {
    return [
      `${context}:select:${element.value}:-:${branches.join(",")}`,
      ...branches.flatMap((branch) =>
        shapeOf(
          bodyOf(branch),
          `${context}/select:${element.value}/${branch}`,
          policy,
        ),
      ),
    ];
  }
  return [
    `${context}:plural:${element.value}:${String(element.pluralType)}:${String(element.offset)}:${policy.headerBranches(branches).join(",")}`,
    ...policy
      .descendedBranches(element.options, branches)
      .flatMap((branch) =>
        shapeOf(
          bodyOf(branch),
          `${context}/plural:${element.value}/${branch}`,
          policy,
        ),
      ),
  ];
}

/**
 * The literal words of a text as **gaps**: the text between structural nodes, container by container (the message
 * itself, each tag's children, each select or plural arm in name order), adjacent literals joined and a missing gap
 * `""`. Two texts with equal `fullShapeOf` have equally many gaps in the same places, so gap *n* of one is gap *n* of
 * the other.
 */
export function literalGapsOf(
  elements: readonly MessageFormatElement[],
): readonly string[] {
  const gaps: string[] = [];
  const nested: string[] = [];
  let currentGap = "";
  for (const element of elements) {
    if (element.type === TYPE.literal) {
      currentGap += element.value;
      continue;
    }
    gaps.push(currentGap);
    currentGap = "";
    nested.push(...childContainersOf(element).flatMap(literalGapsOf));
  }
  gaps.push(currentGap);
  return [...gaps, ...nested];
}

function childContainersOf(
  element: MessageFormatElement,
): readonly (readonly MessageFormatElement[])[] {
  if (element.type === TYPE.tag) return [element.children];
  if (element.type !== TYPE.select && element.type !== TYPE.plural) return [];
  return Object.keys(element.options)
    .sort()
    .map((branch) => element.options[branch]?.value ?? []);
}

/** Every plural node in a parsed message, at any nesting depth. */
export function pluralNodesOf(
  elements: readonly MessageFormatElement[],
): readonly Extract<MessageFormatElement, { type: TYPE.plural }>[] {
  return elements.flatMap((element) => {
    if (element.type === TYPE.tag) return pluralNodesOf(element.children);
    if (element.type === TYPE.select) {
      return Object.values(element.options).flatMap((option) =>
        pluralNodesOf(option.value),
      );
    }
    if (element.type !== TYPE.plural) return [];
    return [
      element,
      ...Object.values(element.options).flatMap((option) =>
        pluralNodesOf(option.value),
      ),
    ];
  });
}

/** A `{n, selectordinal, =0 {…} … other {…}}` is an **exact-value switch**, not a grammatical one:
 *  every value the product can pass is named by its own `=` branch and `other` is the last of them.
 *  It carries no CLDR category and owes none — `rejection.parts.emptySpaceSide` is the eight-way
 *  side-and-reason switch written this way, and giving Romanian the `one` branch its ordinal rules
 *  declare would add a branch no argument can ever reach. */
export function isExactValueSwitch(branches: readonly string[]): boolean {
  return (
    exactBranchesOf(branches).length > 0 &&
    keywordBranchesOf(branches).join(",") === "other"
  );
}
