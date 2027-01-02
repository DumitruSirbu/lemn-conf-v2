// M22 §13.4 W3b-8 and W3b-10 and §13.2 D20 and D27, adversarially: what a caller who may not complete an order can
// learn or move. Over the fake stores, so nothing here proves anything about the database.
import { fc, test as propertyTest } from "@fast-check/vitest";
import { generateOrderRef } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONSUMER,
  CONSUMER_HOST,
  directoryWithoutFallback,
  LEMNARIA,
} from "../../../lib/server/organization/directory-for-tests";
import {
  accountRequest,
  currentAccountWorld,
  wireOf,
} from "../../../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  completionRequest,
  doubles,
  holdIntent,
  ledgerOf,
  startCompletionWorld,
  statusOf,
  stopCompletionWorld,
  suspendedConsumerDirectory,
  type Asking,
  type CompletionWorld,
} from "./qa-m22-w3b-d-completion-world";

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("./qa-m22-w3b-d-completion-world").then((world) =>
    world.sessionStoreInstanceModule(),
  ),
);
vi.mock("@/lib/server/payments/payment-intent-store-instance", () =>
  import("./qa-m22-w3b-d-completion-world").then((world) => ({
    getPaymentIntentStore: world.doubles.getPaymentIntentStore,
  })),
);

const route = await import("@/app/api/payments/mock/completion/route");
const unmatched = await import("@/app/api/[...unmatched]/route");
const { getPaymentConfiguration } = await import(
  "@/lib/server/payments/payment-gateway-instance"
);

let world: CompletionWorld;

beforeEach(async () => {
  world = await startCompletionWorld();
});

afterEach(stopCompletionWorld);

function ask(body: unknown, asking?: Asking) {
  return route.POST(completionRequest(world, body, asking));
}

function complete(order: unknown, asking?: Asking) {
  return ask({ order, result: "succeeded" }, asking);
}

function signer() {
  const configuration = getPaymentConfiguration();
  if (configuration.kind !== "on") throw new Error("payments are off");
  return vi.spyOn(configuration.mock, "signCompletion");
}

/** Everything one request shows: its answer, its lines and what it asked of each store. */
async function observe(order: unknown) {
  world.storeCalls.length = 0;
  world.lines.length = 0;
  currentAccountWorld().calls.length = 0;
  const response = await complete(order);
  return {
    wire: await wireOf(response),
    printed: world.printed(),
    storeCalls: [...world.storeCalls],
    accountCalls: [...currentAccountWorld().calls],
  };
}

function somebodyElse() {
  return { accountId: "B".repeat(21) };
}

async function orderOfAnother() {
  return (await holdIntent(world, { intent: somebodyElse() })).orderRef;
}

async function settledOrderOfAnother() {
  const order = await orderOfAnother();
  await world.store.transition({ orderRef: order, to: "declined" });
  return order;
}

/** The caller's own account id, in another organization's rows. */
async function orderOfAnotherOrganization() {
  const held = await holdIntent(world, { organization: LEMNARIA.id });
  return held.orderRef;
}

describe("the existence of an order that is not the caller's", () => {
  it.each<[string, () => Promise<string>]>([
    ["another account's, pending", orderOfAnother],
    ["another account's, settled", settledOrderOfAnother],
    ["another organization's", orderOfAnotherOrganization],
  ])(
    "shows in nothing a caller or the log can see: %s",
    async (_name, plant) => {
      const planted = await plant();

      const seen = await observe(planted);
      const unknown = await observe(generateOrderRef());

      expect(seen).toEqual(unknown);
      expect(seen.wire).toBe(await wireOf(unmatched.POST()));
      expect(seen.storeCalls).toEqual([`${String(CONSUMER.id)}.findIntent`]);
    },
  );

  it("shows in nothing when the read fails: one 503 for any order", async () => {
    const planted = await orderOfAnother();
    vi.spyOn(world.store, "findIntent").mockRejectedValue(
      new Error("READ-CANARY"),
    );

    const seen = await observe(planted);
    const unknown = await observe(generateOrderRef());

    expect(seen).toEqual(unknown);
    expect(seen.wire).toContain("503");
    expect(seen.printed).not.toContain("READ-CANARY");
  });
});

