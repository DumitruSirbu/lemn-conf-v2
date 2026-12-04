// **The traversal, in a build** — M7 wave 7F1-D45, criterion 23, ruling R9; restated for frame C1.
//
// Step 1 has no shape screen to go back to any more (owner ruling 2026-12-03): the bare route is replaced once with
// the default L room, and no gesture on the form pushes an entry of its own. What D4 (a browser Back loses the room
// the customer typed) and D5 (a traversal draws 1A under a 1B URL) were found through — *Înapoi* minting an entry
// at the bare pathname — no longer exists, so those two tests are removed with their subject. What the form must
// still hold, and what only a browser's own history can show, is asserted here:
//
// - **The arrival mints no entry.** The bare route is replaced, not pushed, so Back from the form leaves Step 1
//   instead of landing on a bare route that would replace itself again and trap the customer.
// - **Typing mints no entry.** The write is a `router.replace`.
// - **A tap inside the settle interval leaves the last digit in the URL** (I5): the departure flushes it.
//
// **CI is the verdict.** A green local run says nothing about runner timing, and locally the suite
// serves `next dev` rather than a build.
import { expect, test, type Locator, type Page } from "@playwright/test";

const ROOM = "/ro/configurator/room";

/** What the bare route is replaced with on arrival (ruling R6's third layer, a `router.replace` that rewrites the
 *  entry rather than minting one). */
const THE_EMPTY_L_ROOM = `${ROOM}?shape=L&direction=left`;

/** The room this spec types, as the URL holds it once typing has settled. Metres are written with a
 *  dot on the wire and the field takes whole millimetres (ADR 0126) — one room, two notations, and
 *  `metresTextForUrl` is the only place that crossing happens. */
const THE_TYPED_ROOM = `${ROOM}?shape=L&wallA=3.56&wallB=4.25&height=2.7&direction=left`;

/** The room as the customer types it, and as the fields render it after a traversal: a re-seed from
 *  the URL refills exactly these digits (ADR 0126), so there is no notation drift to allow for. */
const AS_TYPED = { wallA: "3560", wallB: "4250", height: "2700" } as const;

/** A height one digit short of 2600 mm: what the field holds just before the last keystroke. */
const HEIGHT_BEFORE_LAST_DIGIT = "260";

test("the arrival replaces the bare route once and mints no entry; Back from the typed room leaves Step 1", async ({
  page,
}) => {
  await page.goto("about:blank");
  await page.goto(ROOM);
  await expect(page).toHaveURL(THE_EMPTY_L_ROOM);
  await expect(roomScreen(page)).toHaveAttribute("data-room-substate", "1B");
  const entriesOnArrival = await historyLength(page);
  // `about:blank` and the room: the bare route was replaced rather than pushed over.
  expect(entriesOnArrival).toBe(2);

  await typeLength(page, "wallA", AS_TYPED.wallA);
  await typeLength(page, "wallB", AS_TYPED.wallB);
  await typeLength(page, "height", AS_TYPED.height);
  await expect(page).toHaveURL(THE_TYPED_ROOM);
  await expect(roomScreen(page)).toHaveAttribute("data-room-substate", "1D");
  // **Typing mints no history entry.** A `push` per settle would make Back a per-keystroke undo.
  expect(await historyLength(page)).toBe(entriesOnArrival);
  await expectFields(page, AS_TYPED);

  // One Back leaves Step 1: there is no bare entry behind the form to replace itself again.
  await page.goBack();
  await expect(page).toHaveURL("about:blank");

  // Forward restores the room the customer typed at the sub-state its URL names (D4, D5).
  await page.goForward();
  await expect(page).toHaveURL(THE_TYPED_ROOM);
  await expect(roomScreen(page)).toHaveAttribute("data-room-substate", "1D");
  await expectFields(page, AS_TYPED);
});

test("a tap inside the settle interval leaves the last digit in the URL (I5)", async ({
  page,
}) => {
  // **The case the flush exists for, and the one a customer actually hits**: type the last digit and
  // tap on at once. Cancelling the pending write and pushing — the obvious design — would leave a
  // URL that never received that digit, which is D4 again on the fastest, most confident path.
  // The departure flushes instead, and pushes only once the flush has been observed coming back.
  //
  // On a slow machine the settle may fire before the tap, in which case the departure takes its
  // immediate path. The claim below holds either way; what it can never do is pass over a design
  // that drops the digit. What follows the tap (the presets) reads the database and is another
  // spec's subject: only the address is read here.
  await page.goto(ROOM);
  await expect(page).toHaveURL(THE_EMPTY_L_ROOM);

  await typeLength(page, "wallA", AS_TYPED.wallA);
  await typeLength(page, "wallB", AS_TYPED.wallB);
  await typeLength(page, "height", HEIGHT_BEFORE_LAST_DIGIT);
  await expect(page).toHaveURL(
    `${ROOM}?shape=L&wallA=3.56&wallB=4.25&height=0.26&direction=left`,
  );

  const height = lengthField(page, "height");
  await height.press("End");
  await height.pressSequentially("0");
  await page.getByTestId("room-continue").click();

  // The appended digit completes an ordinary 2600 mm height; had the digit been dropped, this URL
  // would still read `height=0.26`.
  await expect(page).toHaveURL(
    `${ROOM}?shape=L&wallA=3.56&wallB=4.25&height=2.6&direction=left`,
  );
});

/** The screen, and the marker the sub-state is read off. It lives on the screen rather than on the
 *  route precisely because the route no longer parses anything (ruling R9). */
function roomScreen(page: Page): Locator {
  return page.locator("main[data-room-substate]");
}

function lengthField(page: Page, field: keyof typeof AS_TYPED): Locator {
  return page.getByTestId(`room-length-${field}`);
}

/** A length as the customer enters it — one keystroke at a time, so *"typing mints no entry"* is a
 *  claim about several keystrokes rather than about one `fill`. */
async function typeLength(
  page: Page,
  field: keyof typeof AS_TYPED,
  text: string,
): Promise<void> {
  const input = lengthField(page, field);
  await input.click();
  await input.pressSequentially(text);
}

async function expectFields(
  page: Page,
  lengths: Record<keyof typeof AS_TYPED, string>,
): Promise<void> {
  for (const [field, text] of Object.entries(lengths)) {
    await expect(lengthField(page, field as keyof typeof AS_TYPED)).toHaveValue(
      text,
    );
  }
}

async function historyLength(page: Page): Promise<number> {
  return page.evaluate(() => window.history.length);
}
