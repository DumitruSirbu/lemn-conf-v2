// A move toward the corner jumps over it, at 390 x 844 with real touch (ADR 0196 decision 11; DEVELOPMENT-SPEC §9 2a):
// the same journeys as the desktop line.
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import { defineAcrossCornerSuite } from "./support/cabinet-move-across-corner-suite";

defineAcrossCornerSuite();
