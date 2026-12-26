import { describe, expect, it } from "vitest";

import {
  consoleWritersOf,
  programOfPlantedModule,
  programOfSource,
  type ConsoleWriter,
} from "../../support/qa-m18-w7-console-writers";
import { LOG_CLASSIFICATIONS } from "./log-organization-census-entries";

/**
 * M18 W7 QA probes 3 and 4 (C3.1, C3.2). The log census (`log-organization-census.test.ts`) passes a module as soon as its
 * file mentions `organizationId` and a titled test exists, so a module that writes one more line with no organization
 * passes it. This reads the compiler's types instead: for every function of a module the census calls "carries" that
 * reaches `console`, the line's organization is either **required by a parameter's type** (a call that names none does not
 * compile), or the writer is **named below as a loose writer**, and then every call site's argument must still carry it.
 *
 * Why the list of loose writers is closed: `line: object` (or `Record<string, string | number>`) accepts a call that
 * forgot the organization. A typed writer going loose is red here, and a loose writer whose call site forgets the field
 * is red here.
 */
const SLOW_PROGRAM_MS = 120_000;

interface LooseWriter {
  readonly key: string;
  readonly reason: string;
  /** Call sites that name no organization, and why each is the run's own line or the process's, never an organization's. */
  readonly runLevelSites: number;
  readonly runLevelReason?: string;
}

const LOOSE_WRITERS: readonly LooseWriter[] = [
  {
    key: "lib/server/design-failure-log.ts#emitDesignLogLine",
    reason:
      "The one transport for the design lines; each of its 16 organization lines is built by an exported function whose input type requires the field.",
    runLevelSites: 1,
    runLevelReason:
      "`reportE2ePolicyInUse`: the e2e rate-limit policy notice is about the process's configuration (D3, A7 item 3).",
  },
  {
    key: "lib/server/contact/contact-log.ts#write",
    reason:
      "The transport behind `reportX({ organizationId, ... })` functions that require the field and `writeOnce`.",
    runLevelSites: 0,
  },
  {
    key: "lib/server/csp/csp-report-log.ts#write",
    reason:
      "The transport behind the exported functions that require the field.",
    runLevelSites: 0,
  },
  {
    key: "lib/server/contact/sent-reference-log.ts#writeError",
    reason:
      "One call, from the function that takes `SentReferenceUnreadReport`.",
    runLevelSites: 0,
  },
  {
    key: "lib/server/account/turnstile-verification.ts#warnOnceOfTestSecret",
    reason:
      "The one warning that a documented test secret is configured, written once per process behind a module flag.",
    runLevelSites: 1,
    runLevelReason:
      "It is about the process's configuration (`TURNSTILE_SECRET_KEY`), not about the attempt that happened to be first; the three lines that are about an attempt (`reportNotConfigured`) carry the organization.",
  },
  {
    key: "proxy.ts#announceWithoutOrganization",
    reason:
      "The process's own failures, met with no organization in hand: the host resolver's, and the suspended page's module.",
    runLevelSites: 2,
    runLevelReason:
      "One site is the resolver-unavailable line, which the census states names none; the other is the module of a page that is the same for every suspended organization.",
  },
  {
    key: "proxy.ts#announceSignUpPageCountUnavailable",
    reason:
      "The sign-up page count's own failure, written on the sign-up host, which resolves no organization (parent 5.1).",
    runLevelSites: 1,
    runLevelReason:
      "The one call site is the page-count-unavailable line, which names no organization because the sign-up host has none.",
  },
];

const BACKUP_WRITERS = [
  "lib/server/backup-designs.ts#writeBackupLine",
  "lib/server/backup-designs.ts#writeRunLine",
  "lib/server/backup-presets.ts#writeFailureLine",
  "lib/server/backup-price-dashboard.ts#writeBackupLine",
] as const;

/** The prune's and the digest's route writers: typed since the listing-failure line carries `UNRESOLVED_ORGANIZATION`
 *  as the three backups' do, so neither is a loose writer with a run-level site any more. */
const CRON_ROUTE_WRITERS = [
  "app/api/cron/prune-rate-limits/route.ts#writeLine",
  "app/api/cron/staff-change-digest/route.ts#writeLine",
] as const;

function keyOf(writer: ConsoleWriter): string {
  return `${writer.path}#${writer.name}`;
}

function carriesModule(path: string): boolean {
  return LOG_CLASSIFICATIONS[path]?.kind === "carries";
}

