// Loaded into the first-run pass's `next start` server, by `--import`, after the journey's own preload: every
// `console.error` the server writes is also appended, one JSON string a line, to the file the run names, so that the
// spec can hold it against the page it was visiting. One line is planted on the first request the process serves, so
// that a collector that keeps nothing cannot pass for a server that said nothing. Not at load: `NODE_OPTIONS` loads
// this into `pnpm` too, whose line would say nothing of the server.

import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { appendFileSync } from "node:fs";
import { format } from "node:util";

const READABLE_BY_ITS_OWNER_ONLY = 0o600;
const REQUEST_SERVED = "http.server.request.start";

const file = process.env.E2E_FIRST_RUN_ERRORS_FILE;
const planted = process.env.E2E_FIRST_RUN_PLANTED_ERROR;

if (file !== undefined && planted !== undefined) {
  const writeToTheTerminal = console.error;
  console.error = function keptAndWritten(...values) {
    appendFileSync(file, `${JSON.stringify(format(...values))}\n`, {
      mode: READABLE_BY_ITS_OWNER_ONLY,
    });
    writeToTheTerminal.apply(this, values);
  };
  const plantOnce = () => {
    unsubscribe(REQUEST_SERVED, plantOnce);
    console.error(planted);
  };
  subscribe(REQUEST_SERVED, plantOnce);
}
