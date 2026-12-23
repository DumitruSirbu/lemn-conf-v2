import { describe, expect, it } from "vitest";

import { settleLink } from "../src/provisioning-store.js";
import type {
  ProvisioningOutcome,
  SettlementReads,
  SignUpRowState,
} from "../src/provisioning-store.js";
import { provisioningRequestOf } from "./support/provisioning-contract.js";
import { tokenHashOf, worldWith } from "./support/qa-m23-w4-early2-support.js";
import type { FakeWorld } from "./support/fake-provisioning-world.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";

/**
 * M23 W4 early stores, adversarial, third pass: `settleLink` against a model of the world, over every interleaving of
 * what can happen between its three reads (the slug, then the directory, then the row), and the same cases through the
 * fake store. A settlement is told success only for a row that was consumed, "taken" only for a name another's, and
 * never "taken" for the visitor's own organization.
 */
const APEX = "tenants.example.test";
const SLUG = "acme";
const GO_TO_LOGIN: ProvisioningOutcome = {
  kind: "go-to-login",
  host: `${SLUG}.${APEX}`,
  locale: "ro",
};

type RowKind = "live" | "consumed" | "expired" | "absent";
type Happening = "own-commit" | "expiry" | "prune" | "other-organization";

interface Model {
  row: RowKind;
  /** The visitor's own organization exists (made by this link's batch, in the same transaction that consumed the row). */
  own: boolean;
  /** Another visitor's organization, or an owner's, holds the name. */
  other: boolean;
}

const HAPPENINGS: readonly Happening[] = [
  "own-commit",
  "expiry",
  "prune",
  "other-organization",
];

function happen(model: Model, happening: Happening): void {
  switch (happening) {
    case "own-commit":
      if (model.row === "live" && !model.other) {
        model.row = "consumed";
        model.own = true;
      }
      return;
    case "expiry":
      if (model.row === "live") model.row = "expired";
      return;
    case "prune":
      if (model.row === "expired" || model.row === "consumed") {
        model.row = "absent";
      }
      return;
    case "other-organization":
      if (!model.own) model.other = true;
  }
}

/** Every sequence of at most two happenings, the empty one included. */
const SEQUENCES: readonly (readonly Happening[])[] = [
  [],
  ...HAPPENINGS.map((first) => [first]),
  ...HAPPENINGS.flatMap((first) =>
    HAPPENINGS.map((second) => [first, second] as const),
  ),
];

const STARTS: readonly Model[] = [
  { row: "live", own: false, other: false },
  { row: "live", own: false, other: true },
  { row: "consumed", own: true, other: false },
  { row: "expired", own: false, other: false },
  { row: "expired", own: false, other: true },
  { row: "absent", own: false, other: false },
];

interface Settled {
  readonly outcome: ProvisioningOutcome;
  readonly order: string[];
  readonly slugRead: string | undefined;
  readonly directoryAtItsRead: boolean | undefined;
  readonly ownAtDirectoryRead: boolean | undefined;
  readonly rowAtItsRead: RowKind | undefined;
}

async function settleThrough(
  start: Model,
  gapOne: readonly Happening[],
  gapTwo: readonly Happening[],
): Promise<Settled> {
  const model = { ...start };
  const order: string[] = [];
  let slugRead: string | undefined;
  let directoryAtItsRead: boolean | undefined;
  let ownAtDirectoryRead: boolean | undefined;
  let rowAtItsRead: RowKind | undefined;
  const reads: SettlementReads = {
    slugOfLink: () => {
      order.push("slug");
      slugRead = model.row === "absent" ? undefined : SLUG;
      for (const happening of gapOne) happen(model, happening);
      return Promise.resolve(slugRead);
    },
    directoryHolds: () => {
      order.push("directory");
      directoryAtItsRead = model.own || model.other;
      ownAtDirectoryRead = model.own;
      for (const happening of gapTwo) happen(model, happening);
      return Promise.resolve(directoryAtItsRead);
    },
    signUpRow: () => {
      order.push("row");
      rowAtItsRead = model.row;
      return Promise.resolve(rowStateOf(model.row));
    },
  };

  const outcome = await settleLink(reads, APEX);

  return {
    outcome,
    order,
    slugRead,
    directoryAtItsRead,
    ownAtDirectoryRead,
    rowAtItsRead,
  };
}

