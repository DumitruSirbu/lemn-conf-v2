// The editor panel's *Poziție* row at 1440 x 900 (ADR 0191; DEVELOPMENT-SPEC §9; mockup `Configurare actiuni dulap.dc.html`
// lines 31, 68, 101, 107): the direction of each move measured through the scene's own camera, a refused move, *Extinde*,
// a reload, and the keyboard. The canvas handles come later; this drives the panel.
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import { defineMoveExtendSuite } from "./support/cabinet-move-extend-suite";

defineMoveExtendSuite();