describe("another organization's rows", () => {
  it("are neither read nor moved, though they name the caller's account", async () => {
    const theirs = await holdIntent(world, { organization: LEMNARIA.id });

    const response = await complete(theirs.orderRef);

    expect(response.status).toBe(404);
    expect(doubles.getPaymentIntentStore.mock.calls).toEqual([[CONSUMER.id]]);
    expect(await statusOf(world, theirs.orderRef, LEMNARIA.id)).toBe("pending");
    expect(ledgerOf(world, theirs.accountId, LEMNARIA.id).kinds).toEqual([]);
  });

  it("are never asked for by a completion that grants", async () => {
    const own = await holdIntent(world);

    const response = await complete(own.orderRef);

    expect(response.status).toBe(200);
    expect(new Set(doubles.getPaymentIntentStore.mock.calls.flat())).toEqual(
      new Set([CONSUMER.id]),
    );
    expect(new Set(doubles.sessionOrganizations)).toEqual(
      new Set([CONSUMER.id]),
    );
    expect(world.storeCalls).toEqual([
      `${String(CONSUMER.id)}.findIntent`,
      `${String(CONSUMER.id)}.settleProviderEvent`,
    ]);
    expect(ledgerOf(world).balance).toBe(10);
  });
});

describe("a request the guard refuses, over the caller's own pending order", () => {
  async function expectUntouched(
    response: Response,
    status: number,
    order: string,
  ) {
    expect(response.status).toBe(status);
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    expect(currentAccountWorld().calls).toEqual([]);
    expect(await statusOf(world, order)).toBe("pending");
    expect(ledgerOf(world).kinds).toEqual([]);
  }

  it.each<[string, Asking, number]>([
    ["same-site", { secFetchSite: "same-site" }, 403],
    ["no site", { secFetchSite: "none" }, 403],
    ["cross-site", { secFetchSite: "cross-site" }, 403],
    [
      "a foreign origin alone",
      { secFetchSite: null, headers: { origin: "https://evil.example" } },
      403,
    ],
    [
      "an opaque origin alone",
      { secFetchSite: null, headers: { origin: "null" } },
      403,
    ],
    ["a form", { contentType: "application/x-www-form-urlencoded" }, 415],
    ["multipart", { contentType: "multipart/form-data; boundary=a" }, 415],
    ["a lookalike type", { contentType: "application/jsonx" }, 415],
    ["a list of types", { contentType: "text/plain, application/json" }, 415],
  ])("refuses %s", async (_name, asking, status) => {
    const { orderRef } = await holdIntent(world);

    const response = await complete(orderRef, asking);

    await expectUntouched(response, status, orderRef);
  });

  // A string body is given `text/plain` by `Request` itself, so the header is taken off the built request.
  it("refuses no content type", async () => {
    const { orderRef } = await holdIntent(world);
    const request = completionRequest(world, {
      order: orderRef,
      result: "succeeded",
    });
    request.headers.delete("content-type");

    const response = await route.POST(request);

    await expectUntouched(response, 415, orderRef);
  });

  function bodyOfBytes(order: string, bytes: number, filler: string): string {
    const plain = JSON.stringify({ order, result: "succeeded", pad: "" });
    const missing = bytes - Buffer.byteLength(plain);
    const width = Buffer.byteLength(filler);
    const pad =
      filler.repeat(Math.floor(missing / width)) + "x".repeat(missing % width);
    const body = JSON.stringify({ order, result: "succeeded", pad });
    expect(Buffer.byteLength(body)).toBe(bytes);
    return body;
  }

  it.each(["x", "é"])(
    "refuses a body one byte past 8 KiB, padded with %s",
    async (filler) => {
      const { orderRef } = await holdIntent(world);

      const response = await ask(bodyOfBytes(orderRef, 8 * 1024 + 1, filler));

      await expectUntouched(response, 413, orderRef);
    },
  );

  it("refuses a stream that breaks after a whole body has arrived", async () => {
    const { orderRef } = await holdIntent(world);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const text = JSON.stringify({ order: orderRef, result: "succeeded" });
        controller.enqueue(new TextEncoder().encode(text));
      },
      pull(controller) {
        controller.error(new Error("reset"));
      },
    });
    const plain = accountRequest("/api/payments/mock/completion", {
      method: "POST",
      json: "",
      cookie: world.client.cookie,
    });

    const response = await route.POST(
      new NextRequest(plain.url, {
        method: "POST",
        headers: plain.headers,
        body,
        duplex: "half",
      } as ConstructorParameters<typeof NextRequest>[1]),
    );

    await expectUntouched(response, 400, orderRef);
  });

  it.each<[string, Asking]>([
    ["a body of exactly 8 KiB", {}],
    ["a type with a charset", { contentType: "Application/JSON; charset=a" }],
    [
      "its own origin alone",
      { secFetchSite: null, headers: { origin: "https://lemnaria.test" } },
    ],
  ])("still admits %s (control)", async (_name, asking) => {
    const { orderRef } = await holdIntent(world);

    const response = await ask(bodyOfBytes(orderRef, 8 * 1024, "x"), asking);

    expect(response.status).toBe(200);
    expect(ledgerOf(world).balance).toBe(10);
  });
});