function rowStateOf(row: RowKind): SignUpRowState {
  switch (row) {
    case "live":
      return {
        kind: "live",
        slug: SLUG,
        email: "owner@acme.example.test",
        displayName: "Acme",
      };
    case "consumed":
      return { kind: "consumed", slug: SLUG, defaultLocale: "ro" };
    case "expired":
      return { kind: "expired" };
    case "absent":
      return { kind: "absent" };
  }
}

describe("settleLink, against a model, over every interleaving of two happenings in each gap between its reads", () => {
  const cases = STARTS.flatMap((start) =>
    SEQUENCES.flatMap((gapOne) =>
      SEQUENCES.map((gapTwo) => ({ start, gapOne, gapTwo })),
    ),
  );

  it("covers the whole space: 6 starts and 21 sequences in each of two gaps", () => {
    expect(cases).toHaveLength(6 * 21 * 21);
  });

  it("is never 'taken' for the visitor's own organization, whenever it was made before the directory was read", async () => {
    for (const { start, gapOne, gapTwo } of cases) {
      const settled = await settleThrough(start, gapOne, gapTwo);

      if (settled.ownAtDirectoryRead === true) {
        expect(
          settled.outcome.kind,
          JSON.stringify({ start, gapOne, gapTwo }),
        ).not.toBe("address-taken");
      }
    }
  });

  it("is a redirect only for a row that was consumed when the row was read, and then the visitor's own", async () => {
    for (const { start, gapOne, gapTwo } of cases) {
      const settled = await settleThrough(start, gapOne, gapTwo);
      const label = JSON.stringify({ start, gapOne, gapTwo });

      expect(settled.outcome.kind === "go-to-login", label).toBe(
        settled.rowAtItsRead === "consumed",
      );
      if (settled.outcome.kind === "go-to-login") {
        expect(settled.outcome, label).toEqual(GO_TO_LOGIN);
      }
    }
  });

  it("is 'taken' only for a name that was another's when the directory was read and a row that was live when the row was read", async () => {
    for (const { start, gapOne, gapTwo } of cases) {
      const settled = await settleThrough(start, gapOne, gapTwo);
      const label = JSON.stringify({ start, gapOne, gapTwo });

      expect(settled.outcome.kind === "address-taken", label).toBe(
        settled.rowAtItsRead === "live" && settled.directoryAtItsRead === true,
      );
      if (settled.outcome.kind === "address-taken") {
        expect(settled.ownAtDirectoryRead, label).toBe(false);
      }
    }
  });

  it("is 'try again' for a live row whose name the directory did not hold when it was read, even if another's organization came after", async () => {
    for (const { start, gapOne, gapTwo } of cases) {
      const settled = await settleThrough(start, gapOne, gapTwo);
      const label = JSON.stringify({ start, gapOne, gapTwo });

      expect(settled.outcome.kind === "try-again", label).toBe(
        settled.rowAtItsRead === "live" && settled.directoryAtItsRead === false,
      );
    }
  });

  it("is 'expired' for a link that no row answered for at its first read, or whose row had expired or been pruned by its last", async () => {
    for (const { start, gapOne, gapTwo } of cases) {
      const settled = await settleThrough(start, gapOne, gapTwo);
      const label = JSON.stringify({ start, gapOne, gapTwo });
      const isDead =
        settled.slugRead === undefined ||
        settled.rowAtItsRead === "expired" ||
        settled.rowAtItsRead === "absent";

      expect(settled.outcome.kind === "link-expired", label).toBe(isDead);
    }
  });

  it("reads the slug, then the directory, then the row, once each, and the directory and the row not at all for a link no row has", async () => {
    for (const { start, gapOne, gapTwo } of cases) {
      const settled = await settleThrough(start, gapOne, gapTwo);

      expect(settled.order, JSON.stringify({ start, gapOne, gapTwo })).toEqual(
        settled.slugRead === undefined
          ? ["slug"]
          : ["slug", "directory", "row"],
      );
    }
  });
});

