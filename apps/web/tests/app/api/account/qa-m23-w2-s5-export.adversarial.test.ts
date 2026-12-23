import type { OrganizationDirectory } from "@lemnaria/persistence";
import { OrganizationDirectoryError } from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  EXPORT_FALLBACK_FILE_NAME,
  sendExportRequest,
} from "@/account/send-account-request";
import {
  ACCOUNT_RESPONSE_HEADERS,
  accountExportFileNameOf,
  accountExportResponse,
} from "@/lib/server/account/account-responses";

import {
  ACME,
  ACME_HOST,
  BETA_HOST,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  accountRequest,
  captureConsole,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
  seedSession,
  seedVerifiedAccount,
  wireOf,
  type AccountWorld,
  type SeededSession,
} from "../../../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-kitchen-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountKitchenStoreModule(),
  ),
);

const { POST } = await import("@/app/api/account/export/route");

/**
 * M23 W2 S5, adversarial: the account-data download's name (D12). Lemnaria's response is what it was, to the member; no
 * slug can reach a header or leave the browser's rule; and the second look at the directory the name needs fails as any
 * other failure of the download does, before anything is counted or read.
 */
const LEMNARIA_NAME = "lemnaria-account-data.json";
const SERVER_NAME_RULE = /^[A-Za-z0-9._-]{1,100}\.json$/;

let world: AccountWorld;
let session: SeededSession;

beforeEach(async () => {
  world = freshAccountWorld();
  captureConsole();
  session = await seedSession(
    await seedVerifiedAccount({ email: "client@example.test", locale: "ro" }),
  );
  useOrganizationDirectory(directoryWithFallback());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function download() {
  return POST(
    accountRequest("/api/account/export", {
      method: "POST",
      json: {},
      cookie: session.cookie,
    }),
  );
}

describe("Lemnaria's download, against what it was before the slug", () => {
  it("carries exactly the four headers it carried, with the one name it had, and ACME's differs from it in that name alone", async () => {
    serveRequestsFrom("unmapped.example");
    const lemnaria = await download();
    serveRequestsFrom(ACME_HOST);
    const acme = await download();

    const headersOf = (answer: Response) =>
      Object.fromEntries(
        [...answer.headers].sort(([a], [b]) => a.localeCompare(b)),
      );
    expect(lemnaria.status).toBe(200);
    expect(headersOf(lemnaria)).toEqual({
      "cache-control": ACCOUNT_RESPONSE_HEADERS["Cache-Control"],
      "content-disposition": `attachment; filename="${LEMNARIA_NAME}"`,
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
    });
    expect({
      ...headersOf(acme),
      "content-disposition": headersOf(lemnaria)["content-disposition"],
    }).toEqual(headersOf(lemnaria));
  });

  it("holds the finished text of the body as it was: four members in their order, the slug in none of them", async () => {
    serveRequestsFrom(ACME_HOST);
    const answer = await download();

    const text = await answer.text();
    const parsed = JSON.parse(text) as Record<string, unknown>;

    expect(Object.keys(parsed)).toEqual([
      "formatVersion",
      "exportedAt",
      "account",
      "kitchens",
    ]);
    expect(text).not.toContain("acme");
    expect(text).not.toContain("account-data");
  });

  it("puts a body it is handed into the response as it is, whatever the slug", () => {
    for (const slug of ["acme", "", "A B", "x".repeat(200)]) {
      expect(accountExportResponse("A body, as it is.", slug)).toBeInstanceOf(
        Response,
      );
    }
    return accountExportResponse("A body, as it is.", "acme")
      .text()
      .then((text) => {
        expect(text).toBe("A body, as it is.");
      });
  });
});

describe("a slug of any kind, from the resolver", () => {
  const slugs = fc.oneof(
    fc.string({ maxLength: 120 }),
    fc.string({ unit: "binary", maxLength: 80 }),
    fc.stringMatching(/^[a-z0-9-]{0,70}$/),
    fc.constantFrom(
      "acme\n",
      "\nacme",
      'a"; filename="x',
      "a\r\nSet-Cookie: x=1",
      "a;b",
      "../a",
      "a/b",
      "a\\b",
      "ａｃｍｅ",
      "acme\u0000",
      "a b",
      "ACME",
      "-",
      "--",
      "a".repeat(63),
      "a".repeat(64),
    ),
  );

  it("never puts a byte in the header that a file name or a header may not hold, and always names a file the browser takes", () => {
    fc.assert(
      fc.property(slugs, (slug) => {
        const answer = accountExportResponse("{}", slug);
        const disposition = answer.headers.get("content-disposition") ?? "";

        expect(disposition).toMatch(
          /^attachment; filename="[A-Za-z0-9._-]+\.json"$/,
        );
        const name = /filename="([^"]*)"/.exec(disposition)?.[1] ?? "";
        expect(name).toMatch(SERVER_NAME_RULE);
        expect(name).toBe(accountExportFileNameOf(slug));
      }),
      { seed: 23_050_511, numRuns: 600 },
    );
  });

  it("is named by the slug exactly when the slug is a lower-case DNS label, and by no organization's name otherwise", () => {
    fc.assert(
      fc.property(slugs, (slug) => {
        const isLabel = /^[a-z0-9-]{1,63}$/.test(slug);

        expect(accountExportFileNameOf(slug)).toBe(
          isLabel ? `${slug}-account-data.json` : EXPORT_FALLBACK_FILE_NAME,
        );
      }),
      { seed: 23_050_512, numRuns: 600 },
    );
  });

  it("is taken by the browser as the server named it, for every slug a table could hold: 1 to 63 of a-z, 0-9 and hyphen", async () => {
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[a-z0-9-]{1,63}$/), async (slug) => {
        const answer = accountExportResponse("{}", slug);

        const received = await sendExportRequest(() => Promise.resolve(answer));

        expect(received).toMatchObject({
          kind: "file",
          fileName: `${slug}-account-data.json`,
        });
      }),
      { seed: 23_050_513, numRuns: 200 },
    );
  });

  it("is never longer than the browser's rule allows, at the longest slug", () => {
    expect(accountExportFileNameOf("a".repeat(63)).length).toBeLessThanOrEqual(
      100,
    );
    expect(accountExportFileNameOf("a".repeat(63))).toMatch(SERVER_NAME_RULE);
  });
});

