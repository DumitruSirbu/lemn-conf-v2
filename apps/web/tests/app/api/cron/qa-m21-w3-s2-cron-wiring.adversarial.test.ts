import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * M21 W3 slice S2d, adversarial: `vercel.json` and the cron routes read as files. Every scheduled path has a route that
 * answers GET, every cron route is scheduled, each route refuses an unauthorized caller before it does anything else,
 * and no two schedules share a slot, so adding the allowance prune moved none of the others and left no route unscheduled.
 */
const WEB_ROOT = join(import.meta.dirname, "../../../..");
const CRON_ROUTES_DIRECTORY = join(WEB_ROOT, "src/app/api/cron");
const PRUNE_ROUTE = "/api/cron/prune-daily-allowance";
const PRUNE_SCHEDULE = "50 3 * * *";

interface Cron {
  readonly path: string;
  readonly schedule: string;
}

const crons = (
  JSON.parse(readFileSync(join(WEB_ROOT, "vercel.json"), "utf8")) as {
    crons: Cron[];
  }
).crons;

function routeFileOf(path: string): string {
  return join(WEB_ROOT, "src/app", path, "route.ts");
}

describe("every scheduled path has a route that can answer it", () => {
  it.each(crons.map(({ path }) => path))(
    "%s is a route file that exports GET",
    (path) => {
      expect(existsSync(routeFileOf(path)), path).toBe(true);
      expect(readFileSync(routeFileOf(path), "utf8")).toMatch(
        /export async function GET\(/,
      );
    },
  );

  it("schedules each path once and gives each a slot of its own", () => {
    const paths = crons.map(({ path }) => path);
    const slots = crons.map(({ schedule }) => schedule);

    expect(new Set(paths).size).toBe(paths.length);
    expect(new Set(slots).size).toBe(slots.length);
  });

  it("gives every schedule five fields and a minute and hour that are plain numbers, so no slot is read as a range", () => {
    for (const { schedule } of crons) {
      const fields = schedule.split(" ");

      expect(fields, schedule).toHaveLength(5);
      expect(fields[0]).toMatch(/^\d{1,2}$/);
      expect(fields[1]).toMatch(/^\d{1,2}$/);
      expect(fields.slice(2)).toEqual(["*", "*", "*"]);
    }
  });

  it("puts the allowance prune at 50 3 * * *, once, and none of the others on a slot within five minutes of it", () => {
    const [prune, ...none] = crons.filter(({ path }) => path === PRUNE_ROUTE);
    expect(prune).toEqual({ path: PRUNE_ROUTE, schedule: PRUNE_SCHEDULE });
    expect(none).toEqual([]);

    const minuteOfDay = ({ schedule }: Cron) => {
      const [minute = "0", hour = "0"] = schedule.split(" ");
      return Number(hour) * 60 + Number(minute);
    };
    const pruneMinute = minuteOfDay({
      path: PRUNE_ROUTE,
      schedule: PRUNE_SCHEDULE,
    });
    const near = crons
      .filter(({ path }) => path !== PRUNE_ROUTE)
      .filter((other) => Math.abs(minuteOfDay(other) - pruneMinute) < 5)
      .map(({ path }) => path);
    expect(near).toEqual([]);
  });
});

describe("every cron route is scheduled, and each refuses before it does anything", () => {
  const directories = readdirSync(CRON_ROUTES_DIRECTORY, {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name);

  it("finds a schedule for each directory under api/cron", () => {
    expect(directories.length).toBeGreaterThanOrEqual(6);
    expect(directories).toContain("prune-daily-allowance");
    expect(crons.map(({ path }) => path).sort()).toEqual(
      directories.map((name) => `/api/cron/${name}`).sort(),
    );
  });

  it.each(directories)(
    "%s checks the cron secret in the first statement of GET",
    (name) => {
      const source = readFileSync(
        join(CRON_ROUTES_DIRECTORY, name, "route.ts"),
        "utf8",
      );
      const body = source.slice(source.indexOf("export async function GET("));
      const firstStatement = body.slice(body.indexOf("{") + 1).trimStart();

      expect(firstStatement).toMatch(
        /^if \(!isAuthorizedCronRequest\(request\.headers\)\) \{/,
      );
      expect(firstStatement).toMatch(/\{ status: 401 \}/);
    },
  );

  it("bites: a route whose first statement reads the clock before it checks is found", () => {
    const sabotaged =
      "export async function GET(request) {\n  const now = new Date();\n  if (!isAuthorizedCronRequest(request.headers)) {";
    const firstStatement = sabotaged
      .slice(sabotaged.indexOf("{") + 1)
      .trimStart();

    expect(firstStatement).not.toMatch(
      /^if \(!isAuthorizedCronRequest\(request\.headers\)\) \{/,
    );
  });
});
