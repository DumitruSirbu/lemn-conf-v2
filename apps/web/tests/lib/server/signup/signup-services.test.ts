import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readSource } from "../server-source-support";

// The setup puts a fake in place of this module for every other file; this file is about the module itself.
vi.unmock("@/lib/server/signup/signup-services");

/** What each fake class was constructed with, and how many constructions are made to throw before one succeeds. */
const constructed = vi.hoisted(() => ({
  signUps: [] as unknown[],
  liveNames: [] as unknown[],
  provisioning: [] as { store: unknown; options: Record<string, unknown> }[],
  failures: { signUps: 0, liveNames: 0, provisioning: 0 },
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  NeonPublicSignUpStore: vi.fn(function Store(this: unknown) {
    if (constructed.failures.signUps > 0) {
      constructed.failures.signUps -= 1;
      throw new Error("the sign-up store cannot be made");
    }
    constructed.signUps.push(this);
  }),
  NeonLiveNameDirectory: vi.fn(function Directory(this: unknown) {
    if (constructed.failures.liveNames > 0) {
      constructed.failures.liveNames -= 1;
      throw new Error("the live directory cannot be made");
    }
    constructed.liveNames.push(this);
  }),
  NeonProvisioningStore: vi.fn(function Store(
    this: unknown,
    options: Record<string, unknown>,
  ) {
    if (constructed.failures.provisioning > 0) {
      constructed.failures.provisioning -= 1;
      throw new Error("the provisioning store cannot be made");
    }
    constructed.provisioning.push({ store: this, options });
  }),
}));

type SignUpServicesModule =
  typeof import("@/lib/server/signup/signup-services");
type SignUpLogModule = typeof import("@/lib/server/signup/signup-log");

const TENANT_APEX = "tenants.example";
const PLATFORM_HOST = "signup.tenants.example";
const APPLICATION_DATABASE =
  "postgres://application:placeholder@database.services.invalid/application";
const PROVISIONING_DATABASE =
  "postgres://provisioning:placeholder@database.services.invalid/application";
const OTHER_DATABASE =
  "postgres://provisioning:placeholder@database.services.invalid/another";

/** The one configuration under which the surface is on. */
function stubSurfaceOn(): void {
  vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  vi.stubEnv("PLATFORM_SIGNUP_HOST", PLATFORM_HOST);
  vi.stubEnv("TENANT_APEX", TENANT_APEX);
  vi.stubEnv("DATABASE_URL", APPLICATION_DATABASE);
  vi.stubEnv("PROVISIONING_DATABASE_URL", PROVISIONING_DATABASE);
}

let services: SignUpServicesModule;
/** The copy of the log module the services module under test was given, since the module registry is reset for each test. */
let log: SignUpLogModule;

async function loadFreshModule(): Promise<SignUpServicesModule> {
  vi.resetModules();
  return import("@/lib/server/signup/signup-services");
}