describe("settleLink, with a read that fails", () => {
  function readsFailingAt(failing: "slug" | "directory" | "row"): {
    reads: SettlementReads;
    order: string[];
  } {
    const order: string[] = [];
    const answer = <Value>(name: string, value: Value): Promise<Value> => {
      order.push(name);
      return name === failing
        ? Promise.reject(new Error(`${name} failed`))
        : Promise.resolve(value);
    };
    return {
      order,
      reads: {
        slugOfLink: () => answer("slug", SLUG as string | undefined),
        directoryHolds: () => answer("directory", false),
        signUpRow: () =>
          answer("row", { kind: "live", slug: SLUG } as SignUpRowState),
      },
    };
  }

  it.each(["slug", "directory", "row"] as const)(
    "rejects when the %s read fails, and gives no answer: not 'taken', not success, and not 'try again'",
    async (failing) => {
      const { reads, order } = readsFailingAt(failing);

      await expect(settleLink(reads, APEX)).rejects.toThrow(
        `${failing} failed`,
      );
      expect(order.at(-1)).toBe(failing);
    },
  );

  it("never reads on after a read has failed", async () => {
    const { reads, order } = readsFailingAt("directory");

    await settleLink(reads, APEX).catch(() => undefined);

    expect(order).toEqual(["slug", "directory"]);
  });
});

const TOKEN_SEED = "early3";
let sequence = 0;

function signUp(slug: string): NewSignUp {
  sequence += 1;
  const tag = String(sequence).padStart(5, "0");
  return {
    id: `qaE3SignUp${tag}`.padEnd(21, "0").slice(0, 21),
    tokenHash: tokenHashOf(`${TOKEN_SEED}-${tag}`),
    slug,
    displayName: `Display ${slug}`,
    email: "owner@early3.example.test",
    emailNormalForm: "owner@early3.example.test",
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    consentVersion: "1.0",
  };
}

async function heldIn(world: FakeWorld, slug: string): Promise<NewSignUp> {
  const row = signUp(slug);
  expect(await world.signUps.holdName(row)).toBe("held");
  return row;
}

