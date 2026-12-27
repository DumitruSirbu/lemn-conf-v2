import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { request } from "node:https";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium, type Browser } from "@playwright/test";

import { FRONT_PORT, HOST_RESOLVER_RULES } from "../servers";
import { TEST_DATABASE_NAME_LABEL } from "./command-target";
import { PHONE } from "./journey-contexts";
import { readSnapshotStamps, type SnapshotStamp } from "./run-files";

// Step 6's instruments: the platform command run as an operator runs it, a poll of the server with a chosen `Host` (Node's
// own client does not reach these names through the browser's resolver rules, so the request goes to the front directly),
// and the proof that the wait for a change of status was the server's own snapshot and not a fixed sleep.

/** The servers follow a change of status within the snapshot's interval (D5: 30 s); a server was seen to follow after
 *  30.8 s, so the wait is twice that. */
export const FOLLOWING_DEADLINE_MS = 60_000;
const POLL_EVERY_MS = 1_000;
const REPOSITORY_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../..",
);

export interface CommandRun {
  readonly exitCode: number | null;
  readonly finishedAt: number;
}

/**
 * `pnpm --silent platform:org <environment> <action> <slug>` from the repository's root, with the one variable it reads.
 * Its exit code and the time it ended are answered; its output is the operator's and is not printed here.
 */
export function runPlatformCommand(
  action: "suspend" | "reactivate",
  slug: string,
): Promise<CommandRun> {
  const connection = process.env.MIGRATION_DATABASE_URL;
  if (connection === undefined || connection === "") {
    throw new Error(
      "MIGRATION_DATABASE_URL is not set, so the platform command cannot be run",
    );
  }
  const environment: Record<string, string> = {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    MIGRATION_DATABASE_URL: connection,
  };
  const child = spawn(
    "pnpm",
    ["--silent", "platform:org", TEST_DATABASE_NAME_LABEL, action, slug],
    {
      cwd: REPOSITORY_ROOT,
      env: environment as NodeJS.ProcessEnv,
      stdio: "ignore",
    },
  );
  return new Promise((resolveRun, reject) => {
    child.on("error", reject);
    child.on("close", (exitCode) => {
      resolveRun({ exitCode, finishedAt: Date.now() });
    });
  });
}

export interface Answer {
  readonly status: number;
  readonly answeredAt: number;
  readonly robotsTag: string | undefined;
  readonly cacheControl: string | undefined;
  readonly contentType: string | undefined;
  readonly bodyBytes: number;
  readonly bodyText: string;
}

/** One GET to the front with the shop's `Host`, answering its status and the moment the answer was complete. */
export function statusOfShop(host: string, path: string): Promise<Answer> {
  return new Promise((resolveAnswer, reject) => {
    const outgoing = request(
      {
        host: "127.0.0.1",
        port: FRONT_PORT,
        path,
        method: "GET",
        servername: host,
        headers: { host },
        rejectUnauthorized: false,
      },
      (answer) => {
        const chunks: Buffer[] = [];
        answer.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
        });
        answer.on("end", () => {
          resolveAnswer({
            status: answer.statusCode ?? 0,
            answeredAt: Date.now(),
            robotsTag: answer.headers["x-robots-tag"]?.toString(),
            cacheControl: answer.headers["cache-control"]?.toString(),
            contentType: answer.headers["content-type"]?.toString(),
            bodyBytes: Buffer.concat(chunks).length,
            bodyText: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });
}

export interface Following {
  /** The first answer of the wanted status. */
  readonly first: Answer;
  readonly polls: number;
}

/** Asks every second until the shop answers `wanted`, or the deadline passes (then `undefined`). */
export async function pollUntilShopAnswers(
  host: string,
  path: string,
  wanted: number,
): Promise<Following | undefined> {
  const deadline = Date.now() + FOLLOWING_DEADLINE_MS;
  let polls = 0;
  while (Date.now() < deadline) {
    polls += 1;
    const answer = await statusOfShop(host, path);
    if (answer.status === wanted) return { first: answer, polls };
    await new Promise((resolveWait) => setTimeout(resolveWait, POLL_EVERY_MS));
  }
  return undefined;
}

export interface SnapshotRead {
  readonly startedAt: number;
  readonly endedAt: number;
}

/** The directory's snapshot reads the server made, each from its own start to its own end. */
export function snapshotReads(
  stamps: readonly SnapshotStamp[] = readSnapshotStamps(),
): SnapshotRead[] {
  const startedAt = new Map<number, number>();
  const reads: SnapshotRead[] = [];
  for (const stamp of stamps) {
    if (stamp.kind === "snapshot-start") {
      startedAt.set(stamp.read, stamp.at);
      continue;
    }
    const started = startedAt.get(stamp.read);
    if (started !== undefined) {
      reads.push({ startedAt: started, endedAt: stamp.at });
    }
  }
  return reads;
}

/**
 * The snapshot read that the change was followed by: one that began after the command had finished and ended before the
 * first answer of the new status. Without one, the server answered from a snapshot older than the change, or from none.
 */
export function readThatFollowedTheChange(
  command: CommandRun,
  following: Following,
): SnapshotRead | undefined {
  return snapshotReads().find(
    (read) =>
      read.startedAt >= command.finishedAt &&
      read.endedAt <= following.first.answeredAt,
  );
}

/** The status a phone's browser is given by a shop: no doubles and no watch (the context's watch counts every 5xx as a
 *  fault, and a suspended shop's answer is the point). */
export async function statusInBrowser(
  browser: Browser,
  url: string,
): Promise<number | undefined> {
  const context = await browser.newContext(PHONE);
  try {
    const page = await context.newPage();
    const response = await page.goto(url).catch(() => null);
    return response?.status();
  } finally {
    await context.close();
  }
}

/**
 * A one-off, asked for by the environment and never part of the spec's own run: what a full Chromium (the new headless
 * mode) shows on a phone at the address: the suspended page's two sentences, now that a page is answered in words, saved to `capturePath`. Answers the page's title and the first words it shows.
 */
export async function captureAsChromeShowsIt(
  url: string,
  capturePath: string,
): Promise<string> {
  const browser = await chromium.launch({
    channel: "chromium",
    args: [`--host-resolver-rules=${HOST_RESOLVER_RULES}`],
  });
  try {
    const context = await browser.newContext({
      ...PHONE,
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.goto(url).catch(() => null);
    await page.waitForTimeout(CAPTURE_SETTLE_MS);
    mkdirSync(dirname(capturePath), { recursive: true });
    await page.screenshot({ path: capturePath });
    const shown = await page.evaluate(() => document.body.innerText);
    return `${page.url().split("/")[0] ?? ""} ${shown.replace(/\s+/g, " ").slice(0, FIRST_WORDS)}`;
  } finally {
    await browser.close();
  }
}

const CAPTURE_SETTLE_MS = 1_000;
const FIRST_WORDS = 120;
