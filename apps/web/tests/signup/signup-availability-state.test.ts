import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { resolveSignUpCopy } from "@/i18n/content";
import {
  AVAILABILITY_PAUSE_MS,
  availabilityTextOf,
  isSettled,
  MAX_REMEMBERED_NAMES,
  rememberAnswer,
  type SettledStatus,
  refusedLocally,
  statusShownFor,
  toneOfStatus,
  type NameStatus,
} from "@/signup/signup-availability-state";

import roMessages from "../../src/messages/ro.json";

// What is known of the address in the field, and how each state is told.

const copy = resolveSignUpCopy(
  createTranslator({ locale: "ro", messages: roMessages }),
);

describe("refusedLocally", () => {
  it.each([
    ["admin", "reserved"],
    ["ab", "invalid"],
    ["-acme", "invalid"],
    ["Acme!", "invalid"],
  ])("refuses %s as %s without a question", (name, word) => {
    expect(refusedLocally(name)).toBe(word);
  });

  it("lets a name the rules accept be asked about", () => {
    expect(refusedLocally("exemplumobila")).toBeUndefined();
  });
});

describe("isSettled", () => {
  it.each(["available", "taken", "reserved", "invalid"] as const)(
    "keeps a %s answer, which is a fact about the name",
    (status) => {
      expect(isSettled(status)).toBe(true);
    },
  );

  it.each(["unanswerable", "checking"] as const)(
    "does not keep %s, so the next leaving of the field asks again",
    (status) => {
      expect(isSettled(status)).toBe(false);
    },
  );
});

describe("rememberAnswer", () => {
  it("keeps the newest answer for a name, replacing an older one", () => {
    const answers = new Map<string, SettledStatus>();

    rememberAnswer(answers, "alpha", "available");
    rememberAnswer(answers, "alpha", "taken");

    expect([...answers]).toEqual([["alpha", "taken"]]);
  });

  it("holds at most MAX_REMEMBERED_NAMES names and lets go of the oldest first", () => {
    const answers = new Map<string, SettledStatus>();

    for (let index = 0; index < MAX_REMEMBERED_NAMES + 3; index += 1) {
      rememberAnswer(answers, `name${String(index)}`, "available");
    }

    expect(answers.size).toBe(MAX_REMEMBERED_NAMES);
    expect(answers.has("name0")).toBe(false);
    expect(answers.has("name2")).toBe(false);
    expect(answers.has("name3")).toBe(true);
    expect(answers.has(`name${String(MAX_REMEMBERED_NAMES + 2)}`)).toBe(true);
  });

  it("counts a name asked about again as the newest, so it outlives the older ones", () => {
    const answers = new Map<string, SettledStatus>();
    for (let index = 0; index < MAX_REMEMBERED_NAMES; index += 1) {
      rememberAnswer(answers, `name${String(index)}`, "available");
    }

    rememberAnswer(answers, "name0", "taken");
    rememberAnswer(answers, "extra", "available");

    expect(answers.get("name0")).toBe("taken");
    expect(answers.has("name1")).toBe(false);
  });
});

describe("statusShownFor", () => {
  it("says what is known of this name and nothing for another", () => {
    const shown = { name: "acme", status: "taken" } as const;

    expect(statusShownFor(shown, "acme")).toBe("taken");
    expect(statusShownFor(shown, "acme2")).toBeUndefined();
    expect(statusShownFor(undefined, "acme")).toBeUndefined();
  });
});

describe("how a state is told", () => {
  const STATES: readonly NameStatus[] = [
    "checking",
    "available",
    "taken",
    "reserved",
    "invalid",
    "unanswerable",
  ];

  it("has its own non-empty words for every state", () => {
    const sentences = STATES.map((state) => availabilityTextOf(copy, state));

    expect(sentences.every((sentence) => sentence.length > 0)).toBe(true);
    expect(new Set(sentences).size).toBe(STATES.length);
  });

  it.each([
    ["available", "available"],
    ["checking", "quiet"],
    ["unanswerable", "quiet"],
    ["taken", "refused"],
    ["reserved", "refused"],
    ["invalid", "refused"],
  ] as const)("tones %s as %s", (state, tone) => {
    expect(toneOfStatus(state)).toBe(tone);
  });

  it("pauses 400 ms of typing before it asks", () => {
    expect(AVAILABILITY_PAUSE_MS).toBe(400);
  });
});
