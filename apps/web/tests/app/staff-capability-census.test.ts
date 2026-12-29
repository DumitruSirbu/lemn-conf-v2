import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";

import { describe, expect, it } from "vitest";

import {
  ADMISSION_MODULE,
  ADMISSION_NAMES,
  REAL_ADMISSIONS,
  judgeCapabilities,
  type CapabilityRules,
  type ModuleReader,
} from "./organization-census-capability";
import {
  METHOD_ALLOWLIST,
  STAFF_API_ROUTES,
} from "./organization-census-allowlist";
import {
  isRouteFile,
  keyOf,
  type EntrySource,
} from "./organization-census-calls";

/**
 * Every method of every route in `STAFF_API_ROUTES` judges a capability, by reaching `admitStaff`,
 * `admitStaffUnder` or `admitStaffWithoutKeepAlive`, directly or through the handler it calls (`organization-census-
 * capability.ts` walks the call graph on the organization census's scanner). The second half is the judge on planted
 * sources, held in memory: a staff handler that judges none must fail it, and each way of looking as if it judged must
 * fail too.
 */

const SRC_ROOT = join(import.meta.dirname, "..", "..", "src");
const APP_ROOT = join(SRC_ROOT, "app");

const REAL_RULES: CapabilityRules = {
  admissions: REAL_ADMISSIONS,
  refusals: new Set(
    METHOD_ALLOWLIST.map((entry) => `${entry.method} ${entry.path}`),
  ),
};

function readModuleOnDisk(module: string): EntrySource | undefined {
  for (const candidate of [
    `${module}.ts`,
    `${module}.tsx`,
    `${module}/index.ts`,
  ]) {
    const file = join(SRC_ROOT, candidate);
    if (!module.startsWith("@") && existsSync(file)) {
      return { path: candidate, source: readFileSync(file, "utf8") };
    }
  }
  return undefined;
}

function staffRoutesOnDisk(): EntrySource[] {
  return readdirSync(APP_ROOT, { recursive: true, encoding: "utf8" })
    .map((entry) => entry.split(sep).join("/"))
    .filter((path) => path.startsWith("api/staff/") && isRouteFile(path))
    .sort()
    .map((path) => ({
      path,
      source: readFileSync(join(APP_ROOT, path), "utf8"),
    }));
}

