import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { filesUnder } from "./files-under";

const ROUTE_FILE = /^route\.ts$/;

export const SOURCE_ROOT = fileURLToPath(new URL("../../src", import.meta.url));
const API_DIRECTORY = join(SOURCE_ROOT, "app/api");

/** Every route handler under `app/api`, named relative to it (`designs/[id]/route.ts`). */
export function routeNames(): string[] {
  return filesUnder(API_DIRECTORY, ROUTE_FILE)
    .map((file) => file.slice(API_DIRECTORY.length + 1))
    .sort();
}

/** The text of a route handler, named as `routeNames` names it. */
export function sourceOf(route: string): string {
  return readFileSync(join(API_DIRECTORY, route), "utf8");
}

/** The text of a module under `src`, named relative to it. */
export function sourceUnderSrc(relative: string): string {
  return readFileSync(join(SOURCE_ROOT, relative), "utf8");
}