describe("the directory, asked a second time for the name", () => {
  /** A directory that answers `answers` asks and refuses every one after, as a snapshot past its interval might. */
  function directoryThatFailsAfter(answers: number): {
    directory: OrganizationDirectory;
    asked: () => number;
  } {
    const base = directoryWithFallback();
    let asked = 0;
    const directory = new Proxy(base, {
      get(target, property) {
        if (property !== "resolveHost") {
          return Reflect.get(target, property) as unknown;
        }
        return (host: string) => {
          asked += 1;
          return asked > answers
            ? Promise.reject(new OrganizationDirectoryError("unavailable"))
            : target.resolveHost(host);
        };
      },
    });
    return { directory, asked: () => asked };
  }

  /** A world of its own for one download: fresh stores, a signed-in account, the given directory and host. */
  async function newWorld(
    directory: OrganizationDirectory,
  ): Promise<AccountWorld> {
    world = freshAccountWorld();
    session = await seedSession(
      await seedVerifiedAccount({ email: "client@example.test", locale: "ro" }),
    );
    useOrganizationDirectory(directory);
    serveRequestsFrom(ACME_HOST);
    return world;
  }

  async function asksOfADownload(): Promise<number> {
    const counting = directoryThatFailsAfter(Number.MAX_SAFE_INTEGER);
    await newWorld(counting.directory);
    expect((await download()).status).toBe(200);
    return counting.asked();
  }

  it("is asked once for the route and once for the name, and the name's is the second", async () => {
    const asks = await asksOfADownload();

    expect(asks).toBe(2);
    expect(world.calls.slice(0, 2)).toEqual([
      "sessions.findLive",
      "kitchens.measureExport",
    ]);
  });

  it("fails the download as any failure of it fails: 503, the usual body, no name, nothing counted and nothing read", async () => {
    const asks = await asksOfADownload();
    const stored = await newWorld(directoryWithFallback());
    stored.failOn("kitchens.measureExport");
    const storeFailure = await download();
    const storeFailureWire = await wireOf(storeFailure);

    const failing = await newWorld(directoryThatFailsAfter(asks - 1).directory);
    limiterLedger.counted.length = 0;
    const answer = await download();

    expect(storeFailure.status).toBe(503);
    expect(answer.status).toBe(503);
    expect(await wireOf(answer)).toBe(storeFailureWire);
    expect(answer.headers.get("content-disposition")).toBeNull();
    expect(
      failing.calls.filter((call) =>
        /measureExport|exportAll|exportNotes|findById|findProfile/.test(call),
      ),
    ).toEqual([]);
    expect(
      limiterLedger.counted.filter((name) => name.includes("export")),
    ).toEqual([]);
    expect(await jsonOf(answer)).toEqual(await jsonOf(storeFailure));
  });

  it("changes the answer to a download that is too large from 409 to 503 when the second look fails (documented: the order moved)", async () => {
    const asks = await asksOfADownload();
    const sound = await newWorld(directoryWithFallback());
    sound.intercept("kitchens.measureExport", () =>
      Promise.resolve({ kind: "too-many" as const }),
    );
    const tooLarge = await download();

    const failing = await newWorld(directoryThatFailsAfter(asks - 1).directory);
    failing.intercept("kitchens.measureExport", () =>
      Promise.resolve({ kind: "too-many" as const }),
    );
    const failed = await download();

    expect(tooLarge.status).toBe(409);
    expect(failed.status).toBe(503);
  });

  it("names the file by the second look at the directory, so a remap between the two looks gives a file of one organization's data a name of another's (documented residual)", async () => {
    let looks = 0;
    const base = directoryWithFallback();
    useOrganizationDirectory(
      new Proxy(base, {
        get(target, property) {
          if (property !== "resolveHost")
            return Reflect.get(target, property) as unknown;
          return () => {
            looks += 1;
            return target.resolveHost(looks === 1 ? ACME_HOST : BETA_HOST);
          };
        },
      }),
    );
    serveRequestsFrom(ACME_HOST);

    const answer = await download();

    expect(answer.status).toBe(200);
    expect(looks).toBeGreaterThanOrEqual(2);
    expect(answer.headers.get("content-disposition")).toBe(
      'attachment; filename="beta-account-data.json"',
    );
  });
});

describe("organizations that interleave", () => {
  it("name each download by its own host as hosts alternate, and spend the export bucket once for each", async () => {
    const plan = [
      [ACME_HOST, "acme-account-data.json"],
      ["unmapped.example", LEMNARIA_NAME],
      [BETA_HOST, "beta-account-data.json"],
      [ACME_HOST, "acme-account-data.json"],
      ["unmapped.example", LEMNARIA_NAME],
    ] as const;
    limiterLedger.counted.length = 0;

    for (const [host, name] of plan) {
      serveRequestsFrom(host);
      const answer = await download();

      expect(answer.headers.get("content-disposition")).toBe(
        `attachment; filename="${name}"`,
      );
    }
    expect(
      limiterLedger.counted.filter((counted) => counted.includes("export"))
        .length,
    ).toBeGreaterThan(0);
    expect(ACME.slug).toBe("acme");
  });
});
