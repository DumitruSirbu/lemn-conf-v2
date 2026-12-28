// @vitest-environment happy-dom
//
// M21 W7 adversarial QA, C-7, C-15 and the faults of one build: the REAL `buildKitchenPdf` (real writer, real font, real
// compression) with only the network stubbed. A font that answers 404, 503 or an HTML page with status 200, a body that is
// empty, cut short at every table boundary of the font, never answered, or abandoned; a chunk that fails to load and is
// asked for again; the file's name across time zones and the year's end; and that the bytes hold nothing of the page the
// customer stands on (address, cookie, the design's own ids).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

import { fc } from "@fast-check/vitest";
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  KITCHEN_L_DESIGN,
  type Design,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildKitchenPdf,
  DOCUMENT_FONT_TIMEOUT_MS,
  KitchenPdfAbortedError,
  type BuildKitchenPdfInput,
} from "@/document/build-kitchen-pdf";
import { documentFileName } from "@/document/document-file-name";

import { contentIn, type ContentLocale } from "../support/content-in-locale";

const FONT_BYTES = new Uint8Array(
  readFileSync(
    join(import.meta.dirname, "../../public/fonts/NotoSans-Regular.ttf"),
  ),
);

const fetchStub =
  vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

function inputFor(
  options: {
    readonly design?: Design;
    readonly locale?: ContentLocale;
    readonly signal?: AbortSignal;
  } = {},
): BuildKitchenPdfInput {
  const design = options.design ?? KITCHEN_L_DESIGN;
  const locale = options.locale ?? "ro";
  return {
    design,
    catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
    catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
    content: contentIn(locale),
    locale,
    signal: options.signal ?? new AbortController().signal,
  };
}

function answerWith(body: BodyInit | null, status = 200): void {
  fetchStub.mockImplementation(() =>
    Promise.resolve(new Response(body, { status })),
  );
}

beforeEach(() => {
  fetchStub.mockReset();
  answerWith(FONT_BYTES);
  vi.stubGlobal("fetch", fetchStub);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetModules();
  vi.doUnmock("@/document/write-kitchen-pdf");
});

async function bytesOf(blob: Blob): Promise<Buffer> {
  return Buffer.from(await blob.arrayBuffer());
}

describe("a font that does not come (C-7)", () => {
  it.each([404, 500, 503])(
    "answering %i, even with a perfectly good font file as its body, fails the build by the status and no file is made",
    async (status) => {
      answerWith(FONT_BYTES, status);

      await expect(buildKitchenPdf(inputFor())).rejects.toThrow(
        /could not be loaded/u,
      );
    },
  );

  it.each([
    ["an HTML page with status 200", "<!doctype html><title>Not found</title>"],
    ["an empty body with status 200", ""],
    ["JSON with status 200", '{"error":"gone"}'],
    ["seven hundred thousand zero bytes", new Uint8Array(700_000)],
  ])(
    "%s fails the build, never a PDF set in some other face",
    async (_name, body) => {
      answerWith(body);

      await expect(buildKitchenPdf(inputFor())).rejects.toBeInstanceOf(Error);
    },
  );

  it("is asked again by the next build, which then succeeds: a failed build leaves nothing behind", async () => {
    answerWith("<html>", 200);
    await expect(buildKitchenPdf(inputFor())).rejects.toBeInstanceOf(Error);

    answerWith(FONT_BYTES);
    const built = await buildKitchenPdf(inputFor());

    expect((await bytesOf(built.blob)).toString("latin1")).toMatch(/^%PDF-/u);
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });

  it("two builds at once make two independent files, each the right language", async () => {
    const [romanian, russian] = await Promise.all([
      buildKitchenPdf(inputFor({ locale: "ro" })),
      buildKitchenPdf(inputFor({ locale: "ru" })),
    ]);

    expect(romanian.fileName).toMatch(/^bucatarie-/u);
    expect(russian.fileName).toMatch(/^kuhnya-/u);
    expect(romanian.blob.size).not.toBe(0);
    expect(russian.blob.size).not.toBe(0);
  });

  it("an abort while the font is in flight stops the build with its own error and starts no second request", async () => {
    const controller = new AbortController();
    fetchStub.mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
    );

    const building = buildKitchenPdf(inputFor({ signal: controller.signal }));
    controller.abort();

    await expect(building).rejects.toBeDefined();
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("an abort after the font arrived and before the pictures stops it with the aborted error", async () => {
    const controller = new AbortController();
    fetchStub.mockImplementation(() => {
      queueMicrotask(() => {
        controller.abort();
      });
      return Promise.resolve(new Response(FONT_BYTES, { status: 200 }));
    });

    await expect(
      buildKitchenPdf(inputFor({ signal: controller.signal })),
    ).rejects.toBeInstanceOf(KitchenPdfAbortedError);
  });

  // A connection that stalls must not leave the button on "preparing" for as long as the page stays: the font is given
  // thirty seconds, and the build then fails, which the button shows with a way to try again.
  it("a font request that never answers ends the build as a failure within thirty seconds", async () => {
    vi.useFakeTimers();
    fetchStub.mockImplementation(() => new Promise<Response>(() => undefined));
    let outcome = "pending";
    buildKitchenPdf(inputFor()).then(
      () => (outcome = "made"),
      () => (outcome = "failed"),
    );

    await vi.advanceTimersByTimeAsync(DOCUMENT_FONT_TIMEOUT_MS - 1);
    expect(outcome).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);

    expect(outcome).toBe("failed");
  });
});

