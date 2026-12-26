/**
 * Corrected-source behavioural baseline established after Gate O1.
 *
 * Values are SHA-256 digests of rendered Romanian fixture outputs. The inline copy lock is the
 * sole literal wording authority; this manifest deliberately contains no second Romanian corpus.
 *
 * **Rebaselined once, by wave 6B-f, over 31 of the 300 fixtures.** No catalogue leaf changed. What
 * changed is the `{label}` those fixtures interpolate: it was `describeBodyLabelAt`'s Romanian, and
 * it is now a `BodyLabel` resolved through `catalog.*` — so the 30 refusal fixtures carrying a label
 * and the one `priceBreakdown.placementLabel` fixture built from one now read *Dulap* where the
 * domain said *Corp*. That is the owner's rename at `3564c7c` reaching the refusal sentences, which
 * had been the last surface still saying the old word.
 *
 * **Grown, never rebaselined, by wave 7F4a** (ADR 0113 decision 2). Twenty `room.compose.*` entries
 * are added for sub-state 1F's copy and **no existing hash moved**, which is the shape a copy-adding
 * wave owes: a moved hash would mean an approved sentence changed, and none did. The new leaves
 * arrive hashed because `ROOM_FIXTURES` is built from `ro.json`'s own `room` subtree rather than
 * from a hand-listed set.
 *
 * **Rebaselined a second time, 2026-09-15, over exactly four of those twenty** —
 * `room.compose.status.placed`, `room.compose.status.notPlaced`, `room.compose.rule` and
 * `room.compose.dropped`. The owner reworded 1F's two statuses (*așezat* → *inclus*, *nu încape* →
 * *nu poate fi inclus*), `rule` restates the second one in running text and follows it, and
 * `dropped` now names the wall sizes as the reason. **Four moved and no others**, which is the check
 * a copy ruling owes: a fifth would mean something changed underneath the ruling.
 *
 * **Rebaselined a third time, 2026-09-15, over exactly one — `room.compose.stepsLabel`.** The same
 * day's second ruling (*"not Ce includem but Ce este inclus"*) made 1F's list heading passive, so it
 * says *inclus* in the voice its own `status.placed` rows use. **One moved and no others**, verified
 * by diffing the 64-hex values alone rather than the file.
 *
 * **Grown again, never rebaselined, by wave 7F4b** — `room.compose.retry` and
 * `room.compose.saveFailed`, the two sentences the hand-off owes and no frame draws. **Two added and
 * no existing hash moved**, which is what a copy-adding wave owes: a moved hash would mean an
 * approved sentence changed, and none did.
 *
 * **Grown again, never rebaselined, by wave 7A3 S3** (ADR 0113 decision 2) — `room.lengthsHint` and
 * the six `room.lengthHelp.*` leaves, the Step 1 copy that says the number is the run to furnish
 * (owner ruling Q-7A3-1). **Seven added and no existing hash moved.**
 *
 * **Grown by one and rebaselined over exactly two, in the same wave's fix round** — the owner's
 * ruling of 2026-09-17 that in a room with a corner the length is measured from the corner, corner
 * cabinet included. `room.lengthHelp.wallB.text` and `room.lengthHelp.wallC.text` gain that clause
 * and move, because walls B and C exist only in a room with a corner; `room.lengthHelp.wallA.cornerText`
 * is added, because wall A stands in a straight room too and keeps `room.lengthHelp.wallA.text`, whose
 * hash does not move. **Two moved, one added, no others.**
 *
 * **Grown again, never rebaselined, by wave 7D5b slice SW** (ADR 0113 decision 2; ADR 0110
 * Amendment M3) — `room.compose.dishwasher`, frame 1F's sixth row, whose wording the owner approved
 * in session on 2026-09-21. **One added and no existing hash moved.**
 *
 * **Grown again, never rebaselined, by wave 7F2 slice S1** (ADR 0113 decision 2) — frame 1C's copy,
 * owner-approved in session on 2026-09-21 (Q-7F2-1 and Q-7F2-4): the six `room.issue.*` reasons, one
 * per issue code 1C can carry, `room.issue.unreadable`, `room.issue.orChooseLinear` (wired off until
 * wave 7J), the two `room.planWallIssue.*` labels and `room.presetsAfterValid`. A departure from frame
 * 1C's sentence, recorded in the copy lock. **Eleven added and no existing hash moved.**
 *
 * **Rebaselined over exactly three, with one leaf renamed, by wave 7F2 slice S1b** (ADR 0126; ADR 0113
 * decision 2) — the owner's ruling of 2026-09-21 that Step 1's lengths are typed and shown in whole
 * millimetres. `room.issue.unreadable` moves to the approved millimetre sentence; `room.planWallLabel`
 * and `room.compose.roomSummary` move because they now render whole millimetres through ICU's
 * `::group-off` number form with the unit *mm*; and `room.unitMetres` is removed and replaced by
 * `room.unitMillimetres`, the box's new suffix. **Three moved, one renamed, no others** — the count of
 * fixtures is unchanged.
 *
 * **Grown again, never rebaselined, by M7 wave 7E3c slice S5** (ADR 0113; ADR 0114 Amendment B
 * *Copy*) — the twelve `share.*` leaves for D10's share control, approved and locked in the same
 * commit. **Twelve added and no existing hash moved.**
 *
 * **Grown by one, never rebaselined, by M7 wave 7E3c review round 2 (R2.1)** — `share.retry`, the
 * error state's own label once its retry button stopped always reading `share.create`. **One added
 * and no existing hash moved.**
 *
 * **Grown again, never rebaselined, by M7 wave 7L slice S3** (ADR 0113 decision 2) —
 * `room.suggestion.title` and `room.suggestion.switchToLinear`, D1C's *Sugestii* card as written.
 * **Two added and no existing hash moved.**
 *
 * **Grown by one, never rebaselined, by M7B wave U5 slice S1** (ADR 0113 decision 2) —
 * `room.compose.roomSummaryU`, a U's 1F summary: `roomSummary`'s own sentence with a third length.
 * Drafted, not approved (no frame draws it), by the coordinator's ruling of 2026-09-30. **One added
 * and no existing hash moved.**
 *
 * **Rebaselined over exactly one — `room.cornerQuestion` — by M7C wave C1 slice S2** (FB-008; plan
 * question Q7, approved by the owner 2026-10-01). The Step 1 corner question is reworded. **One moved
 * and no others.**
 *
 * **Grown, never rebaselined, by M7C wave C1 slice S3** (ADR 0113 decision 2) — the four
 * `configure.backConfirm.*` leaves, the confirmation both back links open (FB-001; plan question
 * Q1b, approved by the owner 2026-10-01). **Four added (the heading on the owner's follow-up answer, 2026-10-01) and no existing hash moved.**
 *
 * **Grown by 31 and shrunk by 2, never rebaselined, by M8 wave 8M slice S4** (ADR 0113 decision 2) — the result screens'
 * copy, `submissionResult.*`: 27 static leaves and four renderings of its two ICU leaves, drafted and unapproved (Q10
 * (a)); and `contact.outcomes.sent` and `.failed`, which 5A and 5B replace, removed. **No existing hash moved.**
 *
 * **Grown by 2 and rebaselined over exactly one by M8 wave 8V slice S7** — `submissionResult.designLinkLabel` and
 * `.designLinkNote`, the done page's design link, added; `submissionResult.alreadySentAdvice.phone-token` moved, its
 * sentence re-drafted to ask for no request number. All three drafted and provisional. **One moved and no others.**
 *
 * **Grown by 22, never rebaselined, by M8C wave P4** (ADR 0113 decision 2) — the save-as-preset button and dialog,
 * `presetSave.*`: 20 static leaves, and the two preset-name leaves rendered with neutral tokens. The Romanian was
 * approved as drafted by the owner on 2026-10-18 (relayed), and no hash moved with it; the Russian is an agent's draft
 * the owner has not read. **No existing hash moved.**
 *
 * **Grown by 1, never rebaselined, by the security review of M8C wave P6** (ADR 0113 decision 2) —
 * `presetSave.refusal.tooLarge`, the sentence for a kitchen larger than a preset may be. The Romanian was approved as
 * drafted by the owner on 2026-10-18 (relayed); the Russian is an agent's draft the owner has not read. **No existing
 * hash moved.**
 *
 * **Grown by 11, never rebaselined, by M8C wave P8** (ADR 0113 decision 2) — Step 1's preset wait (1D), list (1E) and
 * Preview pop-up, `presetChooser.*`: the heading, the wait sentence, the card's and the pop-up's controls, the declared
 * adjustment, the busy label and the 1F sentence a customer who chose to generate over the list reads. The Romanian was
 * approved as drafted by the owner on 2026-10-18 (relayed); the Russian is an agent's draft the owner has not read.
 * **No existing hash moved.**
 *
 * **Grown by 2, never rebaselined, by the carousel's Select failure copy** (ADR 0113 decision 2) —
 * `presetChooser.selectFailed` and `.selectLimitReached`, which the Preview pop-up reads in place of the
 * `room.compose.saveFailed` and `.limitReached` it had borrowed. Drafted and unapproved in both languages.
 * **No existing hash moved.**
 *
 * **One key re-baselined by M8D wave W2** (ADR 0113 decision 4; ADR 0104 Amendment G, O-1) —
 * `presetChooser.selectLimitReached`, whose Romanian changed from "… Încearcă din nou mâine." to the owner-accepted
 * "… Încearcă mâine." (the Russian is unchanged). Its hash is the only one that moved; the other 574 are as before.
 *
 * **Grown by 1, never rebaselined, by the tests round of Lot 2** (ADR 0113 decision 2) — `designLoadError.bodyClient`
 * (first in commit 8a066f7d), the sentence a signed-in client reads on the design-load error in place of the reason. Its Romanian was
 * an agent's draft until the owner approved it as drafted on 2026-10-20 (O25, relayed); it is now in the approved copy
 * lock, and is hashed here like every other rendered leaf. The fixture is built from the
 * content resolver, which gained the leaf with the commit, so no fixture list was edited. The entry was read off the
 * failing manifest assertion's diff, which showed one added key and no changed value, and not computed by hand.
 * **No existing hash moved.** The account namespaces (`account*`, `claimDialog`, `logoutEverywhere`,
 * `sessionExpiredSheet`, `privacyNotice`) are not content-resolver leaves and carry no fixture; all are in the
 * approved copy lock and none is hashed here.
 *
 * **One moved, one removed and two added (net +1) by Lot 2 wave U15c** (ADR 0113 decision 2; plan M8B Lot 2 section 14,
 * CG12) — the back confirmation, re-drafted for autosave and approved as drafted by the owner on 2026-10-20 (relayed):
 * `configure.backConfirm.title` moved; `configure.backConfirm.body` is removed and replaced by `.bodyClient` and
 * `.bodyVisitor`, one of which the dialog shows by session. The new hashes were read off the failing manifest assertion's
 * diff. **No other hash moved.**
 *
 * **One removed, none moved, by M10 wave T2** — `content.static.globalSettings.depthNote`, the sentence that said depth
 * does not change the price, retired once `globalSettings.depthNotePriced` replaced it on the settings sheet.
 *
 * **Grown by 1, none moved, by M13 wave W6c** — `presetSave.refusal.libraryFull`, the sentence for a full preset library. Its
 * Romanian is an agent's draft owed owner approval at the M13 close. The hash was read off the failing manifest
 * assertion's diff. **No existing hash moved.**
 *
 * **Grown by 1, none moved, by M13 wave W8b** — `presetSave.refusal.materialNotOffered`, the sentence for a customer's
 * kitchen whose material is no longer offered. Its Romanian is an agent's draft owed owner approval at the M13 close. The
 * hash was read off the failing manifest assertion's diff. **No existing hash moved.**
 *
 * **Grown by 16, shrunk by 1 and rebaselined over exactly one by the owner's ruling of 2026-12-03** (ADR 0113 decision 2;
 * Step 1 on one screen, frames C1 and M0) — the picture's `room.picture.*` (eight), the status line's `room.status.*`
 * (six), `room.heightLetter` and `room.measureNote` added; `room.dimensionsLater`, the sentence of the retired
 * sub-state 1A, removed; `room.shapeLead` reworded, so its hash is the one that moved. **One moved and no others.**
 * The same ruling then retired the top-down plan, so `room.planCaption` and `room.planWallLabel` are removed with it.
 * **Shrunk by two more; no hash moved.**
 *
 * **Grown by 2, none moved, by ADR 0196** — `rejection.move-across-corner-width-differs-occupied` and `-empty`, the two
 * forms of the sentence a move over a corner is refused with when the two columns differ in width. The Romanian was
 * approved as drafted by the owner on 2026-12-08; the Russian is an agent's draft the owner has not read (ADR 0095
 * decision 2). The hashes were read off the failing manifest assertion's diff, which showed two added keys and no
 * changed value. **No existing hash moved.**
 * **Grown, never rebaselined, by the open-fronts view (2026-12-10).** Four `configure.openFronts.*` entries are
 * added for the scene's open-the-cabinets switch; no existing hash moved.
 * **Grown by one, never rebaselined, by M23 W2 slice S6** — `submissionResult.alreadySentAdviceWithoutPhone`, the
 * already-sent advice for an organization whose phone is not shown (W2 plan §8). Its Romanian is proposed for the owner's
 * correction and its Russian is a draft: neither is approved. The three keys that now take `{brand}`
 * (`whatsappMessageToShop` here) render "Lemnaria" for Lemnaria, so **no existing hash moved.**
 * **Grown by two, never rebaselined, by M23's suspended-organization page (owner's answer, 2026-12-26)** —
 * `designLoadError.suspendedTitle` and `.suspendedBody`, the two sentences of the page a suspended host is answered with.
 * Each hash is the SHA-256 of the owner's Romanian sentence as written, computed from the sentence and not read off the
 * resolver's output. **No existing hash moved.**
 */
