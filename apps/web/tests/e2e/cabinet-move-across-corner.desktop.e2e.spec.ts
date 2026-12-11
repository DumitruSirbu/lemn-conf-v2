// A move toward the corner jumps over it, at 1440 x 900 (ADR 0196 decision 11; DEVELOPMENT-SPEC §9 2a): the owner's
// case, a refusal at unequal widths, the jump back, a share view and the keyboard.
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import { defineAcrossCornerSuite } from "./support/cabinet-move-across-corner-suite";

defineAcrossCornerSuite();