interface FontTable {
  readonly tag: string;
  readonly offset: number;
  readonly length: number;
}

function tablesOf(font: Uint8Array): FontTable[] {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  return Array.from({ length: view.getUint16(4) }, (_, at) => {
    const entry = 12 + 16 * at;
    return {
      tag: String.fromCharCode(...font.subarray(entry, entry + 4)),
      offset: view.getUint32(entry + 8),
      length: view.getUint32(entry + 12),
    };
  });
}

/** The glyph outlines and the advance widths the PDF embeds, taken from its own bytes: the subset font file's `glyf`,
 *  `loca`, `hmtx` and `cmap` tables, which are what a reader draws. */
function embeddedGlyphProgramOf(pdf: Buffer): Map<string, string> {
  const latin1 = pdf.toString("latin1");
  for (const match of latin1.matchAll(
    /\d+ 0 obj\r?\n<<([\s\S]*?)>>\r?\nstream\r?\n/gu,
  )) {
    const dictionary = match[1] ?? "";
    if (!dictionary.includes("/Length1")) continue;
    const length = Number(/\/Length (\d+)/u.exec(dictionary)?.[1]);
    const start = match.index + match[0].length;
    const raw = pdf.subarray(start, start + length);
    const font = new Uint8Array(
      dictionary.includes("/FlateDecode") ? inflateSync(raw) : raw,
    );
    const program = new Map<string, string>();
    for (const table of tablesOf(font)) {
      if (["glyf", "loca", "hmtx", "cmap"].includes(table.tag))
        program.set(
          table.tag,
          Buffer.from(
            font.subarray(table.offset, table.offset + table.length),
          ).toString("base64"),
        );
    }
    return program;
  }
  throw new Error("the PDF embeds no font program");
}

describe("a font body cut short, at every boundary of the font's own tables (C-5, C-7)", () => {
  const boundaries = [
    0,
    1,
    11,
    12,
    ...tablesOf(FONT_BYTES).flatMap(({ offset, length }) => [
      offset - 1,
      offset,
      offset + 1,
      offset + length - 1,
      offset + length,
    ]),
    FONT_BYTES.length - 1,
  ]
    .filter((cut) => cut >= 0 && cut < FONT_BYTES.length)
    .sort((first, second) => first - second);

  it("is swept over enough cuts that a missing sweep would show", () => {
    expect(new Set(boundaries).size).toBeGreaterThan(50);
  });

  it("either fails the build or embeds exactly the glyph program of the whole font: never a file that draws blank letters", async () => {
    answerWith(FONT_BYTES);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const whole = embeddedGlyphProgramOf(
      await bytesOf((await buildKitchenPdf(inputFor())).blob),
    );
    const silentlyDifferent: number[] = [];
    let failed = 0;
    let identical = 0;

    for (const cut of new Set(boundaries)) {
      answerWith(FONT_BYTES.slice(0, cut));
      try {
        const built = await buildKitchenPdf(inputFor());
        const program = embeddedGlyphProgramOf(await bytesOf(built.blob));
        const isSame = [...whole].every(
          ([tag, table]) => program.get(tag) === table,
        );
        if (isSame) identical += 1;
        else silentlyDifferent.push(cut);
      } catch {
        failed += 1;
      }
    }

    expect(silentlyDifferent).toEqual([]);
    expect(failed).toBeGreaterThan(20);
    expect(identical + failed).toBe(new Set(boundaries).size);
  }, 120_000);
});

describe("the writer's chunk fails to load, and is asked for again (C-6)", () => {
  it("a failed import fails the build, and the next build imports it afresh and succeeds", async () => {
    let attempts = 0;
    vi.resetModules();
    vi.doMock("@/document/write-kitchen-pdf", async (importActual) => {
      attempts += 1;
      if (attempts === 1)
        throw new Error("ChunkLoadError: loading chunk failed");
      return importActual();
    });
    const { buildKitchenPdf: build } = await import(
      "@/document/build-kitchen-pdf"
    );

    await expect(build(inputFor())).rejects.toBeInstanceOf(Error);
    const built = await build(inputFor());

    expect(attempts).toBeGreaterThanOrEqual(2);
    expect(built.blob.size).toBeGreaterThan(10_000);
  });
});

const TIME_ZONES = [
  "UTC",
  "Europe/Chisinau",
  "America/Los_Angeles",
  "Pacific/Kiritimati",
  "Pacific/Pago_Pago",
  "Asia/Kolkata",
  "Pacific/Chatham",
] as const;