describe("members a body or an address smuggles in", () => {
  it("takes no result or order from a __proto__ member", async () => {
    const { orderRef } = await holdIntent(world);
    const smuggled = `{"__proto__":{"result":"succeeded","order":"${orderRef}"}}`;

    expect((await ask(smuggled)).status).toBe(400);
    expect(
      (await ask(`{"result":"succeeded","__proto__":{"order":"${orderRef}"}}`))
        .status,
    ).toBe(404);
    expect(await statusOf(world, orderRef)).toBe("pending");
  });

  it("takes the order from the body and never from the address", async () => {
    const own = await holdIntent(world);
    const theirs = await orderOfAnother();

    const refused = await complete(theirs, {
      search: `?order=${own.orderRef}&result=succeeded`,
    });

    expect(refused.status).toBe(404);
    expect(await statusOf(world, own.orderRef)).toBe("pending");
    expect(await statusOf(world, theirs)).toBe("pending");
  });

  it.each<[string, (order: string) => string]>([
    ["a leading space", (order) => ` ${order}`],
    ["a trailing newline", (order) => `${order}\n`],
    ["a trailing NUL", (order) => `${order}\u0000`],
    ["a lone surrogate", (order) => `${order}\ud800`],
    ["one character fewer", (order) => order.slice(0, -1)],
    ["other letter case", (order) => order.toUpperCase()],
  ])("does not find the order written with %s", async (_name, written) => {
    const { orderRef } = await holdIntent(world, {
      intent: { orderRef: "abcdefghij_klmnop-qrs" },
    });

    expect((await complete(written(orderRef))).status).toBe(404);
    expect(await statusOf(world, orderRef)).toBe("pending");
  });

  propertyTest.prop([fc.oneof(fc.string({ unit: "binary" }), fc.jsonValue())], {
    numRuns: 150,
  })("signs nothing for any order that is not held", async (order) => {
    const signed = signer();
    signed.mockClear();

    const response = await complete(order);

    expect(response.status).toBe(404);
    expect(signed).not.toHaveBeenCalled();
  });

  propertyTest.prop([fc.jsonValue()], { numRuns: 150 })(
    "reads nothing for any result a hosted page cannot end in",
    async (result) => {
      fc.pre(result !== "succeeded" && result !== "declined");
      doubles.getPaymentIntentStore.mockClear();

      const response = await ask({ order: generateOrderRef(), result });

      expect(response.status).toBe(400);
      expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    },
  );
});

describe("a session that is not one", () => {
  it.each<[string, () => string]>([
    ["a forged cookie", () => `${world.client.cookie}x`],
    ["an empty cookie", () => ""],
  ])("is a 401 with no order read: %s", async (_name, cookieOf) => {
    const { orderRef } = await holdIntent(world);

    const response = await complete(orderRef, { cookie: cookieOf() });

    expect(response.status).toBe(401);
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    expect(await statusOf(world, orderRef)).toBe("pending");
  });
});

describe("a gate that closes after the order was opened, the mock already built", () => {
  async function openedOrder() {
    const { orderRef } = await holdIntent(world);
    const signed = signer();
    return { orderRef, signed };
  }

  async function expectNothingDone(order: string, signed: unknown) {
    expect(signed).not.toHaveBeenCalled();
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    expect(currentAccountWorld().calls).toEqual([]);
    expect(await statusOf(world, order)).toBe("pending");
  }

  it.each<[string, string, string | undefined, number]>([
    ["the deployment is production", "VERCEL_ENV", "production", 503],
    ["the selection is gone", "PAYMENT_PROVIDER", undefined, 404],
    ["the selection is unknown", "PAYMENT_PROVIDER", "stripe", 404],
    ["the selection is another case", "PAYMENT_PROVIDER", "MOCK", 404],
  ])("signs nothing once %s", async (_name, variable, value, status) => {
    const { orderRef, signed } = await openedOrder();
    vi.stubEnv(variable, value);

    const response = await complete(orderRef);

    expect(response.status).toBe(status);
    await expectNothingDone(orderRef, signed);
  });

  it("is an empty 503 on a suspended consumer organization's host", async () => {
    const { orderRef, signed } = await openedOrder();
    useOrganizationDirectory(suspendedConsumerDirectory());
    serveRequestsFrom(CONSUMER_HOST);

    const response = await complete(orderRef);

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("");
    await expectNothingDone(orderRef, signed);
  });

  it("is the framework's 404 on an unmapped host", async () => {
    const { orderRef, signed } = await openedOrder();
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom("nobody.example");

    await expect(complete(orderRef)).rejects.toMatchObject({
      digest: expect.stringContaining("404") as string,
    });

    await expectNothingDone(orderRef, signed);
  });
});