describe("the same interleavings, through the fake store and its database", () => {
  async function failedBatchThen(
    world: FakeWorld,
    row: NewSignUp,
    between: () => Promise<void>,
  ): Promise<ProvisioningOutcome> {
    await world.failAtStatement(3, "network");
    world.database.interleaveBetweenSettlementReads(between);
    return world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );
  }

  it("tells success to a visitor whose own batch lands between the two reads, and the same to a replay", async () => {
    const world = await worldWith();
    const slug = world.freshName("own");
    const row = await heldIn(world, slug);
    await world.dropNextReply();
    await world.commitBetweenSettlementReads?.(row.tokenHash);

    const first = await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );
    const replay = await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );

    expect(first).toEqual({
      kind: "go-to-login",
      host: `${slug}.${world.tenantApex}`,
      locale: "ro",
    });
    expect(replay).toEqual(first);
    expect(await world.organizationIds()).toHaveLength(1);
  });

  it("tells 'try again' and not 'taken' to a visitor whose name another's organization takes between the two reads, and 'taken' on the next call, never a redirect", async () => {
    const world = await worldWith();
    const slug = world.freshName("other");
    const row = await heldIn(world, slug);

    const first = await failedBatchThen(world, row, async () => {
      await world.plantOrganization(slug);
    });
    const second = await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );

    expect(first).toEqual({ kind: "try-again" });
    expect(second).toEqual({ kind: "address-taken" });
    expect(await world.signUpOf(row.tokenHash)).toMatchObject({
      isConsumed: false,
      holdsEmail: true,
    });
  });

  it("tells the link expired when the day ends between the two reads", async () => {
    const world = await worldWith();
    const row = await heldIn(world, world.freshName("late"));

    const outcome = await failedBatchThen(world, row, () =>
      world.advanceTimeMs(24 * 3_600_000),
    );

    expect(outcome).toEqual({ kind: "link-expired" });
    expect(await world.organizationIds()).toEqual([]);
  });

  it("tells the link expired when the row is pruned between the two reads, and throws nothing", async () => {
    const world = await worldWith();
    const row = await heldIn(world, world.freshName("pruned"));
    await world.advanceTimeMs(24 * 3_600_000);

    world.database.interleaveBetweenSettlementReads(async () => {
      await world.signUps.pruneExpired();
    });
    const outcome = await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );

    expect(outcome).toEqual({ kind: "link-expired" });
    expect(await world.signUpOf(row.tokenHash)).toBeUndefined();
  });

  it("tells a replay after the kept days the link expired when the prune comes between the reads", async () => {
    const world = await worldWith();
    const row = await heldIn(world, world.freshName("replay"));
    expect(
      (
        await world.provisioning.provisionOrganization(
          provisioningRequestOf(row.tokenHash),
        )
      ).kind,
    ).toBe("go-to-login");
    await world.advanceTimeMs(7 * 24 * 3_600_000 + 1);

    world.database.interleaveBetweenSettlementReads(async () => {
      await world.signUps.pruneExpired();
    });
    const outcome = await world.provisioning.provisionOrganization(
      provisioningRequestOf(row.tokenHash),
    );

    expect(outcome).toEqual({ kind: "link-expired" });
  });

  it("never gives a second visitor a redirect to the first's organization, whatever the first does between the second's reads", async () => {
    const world = await worldWith();
    const slug = world.freshName("second");
    const first = await heldIn(world, slug);
    expect(
      (
        await world.provisioning.provisionOrganization(
          provisioningRequestOf(first.tokenHash),
        )
      ).kind,
    ).toBe("go-to-login");
    const second = await heldIn(world, slug);
    const outcomes: ProvisioningOutcome[] = [];

    for (const between of [
      () =>
        world.provisioning
          .provisionOrganization(provisioningRequestOf(first.tokenHash))
          .then(() => undefined),
      () => world.signUps.pruneExpired().then(() => undefined),
      () => world.advanceTimeMs(60_000),
    ]) {
      world.database.interleaveBetweenSettlementReads(between);
      outcomes.push(
        await world.provisioning.provisionOrganization(
          provisioningRequestOf(second.tokenHash),
        ),
      );
    }

    expect(outcomes).toEqual([
      { kind: "address-taken" },
      { kind: "address-taken" },
      { kind: "address-taken" },
    ]);
    expect(await world.organizationIds()).toHaveLength(1);
  });

  it("is told 'try again' for a failure at each of the statements of the batch, whatever the statement, and the row stays unconsumed", async () => {
    const world0 = await worldWith();
    const statements = world0.statementsPerBatch;

    for (let index = 0; index < statements; index += 1) {
      const world = await worldWith();
      const slug = world.freshName("lost");
      const row = await heldIn(world, slug);
      await world.failAtStatement(index, "network");
      const outcome = await world.provisioning.provisionOrganization(
        provisioningRequestOf(row.tokenHash),
      );

      expect(outcome.kind, `statement ${String(index)}`).toBe("try-again");
      expect(await world.signUpOf(row.tokenHash)).toMatchObject({
        isConsumed: false,
      });
    }
  });
});
