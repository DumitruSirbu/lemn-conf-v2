# ADR 0113 — Step 1's copy is approved as drafted, and each leaf enters the copy lock in the wave that adds it

Status: Accepted (owner ruling, 2026-09-11)
Date: 2026-09-11
Type: Decision (owner ruling)
Milestone: M7 — every wave that adds a message leaf (architect's re-plan,
`docs/milestones/M7-room-and-presets.md`)

**Pointer, 2026-09-29 — decision 5 is read with ADR 0104 Amendment B.**
[ADR 0104](0104-the-mockups-are-the-chrome-specification-and-the-strips-own-row-is-withdrawn.md#amendment-b-2026-09-29--q-7l-1-answered-d1bs-heading-on-site-note-and-plan-hint-are-not-drawn-and-a-desktop-frames-text-is-not-authority-on-its-own)
records the owner's final answer to Q-7L-1. Desktop frame D1B's heading, on-site-measurement note and
plan hint are not drawn, because the phone's frame has no such text. Decision 5's *"used as written
where a frame has it"* still governs how frame wording is worded once it is drawn. It is not
authority for shipping a sentence that only one of the two mockup files draws; for that, see that
amendment's B4. Nothing here is struck.

**Pointer, 2026-10-01 — decision 4 exercised: the Step 1 L-shape corner question is reworded
(M7-FB-008, M7C plan Q7).** This is the adjustment the owner said they would make later. They
approved it on 2026-10-01 by selecting the offered option *"Approve both"*: a selection, not verbatim
prose. Recorded as the decision; the code change is not shipped by this note.

- `ro` `room.cornerQuestion`: "Încotro merge cotul?" → "În care parte se află colțul bucătăriei?".
  The wording is the owner's own, from the M7-FB-008 annotation ("New text : In care parte se afla
  coltul bucatariei?", diacritics restored). `cornerHint`, `cornerLeft` ("La stânga") and
  `cornerRight` ("La dreapta") are unchanged.
- `ru` `room.cornerQuestion`: "Куда уходит угол?" → "В какой стороне находится угол кухни?";
  `cornerLeft`: "Налево" → "Слева"; `cornerRight`: "Направо" → "Справа"; the hint is unchanged. An
  agent drafted the Russian; the owner read and approved it in the same selection.
- The mobile mockup frame still draws the old question, so the leaf now departs from the frame on the
  owner's word. Decision 5's *"used as written where a frame has it"* yields to that word for this
  leaf only.

**Pointer, 2026-10-01 — decision 2 exercised again: four leaves for the back-link confirmation (M7C
wave C1 slice S3, M7-FB-001).** Four leaves, `configure.backConfirm.title`, `.body`, `.confirm` and
`.stay`, in `ro` and `ru`. The title (ro *"Modificările vor fi pierdute"*, ru *«Изменения будут
потеряны»*) was added after the visual check, on the owner's selection of *"Add a heading"*. The Romanian warning is the owner's own wording with one
word corrected (*"pasul urmator"* to *"pasul anterior"*); the Russian and the two button labels are the
coordinator's drafts. The owner approved the set on 2026-10-01 by selecting *"Approve as proposed"*, a
selection and not prose. The strings are in
[ADR 0104 Amendment D](0104-the-mockups-are-the-chrome-specification-and-the-strips-own-row-is-withdrawn.md#amendment-d-2026-10-01--q1-answered-the-back-to-room-link-is-drawn-on-desktop-and-both-back-links-ask-before-they-leave)
(D1). As decisions 2 and 4 require, they enter the copy lock in the commit that adds them. The code is
committed as `01c40be` (hash read from the branch's reflog).

## Context

The M7 plan's Q8 asked whether the owner wanted to review Step 1's new wording once, at the end of
the screen work, as at Gate O1 — mockup wording used as written, only the missing sentences drafted,
the Russian drafted after the Romanian and checked last, as at Gate O2. The owner's answer, verbatim
(2026-09-11):

> *"8. Mark as approved at the moment, as I said I will adjust when I will decide later"*

[ADR 0095](0095-romanian-is-the-source-and-lives-in-message-files-and-the-domain-publishes-codes-not-sentences.md)
decision 2 pins approved Romanian in one whole-file literal lock
(`apps/web/tests/support/approved-romanian-messages.ts`, read by
`apps/web/tests/i18n/romanian-copy-lock.test.ts`), so a key added to `ro.json` without a line in the
lock fails it. Its fourth step says **no agent marks a translation approved**.

## Decision

**1. Gate M7-C is withdrawn.** There is no end-of-milestone copy review.

**2. A new Romanian leaf enters the copy lock in the same commit that adds it**, as approved by this
ruling. The commit message names the added keys and cites this record. The golden-output manifest
gains fixtures for them in the same commit; no existing hash moves.

**3. The Russian draft of the same leaves is approved by the same ruling.** Q8 asked about both
languages in one question and the owner answered it as one. ADR 0095's *"no agent marks a
translation approved"* is not crossed: the owner marked it. Russian is never pinned by literal
(ADR 0095 decision 2, layer 4), so this is a status recorded here and in the milestone, with no code
consequence. **If the owner meant the Romanian only, nothing in the code changes** — the Russian
simply reverts to "draft" in the record.

**4. *"I will adjust when I will decide later"* is the ordinary process, not a gate.** A later owner
edit to a Romanian leaf is an O1-class change as `docs/STATUS.md` already states it: the lock updated
in the same commit, the golden hashes re-baselined for exactly those keys, the Russian re-drafted.
A later edit to a Russian leaf is a value edit and touches nothing else.

**5. What this does not relax.** Mockup wording is still used as written where a frame has it (ADR
0104 makes the frames the chrome specification); a drafted leaf still says nothing the domain has not
published (no bound, no code — ADR 0108 decision 3); and every leaf is still reached by key, in
tests too.

## Alternatives considered

- **Keep the gate and ask again at the end.** Rejected: the owner has answered, and a gate the owner
  declined is a stall, not a control.
- **Leave new leaves out of the lock until the owner adjusts them.** Rejected: the lock is
  whole-file by design (ADR 0095 decision 2), and a leaf outside it is exactly the silent decay that
  design prevents.

## Decision-record sweep

| Record | What it says | How it is settled |
| --- | --- | --- |
| [0095](0095-romanian-is-the-source-and-lives-in-message-files-and-the-domain-publishes-codes-not-sentences.md) decisions 2, 4 | One whole-file Romanian lock; no agent marks a translation approved; Gate O1/O2. | **Followed**: the owner marks, the lock pins, the gates' role is taken by this ruling for Step 1. |
| [0104](0104-the-mockups-are-the-chrome-specification-and-the-strips-own-row-is-withdrawn.md) | The frames are the chrome specification. | **Unchanged**: frame wording is used as written. |
| [0107](0107-appliances-are-drawn-and-not-sold-and-a-language-is-named-in-its-own-language.md) *Context* | Owner-edited leaves are recorded as approved in the lock. | **The precedent** for recording owner approval in the lock. |

## Dated pointer, 2026-11-30: superseded in part by ADR 0188 (Proposed), as to the lock; see its sweep table

Appended; nothing above is changed. [ADR 0188](0188-translations-are-edited-for-every-language-in-the-administration-panel-and-go-live-on-publish-as-an-overlay-over-the-deployed-files.md)
(Proposed; it takes effect on acceptance) retires the copy lock (M14 W1), so decision 2's *"a new Romanian leaf enters
the copy lock in the same commit that adds it"* has no lock to enter. The rulings stand as rulings: "approved as
drafted" is still the owner's word on each leaf; only the lock that pinned it goes.
