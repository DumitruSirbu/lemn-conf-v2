# Archive — historical record

**Do not read these files unless you are asked a historical question.** They are kept so the history is
traceable, not as guidance. Each is superseded by the document named beside it, and acting on one risks
reintroducing a design or rule the project has since replaced. Current state is `docs/STATUS.md`; durable
reasoning is `docs/decisions/`.

| File | What it is | Superseded by |
| --- | --- | --- |
| `M7-FEEDBACK.md` | The owner's feedback log from the hands-on check of M7 and M7B (items M7-FB-001 to FB-012). | `docs/milestones/done/M7C-m7-feedback-fixes.md` and the decision records that cite it (ADRs 0104, 0110, 0135). |
| `M7-FEEDBACK-assets/` | The screenshots the feedback log links to. | Nothing; they illustrate `M7-FEEDBACK.md` only. |
| `TESTS_REVIEW.md` | The first full test review (674 rows) and its fix-up. | ADR 0152 and `docs/skills/lemnaria-test-audit/SKILL.md`; later audits go in `docs/test-audits/`. |
| `MAIN_REQUIREMENTS.md` | The original requirements prompt for the previous configurator. | `docs/PRODUCT_REQUIREMENTS.md`, `docs/design/DEVELOPMENT-SPEC.md` and ADR 0003 (whole-document supersession). |

| `STATUS-history.md` | The full per-wave `docs/STATUS.md` as it stood on 2026-10-17 (frozen, with a header note; relative links resolve from `docs/`). | `docs/STATUS.md` (short current-state page). |

| `milestones-README-history.md` | The full `docs/milestones/README.md` as it stood before the 2026-10-18 rewrite (frozen; its relative links resolve from `docs/milestones/`). | `docs/milestones/README.md` (short index) and `docs/STATUS.md`. |

| `OWNER_FIXES.md` | The owner's request of 2026-10-17 (Fix 1 generation fill, Fix 2 save-as-preset, Fix 3 accounts and dashboard) with its rulings. Built as M8C and M8B. Relative links resolve from `docs/archive/`. | `docs/milestones/done/M8C-generation-fill-and-preset-authoring.md`, `docs/milestones/done/M8B-*.md` and ADRs 0112, 0167, 0172. |

| `OWNER_FEEDBACK-2026-11-07.md` | The owner's feedback inbox of 2026-11-07 (items 1-5) with three rulings rounds. Items 1, 2, 4 and 5.1 are built; item 3 (thumbnails, W4b/W4c) and 5.2 (staff cabinet list, W5) were still open when it was archived. | `docs/milestones/done/M11-owner-feedback-2026-11-07.md` and ADRs 0179-0181. |

| `STATUS-history.md` (2026-12-11 addition) | Gained a heading "Moved from STATUS.md on 2026-12-11": the per-wave entries and long phase table of the old STATUS, recoverable from `git show 1c0bad70:docs/STATUS.md`. | `docs/STATUS.md` (short current-state page). |

### Moved here on 2026-12-25

Older records name these files by their former paths.

| File | Former path | Superseded by |
| --- | --- | --- |
| `design-prompts/claude-design-*.md` | `docs/design/claude-design-*.md` | The mockups in `docs/design/mockups/` and the ADRs each banner names. One-time prompts; the screens shipped. |
| `design-prompts/account-*.md` | `docs/design/prompts/` | The account mockups and ADRs 0172 to 0174. |
| `screen-inventory.md` | `docs/design/screen-inventory.md` | `docs/STATUS.md`. Out of date. |
| `gate-o2-russian-review.md` | `docs/i18n/gate-o2-russian-review.md` | `apps/web/src/messages/` and ADR 0095. Gate O2 is closed. |
| `m10-price-dashboard-release-notes.md` | `docs/release-notes/m10-price-dashboard.md` | `docs/STATUS.md`. |
| `OWNER_FEEDBACK-2026-11-14.md` | `docs/OWNER_FEEDBACK.md` (the 2026-11-14 round) | `docs/milestones/done/M12-owner-feedback-2026-11-14.md` and ADRs 0182 to 0185. |

New owner feedback goes into `docs/OWNER_FEEDBACK.md`.