beforeEach(async () => {
  constructed.signUps.length = 0;
  constructed.liveNames.length = 0;
  constructed.provisioning.length = 0;
  constructed.failures = { signUps: 0, liveNames: 0, provisioning: 0 };
  services = await loadFreshModule();
  log = await import("@/lib/server/signup/signup-log");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("getSignUpServices", () => {
  it("makes nothing when the module is imported, so a build opens no connection", () => {
    expect(constructed.signUps).toEqual([]);
    expect(constructed.liveNames).toEqual([]);
    expect(constructed.provisioning).toEqual([]);
  });

  it("makes nothing when the services are asked for, only when a member is read", () => {
    services.getSignUpServices();

    expect(constructed.signUps).toEqual([]);
    expect(constructed.liveNames).toEqual([]);
  });

  it("does not cache a store that failed to be made: the throw is the reader's and the next read builds again", () => {
    constructed.failures.signUps = 1;

    expect(() => services.getSignUpServices().signUps).toThrow(
      "the sign-up store cannot be made",
    );
    expect(constructed.signUps).toEqual([]);

    const store = services.getSignUpServices().signUps;

    expect(constructed.signUps).toEqual([store]);
  });

  it("makes each store once on first read and hands the same one to every later read, however the services were asked for", () => {
    const first = services.getSignUpServices();
    const second = services.getSignUpServices();

    expect(second.signUps).toBe(first.signUps);
    expect(second.liveNames).toBe(first.liveNames);
    expect(constructed.signUps).toHaveLength(1);
    expect(constructed.liveNames).toHaveLength(1);
  });

  it("reads the sign-up store when the live directory cannot be made, so the nightly prune is never failed by it", () => {
    constructed.failures.liveNames = 1;
    const asked = services.getSignUpServices();

    expect(() => asked.liveNames).toThrow("the live directory cannot be made");
    expect(asked.signUps).toBe(constructed.signUps[0]);
  });

  it("reads the sign-up store when the provisioning store cannot be made, and builds neither of the other two to do it", () => {
    stubSurfaceOn();
    constructed.failures.provisioning = 1;
    const asked = services.getSignUpServices();

    expect(() => asked.provisioning).toThrow(
      "the provisioning store cannot be made",
    );
    expect(asked.signUps).toBe(constructed.signUps[0]);
  });

  it("reads the sign-up store without making the provisioning store or the live directory", () => {
    stubSurfaceOn();

    void services.getSignUpServices().signUps;

    expect(constructed.signUps).toHaveLength(1);
    expect(constructed.liveNames).toEqual([]);
    expect(constructed.provisioning).toEqual([]);
  });
});

describe("the provisioning store", () => {
  it("is handed exactly the two hosts, the live directory and the two hooks, and no other option", () => {
    stubSurfaceOn();

    const store = services.getSignUpServices().provisioning;

    expect(constructed.provisioning).toHaveLength(1);
    const options = constructed.provisioning[0]?.options ?? {};
    expect(Object.keys(options).sort()).toEqual([
      "directory",
      "onAttemptFailure",
      "onPlatformHostLink",
      "platformSignUpHost",
      "tenantApex",
    ]);
    expect(options).toEqual({
      tenantApex: TENANT_APEX,
      platformSignUpHost: PLATFORM_HOST,
      directory: constructed.liveNames[0],
      onAttemptFailure: log.writeProvisioningAttemptFailure,
      onPlatformHostLink: log.writePlatformHostLinkReachedProvisioning,
    });
    expect(store).toBe(constructed.provisioning[0]?.store);
  });

  it("shares the one live directory with the services' own member", () => {
    stubSurfaceOn();
    const asked = services.getSignUpServices();

    void asked.provisioning;

    expect(asked.liveNames).toBe(
      constructed.provisioning[0]?.options.directory,
    );
    expect(constructed.liveNames).toHaveLength(1);
  });

  it("is not made while the surface is off, and no live directory is made for it either", () => {
    expect(() => services.getSignUpServices().provisioning).toThrow(
      "The sign-up surface is off",
    );
    expect(constructed.provisioning).toEqual([]);
    expect(constructed.liveNames).toEqual([]);
  });

  it("is not made when the live directory cannot be, and the next read builds both again", () => {
    stubSurfaceOn();
    constructed.failures.liveNames = 1;
    const asked = services.getSignUpServices();

    expect(() => asked.provisioning).toThrow(
      "the live directory cannot be made",
    );
    expect(constructed.provisioning).toEqual([]);

    void asked.provisioning;

    expect(constructed.provisioning).toHaveLength(1);
  });
});

describe("readSignUpSurface", () => {
  it("is off with no setting at all, and writes nothing, since absent is the owner's off", () => {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    expect(services.readSignUpSurface()).toEqual({ kind: "off" });
    expect(error).not.toHaveBeenCalled();
  });

  it("is on in the one configuration, with the two hosts it serves", () => {
    stubSurfaceOn();

    expect(services.readSignUpSurface()).toEqual({
      kind: "on",
      hosts: { tenantApex: TENANT_APEX, platformSignupHost: PLATFORM_HOST },
    });
  });

  it("is off when the provisioning variable is missing, and writes nothing", () => {
    stubSurfaceOn();
    vi.stubEnv("PROVISIONING_DATABASE_URL", undefined);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    expect(services.readSignUpSurface()).toEqual({ kind: "off" });
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    ["TRUSTED_HOST_SOURCE", "forwarded", "TRUSTED_HOST_SOURCE"],
    ["PLATFORM_SIGNUP_HOST", "Sign Up.example", "PLATFORM_SIGNUP_HOST"],
    ["PLATFORM_SIGNUP_HOST", "", "PLATFORM_SIGNUP_HOST"],
    ["TENANT_APEX", "single", "TENANT_APEX"],
  ])(
    "is off and writes one line that names %s alone, when it holds %j",
    (variable, value, named) => {
      stubSurfaceOn();
      vi.stubEnv(variable, value);
      const error = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);

      expect(services.readSignUpSurface()).toEqual({ kind: "off" });

      expect(error.mock.calls).toEqual([
        ["[signup]", { event: "surface-misconfigured", variable: named }],
      ]);
      expect(JSON.stringify(error.mock.calls)).not.toContain(value || "\0");
    },
  );

  it("is off and writes one line that names the two connection variables, and neither value, when they name two databases (D7)", () => {
    stubSurfaceOn();
    vi.stubEnv("PROVISIONING_DATABASE_URL", OTHER_DATABASE);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    expect(services.readSignUpSurface()).toEqual({ kind: "off" });

    expect(error.mock.calls).toEqual([
      [
        "[signup]",
        {
          event: "surface-misconfigured",
          variable: "PROVISIONING_DATABASE_URL and DATABASE_URL",
        },
      ],
    ]);
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/placeholder|another/);
  });

  it("accepts the pooled and the direct form of one endpoint, which are one database", () => {
    stubSurfaceOn();
    vi.stubEnv(
      "DATABASE_URL",
      "postgres://app:placeholder@ep-quiet-pond-pooler.eu.example.invalid/neondb",
    );
    vi.stubEnv(
      "PROVISIONING_DATABASE_URL",
      "postgres://prov:placeholder@ep-quiet-pond.eu.example.invalid/neondb",
    );

    expect(services.readSignUpSurface().kind).toBe("on");
  });

  it("writes each reason once for the process, however often the surface is read, and each reason has its own line", () => {
    stubSurfaceOn();
    vi.stubEnv("TENANT_APEX", "single");
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    for (let read = 0; read < 5; read += 1) services.readSignUpSurface();
    vi.stubEnv("PLATFORM_SIGNUP_HOST", "Not A Host");
    for (let read = 0; read < 5; read += 1) services.readSignUpSurface();

    expect(error.mock.calls).toEqual([
      ["[signup]", { event: "surface-misconfigured", variable: "TENANT_APEX" }],
      [
        "[signup]",
        { event: "surface-misconfigured", variable: "PLATFORM_SIGNUP_HOST" },
      ],
    ]);
  });

  it("writes its line again in another process, which is a fresh copy of the module", async () => {
    stubSurfaceOn();
    vi.stubEnv("TENANT_APEX", "single");
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    services.readSignUpSurface();
    const anotherProcess = await loadFreshModule();
    anotherProcess.readSignUpSurface();

    expect(error).toHaveBeenCalledTimes(2);
  });

  it("asks no store and no directory", () => {
    stubSurfaceOn();

    services.readSignUpSurface();

    expect(constructed.signUps).toEqual([]);
    expect(constructed.liveNames).toEqual([]);
    expect(constructed.provisioning).toEqual([]);
  });
});

describe("signup-services.ts", () => {
  const source = readSource("lib/server/signup/signup-services.ts");
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

  it("reads source: begins with the server-only import and names each Neon class once to construct it", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    for (const className of [
      "NeonPublicSignUpStore",
      "NeonLiveNameDirectory",
      "NeonProvisioningStore",
    ]) {
      expect(code.match(new RegExp(`new ${className}\\(`, "g"))).toHaveLength(
        1,
      );
    }
  });

  it("reads source: catches nothing, so a construction failure surfaces to the caller's step", () => {
    expect(code).not.toMatch(/\bcatch\b/);
  });

  it("reads source: never names a connection option of the provisioning store", () => {
    expect(code).not.toMatch(
      /connectionUrl|mintId|attemptDeadlineMs|settlementDeadlineMs/,
    );
  });
});
