# ADR 0141 — Romanian copy rulings recovered from the copy lock and a test

Status: Accepted
Date: 2026-10-06
Type: Finding (recovered reasons and rulings; no behaviour changes)
Milestone: Cross-cutting (M6B copy, M7 Step 1); filed under ADR 0136 decision 3

**Why this record exists.** [ADR 0136](0136-code-and-test-comments-carry-only-what-nothing-else-can-and-history-lives-in-the-records.md)
decision 3. The approved Romanian copy lives in `apps/web/tests/support/approved-romanian-messages.ts`
(the copy lock) and `apps/web/src/messages/ro.json`; this record holds only the **reasons** behind a few
leaves, so a later reader does not "correct" them.

**Evidence tier and how to read the rulings.** Every decision is **recovered from a code or test comment
on 2026-10-06, not re-measured**. Each owner ruling is recorded as *owner ruling as recorded in
`<file>` comment, dated `<date>` where the comment gives one; not re-confirmed with the owner on
2026-10-06*, and is **not generalised beyond the comment's words** (`docs/best-practices/documentation.md`,
*A rule the owner described in conversation is not yet an invariant*). Cite as `see ADR 0141 decision N`.

## Decision 1 — the price breakdown's heading carries a question mark the frame does not

- **Ruling.** *Owner ruling as recorded in `apps/web/tests/price/price-breakdown-copy.test.ts`, dated
  2026-09-09 there; **confirmed by the owner on 2026-10-06** as current.* The owner replaced the caret beside the control with
  a question mark: *"replace the `^` with `?`"* (the test's quotation).
- **Consequence.** `ro.priceBreakdown.title` is *"De ce acest preț?"*. Frame 2D itself draws the wording
  **unpunctuated**, so the mark is a supersession of that frame by its own author; the frame is asserted
  on the wording it carries verbatim, and the mark on the desktop frames, which punctuate their own
  longer heading (*"Ce se include în acest preț?"*) the same way. The comment ties this to the price
  label's shape ("the same shape as the price label's").
- **ADR 0104 corrected.** Its decision 7 sentence (no mark) is corrected by
  [ADR 0104 Amendment E](0104-the-mockups-are-the-chrome-specification-and-the-strips-own-row-is-withdrawn.md).
- **Where.** `apps/web/tests/price/price-breakdown-copy.test.ts`.

## Decision 2 — the Step 1F list heading says *"Ce este inclus"*, in the passive voice it shares with `status.placed`

- **Ruling.** *Owner ruling as recorded in `approved-romanian-messages.ts` (the `compose` block), dated
  2026-09-15 there; not re-confirmed on 2026-10-06.* The owner's words as the comment quotes them:
  *"not Ce includem but Ce este inclus"*.
- **Why.** The heading had kept the frame's *Ce așezăm* after the rows below it stopped saying *așezat*,
  which the earlier ruling on those labels cannot leave standing. The owner chose the **passive** form
  over a first-person *includem* an implementer had proposed, so the heading and the `status.placed` row
  now say *inclus* in the same voice. **Keep that property if the sentence is ever adjusted.**
- **Leaf.** `room.compose.stepsLabel` — *"Ce este inclus, în ordinea priorității"*.
- **Related, recorded.** The ruling on the status labels (*așezat* → *inclus*, *nu încape* → *nu poate
  fi inclus*), on the dropped sentence naming the wall sizes, and on keeping the report is recorded at
  [ADR 0110](0110-generation-inserts-through-the-command-path-and-the-corner-is-structural-data.md)
  Amendment F, F15, whose own text says the strings and their history are not restated there.
- **Where.** `apps/web/tests/support/approved-romanian-messages.ts` (`compose.stepsLabel`).

## Decision 3 — frame 1F's last sentence is deliberately absent

- **Ruling.** *Owner ruling as recorded in the same comment under the id "R18"; the comment gives no
  date. Whether R18 is the owner's or a plan ruling is not stated in the comment. Not re-confirmed on
  2026-10-06.*
- **Rule.** The frame's sentence *"Pragurile exacte sunt decizie de produs nefinalizată"* does not ship.
- **Why.** It "announces an unfinished product decision that has since been taken, and telling a
  customer a threshold is undecided is not copy".
- **Where.** `apps/web/tests/support/approved-romanian-messages.ts` (`compose`).

## Decision 4 — `noPresetNotice` keeps *"nu încape"*

- **Status of this one.** The comment states a *reason*; it does not mark it as an owner ruling. It is
  the comment's reading of why the earlier ruling (decision 2's related ruling) does not reach this leaf.
  Reason recorded as stated; not an owner ruling.
