import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { BrowserContext, ConsoleMessage } from "@playwright/test";

import { markerOfThisRun } from "../../e2e-signup/support/run-environment";

// What counts as a fault of a page: an uncaught error, a console message of type `error`, and a line the server wrote
// with `console.error` while the page was open. The sign-up run's own watch drops every 4xx resource line, which is too
// lax for a pass that asks for no error at all, so nothing of it is used for this judgement.

export const PLANTED_BROWSER_ERROR = "[first-run] planted browser error";
export const PLANTED_SERVER_ERROR = "[first-run] planted server error";

/** The one line a browser prints on every page of this app, about a header and not about the page (`qa-8m2.ts`). */
const LINE_OF_EVERY_PAGE = "Permissions-Policy header";

const FAILED_404_LOAD =
  "Failed to load resource: the server responded with a status of 404";

export interface BrowserFaultOptions {
  /** The address of a page that answers 404 by design: the browser's line for that one load is left out. */
  readonly documentAnswering404?: string;
}

/** The faults of every page of this context, from now on, in the order they came. */
export function watchFaults(
  context: BrowserContext,
  { documentAnswering404 }: BrowserFaultOptions = {},
): string[] {
  const faults: string[] = [];
  context.on("console", (message) => {
    if (isFault(message, documentAnswering404)) {
      faults.push(`console: ${message.text()}`);
    }
  });
  context.on("weberror", (error) => {
    faults.push(`pageerror: ${error.error().message}`);
  });
  return faults;
}

function isFault(
  message: ConsoleMessage,
  documentAnswering404: string | undefined,
): boolean {
  if (message.type() !== "error") return false;
  if (message.text().includes(LINE_OF_EVERY_PAGE)) return false;
  const isTheDocumentsOwn404 =
    message.text().startsWith(FAILED_404_LOAD) &&
    message.location().url === documentAnswering404;
  return !isTheDocumentsOwn404;
}

export function serverErrorsFile(): string {
  return join(tmpdir(), `${markerOfThisRun()}.server-errors`);
}

export interface ServerErrors {
  /** The lines the server wrote since the last call, the planted one included. */
  readonly takeNew: () => string[];
}

export function openServerErrors(): ServerErrors {
  let taken = 0;
  return {
    takeNew: () => {
      const lines = serverErrorLines();
      const fresh = lines.slice(taken);
      taken = lines.length;
      return fresh;
    },
  };
}

export function withoutThePlantedLine(lines: readonly string[]): string[] {
  return lines.filter((line) => line !== PLANTED_SERVER_ERROR);
}

export function forgetServerErrors(): void {
  rmSync(serverErrorsFile(), { force: true });
}

function serverErrorLines(): string[] {
  const file = serverErrorsFile();
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string);
}