describe("the capability census of the real staff routes", () => {
  const routes = staffRoutesOnDisk();
  const verdict = judgeCapabilities(routes, readModuleOnDisk, REAL_RULES);

  it("reads exactly the routes the hand-written list names", () => {
    expect(routes.map((route) => route.path)).toEqual(
      [...STAFF_API_ROUTES].sort(),
    );
  });

  it("finds every method of every staff route judging a capability", () => {
    expect(verdict.problems).toEqual([]);
  });

  it("judges at least one method of each route, and every method but the fixed HEAD refusals", () => {
    const judgedPaths = new Set(
      [...verdict.judged.keys()].map((label) => label.split(" ")[1]),
    );
    for (const route of STAFF_API_ROUTES) {
      expect(judgedPaths.has(route), route).toBe(true);
    }
    for (const label of REAL_RULES.refusals) {
      expect(verdict.judged.has(label), label).toBe(false);
    }
  });

  it("judges each method of a route that has several, not the file as a whole", () => {
    for (const label of [
      "PUT api/staff/prices/draft/route.ts",
      "DELETE api/staff/prices/draft/route.ts",
      "GET api/staff/prices/defaults/route.ts",
      "PUT api/staff/prices/defaults/route.ts",
    ]) {
      expect(verdict.judged.has(label), label).toBe(true);
    }
  });

  it("ends every chain at one of the three admissions, so each of them is named by a route that reaches it", () => {
    const reached = new Set(
      [...verdict.judged.values()].map((chain) => chain[chain.length - 1]),
    );

    for (const name of ADMISSION_NAMES) {
      expect(reached, name).toContain(keyOf(ADMISSION_MODULE, name));
    }
  });

  it("follows a handler that judges in a helper it calls, which the route's own file never names", () => {
    const chain = verdict.judged.get(
      "POST api/staff/prices/availability/route.ts",
    );

    expect(chain?.length).toBeGreaterThan(1);
    expect(chain?.[chain.length - 1]).toBe(
      keyOf(ADMISSION_MODULE, "admitStaffUnder"),
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The judge on plants. Every plant is in memory; none touches `src`.

const ADMISSION = `import { admitStaff } from "@/${ADMISSION_MODULE}";`;
const ROUTE = "api/staff/planted/route.ts";
const HANDLER_MODULE = "lib/server/staff/planted-handler";
const NO_RULES: CapabilityRules = {
  admissions: REAL_ADMISSIONS,
  refusals: new Set(),
};

function modules(...files: readonly [string, string][]): ModuleReader {
  const byModule = new Map(files);
  return (module) => {
    const source = byModule.get(module);
    return source === undefined ? undefined : { path: `${module}.ts`, source };
  };
}

function problemsOf(
  source: string,
  readModule: ModuleReader = modules(),
  rules: CapabilityRules = NO_RULES,
): readonly string[] {
  return judgeCapabilities([{ path: ROUTE, source }], readModule, rules)
    .problems;
}

function judgedLabelsOf(
  source: string,
  readModule: ModuleReader = modules(),
): string[] {
  return [
    ...judgeCapabilities(
      [{ path: ROUTE, source }],
      readModule,
      NO_RULES,
    ).judged.keys(),
  ];
}

const IMPORT_HANDLER = `import { handle } from "@/${HANDLER_MODULE}";`;
const ROUTE_CALLING_HANDLER = `${IMPORT_HANDLER}
export async function GET(request: Request) { return handle(request); }`;

describe("the capability judge on planted routes: what passes", () => {
  it("passes a route that awaits admitStaff itself", () => {
    const source = `${ADMISSION}
export async function GET(request: Request) {
  const admission = await admitStaff({ cookies: request.cookies, event: "e", capability: "audit.read" });
  return admission;
}`;

    expect(problemsOf(source)).toEqual([]);
    expect(judgedLabelsOf(source)).toEqual([`GET ${ROUTE}`]);
  });

  it.each(ADMISSION_NAMES)("passes a route that awaits %s", (name) => {
    const source = `import { ${name} } from "@/${ADMISSION_MODULE}";
export async function POST(request: Request) { return await ${name}({ request }); }`;

    expect(problemsOf(source)).toEqual([]);
  });

  it("passes a route whose handler, in another module, awaits an admission", () => {
    const handler = `${ADMISSION}
export async function handle(request: Request) { return admitStaff({ request }); }`;

    expect(
      problemsOf(ROUTE_CALLING_HANDLER, modules([HANDLER_MODULE, handler])),
    ).toEqual([]);
  });

  it("passes a route whose handler judges two modules away, and one that reaches its helper through a relative import", () => {
    const outer = `import { inner } from "./planted-inner";
export async function handle(request: Request) { return inner(request); }`;
    const inner = `${ADMISSION}
export async function inner(request: Request) { return admitStaff({ request }); }`;

    expect(
      problemsOf(
        ROUTE_CALLING_HANDLER,
        modules(
          [HANDLER_MODULE, outer],
          ["lib/server/staff/planted-inner", inner],
        ),
      ),
    ).toEqual([]);
  });

  it("passes a handler that judges in a callback it hands to a wrapper", () => {
    const source = `${ADMISSION}
import { answerUnavailableOnFailure } from "@/lib/server/account/account-request";
export async function GET(request: Request) {
  return answerUnavailableOnFailure({}, () => admitStaff({ request }));
}`;

    expect(problemsOf(source)).toEqual([]);
  });

  it("passes a handler handed on as the method, and one that re-exports a judging handler", () => {
    const handler = `${ADMISSION}
export async function handle(request: Request) { return admitStaff({ request }); }`;
    const reExporting = `export { handle as GET } from "@/${HANDLER_MODULE}";`;

    expect(problemsOf(reExporting, modules([HANDLER_MODULE, handler]))).toEqual(
      [],
    );
  });

  it("passes a fixed refusal named in the allowlist and nothing else of it", () => {
    const source = `${ADMISSION}
export async function GET(request: Request) { return admitStaff({ request }); }
export function HEAD() { return new Response(null, { status: 405 }); }`;
    const rules: CapabilityRules = {
      admissions: REAL_ADMISSIONS,
      refusals: new Set([`HEAD ${ROUTE}`]),
    };

    expect(problemsOf(source, modules(), rules)).toEqual([]);
    expect(problemsOf(source)).toEqual([
      `HEAD ${ROUTE}: judges no capability (reaches no admission)`,
    ]);
  });
});

describe("the capability judge on planted routes: what fails", () => {
  const JUDGES_NOTHING = `judges no capability (reaches no admission)`;

  it("fails a staff handler that resolves the organization and reads data but judges no capability", () => {
    const handler = `import { readRouteOrganization } from "@/lib/server/account/route-organization";
export async function handle(request: Request) {
  const requested = await readRouteOrganization("staff-planted");
  return Response.json({ organization: requested });
}`;

    expect(
      problemsOf(ROUTE_CALLING_HANDLER, modules([HANDLER_MODULE, handler])),
    ).toEqual([`GET ${ROUTE}: ${JUDGES_NOTHING}`]);
  });

  it("fails a route that reads the session and never asks for a capability", () => {
    const source = `import { readSeenSessionOrThrow } from "@/lib/server/account/current-session";
export async function GET(request: Request) {
  const { session } = await readSeenSessionOrThrow(1, request.cookies);
  return Response.json(session);
}`;

    expect(problemsOf(source)).toEqual([`GET ${ROUTE}: ${JUDGES_NOTHING}`]);
  });

  it("fails a destructured method beside a judged GET: `export const { POST } = handlers` is a method too", () => {
    const source = `${ADMISSION}
import { handlers } from "@/lib/server/staff/planted-handlers";
export async function GET(request: Request) { return admitStaff({ request }); }
export const { POST } = handlers;`;

    expect(problemsOf(source)).toEqual([`POST ${ROUTE}: ${JUDGES_NOTHING}`]);
  });

  it("fails a method destructured from a nested object or an array alike", () => {
    const source = `${ADMISSION}
import { handlers } from "@/lib/server/staff/planted-handlers";
export async function GET(request: Request) { return admitStaff({ request }); }
export const { nested: { DELETE }, list: [, PUT] } = handlers;`;

    expect(problemsOf(source)).toEqual([
      `DELETE ${ROUTE}: ${JUDGES_NOTHING}`,
      `PUT ${ROUTE}: ${JUDGES_NOTHING}`,
    ]);
  });

  it("fails a route that re-exports every export of another module beside a judged GET, whose methods cannot be told", () => {
    const source = `${ADMISSION}
export async function GET(request: Request) { return admitStaff({ request }); }
export * from "@/lib/server/staff/planted-more";`;

    expect(problemsOf(source)).toEqual([
      `${ROUTE}: re-exports every export of another module (export *), so its methods cannot be told`,
    ]);
  });

  it("passes a type-only star re-export beside a judged route", () => {
    const source = `${ADMISSION}
export async function GET(request: Request) { return admitStaff({ request }); }
export type * from "@/lib/server/staff/planted-types";`;

    expect(problemsOf(source)).toEqual([]);
  });

  it("fails a route that asks for no admission at all", () => {
    expect(
      problemsOf(`export async function GET() { return Response.json({}); }`),
    ).toEqual([`GET ${ROUTE}: ${JUDGES_NOTHING}`]);
  });

  it("fails a route with no HTTP method, which judges nothing because it answers nothing", () => {
    expect(problemsOf(`export const dynamic = "force-dynamic";`)).toEqual([
      `${ROUTE}: has no method that judges a capability`,
    ]);
  });

  it.each([
    [
      "imports an admission and never calls it",
      `${ADMISSION}\nexport async function GET() { return Response.json({}); }`,
    ],
    [
      "imports an admission as a type only",
      `import type { admitStaff } from "@/${ADMISSION_MODULE}";\nexport async function GET() { return Response.json({}); }`,
    ],
    [
      "imports it type-only by specifier",
      `import { type admitStaff } from "@/${ADMISSION_MODULE}";\nexport async function GET() { return Response.json({}); }`,
    ],
    [
      "calls it after a return",
      `${ADMISSION}\nexport async function GET(request: Request) { return Response.json({}); await admitStaff({ request }); }`,
    ],
    [
      "calls it in a local function nothing calls",
      `${ADMISSION}\nasync function unused(request: Request) { return admitStaff({ request }); }\nexport async function GET() { return Response.json({}); }`,
    ],
    [
      "calls it under a condition that is never true",
      `${ADMISSION}\nexport async function GET(request: Request) { if (false) { await admitStaff({ request }); } return Response.json({}); }`,
    ],
    [
      "calls it and drops the answer",
      `${ADMISSION}\nexport async function GET(request: Request) { admitStaff({ request }); return Response.json({}); }`,
    ],
    [
      "names a local function admitStaff that is not the admission",
      `export async function GET(request: Request) { async function admitStaff(r: Request) { return r; } return admitStaff(request); }`,
    ],
    [
      "imports a function of the same name from another module",
      `import { admitStaff } from "@/lib/server/account/lookalike";\nexport async function GET(request: Request) { return admitStaff(request); }`,
    ],
    [
      "calls a member named admitStaff of another namespace",
      `import * as other from "@/lib/server/account/lookalike";\nexport async function GET(request: Request) { return other.admitStaff(request); }`,
    ],
  ])("fails a route that %s", (_label, source) => {
    expect(problemsOf(source)).toEqual([`GET ${ROUTE}: ${JUDGES_NOTHING}`]);
  });

  it("fails an unjudged POST beside a judged GET: a file is not judged by its best method", () => {
    const source = `${ADMISSION}
export async function GET(request: Request) { return admitStaff({ request }); }
export async function POST() { return Response.json({ changed: true }); }
export async function DELETE() { return Response.json({ changed: true }); }`;

    expect(problemsOf(source)).toEqual([
      `POST ${ROUTE}: ${JUDGES_NOTHING}`,
      `DELETE ${ROUTE}: ${JUDGES_NOTHING}`,
    ]);
  });

  it("fails a method that is not an allowlisted refusal even when the allowlist names another route's", () => {
    const source = `${ADMISSION}
export async function GET(request: Request) { return admitStaff({ request }); }
export function HEAD() { return new Response(null, { status: 405 }); }`;
    const rules: CapabilityRules = {
      admissions: REAL_ADMISSIONS,
      refusals: new Set([`HEAD api/staff/other/route.ts`]),
    };

    expect(problemsOf(source, modules(), rules)).toEqual([
      `HEAD ${ROUTE}: ${JUDGES_NOTHING}`,
    ]);
  });

  it("fails a route that calls the handler's non-judging export while a sibling export of the module judges", () => {
    const handler = `${ADMISSION}
export async function judged(request: Request) { return admitStaff({ request }); }
export async function handle(request: Request) { return Response.json({ request }); }`;

    expect(
      problemsOf(ROUTE_CALLING_HANDLER, modules([HANDLER_MODULE, handler])),
    ).toEqual([`GET ${ROUTE}: ${JUDGES_NOTHING}`]);
  });

  it("fails a handler that only mentions the admission in a function it does not call", () => {
    const handler = `${ADMISSION}
async function neverCalled(request: Request) { return admitStaff({ request }); }
export async function handle(request: Request) { return Response.json({ request }); }`;

    expect(
      problemsOf(ROUTE_CALLING_HANDLER, modules([HANDLER_MODULE, handler])),
    ).toEqual([`GET ${ROUTE}: ${JUDGES_NOTHING}`]);
  });

  it("fails a handler that calls itself and its sibling in a cycle and judges in neither", () => {
    const handler = `export async function handle(request: Request): Promise<Response> { return other(request); }
export async function other(request: Request): Promise<Response> { return handle(request); }`;

    expect(
      problemsOf(ROUTE_CALLING_HANDLER, modules([HANDLER_MODULE, handler])),
    ).toEqual([`GET ${ROUTE}: ${JUDGES_NOTHING}`]);
  });

  it("passes a cycle that reaches an admission, whichever way round it is entered", () => {
    const handler = `${ADMISSION}
export async function handle(request: Request): Promise<Response> { return other(request); }
export async function other(request: Request): Promise<Response> {
  const admission = await admitStaff({ request });
  return admission.kind === "refused" ? admission.response : handle(request);
}`;

    expect(
      problemsOf(ROUTE_CALLING_HANDLER, modules([HANDLER_MODULE, handler])),
    ).toEqual([]);
  });

  it("fails a route whose handler lives in a module nobody can read, as it cannot see a judgement there", () => {
    expect(problemsOf(ROUTE_CALLING_HANDLER)).toEqual([
      `GET ${ROUTE}: ${JUDGES_NOTHING}`,
    ]);
  });

  it("counts only the admissions the rules name, so an admission renamed is a decision", () => {
    const source = `${ADMISSION}
export async function GET(request: Request) { return admitStaff({ request }); }`;
    const rules: CapabilityRules = {
      admissions: new Set([keyOf(ADMISSION_MODULE, "admitStaffUnder")]),
      refusals: new Set(),
    };

    expect(problemsOf(source, modules(), rules)).toEqual([
      `GET ${ROUTE}: ${JUDGES_NOTHING}`,
    ]);
  });
});