export const GOLDEN_OUTPUT_SHA256: Readonly<Record<string, string>> = {
  "catalog.base-3drawer.300":
    "b24c3c27e2444ed10aecb99d162a7893048bc3e64b5fd30ef51a8f94e460d84c",
  "catalog.base-3drawer.350":
    "b24c3c27e2444ed10aecb99d162a7893048bc3e64b5fd30ef51a8f94e460d84c",
  "catalog.base-3drawer.400":
    "b24c3c27e2444ed10aecb99d162a7893048bc3e64b5fd30ef51a8f94e460d84c",
  "catalog.base-3drawer.450":
    "b24c3c27e2444ed10aecb99d162a7893048bc3e64b5fd30ef51a8f94e460d84c",
  "catalog.base-3drawer.500":
    "b24c3c27e2444ed10aecb99d162a7893048bc3e64b5fd30ef51a8f94e460d84c",
  "catalog.base-3drawer.550":
    "b24c3c27e2444ed10aecb99d162a7893048bc3e64b5fd30ef51a8f94e460d84c",
  "catalog.base-3drawer.600":
    "b24c3c27e2444ed10aecb99d162a7893048bc3e64b5fd30ef51a8f94e460d84c",
  "catalog.base-3drawer.650":
    "b24c3c27e2444ed10aecb99d162a7893048bc3e64b5fd30ef51a8f94e460d84c",
  "catalog.base-3drawer.700":
    "b24c3c27e2444ed10aecb99d162a7893048bc3e64b5fd30ef51a8f94e460d84c",
  "catalog.base-3drawer.750":
    "b24c3c27e2444ed10aecb99d162a7893048bc3e64b5fd30ef51a8f94e460d84c",
  "catalog.base-3drawer.800":
    "b24c3c27e2444ed10aecb99d162a7893048bc3e64b5fd30ef51a8f94e460d84c",
  "catalog.base-bottle-cargo.200":
    "31a3664f824ecd5881679371c395e7919ed3fbe2e10fa7566753e8edd5d65b00",
  "catalog.base-bottle-cargo.300":
    "31a3664f824ecd5881679371c395e7919ed3fbe2e10fa7566753e8edd5d65b00",
  "catalog.base-cabinet.200":
    "7b44f31c44d19f6b68d051362a37f557d1336e254c9d2900e552169c80ac28c6",
  "catalog.base-cabinet.250":
    "7b44f31c44d19f6b68d051362a37f557d1336e254c9d2900e552169c80ac28c6",
  "catalog.base-cabinet.300":
    "7b44f31c44d19f6b68d051362a37f557d1336e254c9d2900e552169c80ac28c6",
  "catalog.base-cabinet.350":
    "7b44f31c44d19f6b68d051362a37f557d1336e254c9d2900e552169c80ac28c6",
  "catalog.base-cabinet.400":
    "7b44f31c44d19f6b68d051362a37f557d1336e254c9d2900e552169c80ac28c6",
  "catalog.base-cabinet.450":
    "7b44f31c44d19f6b68d051362a37f557d1336e254c9d2900e552169c80ac28c6",
  "catalog.base-cabinet.500":
    "8d2e19a54cacbe804c174e2b7589be840f246024f3b26f00ac27196e65be4bed",
  "catalog.base-cabinet.550":
    "8d2e19a54cacbe804c174e2b7589be840f246024f3b26f00ac27196e65be4bed",
  "catalog.base-cabinet.600":
    "8d2e19a54cacbe804c174e2b7589be840f246024f3b26f00ac27196e65be4bed",
  "catalog.base-cabinet.650":
    "8d2e19a54cacbe804c174e2b7589be840f246024f3b26f00ac27196e65be4bed",
  "catalog.base-cabinet.700":
    "8d2e19a54cacbe804c174e2b7589be840f246024f3b26f00ac27196e65be4bed",
  "catalog.base-cabinet.750":
    "8d2e19a54cacbe804c174e2b7589be840f246024f3b26f00ac27196e65be4bed",
  "catalog.base-cabinet.800":
    "8d2e19a54cacbe804c174e2b7589be840f246024f3b26f00ac27196e65be4bed",
  "catalog.base-dishwasher.450":
    "6f6d6df0ab30e50a647f955e6083a343801693e981a43f2d6bc7714c08b981ad",
  "catalog.base-dishwasher.600":
    "6f6d6df0ab30e50a647f955e6083a343801693e981a43f2d6bc7714c08b981ad",
  "catalog.base-hob-2drawer.600":
    "2992a8f755eb39dac5f0350c2002ee35670297c3047590408edd8ada5caa7a97",
  "catalog.base-hob-oven.600":
    "0897a2c4244ec5462b6c2a88c7a81efc6108991e70a92f96687b81096ee5e5e4",
  "catalog.base-panbank.300":
    "a2003c02d78c5be1a1b807c1b041a6160723d8950a861928da9ac38ae7563406",
  "catalog.base-panbank.350":
    "a2003c02d78c5be1a1b807c1b041a6160723d8950a861928da9ac38ae7563406",
  "catalog.base-panbank.400":
    "a2003c02d78c5be1a1b807c1b041a6160723d8950a861928da9ac38ae7563406",
  "catalog.base-panbank.450":
    "a2003c02d78c5be1a1b807c1b041a6160723d8950a861928da9ac38ae7563406",
  "catalog.base-panbank.500":
    "a2003c02d78c5be1a1b807c1b041a6160723d8950a861928da9ac38ae7563406",
  "catalog.base-panbank.550":
    "a2003c02d78c5be1a1b807c1b041a6160723d8950a861928da9ac38ae7563406",
  "catalog.base-panbank.600":
    "a2003c02d78c5be1a1b807c1b041a6160723d8950a861928da9ac38ae7563406",
  "catalog.base-panbank.650":
    "a2003c02d78c5be1a1b807c1b041a6160723d8950a861928da9ac38ae7563406",
  "catalog.base-panbank.700":
    "a2003c02d78c5be1a1b807c1b041a6160723d8950a861928da9ac38ae7563406",
  "catalog.base-panbank.750":
    "a2003c02d78c5be1a1b807c1b041a6160723d8950a861928da9ac38ae7563406",
  "catalog.base-panbank.800":
    "a2003c02d78c5be1a1b807c1b041a6160723d8950a861928da9ac38ae7563406",
  "catalog.base-sink.600":
    "9c0b993181901a0f574fb846aae071244b4cbadfe43a338aed4a487a92bde9a6",
  "catalog.base-sink.650":
    "9c0b993181901a0f574fb846aae071244b4cbadfe43a338aed4a487a92bde9a6",
  "catalog.base-sink.700":
    "9c0b993181901a0f574fb846aae071244b4cbadfe43a338aed4a487a92bde9a6",
  "catalog.base-sink.750":
    "9c0b993181901a0f574fb846aae071244b4cbadfe43a338aed4a487a92bde9a6",
  "catalog.base-sink.800":
    "9c0b993181901a0f574fb846aae071244b4cbadfe43a338aed4a487a92bde9a6",
  "catalog.fridge-free.700":
    "eadf8e272df89a3d2f251aa391c7b3d0d94d1a29158ba01b0b679c44f5571076",
  "catalog.hood.600":
    "514c94843b809e7c1dfaeadf04792805e998cf6fbe5d78b2c423d7e0c512af94",
  "catalog.hood.650":
    "514c94843b809e7c1dfaeadf04792805e998cf6fbe5d78b2c423d7e0c512af94",
  "catalog.hood.700":
    "514c94843b809e7c1dfaeadf04792805e998cf6fbe5d78b2c423d7e0c512af94",
  "catalog.hood.750":
    "514c94843b809e7c1dfaeadf04792805e998cf6fbe5d78b2c423d7e0c512af94",
  "catalog.hood.800":
    "514c94843b809e7c1dfaeadf04792805e998cf6fbe5d78b2c423d7e0c512af94",
  "catalog.open-shelf.300":
    "39fb429873f211e2b6826e55810d78bffe7ef49eab8c2035b4a12c4d0fd48dee",
  "catalog.open-shelf.350":
    "39fb429873f211e2b6826e55810d78bffe7ef49eab8c2035b4a12c4d0fd48dee",
  "catalog.open-shelf.400":
    "39fb429873f211e2b6826e55810d78bffe7ef49eab8c2035b4a12c4d0fd48dee",
  "catalog.open-shelf.450":
    "39fb429873f211e2b6826e55810d78bffe7ef49eab8c2035b4a12c4d0fd48dee",
  "catalog.open-shelf.500":
    "39fb429873f211e2b6826e55810d78bffe7ef49eab8c2035b4a12c4d0fd48dee",
  "catalog.open-shelf.550":
    "39fb429873f211e2b6826e55810d78bffe7ef49eab8c2035b4a12c4d0fd48dee",
  "catalog.open-shelf.600":
    "39fb429873f211e2b6826e55810d78bffe7ef49eab8c2035b4a12c4d0fd48dee",
  "catalog.open-shelf.650":
    "39fb429873f211e2b6826e55810d78bffe7ef49eab8c2035b4a12c4d0fd48dee",
  "catalog.open-shelf.700":
    "39fb429873f211e2b6826e55810d78bffe7ef49eab8c2035b4a12c4d0fd48dee",
  "catalog.open-shelf.750":
    "39fb429873f211e2b6826e55810d78bffe7ef49eab8c2035b4a12c4d0fd48dee",
  "catalog.open-shelf.800":
    "39fb429873f211e2b6826e55810d78bffe7ef49eab8c2035b4a12c4d0fd48dee",
  "catalog.tall-fridge-housing.600":
    "558971d013921c59316654c2a1692a81f9d4f79278f265bde7982898cb7cef3e",
  "catalog.tall-oven-tower.600":
    "0594081c2761be778e992fa26fb1425bc1e3de6076d4e98860be6c52518630e2",
  "catalog.tall-pantry.400":
    "db06a18ab3e112c27dd1c08d69bae56fb862a0190e84320ef26a6b03dc7d44a0",
  "catalog.tall-pantry.450":
    "db06a18ab3e112c27dd1c08d69bae56fb862a0190e84320ef26a6b03dc7d44a0",
  "catalog.tall-pantry.500":
    "36b4c8e5729ff81e5f03d09918306856b90b473e28ede6d9ea0571142169a4fe",
  "catalog.tall-pantry.550":
    "36b4c8e5729ff81e5f03d09918306856b90b473e28ede6d9ea0571142169a4fe",
  "catalog.tall-pantry.600":
    "36b4c8e5729ff81e5f03d09918306856b90b473e28ede6d9ea0571142169a4fe",
  "catalog.tall-pantry.650":
    "36b4c8e5729ff81e5f03d09918306856b90b473e28ede6d9ea0571142169a4fe",
  "catalog.tall-pantry.700":
    "36b4c8e5729ff81e5f03d09918306856b90b473e28ede6d9ea0571142169a4fe",
  "catalog.tall-pantry.750":
    "36b4c8e5729ff81e5f03d09918306856b90b473e28ede6d9ea0571142169a4fe",
  "catalog.tall-pantry.800":
    "36b4c8e5729ff81e5f03d09918306856b90b473e28ede6d9ea0571142169a4fe",
  "catalog.wall-cabinet.200":
    "7b4cba50b669bc1d8158f707d88bd4cba872713ab6f8301d6e988e83bfa7b8b5",
  "catalog.wall-cabinet.250":
    "7b4cba50b669bc1d8158f707d88bd4cba872713ab6f8301d6e988e83bfa7b8b5",
  "catalog.wall-cabinet.300":
    "7b4cba50b669bc1d8158f707d88bd4cba872713ab6f8301d6e988e83bfa7b8b5",
  "catalog.wall-cabinet.350":
    "7b4cba50b669bc1d8158f707d88bd4cba872713ab6f8301d6e988e83bfa7b8b5",
  "catalog.wall-cabinet.400":
    "7b4cba50b669bc1d8158f707d88bd4cba872713ab6f8301d6e988e83bfa7b8b5",
  "catalog.wall-cabinet.450":
    "7b4cba50b669bc1d8158f707d88bd4cba872713ab6f8301d6e988e83bfa7b8b5",
  "catalog.wall-cabinet.500":
    "bb49dbbc3f5a81b65f5f80e0b9c47e9d00d534a040b12153cc58245a3f8a76f0",
  "catalog.wall-cabinet.550":
    "bb49dbbc3f5a81b65f5f80e0b9c47e9d00d534a040b12153cc58245a3f8a76f0",
  "catalog.wall-cabinet.600":
    "bb49dbbc3f5a81b65f5f80e0b9c47e9d00d534a040b12153cc58245a3f8a76f0",
  "catalog.wall-cabinet.650":
    "bb49dbbc3f5a81b65f5f80e0b9c47e9d00d534a040b12153cc58245a3f8a76f0",
  "catalog.wall-cabinet.700":
    "bb49dbbc3f5a81b65f5f80e0b9c47e9d00d534a040b12153cc58245a3f8a76f0",
  "catalog.wall-cabinet.750":
    "bb49dbbc3f5a81b65f5f80e0b9c47e9d00d534a040b12153cc58245a3f8a76f0",
  "catalog.wall-cabinet.800":
    "bb49dbbc3f5a81b65f5f80e0b9c47e9d00d534a040b12153cc58245a3f8a76f0",
  "catalog.wall-lift.300":
    "00102dc6ec45b8a74b033c02a7cda6cb019acb310f0397fb0baff35709d698d2",
  "catalog.wall-lift.350":
    "00102dc6ec45b8a74b033c02a7cda6cb019acb310f0397fb0baff35709d698d2",
  "catalog.wall-lift.400":
    "00102dc6ec45b8a74b033c02a7cda6cb019acb310f0397fb0baff35709d698d2",
  "catalog.wall-lift.450":
    "00102dc6ec45b8a74b033c02a7cda6cb019acb310f0397fb0baff35709d698d2",
  "catalog.wall-lift.500":
    "00102dc6ec45b8a74b033c02a7cda6cb019acb310f0397fb0baff35709d698d2",
  "catalog.wall-lift.550":
    "00102dc6ec45b8a74b033c02a7cda6cb019acb310f0397fb0baff35709d698d2",
  "catalog.wall-lift.600":
    "00102dc6ec45b8a74b033c02a7cda6cb019acb310f0397fb0baff35709d698d2",
  "catalog.wall-lift.650":
    "00102dc6ec45b8a74b033c02a7cda6cb019acb310f0397fb0baff35709d698d2",
  "catalog.wall-lift.700":
    "00102dc6ec45b8a74b033c02a7cda6cb019acb310f0397fb0baff35709d698d2",
  "catalog.wall-lift.750":
    "00102dc6ec45b8a74b033c02a7cda6cb019acb310f0397fb0baff35709d698d2",
  "catalog.wall-lift.800":
    "00102dc6ec45b8a74b033c02a7cda6cb019acb310f0397fb0baff35709d698d2",
  "contact.fillNotice":
    "42f70de85744f09b02c8115abaad44b5213417af641af92a9f8a4b7ae711ab6b",
  "contact.fieldErrors.CONSENT_NOT_GIVEN":
    "4b83fb4ea543fad41669efd78ee4f65f5e9aa7f88d3c71aa3e0dab94e5932dd4",
  "contact.fieldErrors.FORBIDDEN_CHARACTER":
    "eb900fff42616414fb6efeca321ff19a95f9683ee79dba9f580e1978417132f7",
  "contact.fieldErrors.MALFORMED":
    "50270b694acbc11eae299aeecafe879bc224a8e739cd4a4a89efd1c68a38debf",
  "contact.fieldErrors.PHONE_FORMAT_UNRECOGNISED":
    "e402d9ac226de7b56b84146e7347f9b4eb320486df590b434446303aa328d070",
  "contact.fieldErrors.PHONE_INTERNATIONAL_INCOMPLETE":
    "73a5818fce70539fbdfc00e52f22e35db0040956ecb82fe30e882eeace5c7b4a",
  "contact.fieldErrors.PHONE_INTERNATIONAL_TOO_MANY_DIGITS":
    "061620fa7d62df78aa329aa7189126cbab35317c3c519762b5deac72a8fe55ea",
  "contact.fieldErrors.PHONE_MOLDOVAN_INCOMPLETE":
    "00805ef85a2c98c7aa8d8cd5f247a3f525e4b088b6f70d045c0607ea26e047be",
  "contact.fieldErrors.PHONE_MOLDOVAN_SECOND_ZERO":
    "f6502b593eccae8f41381353939fc473ddf9a1ee0bce8015ba316f38fcb4ecad",
  "contact.fieldErrors.PHONE_MOLDOVAN_TOO_MANY_DIGITS":
    "e1fea3bff2ea95788c582ed22a4e4355f467d020765b9b579412e644e6de8313",
  "contact.fieldErrors.REQUIRED":
    "ee509837a93c10689cac3d8cbf3d9cdac4b9b3d41838f76e30b9598afb798b01",
  "contact.fieldErrors.TOO_LONG":
    "9c0012462a2dc13d99bb1bedce15f98a0141e9593ab15f1260f056a2e1c35368",
  "contact.outcomes.conflict":
    "331ccff3f8c077d3094611ba1698360ddcea490bba0f6a032f33a9834dd8cf35",
  "contact.outcomes.designNotCurrent":
    "0a8d9ce582305b2ad12fcd54a4c50506a4b63c90b0bfcae1ecbbb79c33d8c657",
  "contact.outcomes.limited":
    "d0cf12b1439521b8ad015b4350375fc209a81b6077070f94c60a6661cf54d6d8",
  "contact.outcomes.limitedTomorrow":
    "c15fb2a8c67f778cc2059bc2d2c50c98de027233d2a0b14b3a7978660de54462",
  "contact.outcomes.refused":
    "1acb1e12ff737bf7f7bf04c52abbc1533510513c59574f35fbef90ad07235d81",
  "content.globalSettings.appliesTo.count-0":
    "2a9c04de9392c99edbbac0b1949c9d0bbdd3eb9f867419197e83db53a4713f4c",
  "content.globalSettings.appliesTo.count-1":
    "9fd2bb49ef1171c818cbd8040938596d1ae8aa4496035029b05fe5bde76114b8",
  "content.globalSettings.appliesTo.count-100":
    "fc2249d911956afed42b6f0362a0f987224e2b8051502a20d3ee400189c05d73",
  "content.globalSettings.appliesTo.count-101":
    "c95ab1d47b1a7cab2352a13ea4027e1d2fcff79361cb6a749840ccd63f56bc02",
  "content.globalSettings.appliesTo.count-19":
    "8bc64c62a35f431fc0931ba8d1ee90cff06e208adc700dd74f355ead2a72f2f9",
  "content.globalSettings.appliesTo.count-2":
    "abcbe3a31f5d3661d38527a8201533555867fa19e6c38e5baa2e62b7dd008ff3",
  "content.globalSettings.appliesTo.count-20":
    "28082585f6db6d7fb99cacb52e34b6174a7bf805b57f2a6a0278446eef39d510",
  "content.globalSettings.applyRefused.material":
    "c71812f8c2c932aa12208871e09a1e692f8b2f4d22d24e105536c882ee6494ad",
  "content.globalSettings.depthNotePriced.700-mm-0-percent":
    "e02effc2057ff48b699e141fb68933063bdc81ad7a825a5017ef96d68bb4e58d",
  "content.globalSettings.depthNotePriced.700-mm-15-percent":
    "555c2e68c31da0fc921002a621aff39ac46c4cf77e46de93c40c96d1b9c213ef",
  "content.globalSettings.depthOption.600":
    "0bd37af88c9a52e783ad75a3d633f6376464c84d50ad5d0fa96f5c8ee58a380d",
  "content.globalSettings.depthOption.700":
    "19643bb359dabf6cdf59f6c988962223f5f631d154c24ee14f5b1f175de3e8d9",
  "content.globalSettings.materialResetConfirm.body.count-0":
    "e01a418c2d7f50d474e6b62a31ccfcd21430098f431b2738f930cc6336aeac87",
  "content.globalSettings.materialResetConfirm.body.count-1":
    "f458df5e4f337a5a28ec3abc78d4aeb59b7565f17d2a54ef576a1b8401e55811",
  "content.globalSettings.materialResetConfirm.body.count-2":
    "02e2214075f6734e69d8f441fd41f5118dc826ca09e5d456db042322c4b490e7",
  "content.globalSettings.materialResetConfirm.body.count-20":
    "0527f491e540f5c6c3f8e5553cacb0a589d0fa216896ac2e9ee510d805bf774e",
  "content.globalSettings.pillColourValue.free-colour":
    "75f2484794b62cad67a12bdb046a89dfbb7c4b0779a59d655c70f64335587eb2",
  "content.globalSettings.pillDepth.600":
    "46c47f015b18b00be35d05f6a03a108b44801010722ce331c6afafd459d882b3",
  "content.globalSettings.pillDepth.700":
    "6adf00166579077710aca227ec2c310ca3342f0dbbb7f12b4c87ef326773ef63",
  "content.globalSettings.pillHardware.feronerie-hettich":
    "6b147de14ca01f47627767bede110b0d7d14813d604913a059fdc51a13773ebb",
  "content.globalSettings.pillMaterial.pal-melaminat":
    "c4ba658ca41e55b7879b17e2227ce30cfb7b55005bf8a62c86f919b19876befc",
  "content.globalSettings.pillNameAllSettings.four-settings":
    "f0b9bc654a635e5930846d4642d66b2ebb17d7d93512e2b87f6866b415626a7b",
  "content.globalSettings.tierDelta.large-delta":
    "873c14d01225012b97392a27475b973d9aa76f036cac358704a38f195a1160db",
  "content.globalSettings.tierDelta.small-delta":
    "12d5689496dbbcdac9ab8bd65f388f9b2b0745e1201abd61f9df89746a1ff92c",
  "content.leadNotice.figure.label-and-amount":
    "a88ee83551961752909fc0b7588121c6fa9dd36710628b7d3c8a404acf64d93c",
  "content.leadNotice.groupCount.count-0":
    "f3763481c92d3af8baeda91f7954df439cf78fc80983642928ce591f5139b490",
  "content.leadNotice.groupCount.count-1":
    "3b04b818cc5b00bb157e5805bdf95f3863195b152a41032b67bb262da7af8e04",
  "content.leadNotice.groupCount.count-2":
    "ad69ec3957dfb27088eeb256a6813d619c11c7149f6b91f27b25887bb4b3ab02",
  "content.leadNotice.groupCount.count-20":
    "e5deb256ec83f2e018ff23fef9b3d221f7b3d6d4c47631b1a7aed04d94db080d",
  "content.leadNotice.preheader.with-locality":
    "5ebe11235a91075b93ff150ade309c9ba94058c7d03fd8b3ca4034e6e49288c9",
  "content.leadNotice.preheader.without-locality":
    "63ffd0f3694aa603ea63e09d3777af261d730c1f8754c9c7ba2fd428705a2fc3",
  "content.leadNotice.line.label-and-value":
    "b049cbc443e696cbb4917a2ab920bed23bd710e449bcfe0952351a6903d683a4",
  "content.leadNotice.subject.reference-token":
    "0450a1f96e3786c857a30d1736736c6f2eff07690a91c34025c815b651ca06d7",
  "content.panel.countForBody.count-0":
    "c07acd2f15272cd9bd67e7a330d5d74855a92b313042fefd9427b50ca455de36",
  "content.panel.countForBody.count-1":
    "6082a67347860eed7d9a9ef77faaf714912afbba05899e561dd3609c3fa5d0f8",
  "content.panel.countForBody.count-100":
    "cc141b888656de26bd4cf87431b8754041a259e21399b9bea8e09b07dabbc4f2",
  "content.panel.countForBody.count-101":
    "05b28d5fb4309b5ab4dfa2acecb9dbec16f132f0b9246462052c5d7daa3a1426",
  "content.panel.countForBody.count-19":
    "0f57c5c236d6f73134abce371cddfd825e6ed3b944b582f98ad9a87bd99fb16d",
  "content.panel.countForBody.count-2":
    "5603e47123a7eb0af8d077113a241759c9a2045681e8cf42c5a28dc2a55ed812",
  "content.panel.countForBody.count-20":
    "19388239fc26731a5e209f7aa5b1de722374197e281781baf8a413a0afc9d6d1",
  "content.panel.countForSlot.count-0":
    "0e17522a5a4fb7a2ad8e9914ac2d300211c7e92dffa0394fa6e3e2e84a0dc5da",
  "content.panel.countForSlot.count-1":
    "6ba3911b182a24a855fc804d2d2f63facc9e18c2c3899ebb7cefe1f9315fae0a",
  "content.panel.countForSlot.count-101":
    "d3bab98e74bb1b0130e86f1745b16bc544a5a22dd8579eadd8da3d9dd80ca282",
  "content.panel.countForSlot.count-2":
    "5ad6eb8cf5e7afa6ec32c30d2e592d74e290dd2d03df4bc5495387c16e10d40f",
  "content.panel.countForSlot.count-20":
    "56436812994246271997f1e52182ad64607d6b12428064b4826caecf352a9e11",
  "content.panel.headerMeta.wall-a-base-600x860":
    "efc4ee7681d724f2c43568de06c643f6b265c31616200f36dce1d389505ed12f",
  "content.panel.noOffersForBody.base":
    "ae43b8d7d0a89604db1b7d8c834c3a4da56399ac1223c3f58afab41c60f51c29",
  "content.panel.noOffersForBody.column":
    "eed54af272b742280e4bc39176927bb3f53174ceb51df5ff09fc40141ca6c8c2",
  "content.panel.noOffersForBody.wall":
    "6f27f59519cd4bc0c2aa8ea88603ec98d7bf00a439f1c6b908e21c1a8c930ed9",
  "content.panel.noOffersForSlot.200x700":
    "7d1f0229f6b7ed30638be28eb6e91dde3335390a74c89741a60a7ec28735745d",
  "content.panel.noOffersTooNarrow.150-under-200":
    "a045edeeff240e49a07bef9e2bf6fd3682ee4f55a8e902ace051af46f754d3a0",
  "content.panel.noOffersTooWide.900-over-800":
    "abc02a79d71aede8adb98691ff0a2b97cd53adb3aa2158ae01a47fe6b22a2037",
  "content.panel.offerSize.200x700":
    "3646668ab0a0d9dbaa7992fd242dd9f3c7695bef454b94296f320f68f7d16e48",
  "content.panel.offerSize.800x2200":
    "4901a345aa342668bbc26df5468edb2533f9064fde9fa39404741c3ec36c4d91",
  "content.panel.savePausedNotice.00:00":
    "18aa66ed3538cd9d7946edbf83f5fca76efa3d658e39009f80dae785fa1b1f61",
  "content.panel.savePausedNotice.14:05":
    "54312aed0713368c377c95cb03059dc7d988c19368a7ca027a6005e057b40042",
  "content.panel.widthValue.1200":
    "0b59daaed9b5b81a8a41a849cdac4b40b910b8773e4e237c2045f959098c7ce5",
  "content.panel.widthValue.200":
    "24f23b829d06996aea12e5ffe32500c999c9a39435f5789093362fb415de7c08",
  "content.panel.widthValue.800":
    "f69f628b976324f7c95133f9a0bf3ac0d9a15fa7b45782e09012d4c4b25a746a",
  "content.panel.position.blockedName.label-and-reason":
    "f8d13548a2f28a5868fc466d9c1e65802615e395f1b8b80e1b033e1029bd0cad",
  "content.panel.position.extendAmount.50":
    "429579e6f6810cccda9c01507bc98f17e4c2406050aa66689979ffd9f22d858e",
  "content.panel.position.extendAmount.200":
    "86d53e317431c2f8bad0e9d4ffd4adae4b4d7bc95fe295062711697c31672941",
  "content.panel.position.extendOfGap.200-of-1000":
    "bc3c7de3ae98aa1f9599b9c6bc603482c5f0cb2ba433632279fc839b7552b6f8",
  "content.panel.position.extendName.200-to-800":
    "44498a39da2a0b071191cd22f202648d119edca6a25607e94ae08f879e223fa0",
  "content.panel.position.confirmExtended.650":
    "fc764059e7f7d940510bbc5b04c701e3dc9f5a2e564e83906787a9c3ef25c176",
  "content.panel.position.confirmExtended.800":
    "e1d1aabdb2b973ca72b7adf7ee7be8a49bc2a3b0f20922ac7a410669aa173b7f",
  "content.price.amountWithCurrency.0":
    "fffb5e471dd378e7ad12cc7d4e618e2fd3bb4e1313c7d50bb67b95c7cc63de24",
  "content.price.amountWithCurrency.1_000_000_000":
    "2bda1bc71d3b5108018893d4b2eb9fa6d59123071a376c0276e069bd6a618f1c",
  "content.price.amountWithCurrency.43_000":
    "3c5b36d09c775bdac0e8c214b4f280023b4354c7726adf067de0193759a00c00",
  "content.priceBreakdown.depthLine.700-mm-15-percent":
    "062401fec2dfb9f3a742a678f0dba5ca4fc4b1e66687eba038356b7dfab73469",
  "content.priceBreakdown.groupHeading.wall-a-base":
    "27f6f9677464002cbd9c9fb2e906fc090f38b0e6b6b056e3b0fbbda0123d22a3",
  "content.priceBreakdown.groupHeading.wall-a-column":
    "de6b369359cfa459a5106450c42ba85b71a4ed5bac7fd3a946da08577f39bfd4",
  "content.priceBreakdown.groupHeading.wall-b-wall":
    "f0ecf1a3ea637ce95ea20d61885742c92a19789c36ccca4195249c803297394f",
  "content.priceBreakdown.placementLabel.base-cabinet-200":
    "c381cc4b0cdb75f420a04fd43c35a51adb80a8ffafdf877a67f557f3bb6d1f4e",
  "content.priceBreakdown.placementLabel.base-dishwasher-600":
    "839b3a9b42e2e68525418324486658e97570328f049e0159038137fcaebe18e2",
  "content.priceBreakdown.wholeKitchenLabel.accessory":
    "a0ed47cf816eda2cd349fdb178e2f22a9463d31f45425cae894bd668c2d38c7c",
  "content.priceBreakdown.wholeKitchenLabel.hardware":
    "19e4d026b84f44efe22141222fed0b40bf2b26858ad820da85135a2996f7b936",
  "content.priceBreakdown.wholeKitchenLabel.material":
    "3ac2b136c5b55303cfa80635f7ed6086e29f88a083f99bc9a50fced1ec71d5ed",
  "content.contact.fillNotice.email-token":
    "42f70de85744f09b02c8115abaad44b5213417af641af92a9f8a4b7ae711ab6b",
  "content.submissionResult.channelLine.email":
    "d39f8b0a2c38034a1f433f0fad6cf2b0139192073c94eacf6236aaad5429b90a",
  "content.submissionResult.channelLine.phone":
    "58b068e26b7757f66d1392e57f64cf33864132c532593e6986fff819d3adcfde",
  "content.submissionResult.channelLine.whatsapp":
    "ac05e2987222912765a9b1a8c311285d52b7e787fa62ea0d5147656058f43e87",
  "content.submissionResult.alreadySentAdvice.phone-token":
    "9ff400025dc8bbe800d30dd2622248165d9db76c218feebba27581c7eb890378",
  "content.submissionResult.whatsappMessageToShop.reference-and-link-tokens":
    "cf8940b99576380ba3c92b8101f43c445764745e932b4f8deef537380c070e65",
  "content.static.brand":
    "90c998f600c03eb6652f8ade70c80a209d98dc31635b28644a01fd44e7d833d7",
  "content.static.configure.back":
    "4bfbe1717bfe9d344704abd58c6957384246befb9b22421e1df335a081f49efd",
  "content.static.configure.backAction":
    "43d3098298b6c977289100d20e77ff8d3274e4f7333e01fc200b5e88d7e7f541",
  "content.static.configure.backConfirm.title":
    "bbfaf5ca44d630a682af906e8c8af494cf1b1eabdc7082a88e5f7f399f22e789",
  "content.static.configure.backConfirm.bodyClient":
    "7a1a4222e0793e3f4100f41d28bb79a9a377e408ceddb1778558f5c278ad1a9c",
  "content.static.configure.backConfirm.bodyVisitor":
    "fa6a33a56c725ac03450ebf6ff3e3b6eb4935068247900f454240b6b3222a55c",
  "content.static.configure.backConfirm.confirm":
    "9f9aeea8945cfe0f0aef5568c8c2ebaddae1aa440d0619932106f2474ec94277",
  "content.static.configure.backConfirm.stay":
    "0f56d6d006edf3e75786fdf4b706166c02a1cbf6f34eca0c6a16c3275f078126",
  "content.static.configure.cameraGroupLabel":
    "3d05f2d6ca7168d9618a83204ce235370febe452213c882a6d0600ec74ba3ab8",
  "content.static.configure.cameraRowExpand":
    "034d82586d853cadd03fe4c76ebba41afa695e504ee40b1bb09981ddadb4e7e4",
  "content.static.configure.cameraRowCollapse":
    "7eddbcf9a0961af7fb61df5a61e48c047fde4bf01f05f2bdece7641ff68044d5",
  "content.static.configure.openFronts.toggle":
    "837fe24c14950c598c5dd24c7cabca30df3c7857c9760346b740f9c78c7bcd1e",
  "content.static.configure.openFronts.openAll":
    "c28484a445e71e19773e3ec471b561fbba07efde5f7b4665639ddaa1e0021364",
  "content.static.configure.openFronts.closeAll":
    "34009f5939594ad230cf03b679f9527d251536bac77515fba57a5edf623c94a5",
  "content.static.configure.openFronts.hint":
    "7e76476da8d9db1e37d043965877ab88383784d58f93c8c14c890643ba7ab1f9",
  "content.static.configure.cameraPresets.overview":
    "b62c2b4091f88a97cf6ab57a26760a0a1ad6cbeb86a76891b4760f794d21cf5c",
  "content.static.configure.cameraPresets.wallA":
    "093642fdd3ae144d6efee42eefcf43c9154528c47e2d692700ef8ff3481de870",
  "content.static.configure.cameraPresets.wallB":
    "0fe4c619c2a80b68bc95fd2d2c66e91880ebbf887c4213cceaff0a2209277f97",
  "content.static.configure.cameraPresets.wallC":
    "3c9eb93e9ab7686ae3bb2a8b146948e745a027877479fdca591dc25c758047d3",
  "content.static.configure.loading":
    "fff58e0d5274b9323b1d417339767816cc64fdbb2be12d731af5db285f61b75a",
  "content.static.configure.locale":
    "0049aa51a630b7912728071542a064ffa7d385e0d14429bd59310a8347505815",
  "content.static.configure.localeMenu":
    "c554551bc4543fc5ccf1e89b538d3c52aaa0b8f062a26f972e06ce8afb3fd72e",
  "content.static.configure.orbitHint":
    "a5a1d7ed1a50ecf519875a76a7e93fee7f415734480aa8cfa92db9b2e091189d",
  "content.static.configure.overflowWarning":
    "66ed6d02b3d2d6c37b1163c62389acb9d4e9382aaa930320a718a4333dbb5db8",
  "content.static.configure.reviewCta":
    "be61361617f947e12eeed1e734cd40c511ab4be07453ce5a8932872a659b41fb",
  "content.static.configure.step":
    "1f11cfd1485d94a3d9bcdaf7e44838357f30dbc7459b40289fa04b76c249dd9c",
  "content.static.configure.stepPill":
    "401133a5a31266432a69f7be1858b12a1c9334b94a3d2402e0894085b83aa55a",
  "content.static.configure.title":
    "07ce2b5d11b5801c1b4cbe81745f97e16393c937af5d00242713709dd3e30f1b",
  "content.static.contact.callToAction":
    "1821479cbd06a14bae4559afe70205a5b0bd5d8e8b46a89a18b1a1b6aa7f59e7",
  "content.static.contact.channelLabel":
    "451b9263edeae639f646eb11b5d378ea538b5e894076393907398159b7d4428d",
  "content.static.contact.channels.email":
    "0a5513a8cfdb049b6f487eaebf80b864146dc904f446e28b1835160e14ab325c",
  "content.static.contact.channels.phone":
    "fa6906d76ee94d4e8d05a2424fb89005840522ab6dec0ee8055247424977169e",
  "content.static.contact.channels.whatsapp":
    "6a40edf1fc87a29f243a7eefdbed57d19bfe16ab2e039d7ae1a44c097297e2f3",
  "content.static.contact.consent":
    "9e3d46fb256e88b3d008278b0920b51eff6f6b9f39e51923a2f9ae16fd69d965",
  "content.static.contact.consentProvisionalMarker":
    "3fe9f085f96cda753c28ff70ceaebf4d27fc1d474ae01c5d14111b13e4e8bf08",
  "content.static.contact.emailLabel":
    "deb062e302c598be7d34a06fe832db5b3eba5ef4e6b40c67da7323c113db826c",
  "content.static.contact.emailPlaceholder":
    "b1dc881c54d1fbf45b7e82339fe10b583d9c21a6f787470c93a60b09ca0d5fa4",
  "content.static.contact.heading":
    "86aa974574721981bb24f030f9e93e165bf4151a5e993fbed32bc533fe4405a4",
  "content.static.contact.headingNoDesign":
    "f565664fcc3d29c19bf049446b9670f007f4ae49daeff54ee367d0cd3a03ab6e",
  "content.static.contact.localityLabel":
    "e0059128feee59d5a180f803dd2325b26b74b879a4e8cf222706b9cbf73ecacf",
  "content.static.contact.localityPlaceholder":
    "be6a61b8bc420138b429ae08792b2c6a92c0bc55c43d1fcaba5c84dca213b3d2",
  "content.static.contact.nameLabel":
    "582ee8efec80e56421c29aa409444c9d002ac69f35c1bcab2292d01d9e202d1a",
  "content.static.contact.namePlaceholder":
    "b54f1d8a41645cda70eeebb724b921269677bd51672b61a170062e61ab0e81a0",
  "content.static.contact.phoneLabel":
    "fa6906d76ee94d4e8d05a2424fb89005840522ab6dec0ee8055247424977169e",
  "content.static.contact.phonePlaceholder":
    "60d99c71ecddb09db619f5a743b529a7bcb68e47514e7fae907a752e1123eb5c",
  "content.static.contact.retry":
    "a09d291920163176979b89a68e755b38cc0e872ea454ef9a2d6841b1d6e876f7",
  "content.static.contact.reviewLink":
    "be61361617f947e12eeed1e734cd40c511ab4be07453ce5a8932872a659b41fb",
  "content.static.contact.sending":
    "6a6cc3bdab85df3fd544ef3f7517c71eb9471a45f5055e1c8273f43c0789d485",
  "content.static.contact.sendingLine":
    "1f2e6d6876856e1057c19b6176213a1d61ac0e9999f86b8f20b8652da1bcf6e1",
  "content.static.contact.sendingLineNoDesign":
    "60034babf5143f81b2d2081ef0c7de9667d17782cf7929eec59270870a97ea23",
  "content.static.contact.subheading":
    "b4745e53a4cfe7eae3150e311d5cc8d28212fd5845b357ce94ebc9eb007def6d",
  "content.static.contact.subheadingNoDesign":
    "aadfc188c57cd771906fe6030b5799bc4fa9181f3b6554c0d066f6cef1e073c8",
  "content.static.contact.topBarTitle":
    "2b5c3d26721ae9c350cf3009318b626f0fc8a90b4a2ac0ca8099c05aa849282e",
  "content.static.contact.unavailable":
    "40a9c65b913f23cc94923080aaebeed5a11260237a6148eeca45c637a1b10005",
  "content.static.submissionResult.topBarTitle":
    "e54fe1fc0b5a0169dc0cb12e19c74d2f4dc066721330275205567ed863e2e81e",
  "content.static.submissionResult.sentHeading":
    "7fd5dbafa4de9325784a368f410b27097ca13f80b250df140251b8bed020ac48",
  "content.static.submissionResult.referenceLabel":
    "472165a23f6e0d3467324d040ac749bac38d0b0d899f52c9411c4f51fb6d786f",
  "content.static.submissionResult.copy":
    "a35a3851d68320f92b07859891dabb14e750ef8b12af123ce0cafe4e532c9d20",
  "content.static.submissionResult.copied":
    "5f912b909dc3b0a62c5e719fc374e323937098bddd80fd8d690d1323182a7cb1",
  "content.static.submissionResult.designLinkLabel":
    "3ceeb9885ac738ec14f522ad577fd6b9cbd26c2ea48076313bf1ef6900a332ff",
  "content.static.submissionResult.designLinkNote":
    "3e0d7fa334818590e622a58f043a6426c434e5071f01926043dcd31f975d6fd1",
  "content.static.submissionResult.channelLineWithoutValue":
    "bc571755ab6f6b6f9e49f038b67079560cf22e5cafa7407521c5dcda900816a4",
  "content.static.submissionResult.savedSentence":
    "c082ce0d4a578b243c8e9fb869b3ceadbc936e28de18574e6db344823e3380a4",
  "content.static.submissionResult.nextStepsTitle":
    "da42ee4dd40b383b6cd4839eba286dea0de5d2201dc32f0e34d3b9d0efdf602d",
  "content.static.submissionResult.nextStepsProvisionalMarker":
    "3fe9f085f96cda753c28ff70ceaebf4d27fc1d474ae01c5d14111b13e4e8bf08",
  "content.static.submissionResult.nextStepVerify":
    "795100ab269f705580c6f0bd3d00a013ad85bf589fb5c614cdd8193eb283e0ef",
  "content.static.submissionResult.nextStepFinalPrice":
    "43f3ec3d12126298be9e67c21ce4e541e739eb9a979d54afe4836e0abeaa95c6",
  "content.static.submissionResult.nextStepMeasure":
    "8c2bf41aa7b41a7ae56c4170f29ebf353c353521353b37588b1ec51f1ce035f5",
  "content.static.submissionResult.backToDesign":
    "4bacf284940731b6851ab2377b3a3b611168243cf5a2bca1fa0e4cc4aaadde78",
  "content.static.submissionResult.callShop":
    "eee9a90fcbd1ed596d9374229ea138256624357db1bbf0657f6949f327a8fb2f",
  "content.static.submissionResult.alreadySentHeading":
    "99772e640643506775ac2d45f06c5d455d8933a502f5ce431c909a4078b5f6dd",
  "content.static.submissionResult.alreadySentAdviceWithoutPhone":
    "a9cd60fa3cb291a5fa50954dab2529dd34abd0c5ebafac0da858258d68d8a859",
  "content.static.submissionResult.alreadySentChangedKitchen":
    "921a23d4bbadb0591ea6d320b16210ef47c1fe1af21e9ccc609ed3a36cdebe38",
  "content.static.submissionResult.reviewLink":
    "be61361617f947e12eeed1e734cd40c511ab4be07453ce5a8932872a659b41fb",
  "content.static.submissionResult.sendOnWhatsapp":
    "badb0bdfee3c1541b6685f4610f7ebd377df6cb4f2b658f893f3aaf4a85e0a8d",
  "content.static.submissionResult.openWhatsapp":
    "d9772c4c75987cad3a21f93a15d51862f3302d479fa09bdc7296f8ae386bc939",
  "content.static.submissionResult.noRequest":
    "b6bcb977d2343a5f12d28489826760650e32a4bd51637daf1d384042cebca166",
  "content.static.submissionResult.notShown":
    "b876cb1b0e00ea3f953950da352f2efd2dbe7318fa1a0b59963ad63fbea11831",
  "content.static.submissionResult.failureHeading":
    "8fb58abca48250234f96f984b4b28538283f49cf36ccd014a4effea325d271e8",
  "content.static.submissionResult.failureLostConnection":
    "779bb701f6d1110c3b72c4e127a0055ed3593379fa8ee870d6115ee3915b8fd3",
  "content.static.submissionResult.failureNotSent":
    "9ecccfb921b3b86b752562bae357635dbd91cf99f4b3ac6316bc0550076251fb",
  "content.static.submissionResult.failureKept":
    "d4131dbaab3f44e160827e82c8e8e07ab44adac221f6100cc1338cd586430edd",
  "content.static.submissionResult.failureKeptNoDesign":
    "12f4c727984fe0d07de336e81a1829ffd9aee4151fd40faa009738e851165f66",
  "content.static.submissionResult.keptTitle":
    "ee297fdc1ab46433c6bbb55d804aed93a6bc0099b372e8fe7e909fc49abb53c9",
  "content.static.submissionResult.keptContact":
    "08bc21da3688dfe9f1dfadcac6fd0685f900fe4652ba6199dcc59e08bf2d785f",
  "content.static.submissionResult.waitingForConnection":
    "23488e1a053f94dbae1a96590b03889202d9d334d84ed997ce567abb351e8053",
  "content.static.submissionResult.retryAutomatically":
    "edf508c9ed4de80bda2723cdf3e457bd21c8f49df15f2f1b10800237a9b978e3",
  "content.static.designLoadError.bodyInvalid":
    "7939b8956d8f17fca2ff3dd0b2bf59e4927868693c66406f85841bcfe86d75f5",
  "content.static.designLoadError.bodyNotFound":
    "044b94e8669ef281e8a9015474dd79e4f1ea0dc865b86b89401e14ecfe642e2c",
  "content.static.designLoadError.bodyUnavailable":
    "62e841d6fa2ad1cb1b76225f9fd56c1feb8fb7df598a4c1375057a2385ced330",
  "content.static.designLoadError.bodyClient":
    "db577ead559c57c58be0ffd14930668a76ba180eeab88c402dfcaa1a441b6574",
  "content.static.designLoadError.startOver":
    "f8bd1e318dbd3207ab51234b0fb230f5f56670d0076c392747c50bcaa5e53f66",
  "content.static.designLoadError.suspendedBody":
    "1cbf4adb55d271320add728b1e31a426c324af3cb371f540206c4e5ebb6aaed9",
  "content.static.designLoadError.suspendedTitle":
    "db91298639ce6a3879a6e481404deaefc31a461e8144191e615ee938265d6b63",
  "content.static.designLoadError.title":
    "4103e060bec73757ae0e165cfc31caed62f4f99e393ce63a2044bab20eb55e5b",
  "content.static.designLoadError.tooManyRequests":
    "a3c0e2fcd3a4f9ce618bfb6bbde565f62ff3b9992ad951423ce20bd68bcfcbd5",
  "content.static.designLoadError.tryAgain":
    "a09d291920163176979b89a68e755b38cc0e872ea454ef9a2d6841b1d6e876f7",
  "content.static.globalSettings.apply":
    "746d927d211e8403352f5f3cb76a9ebe07b07461e94c3895491729351ebc39f2",
  "content.static.globalSettings.cancel":
    "dcdbb4939c0452277a19c8a833b0f1792525ed16817f00480727809df974bb2c",
  "content.static.globalSettings.colourHeading":
    "8eeb45a4c1771758345a3fb7c4dd85c148f27cbbfa1bd41e24b99a3b7bcd2308",
  "content.static.globalSettings.colourNote":
    "b9fc1c4ff65e5166dd167cc39150d354b8f465018b4e00fe89cba30c2a48ad0c",
  "content.static.globalSettings.colourWarning":
    "ed9a12b4ab7d61f8bb77bcbab7b3cd7806471bb070a758e4fc610215400b0eab",
  "content.static.globalSettings.depthHeading":
    "a480381ded2d349e40b810313fdfb2deaec5f8e4b5463828973314f180700f94",
  "content.static.globalSettings.depthWarning":
    "0a5ca4d9a78dd5fc90ea1da9e6142580aa9c15cd3453a04c4e6d60898bddb6e6",
  "content.static.globalSettings.groupAnchors.hardware":
    "a9cceaafd786fed87dc1381f90324801d8fc865949a00adff1bb99d3580cbd54",
  "content.static.globalSettings.groupAnchors.material":
    "873f68552a84f32f714e1bec3c49a0bd0f270a30bf44670b67edcb6304aa98c2",
  "content.static.globalSettings.groupHeadings.hardware":
    "6f5e8a6a2dbf05583c1bc68be44e1405667bad92cdb8a9e1df182ff15709999d",
  "content.static.globalSettings.groupHeadings.material":
    "d36aa6c8ddff85c23b6f9c811d994f569f9e0159f7a59d34cd9379bd901d7747",
  "content.static.globalSettings.kitchenHandleHeading":
    "58932572b253919e6db8d40033a01403bd6d9e54190cdfb2f46f687b9487d77b",
  "content.static.globalSettings.kitchenHandleHint":
    "49168c91972a58cba29da1fd581447f056d06d00a308484cb600ebcbe58bb0d9",
  "content.static.globalSettings.materialResetConfirm.back":
    "0f9df26137e3e1f8aab3b8d013985c00518281c7373f20899dc80aee62198cdf",
  "content.static.globalSettings.materialResetConfirm.confirm":
    "160c95f510a6b38ec9066ab0266b42273dfa12e04d7b1abbd967d661be28b694",
  "content.static.globalSettings.materialResetConfirm.globalBody":
    "56ceede61d152b7ad54b87ea027dbf84f0b993a12c7d1127cc206e97c00af1df",
  "content.static.globalSettings.materialResetConfirm.title":
    "91b2cef03e9ed80eed0de5c931f05406e8653b63801ae607e0b2e49ba8c939a1",
  "content.static.globalSettings.materialWarning":
    "18712dd7b2ebd6962c99b3b3299096fe0aa748111624a0c99212e0f175963d1b",
  "content.static.globalSettings.open":
    "55f2ecf1930c61cfb278ab7a31933dc339130211cd94d7ce5dd6a1b0709d1239",
  "content.static.globalSettings.pricesUnavailable":
    "8a6d98dda545f1155a66807085086c2597af283945a636d347e37f2d5c9cabee",
  "content.static.globalSettings.title":
    "764ab10b4b67fec2a04f3d04275276e381e2ac057e9080809bbaa317deecd371",
  "content.static.leadNotice.callbackLine":
    "b94a8632939840bf8de73766ea8bf9df2d7fa66b300457d72b07221dd2097b83",
  "content.static.leadNotice.channels.email":
    "2550d962e536e7c0889f563a957c5389c97aa7507881efe2b754769b814d8256",
  "content.static.leadNotice.channels.phone":
    "829827c68a887c4ce7f917791650bbf67b28927767f75d572591c67d22b32bea",
  "content.static.leadNotice.channels.whatsapp":
    "6a40edf1fc87a29f243a7eefdbed57d19bfe16ab2e039d7ae1a44c097297e2f3",
  "content.static.leadNotice.emptyValue":
    "bda050585a00f0f6cb502350559d75532ae3b244c9498b996e7c5df2d98dfc8d",
  "content.static.leadNotice.labels.channel":
    "3b9222206b0f76eb646b1578ddd32c64e05896f3ade568b9b77759e5c5444b53",
  "content.static.leadNotice.labels.email":
    "2550d962e536e7c0889f563a957c5389c97aa7507881efe2b754769b814d8256",
  "content.static.leadNotice.labels.locale":
    "99475ca866355358c791d65a907bb0014a083219d4cb8ddde54481ae08a3e003",
  "content.static.leadNotice.labels.locality":
    "54a657d0301ff2011be09972ba7eeba917ce1e09927c2c051203f9d68c0036e4",
  "content.static.leadNotice.labels.name":
    "582ee8efec80e56421c29aa409444c9d002ac69f35c1bcab2292d01d9e202d1a",
  "content.static.leadNotice.labels.phone":
    "fa6906d76ee94d4e8d05a2424fb89005840522ab6dec0ee8055247424977169e",
  "content.static.leadNotice.labels.price":
    "f2d6e6db791ec7b54ff1489efd5197acbe318c005a8ee86fb1dfbeb4178a3f5d",
  "content.static.leadNotice.labels.reference":
    "3115843660525f6e621c196d7b76dadbcd1b8d20a0a2ae2489b7d8e76680cc5e",
  "content.static.leadNotice.labels.room":
    "4bfbe1717bfe9d344704abd58c6957384246befb9b22421e1df335a081f49efd",
  "content.static.leadNotice.tagline":
    "40e938ca7d103a0203848240229682793b9f9ba893c3a36a7ecdf4294c917bd7",
  "content.static.leadNotice.heading":
    "06c7543c10f44471a362b27a2e9e613aaf866d60aae94972ef37394fad0435b0",
  "content.static.leadNotice.kitchen.button":
    "22adbea63929ce41d919fe27f5165f8f224df3b74ee31872b13d3c3c3416d088",
  "content.static.leadNotice.kitchen.note":
    "70b554f6dd13c7ea9fd5e4b39de5d0593d9d4e33a1335795f687c569ceec1f74",
  "content.static.leadNotice.kitchen.unavailable":
    "8512a507b3759ab525ecbfc6cda3771f9e5a7f0b62947b054fd63e35397c7d6d",
  "content.static.leadNotice.kitchen.linkLabel":
    "e13375b8a18658d48beb7540a3c221fb1fc856d57c8f5b07d2d54a66579525c2",
  "content.static.leadNotice.clientHeading":
    "0c77fe09ab336a3e57cc2b6804a9bac65e19a27782b5a9c815d585e894c3b7f2",
  "content.static.leadNotice.actions.call":
    "f47861c88128b27ac44349239117e7db0806289db07f81999057eda8519489c5",
  "content.static.leadNotice.actions.whatsapp":
    "6ccb4f20d1a4b0d7a52978735514458e333eb468a7015a89e360ede8778a2854",
  "content.static.leadNotice.actions.email":
    "79671316de585f09da9e1fc74e5d42b89cb50fe50468b27f901030955c19ae26",
  "content.static.leadNotice.summaryHeading":
    "42b16f3c935e0f9c21eb086501bf6959718f05613b4ec43c0909fde986cad47c",
  "content.static.leadNotice.appendixHeading":
    "2ab978637c2c488300dcbb00fc4b2cd9f0a502401ce87c687fe1d70f81608816",
  "content.static.leadNotice.revisionLabel":
    "cf19763b47968ec73f1ce607ff7cdec3c2798db3bd7abfc0bef83612c8ed350e",
  "content.static.leadNotice.noReply":
    "d14b6def2e480aab2e2c91ede501c848b1b0cbaa692cb32ccddca8db11cb1db6",
  "content.static.panel.accessCheckingNotice":
    "d0b90db4d45ac62176d4e0ab3c34563f4b82bc98c6394897283dffd04c28bc68",
  "content.static.panel.accessCheckingReason":
    "cd5f0407efca11a7ad9fad4acf5fce35b64884aa8d92982f6394ce52b4ebbeeb",
  "content.static.panel.accessRetryLabel":
    "a09d291920163176979b89a68e755b38cc0e872ea454ef9a2d6841b1d6e876f7",
  "content.static.panel.accessUncheckableNotice":
    "e1cafccb9a185a4635c317b87321a68b95eb7c636f2ee8f65c81bd9f1cbd7087",
  "content.static.panel.accessUncheckableReason":
    "b226b94501d0feaa4a2d14960c10d374ce3a16bfd4cf5e8ba7e307fafb6c20fb",
  "content.static.panel.bandWords.base.many":
    "e6c3d5d4d45a60f251b7422d265bcf86db445f0c25c4ac0c523dde78dfd5b1cb",
  "content.static.panel.bandWords.base.one":
    "9252b3b5164302a9686368a097d5ad53bb779421f5ec1edb55f9e5638b1ac73f",
  "content.static.panel.bandWords.column.many":
    "2b13821803ce06efcf3adfb836bff0dc2a8b13633bd717cf63b7c06255a94da7",
  "content.static.panel.bandWords.column.one":
    "ca8623a3024b511dfab95235e7447e774d6122a49167ad807dfb86fdf64643f8",
  "content.static.panel.bandWords.wall.many":
    "9aa9916696d886789a6d08a608f0843b7518555429a3251106a64274dc481635",
  "content.static.panel.bandWords.wall.one":
    "c91de2e718c8462f67214930ba6fd61fa9780b27df5c34da49bb82f2ec3d9939",
  "content.static.panel.currentBadge":
    "c406421c2b35a533caa25ee477a07f5843fb564d687f8a2c13d2e2968ac66e6e",
  "content.static.panel.done":
    "979ddeaa952fa5510b57bcad1f72a52fb04e53a2024df7f862affff144216f62",
  "content.static.panel.finishApproximationNote":
    "ccec4a76ac2cae280953a85095a9157497302963e8aaca1b9cbd1739107a9b32",
  "content.static.panel.finishFollowsKitchen":
    "e03a410201e622398fa8b215812a1b9d128964f3349890c994ea4d88bcc3a3e5",
  "content.static.panel.finishPickerLabel":
    "e7e6ad699ff3c5a2f296ed1100f2bbfc646101fba791ca9b610d4c2c5c52b733",
  "content.static.panel.finishTitle":
    "f3c777b0c0e9ea2db23447b207af7dec34a688711c3920092b40ba5e35a3b2ae",
  "content.static.panel.handleFollowsKitchen":
    "0dc8247e6c50de83366be30e824f2c08bd4003b5df88f9dbb7bc6d7045e6d88b",
  "content.static.panel.handleLabels.black":
    "cfaf92e3872b557705bd8e2b6bec49fccd9083045ee944631a9ac691a7dca8e5",
  "content.static.panel.handleLabels.push":
    "dba8cec8c4b8207316e7dbc74747c3a7cb790a67a6b633a412cdd08a83cdc47a",
  "content.static.panel.handleLabels.steel":
    "62c81acfaee85b0d18745a5629e9656caae5ed44b5519eeb4585df96029c6294",
  "content.static.panel.handleTitle":
    "2bec5aa48e9b89f39bfacba6bd7bcf133721d7cdfac58972db041f839fc5b52e",
  "content.static.panel.probeUnavailable":
    "9d341cf0b84036f14119fa9ebdfbbdbe2e659e9a6e8872dc1ab4afbd4d09d9f4",
  "content.static.panel.readOnlyNotice":
    "b8a0245181db00fac2d016034b095dc4c047474a0888223693aed25255686c69",
  "content.static.panel.readOnlyReason":
    "3bbd948f709e79f94eabd094bcd805a3550c368fa35aa5194b37827d22fa6260",
  "content.static.panel.readOnlyRefusedNotice":
    "42760edcd9f7cd6c861178118d2dc829bbc72ecf4e980954eaebb90a2d0f481f",
  "content.static.panel.remove":
    "e488f501fa5529282dad08291625babeda0f4a00355b0df30bcb35cb231b0602",
  "content.static.panel.replaceTitleEmpty":
    "d864a201c432df84e954ee1cc0dbe867d644d73d37ee37ed7e70c3024193151e",
  "content.static.panel.replaceTitleOccupied":
    "f4e85978292e1109f50dbb6ad937138b9db2858507cfb41a1df17c6dc343a573",
  "content.static.panel.saveConflictNotice":
    "f02dee70b84f5fb607cc9230a964b8c56bce8664db3d15c43d96cb0ed40473d1",
  "content.static.panel.saveConflictOverwriteLabel":
    "ecd83771927344b48e95c46d9d63ad6807d1f6257e21d574f32caf7c92e92327",
  "content.static.panel.saveConflictReloadLabel":
    "063e9331127d1d5f1883fa637925e927355aaf3b5d7a8eb2452a1fe0b6f02d1e",
  "content.static.panel.saveFailedNotice":
    "3e676c6f2e1366b88575a4dd446f755a3dd600d77f53c440441ec59a85289135",
  "content.static.panel.saveStoppedNotice":
    "7005c3099d33c5518b8a3805df41edcd9a395ebec30b4e210c389506575b660d",
  "content.static.panel.structuralReasons.corner":
    "ba816074c9ca86d167be20a6b514bdd1684edfb7de6a42e411a072b4f3a52c63",
  "content.static.panel.structuralTitle":
    "167281453934ac11ce447a540c6eb90f3fc63db644558cf0f0b975852a7eb63d",
  "content.static.panel.widthChoiceNote":
    "b72b184b912184242e35fa2e284c4d8c701241f00721f040a1bd7ba3bf78c68a",
  "content.static.panel.position.title":
    "3dc27cfba9ad37f0ceb9aba131157edd2d7b65d5d77ebe883618b9f30c81adc2",
  "content.static.panel.position.moveLeft":
    "9d4796418f4812b17b8cc8851f59420ce8d6f35adcd6686619f08d3e9376ac4e",
  "content.static.panel.position.moveRight":
    "5af029ed6179ad7402361fc9ac4b5c7eb961b9d09bda33c25167df85c104c19e",
  "content.static.panel.position.moveWord":
    "bf319ee2987a113ceb4d74cc2316c41612b210c18d804ab94f1ddb1734ed6baa",
  "content.static.panel.position.extendWord":
    "d8d2ba552be6d308a62065eb83e15a5c6e1fca1fb3cfda0e4d9bd2b3dd17a5a0",
  "content.static.panel.position.confirmMovedLeft":
    "024c0596da72c5a29316326f37e42558a0b4520f17affcda269cf6f4347796cb",
  "content.static.panel.position.confirmMovedRight":
    "33da8360587086030e1c5de43cee7303d0332130312f9102220b26f2df8f52c1",
  "content.static.panel.position.confirmMovedLeftBesideCorner":
    "e62cc87fee76b41d3b969a58dd9be360bc971dabebf5a225c13abf62a20a8f60",
  "content.static.panel.position.confirmMovedRightBesideCorner":
    "77a808d465b073160481906d4b47d7408213adc80cc8b0348aacd432103a1018",
  "content.static.panel.position.confirmMovedLeftAcrossCorner":
    "8c072652f71119eabd72af9814600061775a8879567d41f6591eff0fb4af420a",
  "content.static.panel.position.confirmMovedRightAcrossCorner":
    "bfcfb99610e5ae5af5c915ada77b5144f8f080e5b6749af5d509f7d0da147bf8",
  "content.static.panel.sectionNavLabel":
    "edfc2bb2d7bdda588850ba73b0c54ca3f759efed4670e2f4605d35e84eaaf148",
  "content.static.panel.widthStepAriaLabels.narrower":
    "b66f94a5a293162b150157688108e8c02f5434c63e9683c7bf69500defc74718",
  "content.static.panel.widthStepAriaLabels.wider":
    "ac3b0b5bbc419660f1484502541c83b8a1c23f4e1f3b61cb56bdccb336838c06",
  "content.static.panel.widthStepLabels.narrower":
    "5f8c74f3c1e16a32d993419fac734ee9fc5f912d9c8e90b1681687f17bab7384",
  "content.static.panel.widthStepLabels.wider":
    "429579e6f6810cccda9c01507bc98f17e4c2406050aa66689979ffd9f22d858e",
  "content.static.panel.widthStepNote":
    "25b5cf5f5ce36e60cddf47954fa3ef301a00423d5dd7d4f8a8dc02673e1b64fa",
  "content.static.panel.widthStepNoteRight":
    "26044a3db5b29b9c452edaeee385bd8df5907c21b1552f2b5c8c1b55913681c8",
  "content.static.panel.widthTitle":
    "7032317e22f0150cde3c67663e1a940f619d7df1847ea3f9cec8f685c46a83ab",
  "content.static.presetChooser.adjusted":
    "7511ea57f0938953916af79b90ae1578e6bd103a79926abb9835ff5f320bc384",
  "content.static.presetChooser.close":
    "2dd58cd1984b0c08a13e02133def88dc92a4771d2eae5de9688ae6663fbedd67",
  "content.static.presetChooser.composingNotice":
    "06249058c0d00aba17fbc8fa1b6229986bd3f07b42824ef0394b87ff374e27b0",
  "content.static.presetChooser.heading":
    "f6a401e7e1f855a6e3d9d27512496885a3013c1ea3bf1a6e31f3bd5acb44ddf5",
  "content.static.presetChooser.next":
    "3432e94fd956d7b47da90dd8b431036c493a07407a6e6f28197c4c6fbaa294aa",
  "content.static.presetChooser.preview":
    "b381666c3632181d1cae5d5f874334204ee61922c73e229114a56f1c0aa0e55d",
  "content.static.presetChooser.previous":
    "e4ce7c09d51e3b8831d3386a7df68f29647d112969b9b31b67c2b56709ba7dc3",
  "content.static.presetChooser.select":
    "f9c7ca95da95df5e28377e349266c6d0957944009f530113103d53ffd972525e",
  "content.static.presetChooser.selectFailed":
    "1f6d7cc47415c4d86a293affeddea699b73fcb6e1957b4c8c2775a1b013e65d5",
  "content.static.presetChooser.selectLimitReached":
    "5f1ee796399e82b963d84d98a7e2f1af3b6ad6504af6c45365ab33baae3f95b7",
  "content.static.presetChooser.selecting":
    "d319796b8ac9d74b9b352af4e193d13713b71292521c65a875f81bd34a6dc22c",
  "content.static.presetChooser.skip":
    "c8048a1b78de5554480bf3f4b7c6b8a3993a0b4cf6f4b3a3d979e7c9416a54f6",
  "content.static.presetChooser.waiting":
    "b03545653f7b22aea095770ee7a3d1eb2cd16d1f15eee9ff3226b7de01836adf",
  "content.static.presetSave.close":
    "b7f0026982e780c33344834500464527854631c01f51039d2eb87853b8370c6d",
  "content.static.presetSave.confirm":
    "761a3ee3fc9980310a2dd1d2f10d48817c0eeb6fff2f7c6856c73545855ad9f4",
  "content.static.presetSave.intro":
    "836a1183c1ded8d119c272af2d85e492331d13bb0c0f4c2c22c4ab6ace7edbcb",
  "content.static.presetSave.nameLabel":
    "cd68cdf69767159622bfd8e148e883898844c7f0abaaf204db3a5333fa12e62e",
  "content.static.presetSave.open":
    "696f595cf773054dc08eb1b54c9615b948786e49fe3cc208f2b9a8f8143baed5",
  "content.static.presetSave.refusal.failed":
    "58e77f81403dbd7cb6a7aadeff161f453875713ec753aae26bb746e80ac68f93",
  "content.static.presetSave.refusal.findings":
    "299a21b35f31cc9f6b412e049fdd2fafb8c2eed6708ea927a5ecedbe7ac1fca4",
  "content.static.presetSave.refusal.imageRefused":
    "d7d52816120e5f8e658215d9b7c7feceedeac09841f5cd750178d507ec362893",
  "content.static.presetSave.refusal.libraryFull":
    "7a99912e8715930018b1cb984ca6b90adceed73bce8188c0fe17826a85ccf3bf",
  "content.static.presetSave.refusal.materialNotOffered":
    "91b2a140294b76058390bbf07161393c86c612465c408c24cb467d32e89ee4c8",
  "content.static.presetSave.refusal.missingHob":
    "44237fcbdfb801f4a8c20dd07324170972260c702bded3b0aa90a8cf68a2a04a",
  "content.static.presetSave.refusal.missingSink":
    "9feb9d855d30f133500dd01eb56e20414f31ab4e29f4625321eaac9fb1ec64aa",
  "content.static.presetSave.refusal.missingSinkAndHob":
    "5a3a715262624aa68a9033a8265145b2c77ae6b7ce76ae3b4c5b249564a844af",
  "content.static.presetSave.refusal.nameRefused":
    "0c1138ed759d1fdae4a7513aa20358d3e23165d9fdf7291b63486d3e7982ddab",
  "content.static.presetSave.refusal.notSaved":
    "54e19b90257c388ea551234d46adbc784fc1ca89d22ce99f612814e017eda991",
  "content.static.presetSave.refusal.presetLimit":
    "b1a66a009b054bab8899fba6d5b9fe447537304da099214070a0e09486f72a86",
  "content.static.presetSave.refusal.saveLimit":
    "c08849e22b7c8cc76af3cd76bdcd1105b4029d317aac0b154d98d39dd6c90a4b",
  "content.static.presetSave.refusal.stale":
    "a40e28ec9039c16fc66f7500b90124503071f25bd5b09ce176afe59cd768e39c",
  "content.static.presetSave.refusal.tooLarge":
    "c29f6bfc80e915738826375b9cea020b890459c4f921427e7f3983d2f7613897",
  "content.static.presetSave.refusal.unavailable":
    "fbb78f04c1fc8f2dba7cd885aa7c226ae61186e3a46a8b1f46ab7af73f30dd53",
  "content.static.presetSave.saved":
    "de94f0594c502ea3e92f0993456762b9998e9237cb667c3932b07aab85444d82",
  "content.static.presetSave.saving":
    "b703825a40e304f57aa2a7f1715d3c82c30e9021531246e8984298831b94ee70",
  "content.static.presetSave.waiting":
    "76386f7d6ff271ecaa47ed3e24ea592e230d6fb52499afc89349383e252caaf6",
  "content.static.price.emptyKitchenPrompt":
    "f279d4efee6ecea896540c1f09a19f9e919c01509a29a1c144ef734a8c3fbf17",
  "content.static.price.overflowingTotalWarning":
    "2a2422bbb55e5c1225c8a3945560fcb6a837cbe7c250063acf7f2d7e126d305f",
  "content.static.price.startingPrefix":
    "a1006f6dc5cff87714fb39970d728ca8323f8e76c3d5c57722b637ea60444b0b",
  "content.static.priceBreakdown.bandHeadings.base":
    "9252b3b5164302a9686368a097d5ad53bb779421f5ec1edb55f9e5638b1ac73f",
  "content.static.priceBreakdown.bandHeadings.column":
    "2b13821803ce06efcf3adfb836bff0dc2a8b13633bd717cf63b7c06255a94da7",
  "content.static.priceBreakdown.bandHeadings.wall":
    "9aa9916696d886789a6d08a608f0843b7518555429a3251106a64274dc481635",
  "content.static.priceBreakdown.close":
    "b7f0026982e780c33344834500464527854631c01f51039d2eb87853b8370c6d",
  "content.static.priceBreakdown.depthLineScope":
    "79dd601e7275781e671dfb70c59f4c944fe19a5aac273ce8e4224f024d35beec",
  "content.static.priceBreakdown.disclaimer":
    "4ed0dfac02e66a05154c4aee2ef2f3f3cbb9dd41977c6b33edb130c92fe24888",
  "content.static.priceBreakdown.included":
    "92b1126dbb94d72bbbd873b7f4ac99384adb16792d6bd4ad7798e0083bc70b06",
  "content.static.priceBreakdown.notIncluded":
    "1beac20fc518e11f8ece6cb4b72975da94a9a355fe55ad7b9192a3275cdf3b20",
  "content.static.priceBreakdown.note":
    "2010602ae21bad6e93d38ed6a0e0cfc854bcfffc0eb112ff9a7657a8c2a13bb0",
  "content.static.priceBreakdown.title":
    "c1a64f8a38fdb27cc053c7b30b970d83fe1f9a06908608b4876d13a289c6196a",
  "content.static.priceBreakdown.wholeKitchenCategories.accessory":
    "67f39cf413f57a31f541248ab7f53bb808b8d32cc18578169a900c96315d4541",
  "content.static.priceBreakdown.wholeKitchenCategories.hardware":
    "6f5e8a6a2dbf05583c1bc68be44e1405667bad92cdb8a9e1df182ff15709999d",
  "content.static.priceBreakdown.wholeKitchenCategories.material":
    "616cb218a65b982f61fd738e24ebe00d5a2ae039c0d386fed975a51d51b772f8",
  "content.static.share.active":
    "11e24fed2e008b9990cc09c79c5b906ea690de596fbb8779585693695717fea4",
  "content.static.share.copied":
    "5f912b909dc3b0a62c5e719fc374e323937098bddd80fd8d690d1323182a7cb1",
  "content.static.share.copy":
    "a35a3851d68320f92b07859891dabb14e750ef8b12af123ce0cafe4e532c9d20",
  "content.static.replacementSheet.headerMaterialToChoose":
    "e06bee50c020f7298f0ce90b62113efd21bc2f330e8cb592dfc6ad57b62282c1",
  "content.static.review.refusalReasons.BODIES_PAST_WALL":
    "1b6865c75b202076ee4b4ba7e5d4ab3d08765cb1956379c39c438559f06678ef",
  "content.static.review.refusalReasons.NO_CABINET":
    "c0c16cc253cf90852bbbf2989d052b8f3920069cbce0910637c96535cfc38ae1",
  "content.static.review.refusalReasons.PRICING_FAILED":
    "626cb3ee9d9f874ea952d633ae4116693ae973bc4c3b4655a4cb42f4ae3c0335",
  "content.static.reviewScreen.callToAction":
    "d2cc3c21e2c1d6f3396a6c13cdfd834c94836f1001f087eca50e77f72ed4edce",
  "content.static.reviewScreen.editGroup":
    "3accbb833c51fe24f8f87ab8a955e8831fc8179491c5455c67d1c61bd49ffec4",
  "content.static.reviewScreen.changeSettings":
    "8944cd47631589a2215b858fc59a0e0b6468b69f854286192b383c343aad833a",
  "content.static.reviewScreen.conflict":
    "5384424c8a1c437dff9d98b868b40d036153a2887a3ee1581eb57e31cd37e221",
  "content.static.reviewScreen.openEditor":
    "058c0204d3ad2b59c6e565b2aa71ac068478e6c36cb49a5e795e65ce48df4969",
  "content.static.reviewScreen.saving":
    "5be2cd99bba2658c43a5487fd7e556f2f9b03a558af3ed2ae26d8134caff3f61",
  "content.static.reviewScreen.topBarTitle":
    "92d320740360d884659d5b204ece917d86dfe17172881488c5f2cfc2d711e0bd",
  "content.static.reviewScreen.view3d":
    "89e312be1fcef5ef8a2a22fe5c2a49cdbd79361ec49fb0f1785592bda236f668",
  "content.static.review.roundedUpNote":
    "de0643caa8d00cffcd13babc1f9211605166177ebe0364cb52f3b38640e6896a",
  "content.static.review.title":
    "be61361617f947e12eeed1e734cd40c511ab4be07453ce5a8932872a659b41fb",
  "content.static.share.create":
    "85c7c4cba9850b92a4ee2f5544e0b0a1e03028581438ed36d295b24a9e707e4d",
  "content.static.share.description":
    "ec6db86d72dcd834feeba64df026e146ea4dab87e79fb20bfcedd71b7aa91a1e",
  "content.static.share.error":
    "b84b802ffd760ded9905b73b749fb836523b213f8a52cd8bca93e910f3eeb2ef",
  "content.static.share.reissue":
    "e7ee7ce07294ca9a5b9016e464519bfbde88a90b1171bbcb9ad5acbe3a8e10e8",
  "content.static.share.reissueWarning":
    "ff70236eb0ad89805e9b29faa2832c4303a21cb2917136500eb533a4f1b528e1",
  "content.static.share.retry":
    "a09d291920163176979b89a68e755b38cc0e872ea454ef9a2d6841b1d6e876f7",
  "content.static.share.revoke":
    "feb9b21ba9dd8ffc4fc97b296e2d8a42bf006d3b9b447f4421ad83facd5425d9",
  "content.static.share.revoked":
    "fb21d510279e562b9b3f3de19742e03b68b4c96627e962f04e5cef7c98d89ea5",
  "content.static.share.shownOnce":
    "16ad18d502ad86cacf194a15647b858df41e6c927c4bdc69aac87de1f530bf6c",
  "content.static.share.title":
    "f910ad5d811172c1eda26732321a8cd035c7f9d5beb9d55893ccb821004c121e",
  "content.static.webglUnavailable.bodyDesktop":
    "07b37eca3d8331107c7faa08978372485a5a8f648a165582bdd7466b2b6112e1",
  "content.static.webglUnavailable.bodyMobile":
    "298a782bf94c0710f41f7f9080b57e5e62c70182ed55286d30de49a7d175bd34",
  "content.static.webglUnavailable.contactLink":
    "dbbc7640dd924d5ab0bd005c118025e9f2faf0521f5f2465b96639424d583801",
  "content.static.webglUnavailable.noFakePreview":
    "358955a8f9361496a737c8a2d27f779456beb516c2634bd484991650653d6b60",
  "content.static.webglUnavailable.titleDesktop":
    "05ad3dccbd3b466b2591175041951270cef2efc2bd60d710a4a1aa8ef0f40237",
  "content.static.webglUnavailable.titleMobile":
    "1f6e566133c1d51645cc79876acbf641808347343fda76a164d2104a08e0bf5e",
  "presetSave.generatedName":
    "fb4105e372839ef51829b7024c4f6f0282c3443c47cf6aae69f936ed4ec1e3ec",
  "presetSave.generatedNameNoFinish":
    "f76b0c07706718e74a0d74173ecc7b3c479f8819c2f91ceec71be310dc457701",
  "rejection.accessory-not-deletable":
    "6a2cd2e57109d963747b0ce8240e1f0e99d24229931b4aaf1f8d11c245a4bc48",
  "rejection.band-mismatch-base":
    "89c7d48227ef8850ad3bf1ef1982c0d5eea5331e4f748cad15bd44416a48285c",
  "rejection.band-mismatch-wall":
    "0869194ec6c22eaed578e554c30710f8ad7a093017e9ac4f27cfb38dcb7fb8c8",
  "rejection.body-probe-unavailable":
    "4aea3d71a303c8d4353fac70f4b3dbc71e2981b9cd9ec04f626bb378f8baf2cc",
  "rejection.built-size-mismatch":
    "61f4348df515f3e991f4e0dfd2ffc744e575655454d803b07d41cbb2cde46c59",
  "rejection.column-hood-floor":
    "18be106e55ee5538294aba28eb72a3e3c8141f3858a71b865f02cbc172eab1cc",
  "rejection.column-key-collision":
    "72b7e70fd6da3b702004a57acf270ce3e195883e9933a9ad8c221b6f03a5f72c",
  "rejection.column-member-not-resizable":
    "49ef10d4ffa8c0eeeb43dcd3d4097a2f001a0bc72402431a510b0dff5f1a7fe7",
  "rejection.column-mismatch":
    "50f5fe510d18d8c8cdf8153d00f13e8f1f7ad6279d972858c5e468f75aa869b3",
  "rejection.dependent-member-not-rebuildable":
    "d4a1e6b97b43e563634a570cbd4d8c13ec615ccbdb6b0409d5946e71cf5e5c82",
  "rejection.finish-not-offered":
    "6343a5e2ccf324c74a9f653182827a78318bf127dd6f4f0a30c25e67d4c02652",
  "rejection.finish-not-supported":
    "f08f930d95bf6be8e1018e6e98e448dc884076a1a9c33c3703a781dcf4b6d83c",
  "rejection.handle-not-supported":
    "6a43a7404423fb6e1bfec0aa3c92833a4d46b5da75bec0402eb72d2078268d2b",
  "rejection.height-exceeds-level":
    "64ea89fdd309d3468dd72e4833e42720674cf285b8aee44a60f66c270f6d0905",
  "rejection.height-too-large":
    "de799a40dfddc58d46d832d864ae8220755ddf8911a7adef259d9a5d3289d040",
  "rejection.invalid-occurred-at":
    "df6586642a67d1a4e1a163e3230d0c57f28449b1fc7d326af7ad97ffc7b29463",
  "rejection.measurement-unusable":
    "8fef33c34773c37650a92197e2c02e8f930e2907bf86b5a5fca966c10c41bb5d",
  "rejection.move-across-corner-width-differs-empty":
    "4d677bfe60e99193830ef67ae2a0db25760c0042ac9f219abe9f074567700d6f",
  "rejection.move-across-corner-width-differs-occupied":
    "c64d1391aff63d7e76b4a1a5629839ccb17b90685994917d76f4bad7da566f22",
  "rejection.move-columns-not-aligned":
    "54b380ff0c4fd267b6d80084b2c1479bb4d4f6b94a81d454da3e1828445c584a",
  "rejection.move-corner-is-structural":
    "8d41026f1d7a884b6bc98b097d7a41989c1cd883ec70bb6b8613073b4a627033",
  "rejection.move-hood-overlaps":
    "2449616b7106c5b2593cdeb024b38013ed64c616bd3d45009e2aa45e465e950e",
  "rejection.move-key-collision":
    "0cc5657c54fd8445785db33ef2a6b0ac245e0074c9bf3f409327cc5d5d08ceba",
  "rejection.move-no-neighbour":
    "5a6733e4c2c502437e5eda695b63b1014aa43ca6208423267c7c2062625c63b6",
  "rejection.move-toward-corner":
    "7c4b9e615eb53cf98ac409b63532d92fb9dfea2988c04273c9226a88740432a5",
  "rejection.no-empty-space":
    "05cf0c6efd4421d91965fb01cd494f79f1623f646ae1ab80a8b3800a86bc8a6e",
  "rejection.no-snap-position":
    "89835156cb96e25f1280f02d746b43a35ca2addfa7d07b4c4b789e24a09668cb",
  "rejection.non-integer-millimetres":
    "e388935635704da4555c9e95eaba3670f603d09c6f76320392b7bb679462a4ed",
  "rejection.not-deletable":
    "17553fe890dcf852d02f6e4d2d5cd6d5defc96f1dffc304d040df24c4117ae1e",
  "rejection.not-in-library":
    "6b0733f87013e52732826bfd051dc7a46a50b08168aa530d522c9bc887baf39b",
  "rejection.not-insertable":
    "da68bc2c2060c758860a58b7bd1d4153029ae4da9e8609ccbeaf8eb37b07cd1e",
  "rejection.not-resizable-fixed":
    "7ef4c9077ba9222725be600b88daf4eedb6147b91fe13231b0e183013aef6b11",
  "rejection.not-resizable-unresolvable":
    "7ef4c9077ba9222725be600b88daf4eedb6147b91fe13231b0e183013aef6b11",
  "rejection.opening-too-short":
    "c4e48d722d4353545ed7232b8f697fd5d6d26c69dd259af7fbb244e41bf49565",
  "rejection.push-to-open-not-on-a-lift":
    "db0f23942670e0a54408f2e4e27a3693e61ba22d95f6a527ae9bd441afa63be1",
  "rejection.resize-opens-gap":
    "8621a23d33dd15fc1775e10036ce45ce171dae4a61a32e1ffcc8663b26202d2c",
  "rejection.target-not-found":
    "5a56dc6aa297255d596676381b8ceadb0df93c635cd77b5e3879857727b6af44",
  "rejection.target-not-replaceable":
    "538ab545e753bb1ba790ecfbacefd4633a0424d016acd801ebcaf83bbcd050ba",
  "rejection.unknown-cabinet-depth":
    "6539446761c3ffd737a1d246bd752f1847c69da4f8914badcda054bf17cdd0bf",
  "rejection.unknown-handle":
    "ee02506c4bedf1b77878da875a28b04a77f94b777b1bdb2053c47abbaa5f90c6",
  "rejection.unknown-hardware-tier":
    "25a4bcbcca47736284e7410d37944605f6a56a920d914b118300f248e964c6dc",
  "rejection.unknown-material-tier":
    "e3bb7dc0b3801aefdb62438a139159a40a741037cc2778619db5cc115778f799",
  "rejection.void-selected":
    "15c89458f47c1f3a113414576d6946f4aa0f509e6eb26f214f4ee4d4b9544db9",
  "rejection.width-not-supported-body-range":
    "9a1f2adb3c75ff28f2b3131ce7a2da3f20b11522077717dd7c24e040ffc9dd52",
  "rejection.width-not-supported-column-list":
    "64559a5e1f9a215b338f666fd59b54ebcfe0c68a4454074b9746f5526bb270d9",
  "rejection.width-not-supported-mixed-ranges":
    "718c238a05ae89590290631d45844e146dce3bc691b4136b949134788f93a5f0",
  "rejection.width-not-supported-no-width":
    "2d725532d9bc1139d537ba37221d1fe02ae715fee234ccf30a72f0321555ffe0",
  "rejection.width-too-large":
    "e73414a4ee17bbba139c42e824153de657e347009b504954e9e664913fafe317",
  "rejection.width-too-small":
    "9cf9a29a1b3533414c9a9c489ac3e66ad7ef26a6ad2d742314f242a438f87902",
  "rejection.width-too-small-unknown-floor":
    "6013427f303715ac1cd4a7a42779c8803e3f1c700d1cdc0e509edc87920dfc84",
  "rejection.width-unchanged":
    "29dbd133f142f0e3c48d4080dc7b115c9349eb0f8124d6f00465c37b6f548c75",
  // M7 wave 7F1: Step 1's 26 leaves, added with the copy they pin (ADR 0113 decision 2). Nothing
  // above this line moved — a moved hash here would mean a shipped string changed, which this wave
  // does not do.
  "review.bodyCount.count-0":
    "abcc5734271eb7a06667db29c05f54b22a45c667ca4a3fe640132eb572f4759d",
  "review.bodyCount.count-1":
    "0d808540b5e1afa324a58bb1ea54f3bc2898b3d8270d613ad7aeeebd01c099de",
  "review.bodyCount.count-100":
    "4aadbd63d779b3eb2b0753547568a335c43f17e4392bc789f00a1fdf41fc34d4",
  "review.bodyCount.count-101":
    "be0cb897801d2193e879631600fdf00df93395020cab59d544fa5c6aaac4b612",
  "review.bodyCount.count-19":
    "f950e05be4ce2f2d38e2708721a1975f648d63b6a972109581e842b15ee1d2a2",
  "review.bodyCount.count-2":
    "25366011d67919076700a82290b5b9cf1f8a0451a56324a73692306d8f20bce4",
  "review.bodyCount.count-20":
    "99bfba1f9b722b01b40a94f4e4cbc923e2e1f6c66e70cf16b8793cb421ac4ff9",
  "review.roomLine.L":
    "b8711959be6b0007c1af6e8a0cb0816d04415f55f9978afee974581e1bf42e2a",
  "review.roomLine.U":
    "ed319b30601d237266105fca82489865d80599efad10cb427740c6e72aacbb85",
  "review.roomLine.cornerLeft":
    "cd67ae4c3f51c702fa4820a6d28f4e4a4245d0a47798275546ceb68b51ccdff1",
  "review.roomLine.cornerRight":
    "aafa24c070d79abc6940e4d91bb58fd2a99c6412b9790893faba154f868cfc7d",
  "review.roomLine.linear":
    "9a003e278940269b428239edabf182876688841e8d5f6f5fa415ae9ebace2c1f",
  "room.back":
    "43d3098298b6c977289100d20e77ff8d3274e4f7333e01fc200b5e88d7e7f541",
  "room.compose.busy":
    "241c8d13d3518b3c04ad55b494606e9881603d46959fedbbd3551955bcc48e6b",
  "room.compose.dishwasher":
    "6f6d6df0ab30e50a647f955e6083a343801693e981a43f2d6bc7714c08b981ad",
  "room.compose.dropped":
    "e2e503d5f26f8329749eb2c313b0d28378b6a91e035f9b93fd5d2b106f14071d",
  "room.compose.failed":
    "316e6aa5b4b22f9d0e800976cff039b40656ba294a987587d99174d6f14e40ee",
  "room.compose.heading":
    "33c0c8a4c64822a0b5c87f68a299d4594477b4212cb8cdecc2d5ea8b12ca64a2",
  "room.compose.limitReached":
    "0d55cb645dd19bba3cd2101e6bb3c695987ba0965785e649d7bf760cd445630a",
  "room.compose.noPresetNotice":
    "feac196b98380da021c1e927c609160ff0643754fb66b1eda93860532c596ed7",
  "room.compose.retry":
    "a09d291920163176979b89a68e755b38cc0e872ea454ef9a2d6841b1d6e876f7",
  "room.compose.role.fridge":
    "47759269b7057594ed4fd329b9bcde97d9f43c5b6d22bc39590e269421680a41",
  "room.compose.role.hob":
    "29199b0f413a7abff06b47a3115e0af885456bef3442d0f64bab03763a493d57",
  "room.compose.role.preparation":
    "a9a9a7ff3f216a699805275160057cdb3b2b8dde942712240a7efc8f1f8a64ef",
  "room.compose.role.sink":
    "59d823e41b42c89b1647031a109bec4c8a9f4818bcb18ba9ebec7d51bc3d9180",
  "room.compose.role.storage":
    "cb18c899f3227071b5f242aacd6f90a6c56afc0744daa32771a6946d4c5844b7",
  "room.compose.roomSummary":
    "06065b68375cce3c5819420945aecfb25e48f7f57fba6d780bdf635dc77c5f15",
  "room.compose.roomSummaryLinear":
    "f9beb57a2564c46d0537452a037ebc9c342634d8962561d03e9dc1180218dffa",
  "room.compose.roomSummaryU":
    "0aa60830d53eb2b51215311ea072060585e1d8b625811400d079c77c793c4304",
  "room.compose.rowLabel":
    "4d23f6e72dbf5825d76c75e692b6f3771038943e7899c38c93cb9a9040bc8d32",
  "room.compose.rowWidth":
    "284b7e6d788f363f910f7beb1910473e23ce9d6c871f1ce0f31f22a982d48ad4",
  "room.compose.rule":
    "22282c6c127ed1bec5eceb85ab409404132460846ef1514141a15cee3ed3214f",
  "room.compose.saveFailed":
    "60b62ebef7456c982be74a1c02b1eebabc5306eee0486c43e95c81d875998887",
  "room.compose.status.notPlaced":
    "91af24868a56435376f937ac4c6ae9baf820e9fd618a37f24b3aeae36f7764f0",
  "room.compose.status.pending":
    "1aadbf0b4f291714f5f2437447231809bd99051f8f90228fa97702cbce6e0749",
  "room.compose.status.placed":
    "92b1126dbb94d72bbbd873b7f4ac99384adb16792d6bd4ad7798e0083bc70b06",
  "room.compose.stepsLabel":
    "73eb498be716fb8ae0eb4f6f181ec686207089d5c508f3b20d37f9117dd0193b",
  "room.compose.storageExtent":
    "d4ad0b77e156fdc4e1109eb7a61c66e64a1517d5feaf306cf844f99cd4aaecb0",
  "room.compose.title":
    "7252e7ce008587e1180459d95c2536df954971d6c51e6ac753518a6fe15da563",
  "room.continue":
    "5fc4497d148a38a8edd26e8536196fc907abc9394274fd067fa54f5d457755c9",
  "room.cornerHint":
    "bd5a2c4d03bb1b66072c20e300c0329e90c91fd11a03014c01db1e803001a3c1",
  "room.cornerLeft":
    "86dcbf5c87dc08b9ef49f2b0de4e96b2ccb572727795df8ddbde7bbd63d83e62",
  "room.cornerQuestion":
    "7371593167fc420150b133fc608ee4cffe16b6352ad95ce26b433af76096aab3",
  "room.cornerRight":
    "22ac05eb611df45e116bcbec6a8d48544680d714dd7b7f5343a2ea2794d141d1",
  "room.heightLabel":
    "ff63771df164dbfdaf4e10f822bac40675197de9117bce6a26d7ae15afd8312c",
  "room.issue.heightTooHigh":
    "3e6a99398e3aa0ec776428d1195096df8232b37a3770a8ae0e0840a428228918",
  "room.issue.heightTooLow":
    "25307f65aea86b45bd44b4ba2337a66faa73b28d0bab7fdfb189699430119e16",
  "room.issue.orChooseLinear":
    "bdd9b039fc0b9967e4fa6d8a5cd31ea2cd43de4b3fe92e9b864917a6cb917efe",
  "room.issue.roomTooSmall":
    "74d7fbd78d1f28d6e61d03c0d694de570f59584dba76b654d59bdc968f6b6ac0",
  "room.issue.shapeNotBuildable":
    "628ecbc794dce0fc76080277d023a4cccc61eb782634c83d4a6af553396def0d",
  "room.issue.unreadable":
    "e513d50c33a80043f27f317772e7cca043b44ef751dd816f4f4bd63a99c9e299",
  "room.issue.wallTooLong":
    "9e19b58541c57b01ae1a292bb4c9c6da6ebc6c154ef98c573fb8f5959da5f3d5",
  "room.issue.wallTooShort":
    "a9c20cf482fb9a645c516d47a70c92760d7c371398f96c103a282d88e78fbe08",
  "room.lengthHelp.wallA.name":
    "f59dc3455abaf89693b4f767601a0c89f30310e2508fc680587366da1bfc4c74",
  "room.lengthHelp.wallA.cornerText":
    "e31da365de218a724565d06a46c451f7e3fbfa087fd30b3573af0f6f905c1fe0",
  "room.lengthHelp.wallA.text":
    "4b1d825d422d671cc85328d60d76529e813fc2a957ddb56221cff4259fd5456e",
  "room.lengthHelp.wallB.name":
    "7f35661bbee984f9608fd74a46b9611bfa107c2bcf97d47b1c2d33fd5f7beb29",
  "room.lengthHelp.wallB.text":
    "4962e4e9c18165a85c2eab914d2e72e45ad439eb3fd987f35705c009fce99d81",
  "room.lengthHelp.wallC.name":
    "bf17e5275ea69b6434e21b1efc654f2f5a7382267307d65b98a4b493c4cb0ee4",
  "room.lengthHelp.wallC.text":
    "a093a2ab04649d6501876be0a26beb21ea122d85b8e53e5ab45bc2991eeef77a",
  "room.lengthsHint":
    "a70ffb130edcd7653af7ccac3fbb8553e9874223c33717155d6f9c6798406655",
  "room.planWallIssue.tooLong":
    "c0ac4ab811bd5c78132f7921697c90b638fc25e9cf7c221054f5e209262e493c",
  "room.planWallIssue.tooShort":
    "7c94c349fcefcb48459040e9e62eff16fc7c509d4482345cd395e57bb499044d",
  "room.presetsAfterValid":
    "771f54d4059e4683596180f6853994a4bd86e12620e0dee2abcbc64c58e62a5d",
  "room.shapeLead":
    "76bf263e622dfbeb65a4161c950fbeec4c7e3a78929b25551a90903c2a555f02",
  "room.shapeQuestion":
    "88c85dac054b1bfef5587343154d205bd6a2400cce0635469e58c153039cd06a",
  "room.shapes.L.detail":
    "1dc3b5342f95611dca2bbf0d27ddf0d3b8f2b05a24c208d4c88b7a59ef16e284",
  "room.shapes.L.name":
    "e8c1b7c652b78671b20b12103391a6bc57dbba201df8b84857e2b024cfa78180",
  "room.shapes.L.short":
    "55dec6e9ea140c3315d27216f4666fbd72908dec0ab344499aefcbdcd44e7af1",
  "room.shapes.U.detail":
    "5333657fa5bbd81aebd848ff037cf01a63a76be92096d7b65453cddfc1542cd9",
  "room.shapes.U.name":
    "311c3de6c0a039ba6f720ab4e1824b8744616f1cee458042de72b79fdd4620b1",
  "room.shapes.U.short":
    "829f5c03174b4fd8b2fa5c300888623cb96d24bf72c57ce41e219dc053f32c6a",
  "room.shapes.linear.detail":
    "0bd2afe77a8ac5c486aa19f09b032dd73373e5c781ddb05a8bdea876cd17aac5",
  "room.shapes.linear.name":
    "6ea2bf6b154b0c7549029887011ecaaf33afd39df44a1e206cdaa48bb525e68d",
  "room.shapes.linear.short":
    "6ea2bf6b154b0c7549029887011ecaaf33afd39df44a1e206cdaa48bb525e68d",
  "room.suggestion.switchToLinear":
    "68a5810059a860e72ea1a261376ab4d0ebd1a3bf929a34010dc635fd9c3d8c10",
  "room.suggestion.title":
    "c23397d70ed65e109abe6595fb567572033196460be1c8d98c2f3165910faa0a",
  "room.title":
    "4bfbe1717bfe9d344704abd58c6957384246befb9b22421e1df335a081f49efd",
  "room.unitMillimetres":
    "8fa1dddd53606ceb933c5c6a12e714ed41e11d37a2b7bc48e91d15b54171d033",
  "room.wallLabel.wallA":
    "093642fdd3ae144d6efee42eefcf43c9154528c47e2d692700ef8ff3481de870",
  "room.wallLabel.wallB":
    "0fe4c619c2a80b68bc95fd2d2c66e91880ebbf887c4213cceaff0a2209277f97",
  "room.wallLabel.wallC":
    "3c9eb93e9ab7686ae3bb2a8b146948e745a027877479fdca591dc25c758047d3",
  // Owner's ruling of 2026-12-03 (Step 1 on one screen; frames C1 and M0): sixteen leaves added, the
  // sub-state 1A sentence `room.dimensionsLater` removed, and `room.shapeLead` reworded, so one hash
  // moved. The new hashes were read off the failing manifest assertion's diff, not computed by hand.
  "room.heightLetter":
    "44bd7ae60f478fae1061e11a7739f4b94d1daf917982d33b6fc8a01a63f89c21",
  "room.picture.chosen":
    "54706c25913cf4258a411965724028f5b0249d17b57eb3df39eb8c53e2085284",
  "room.picture.preview":
    "bd6b8f415eb324d3933d9faf88b8819e62c2ec1d3b15204911fff3164ec24061",
  "room.picture.alt":
    "923857b4c1b7e0704c0121e32087e1f8ae163074d610802e89b23f019c62657c",
  "room.picture.footnote":
    "aca342e07241c1f0b9f762964cf9d7e1a705958ed6fd99894d40251aad596bc2",
  "room.picture.pinEmpty":
    "0e8d0753eeada317928f9132b69b482b3ba8e7a4d33e1230f0805fa7f3de8bd1",
  "room.picture.pinValue":
    "d3188f737ac128c8f9e90b32ce56bb4c53b47b44c63d23b68a8eb9362d11bb79",
  "room.picture.pinLabelFilled":
    "54a06c9201611c09ef25aa66320da106d26315fc36c74c40788a994669e1c52d",
  "room.picture.pinLabelEmpty":
    "67c00ba9fd462585d4311b09010e4e353ea1b2bc81d201d446687c7b243fccc7",
  "room.status.remaining":
    "79f88c854e72bfb0108f9fbe13067b608aa4793448f31256b18009d278f66afe",
  "room.status.required":
    "3ddf92856b9b4cdc1c4f779dce010e8f28e361078a7e4a494d29818627cb67c0",
  "room.status.field.wallA":
    "18de14f7414d84875c2d893f3833ed7d3ce85039b60dd4e6046cf95fa1eda634",
  "room.status.field.wallB":
    "6bbaf5f1eab65c939de9a625f545d923664ff2fa9e2a9505c150b97467c4a9b5",
  "room.status.field.wallC":
    "bdc656eb516b5b0337b4f483084dcf5cc418edcd2fd987e568d5418483ef2d15",
  "room.status.field.height":
    "3617f062c76c080b19195eaf2d7add1fa485fa6c116a84098599506679bbf8ef",
  "room.measureNote":
    "3b83c3478fd7f7c31a05a8889dde0e54d62913b2294f860683b12d395c5340c7",
};