function problemsOf(
  writers: readonly ConsoleWriter[],
  loose: readonly LooseWriter[],
): string[] {
  const named = new Map(loose.map((entry) => [entry.key, entry]));
  const found = new Set(writers.map(keyOf));
  const unlisted = writers
    .filter(
      (writer) => writer.guarantee !== "typed" && !named.has(keyOf(writer)),
    )
    .map(
      (writer) =>
        `${keyOf(writer)} (line ${String(writer.line)}) reaches console and its type does not require organizationId`,
    );
  const miscounted = writers.flatMap((writer) => {
    const entry = named.get(keyOf(writer));
    if (entry === undefined || writer.guarantee === "typed") return [];
    const uncarrying = writer.sites.filter(({ carries }) => !carries).length;
    return uncarrying === entry.runLevelSites
      ? []
      : [
          `${keyOf(writer)} has ${String(uncarrying)} call sites with no organization (lines ${writer.sites
            .filter(({ carries }) => !carries)
            .map(({ line }) => String(line))
            .join(", ")}), and ${String(entry.runLevelSites)} are named`,
        ];
  });
  const stale = loose
    .filter(({ key }) => !found.has(key))
    .map(
      ({ key }) =>
        `${key} is named as a loose writer and no such function reaches console`,
    );
  const tightened = writers
    .filter(
      (writer) => writer.guarantee === "typed" && named.has(keyOf(writer)),
    )
    .map(
      (writer) =>
        `${keyOf(writer)} is typed now, so it is no longer a loose writer`,
    );
  return [...unlisted, ...miscounted, ...stale, ...tightened];
}

const program = programOfSource();
const everyWriter = consoleWritersOf(program);
const carryingWriters = everyWriter.filter(({ path }) => carriesModule(path));

describe("every function that writes a line in a module the census calls 'carries' (C3.2)", () => {
  it(
    "reads the compiler's view of the whole source tree, so the cases below are not vacuous",
    () => {
      const carryingModules = Object.entries(LOG_CLASSIFICATIONS)
        .filter(([, classification]) => classification.kind === "carries")
        .map(([path]) => path);
      const modulesWithAWriter = new Set(
        carryingWriters.map(({ path }) => path),
      );

      expect(carryingWriters.length).toBeGreaterThanOrEqual(15);
      expect(
        carryingModules.filter((path) => !modulesWithAWriter.has(path)),
      ).toEqual([]);
    },
    SLOW_PROGRAM_MS,
  );

  it("requires the organization in its parameter's type, or is a named loose writer whose call sites all carry it", () => {
    expect(problemsOf(carryingWriters, LOOSE_WRITERS)).toEqual([]);
  });

  it.each([...BACKUP_WRITERS, ...CRON_ROUTE_WRITERS])(
    "%s is typed by the exported line type, so a writer that went back to `line: object` turns this red",
    (key) => {
      const writer = carryingWriters.find(
        (candidate) => keyOf(candidate) === key,
      );

      expect(writer?.guarantee).toBe("typed");
    },
  );

  it("is never handed a cast argument: a line written with `as` or an `any` slips the requirement past the compiler (§9.1)", () => {
    const casts = carryingWriters.flatMap((writer) =>
      writer.castSites.map(
        ({ path, line }) =>
          `${path}:${String(line)} hands ${keyOf(writer)} a cast`,
      ),
    );

    expect(casts).toEqual([]);
  });

  it("names a reason for every loose writer and every run-level site", () => {
    for (const entry of LOOSE_WRITERS) {
      expect(entry.reason.trim().length, entry.key).toBeGreaterThan(20);
      if (entry.runLevelSites > 0) {
        expect(
          entry.runLevelReason?.trim().length ?? 0,
          entry.key,
        ).toBeGreaterThan(20);
      }
    }
  });
});