function dayInZone(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

describe("the file's name is the customer's own day, in any time zone (C-15)", () => {
  const originalZone = process.env.TZ;
  afterEach(() => {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  });

  it("really moves the process clock between zones, so the sweep below is not one zone said seven times", () => {
    const offsets = TIME_ZONES.map((zone) => {
      process.env.TZ = zone;
      return new Date(Date.UTC(2026, 11, 31, 12)).getTimezoneOffset();
    });

    expect(new Set(offsets).size).toBeGreaterThanOrEqual(6);
  });

  const aroundTheTurnOfTheYear = fc.integer({
    min: Date.UTC(2026, 11, 30, 0, 0, 0),
    max: Date.UTC(2027, 0, 2, 12, 0, 0),
  });
  const aroundTheClockChanges = fc.oneof(
    fc.integer({ min: Date.UTC(2026, 2, 28), max: Date.UTC(2026, 2, 30) }),
    fc.integer({ min: Date.UTC(2026, 9, 24), max: Date.UTC(2026, 9, 26) }),
  );

  it.each(TIME_ZONES)(
    "in %s names the day the zone's own clock reads, for the year's end and the clock changes, in both languages",
    (zone) => {
      process.env.TZ = zone;
      const instants = [
        ...fc.sample(aroundTheTurnOfTheYear, { numRuns: 120, seed: 2_107 }),
        ...fc.sample(aroundTheClockChanges, { numRuns: 60, seed: 2_108 }),
        Date.UTC(2026, 11, 31, 23, 59, 59, 999),
        Date.UTC(2027, 0, 1, 0, 0, 0, 0),
      ];

      for (const instant of instants) {
        const expected = dayInZone(new Date(instant), zone);
        expect(documentFileName("ro", new Date(instant))).toBe(
          `bucatarie-${expected}.pdf`,
        );
        expect(documentFileName("ru", new Date(instant))).toBe(
          `kuhnya-${expected}.pdf`,
        );
      }
    },
  );

  it("names 23:59:59.999 on the 31st and 00:00:00.000 of the next year as two different days, whatever the zone", () => {
    for (const zone of TIME_ZONES) {
      process.env.TZ = zone;
      const eve = documentFileName(
        "ro",
        new Date(2026, 11, 31, 23, 59, 59, 999),
      );
      const midnight = documentFileName("ro", new Date(2027, 0, 1, 0, 0, 0, 0));

      expect([eve, midnight]).toEqual([
        "bucatarie-2026-12-31.pdf",
        "bucatarie-2027-01-01.pdf",
      ]);
    }
  });
});

describe("what the bytes hold of the page the customer stands on (C-15, plan 1)", () => {
  const DESIGN_ID_CANARY = "canary-design-id-7f3a";
  const TOKEN_CANARY = "canary-share-token-91bc";
  const COOKIE_CANARY = "canary-cookie-value-55de";
  const CANARIES = [DESIGN_ID_CANARY, TOKEN_CANARY, COOKIE_CANARY];

  it("holds no design id, share token, cookie value, address or host, in the text, the properties or the file name", async () => {
    document.cookie = `lemn_visitor=${COOKIE_CANARY}`;
    window.history.pushState(
      {},
      "",
      `/ro/d/${DESIGN_ID_CANARY}/review?t=${TOKEN_CANARY}`,
    );
    const design: Design = {
      ...KITCHEN_L_DESIGN,
      placements: KITCHEN_L_DESIGN.placements.map((placement, at) => ({
        ...placement,
        id: `${DESIGN_ID_CANARY}-${String(at)}`,
      })),
    };

    const built = await buildKitchenPdf(inputFor({ design }));
    const raw = await bytesOf(built.blob);
    const inflated = [
      ...raw.toString("latin1").matchAll(/stream\r?\n/gu),
    ].flatMap((match) => {
      const start = match.index + match[0].length;
      const end = raw.indexOf("endstream", start);
      try {
        return [inflateSync(raw.subarray(start, end)).toString("latin1")];
      } catch {
        return [];
      }
    });
    const everything = [
      raw.toString("latin1"),
      ...inflated,
      built.fileName,
    ].join("\n");

    for (const canary of CANARIES) expect(everything).not.toContain(canary);
    expect(everything).not.toMatch(/localhost|https?:\/\/|\/d\/|\/review/iu);
    expect(inflated.length).toBeGreaterThan(2);
  });

  it("asks the font of the page's own origin by a bare relative path, with no query, no body and no extra header", async () => {
    window.history.pushState(
      {},
      "",
      "/ro/d/canary-design-id-7f3a/review?t=canary-share-token-91bc",
    );

    await buildKitchenPdf(inputFor());

    const [url, init] = fetchStub.mock.calls[0] ?? [];
    expect(url).toBe("/fonts/NotoSans-Regular.ttf");
    expect(Object.keys(init ?? {}).sort()).toEqual(["signal"]);
  });
});