- **Rule.** `room.compose.noPresetNotice` (*"Niciun preset gata făcut nu încape aici. Compunem una pe
  măsura camerei tale — durează puțin mai mult."*) keeps *nu încape*.
- **Why.** "Not covered by either ruling": its subject is a ready-made preset fitting the room, not a
  cabinet being included in a composition, and *niciun preset… nu poate fi inclus* would be the wrong
  Romanian for what the sentence says.
- **Related, recorded.** [ADR 0131](0131-the-preset-story-is-deferred-past-m8-and-every-room-goes-from-its-dimensions-straight-to-composition.md)
  quotes the opening of the sentence and records that under an empty library the 1F notice is always
  true; it does not give this reasoning.
- **Where.** `apps/web/tests/support/approved-romanian-messages.ts` (`compose.noPresetNotice`).

## Dated pointer, 2026-11-30: the "Where" lines point at a file M14 W1 deletes (ADR 0188 D9; Proposed)

Appended; nothing above is changed. [ADR 0188](0188-translations-are-edited-for-every-language-in-the-administration-panel-and-go-live-on-publish-as-an-overlay-over-the-deployed-files.md)
(Proposed) retires `approved-romanian-messages.ts` in M14 wave W1. Decisions 1 to 4 stay as **reasons**; their "Where"
lines will name a file that no longer exists, and the reader finds the leaves in `apps/web/src/messages/ro.json` by the
keys quoted above. Rulings held only in that file's comments are recovered in the amendment below, before the deletion.

## Amendment, 2026-11-30: dated owner rulings recovered from the copy lock's comments (M14 W0 item 3)

**Evidence tier.** Recovered from comments, **not re-confirmed with the owner**, and not generalised beyond the
comments' words (as above). The grep was run with the Grep tool (ripgrep), not `rtk proxy grep`, because no shell was
available to the scribe:
`owner|ruling|[0-9]{4}-[0-9]{2}-[0-9]{2}|R[0-9]+|O-[0-9]+` over `apps/web/tests/support/approved-romanian-messages.ts`
returned **94 lines**; each is accounted for below (94 of 94). "In ADR" cites the record and line read on 2026-11-30.

| # | Ruling as the comment states it | Lock lines | In an ADR? |
| --- | --- | --- | --- |
| 1 | 2026-10-20: the two back-confirmation bodies were re-drafted for autosave and approved as drafted; neither says "pierdute"; the owner's earlier "Modificările vor fi pierdute …" is withdrawn | 33, 35 | Yes: ADR 0104, dated note 2026-10-20 (`:1019-1026`); ADR 0172 Amendment H item 1 (`:1010-1012`) |
| 2 | 2026-10-18 (relayed): the save-as-preset copy is approved as drafted | 48, 53 | Yes in general: ADR 0104 Amendment G (`:1013`, "the Romanian preset copy was approved 2026-10-18"). See ruling 3 for the one detail it lacks |
| 3 | 2026-10-18 (relayed): the owner approved the generated preset name's format, "În formă de L, 3200 × 2400 mm, alb", with the finish lower-cased | 51 | **No.** Grep of ADRs 0104, 0112, 0113, 0172 for `generatedName`, `În formă de L` and `lower-cased` found nothing |
| 4 | 2026-10-17 Q-6 (relayed) and 2026-10-18 approval: the preset chooser's card has Preview only; the pop-up has Select; the copy is approved as drafted | 121, 122, 125, 128 | Yes: ADR 0003, dated amendment 2026-10-17 (`:324-329`); ADR 0104 Amendments F and G (`:922`, `:957`, `:1013`) |
| 5 | 2026-10-18 O-1: `selectFailed` approved as drafted; `selectLimitReached` takes v2's wording | 141, 145 | Yes: ADR 0104 Amendment G, O-1 (`:998-1001`) |
| 6 | O-1 (M13): the owner's own words for the editor's open button, "Actualizează presetul" | 101 | Yes: ADR 0186 O-1 (`:41`) |
| 7 | The owner's wording for the corner question, a departure from frame 1B | 152, 179 | Yes: ADR 0113, pointer 2026-10-01 (`:17-31`) |
| 8 | The owner's passive *inclus* wording and the status labels (*așezat* to *inclus*, *nu încape* to *nu poate fi inclus*) | 248, 251 | Yes: this record, decisions 2 to 4; ADR 0110 Amendment F, F15 (cited by decision 2) |
| 9 | 2026-10-20 O25: the signed-in client's unavailable-kitchen sentence approved as drafted, the Russian in the same ruling | 560, 561 | Yes: ADR 0172 Amendment H item 9 (`:1061`) |
| 10 | 2026-10-20 (O27, O25, and Lot 1 O1): the account screens' wording approved as drafted, `privacyNotice` included | 952, 953, 954 | Yes: ADR 0172 Amendment H items 9 and 10 (`:1061-1066`) |
| 11 | 2026-10-20 O28b: the undo notice, the undo page and the visitor card pre-approved as drafted; O28a (the visitor card shown after Back from an edited editor) ruled yes | 1007, 1008, 1242, 1398 | Yes: ADR 0172 Amendment H (`:1010-1012`, `:1064-1066`) |
| 12 | 2026-10-20 S13d security review F1: `passwordUnchanged` approved as drafted; the owner accepted the residual that it does not catch a password an intruder set first | 1403, 1404, 1405 | **No** as to the accepted residual. ADR 0172 `:1077` names only the S13d commits; grep for `passwordUnchanged` in ADRs 0104, 0112, 0113, 0172 found nothing |
| 13 | 2026-10-20 O17 (and "C30"): `other` takes "de" from twenty for kitchen counts only, overriding the 2026-09-10 "without «de»" ruling, which stays for cabinets | 1253, 1254 | Yes for O17 and the 2026-09-10 ruling: ADR 0172 Amendment H (`:1135`); ADR 0086 (`:277`). The id "C30" was not found in ADRs 0104, 0112, 0113, 0172 |
| 14 | 2026-11-14 (M12 item 4): the staff menu row reads "Panoul de administrare", moved last | 1212, 1213, 1215 | Yes: ADR 0104 Amendment I, item 4 (`:1073-1074`) |
| 15 | 2026-10-20 O-L3-7: Lot 3 copy pre-approved as drafted ("Zona personalului" among it); the owner may reword later | 1214, 1425, 1428, 1445, 1447, 1461, 1464, 1534, 1537, 1600, 1603, 1628, 1631, 1683, 1685 | Yes: ADR 0174 decision 5 (`:26-28`) |
| 16 | 2026-11-15 M13 O-3: the new Romanian copy of the staff presets screen (`actionPresetShown`, `actionPresetMoved`, `orderChanged`) approved as drafted | 1723, 1725, 2557 | **No.** It is in the plan only: `docs/milestones/M13-staff-presets-screen.md:49` (O-3) and `:91` |
| 17 | M13 O-11: the audit log names a removed preset, and a preset no column can name, only "Preset" | 1734 | Yes: ADR 0186 (`:9`) |
| 18 | 2026-11-11 (OQ-11 and OQ-11g, h, i, j): the M10 Romanian copy approved as drafted, for the leaves at the lines named; built from the owner's words of 2026-11-10 for the material-row sentence | 435, 496, 503, 1795, 1818, 2696, 2740, 2744, 2745, 2748, 2749 | **No** for the 2026-11-11 approval. ADR 0178 `:260-261` lists OQ-11 as an owner flag still open. The 2026-11-10 words are in ADR 0081, amendment 2026-11-10 (`:297`), and ADR 0178 (`:616-621`) |

**Lines that carry no dated owner ruling: 31 lines. The 18 rulings above name 63 lines (counted from the table's
"Lock lines" column); 63 and 31 are 94.**
- **Drafted, approval owed or pending, no ruling given:** 80, 84, 102, 103, 1729, 1752, 2127, 2413, 2419, 2425, 2428,
  2495, 2504, 2510, 2514, 2558, 2562 (M13 close or wave U5), and 586, 657, 661, 669, 718, 741 (slots and open questions
  Q7, Q9, Q10, Q34).
- **Drafted M10 copy still marked "not approved" in the lock, 2617, 2704, 2713, 2752:** the same plan-M10 wave T1 copy
  that lines 435 and 496 mark approved on 2026-11-11. The lock does not say whether the 2026-11-11 ruling covered these;
  **not resolved here**.
- **Undated, general:** 214 ("owner-approved", no date or record cited beyond ADR 0120 Amendment C1, which was not
  read), 550 and 565 ("approved as drafted (ADR 0113); the owner may reword later"), 787 (owner-authored price-book
  wording, ADR 0106).

**Not yet in any ADR, recorded here:** rulings 3, 12, 16 and 18 (the 2026-11-11 approval is the largest). A reader
who needs the exact strings finds them in `ro.json`; the lock held no more than these comments.