describe("control: the analysis sees what it is meant to (R6)", () => {
  const PREAMBLE = [
    'type Org = number & { readonly brand: "org" };',
    "interface Line { readonly organizationId: Org | 'unresolved'; readonly cause: string }",
  ].join("\n");

  function writersOfPlanted(body: string): readonly ConsoleWriter[] {
    return consoleWritersOf(programOfPlantedModule(`${PREAMBLE}\n${body}`));
  }

  it("calls a writer typed when a parameter requires the organization", () => {
    const [writer] = writersOfPlanted(
      "export function write(line: Line): void { console.error(line); }",
    );

    expect(writer?.guarantee).toBe("typed");
  });

  it("calls a writer typed when a parameter is the organization", () => {
    const [writer] = writersOfPlanted(
      "export function write(organizationId: Org, event: string): void { console.warn(event, { organizationId }); }",
    );

    expect(writer?.guarantee).toBe("typed");
  });

  it("calls a `line: object` writer loose when every call site's argument carries the organization", () => {
    const [writer] = writersOfPlanted(
      "function write(line: object): void { console.error(line); }\nexport function report(organizationId: Org): void { write({ event: 'x', organizationId }); }",
    );

    expect(writer?.guarantee).toBe("loose");
  });

  it("calls a `line: object` writer uncarrying when one call site names no organization", () => {
    const [writer] = writersOfPlanted(
      "function write(line: object): void { console.error(line); }\nexport function report(organizationId: Org): void { write({ event: 'x', organizationId }); }\nexport function forgot(): void { write({ event: 'y' }); }",
    );

    expect(writer?.guarantee).toBe("uncarrying");
    expect(writer?.sites.filter(({ carries }) => !carries)).toHaveLength(1);
  });

  it("calls a `Record<string, string | number>` writer uncarrying when its only call site omits the field", () => {
    const [writer] = writersOfPlanted(
      "function write(line: Readonly<Record<string, string | number>>): void { console.error(JSON.stringify(line)); }\nexport function report(): void { write({ event: 'x' }); }",
    );

    expect(writer?.guarantee).toBe("uncarrying");
  });

  it("follows an argument that is a parameter of a function whose own call sites carry the organization", () => {
    const [inner] = writersOfPlanted(
      "function write(line: object): void { console.error(line); }\nfunction once(line: object): void { write(line); }\nexport function report(organizationId: Org): void { once({ organizationId }); }",
    );

    expect(inner?.guarantee).toBe("loose");
  });

  it("sees a console reached through a conditional, an arrow function and an element-free alias", () => {
    const writers = writersOfPlanted(
      "export const emit = (line: Line, isError: boolean): void => { (isError ? console.error : console.warn)(line); };",
    );

    expect(writers.map(({ name, guarantee }) => [name, guarantee])).toEqual([
      ["emit", "typed"],
    ]);
  });

  it("sees a call that hands a typed writer a cast, an `any` or a `never`", () => {
    const [writer] = writersOfPlanted(
      "export function write(line: Line): void { console.error(line); }\nexport function a(): void { write({ cause: 'x' } as Line); }\nexport function b(raw: any): void { write(raw); }\nexport function c(): void { write({ cause: 'x' } as never); }\nexport function d(organizationId: Org): void { write({ organizationId, cause: 'x' }); }",
    );

    expect(writer?.guarantee).toBe("typed");
    expect(writer?.castSites).toHaveLength(3);
  });

  it("sees a writer handed on as a callback whose line type names no organization, and one whose type requires it", () => {
    const [handedOnLoose] = writersOfPlanted(
      "function write(line: object): void { console.error(line); }\nfunction run(report: (line: { event: string }) => void): void { report({ event: 'x' }); }\nexport function go(): void { run(write); }",
    );
    const [handedOnTyped] = writersOfPlanted(
      "function write(line: object): void { console.error(line); }\nfunction run(report: (line: Line) => void): void { report({ organizationId: 'unresolved', cause: 'x' }); }\nexport function go(): void { run(write); }",
    );

    expect(handedOnLoose?.guarantee).toBe("uncarrying");
    expect(handedOnTyped?.guarantee).toBe("loose");
  });

  it("finds no writer in a module that never reaches console", () => {
    expect(writersOfPlanted("export const a = 1;")).toEqual([]);
  });

  it("reports a loose writer that the closed list does not name, and a name that matches nothing", () => {
    const writers = writersOfPlanted(
      "function write(line: object): void { console.error(line); }\nexport function report(organizationId: Org): void { write({ organizationId }); }",
    );

    expect(problemsOf(writers, [])).toEqual([
      expect.stringContaining("planted-module.ts#write"),
    ]);
    expect(
      problemsOf(
        [],
        [
          {
            key: "lib/server/gone.ts#write",
            reason: "x".repeat(30),
            runLevelSites: 0,
          },
        ],
      ),
    ).toEqual([expect.stringContaining("no such function")]);
  });

  it("reports a named loose writer whose call site forgot the organization, and one that became typed", () => {
    const forgot = writersOfPlanted(
      "function write(line: object): void { console.error(line); }\nexport function report(): void { write({ event: 'x' }); }",
    );
    const entry: LooseWriter = {
      key: "lib/server/planted-module.ts#write",
      reason: "r".repeat(30),
      runLevelSites: 0,
    };
    const tightened = writersOfPlanted(
      "function write(line: Line): void { console.error(line); }\nexport function report(organizationId: Org): void { write({ organizationId, cause: 'x' }); }",
    );

    expect(problemsOf(forgot, [entry])).toEqual([
      expect.stringContaining("1 call sites with no organization"),
    ]);
    expect(problemsOf(tightened, [entry])).toEqual([
      expect.stringContaining("is typed now"),
    ]);
  });
});
