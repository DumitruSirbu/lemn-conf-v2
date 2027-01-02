// A shop's name in a header runs to 120 characters (backlog 460 and 461), and a shop can write its own titles. Which of
// the name, the step pill and the title gives way is the stylesheets' doing, so it is read from their text: a DOM test
// lays nothing out and would pass whatever the rules said.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const ACCOUNT_STYLESHEET = "account/account.module.css";
const ROOM_STYLESHEET = "room/room.module.css";

function ruleBodyOf(stylesheet: string, selector: string): string {
  const css = readFileSync(resolve(__dirname, "../../src", stylesheet), "utf8");
  const start = css.indexOf(`\n${selector} {`);
  if (start === -1) throw new Error(`no rule for ${selector}`);
  return css.slice(start, css.indexOf("}", start));
}

describe.each([ACCOUNT_STYLESHEET, ROOM_STYLESHEET])(
  "the shop's name in a header of %s",
  (stylesheet) => {
    it("is cut with an ellipsis", () => {
      const wordmark = ruleBodyOf(stylesheet, ".wordmark");

      expect(wordmark).toMatch(/min-width:\s*0;/);
      expect(wordmark).toMatch(/overflow:\s*hidden;/);
      expect(wordmark).toMatch(/text-overflow:\s*ellipsis;/);
      expect(wordmark).toMatch(/white-space:\s*nowrap;/);
    });
  },
);

describe("the room's header", () => {
  it("never shrinks the step pill", () => {
    const pill = ruleBodyOf(ROOM_STYLESHEET, ".stepPill");

    expect(pill).toMatch(/flex:\s*0 0 auto;/);
  });

  it("cuts the title before it takes the name under 7.5em", () => {
    const wordmark = ruleBodyOf(ROOM_STYLESHEET, ".wordmark");
    const title = ruleBodyOf(ROOM_STYLESHEET, ".title");

    expect(wordmark).toMatch(/flex:\s*1 1 7\.5em;/);
    expect(title).toMatch(/flex:\s*0 1000 auto;/);
    expect(title).toMatch(/min-width:\s*0;/);
  });
});

describe("an account page's header", () => {
  it("never shrinks the name under 7.5em, whatever the title says", () => {
    const wordmark = ruleBodyOf(ACCOUNT_STYLESHEET, ".wordmark");

    expect(wordmark).toMatch(/flex:\s*1 0 7\.5em;/);
  });

  it("gives the title what is left, breaking only a word wider than that", () => {
    const title = ruleBodyOf(ACCOUNT_STYLESHEET, ".navTitle");

    expect(title).toMatch(/flex:\s*0 1 auto;/);
    expect(title).toMatch(/min-width:\s*0;/);
    expect(title).toMatch(/overflow-wrap:\s*break-word;/);
  });
});
