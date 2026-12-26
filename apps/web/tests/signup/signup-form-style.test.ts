import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * M23 W5-S4b, the form's own stylesheet (plan section 14, the visual reviewer): the rules that keep a phone's form
 * steady and touchable, read from the file, since a layout cannot be measured here. The account forms' own parts keep
 * their touch targets in `account.module.css`, which these rules reuse and do not repeat.
 */

const SOURCE_ROOT = join(import.meta.dirname, "../../src");
const stylesheet = readFileSync(
  join(SOURCE_ROOT, "signup/signup-form.module.css"),
  "utf8",
);

function declarationsOf(selector: string): string {
  const start = stylesheet.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`no rule for ${selector}`);
  return stylesheet.slice(start, stylesheet.indexOf("}", start));
}

describe("the form's stylesheet", () => {
  it("stacks the hint, the answer and a refusal in one grid cell, so the slot is as tall as the tallest and nothing moves", () => {
    expect(declarationsOf(".addressNote")).toMatch(/display:\s*grid/);
    expect(declarationsOf(".addressNote > *")).toMatch(
      /grid-area:\s*1\s*\/\s*1/,
    );
    expect(declarationsOf(".availability")).toMatch(/font:\s*400 12px\/1\.4/);
  });

  it("hides a replaced hint without removing it, so the field's description keeps it", () => {
    expect(declarationsOf('.addressNote > [data-replaced="true"]')).toMatch(
      /visibility:\s*hidden/,
    );
    expect(declarationsOf('.addressNote > [data-replaced="true"]')).not.toMatch(
      /display:\s*none/,
    );
  });

  it("gives the header a height of its own and the form's own side padding", () => {
    expect(declarationsOf(".header")).toMatch(/min-height:\s*45px/);
    expect(declarationsOf(".header")).toMatch(/padding:\s*0 18px/);
  });

  it("sets text fields at 16px, where iOS stops zooming, and a scroll margin that clears the sticky foot", () => {
    expect(declarationsOf(".frame input,\n.frame select")).toMatch(
      /font-size:\s*16px/,
    );
    expect(
      declarationsOf('.frame input,\n.frame select,\n.frame [tabindex="-1"]'),
    ).toMatch(/scroll-margin-bottom:\s*var\(--footer-clearance\)/);
    expect(declarationsOf(".frame")).toMatch(/--footer-clearance:\s*calc\(/);
  });

  it("draws no ring on a heading that takes focus when an ending replaces the page, and clears the foot by a notice's retry button", () => {
    expect(declarationsOf('.frame h1[tabindex="-1"]:focus-visible')).toMatch(
      /outline:\s*none/,
    );
    expect(declarationsOf(".frame")).toMatch(/calc\(168px\s*\+/);
  });

  it("makes each language choice at least a touch target tall", () => {
    expect(declarationsOf(".languageOption")).toMatch(
      /min-height:\s*var\(--touch-target\)/,
    );
  });

  it("makes the terms' box a touch target tall, and sets the link's summary at a size a phone does not zoom for", () => {
    expect(declarationsOf(".consent")).toMatch(
      /min-height:\s*var\(--touch-target\)/,
    );
    expect(declarationsOf(".summaryValue")).toMatch(/font:\s*400 16px\//);
    expect(declarationsOf(".summaryValue")).toMatch(
      /overflow-wrap:\s*anywhere/,
    );
  });

  it("gives the answer no fixed height of its own", () => {
    expect(declarationsOf(".availability")).not.toMatch(/(?<!min-)height:/);
  });

  it("uses the shared tokens and no colour of its own beyond the two fallbacks the account stylesheet already names", () => {
    const colours = stylesheet.match(/#[0-9a-f]{3,8}\b/gi) ?? [];

    expect(colours.sort()).toEqual(["#2d5016", "#8f2020", "#ece7dd"].sort());
  });
});

describe("the form's markup", () => {
  const SIGNUP_DIRECTORY = join(SOURCE_ROOT, "signup");
  const files = readdirSync(SIGNUP_DIRECTORY).filter((name) =>
    /\.tsx?$/.test(name),
  );
  const sources = files.map((name) => ({
    name,
    text: readFileSync(join(SIGNUP_DIRECTORY, name), "utf8"),
  }));
  const MAXIMUM_LINES = 300;

  it("takes no tab order of its own: every control is a native one", () => {
    for (const { name, text } of sources) {
      expect(text, name).not.toMatch(/tabIndex=\{?["']?[1-9]/);
      expect(text, name).not.toMatch(/<div[^>]*onClick/);
    }
  });

  it("imports nothing under lib/server, and reads the shared Turnstile action rather than a copy of it", () => {
    for (const { name, text } of sources) {
      expect(text, name).not.toMatch(/@\/lib\/server/);
    }
    const form = sources.find(({ name }) => name === "signup-form.tsx");
    expect(form?.text).toContain('from "./signup-turnstile-action"');
    expect(form?.text).not.toMatch(/as string as/);
  });

  it(`keeps every file of the sign-up folder under ${String(MAXIMUM_LINES)} lines, so no purpose grows back into one file`, () => {
    for (const { name, text } of sources) {
      expect(text.split("\n").length, name).toBeLessThanOrEqual(MAXIMUM_LINES);
    }
  });
});
