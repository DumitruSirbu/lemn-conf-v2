import { InvalidDesignError } from "@lemnaria/configurator-domain";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DRIVER_FAILURE_MARKER,
  aDesignId,
  currentAccountWorld,
} from "../support/account-world";
import {
  CANDIDATE_FRAME,
  PLAIN_FRAME,
  freshDesignPageWorld,
  loadOwned,
  signedInAdministrator,
} from "../support/design-page-first-frame";
import {
  plantPresetOf,
  plantWorkingCopyOf,
} from "../support/preset-update-world";
import { withoutPriceBook } from "../support/price-book-wrapper";
import { asRequest } from "../support/request-cookies";
import type { StaffPresetWorld } from "../support/staff-preset-world";

const ADMINISTRATOR_IDLE_LIFETIME_MS = 12 * 60 * 60 * 1000;

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () =>
  import("../support/staff-preset-world").then((world) =>
    world.staffPresetStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../support/design-page-first-frame").then((world) =>
    world.loadOwnedRepositoryModule(),
  ),
);
vi.mock("next/headers", () =>
  import("../support/request-cookies").then((world) =>
    world.requestCookiesModule(),
  ),
);
vi.mock("@/app/configurator/configure/configure-screen", () =>
  import("../support/design-page-first-frame").then((world) =>
    world.configureScreenProbeModule(),
  ),
);

const { default: DesignPage } = await import("@/app/[locale]/d/[id]/page");

let presetWorld: StaffPresetWorld;

beforeEach(() => {
  presetWorld = freshDesignPageWorld();
});

function visitPage(
  designId: string,
  session: string | undefined,
  hasVisitor = true,
) {
  return asRequest({ session, hasVisitor }, () =>
    DesignPage({ params: Promise.resolve({ locale: "ro", id: designId }) }),
  );
}

async function firstFrameOf(
  designId: string,
  session: string | undefined,
): Promise<string> {
  return renderToStaticMarkup(
    withoutPriceBook(await visitPage(designId, session)),
  );
}

function sessionReadsSoFar(): number {
  return currentAccountWorld().calls.filter(
    (call) => call === "sessions.findLive",
  ).length;
}

async function aBoundCopyWithItsAdministrator() {
  const { account, session } = await signedInAdministrator();
  const copy = await plantWorkingCopyOf(plantPresetOf().id, session);
  return { administrator: session, accountId: account.id, copy };
}

describe("a session that no longer qualifies: no candidate, and no binding query", () => {
  const SESSIONS_THAT_STOPPED_QUALIFYING: readonly (readonly [
    string,
    (accountId: string) => Promise<void> | void,
  ])[] = [
    [
      "idle past the administrator's lifetime",
      () => {
        currentAccountWorld().advance(ADMINISTRATOR_IDLE_LIFETIME_MS + 1000);
      },
    ],
    [
      "revoked by a sign-out of every session",
      async (accountId) => {
        await currentAccountWorld().sessions.revokeAllForAccount(accountId);
      },
    ],
    [
      "demoted to a client since it was issued",
      (accountId) => {
        currentAccountWorld().accounts.setRoleOf(accountId, "client");
      },
    ],
    [
      "demoted to an operator since it was issued",
      (accountId) => {
        currentAccountWorld().accounts.setRoleOf(accountId, "operator");
      },
    ],
  ];

  it.each(SESSIONS_THAT_STOPPED_QUALIFYING)(
    "%s",
    async (_name, endQualifying) => {
      const { administrator, accountId, copy } =
        await aBoundCopyWithItsAdministrator();
      expect(await firstFrameOf(copy.id, administrator.value)).toBe(
        CANDIDATE_FRAME,
      );
      await endQualifying(accountId);
      presetWorld.calls.length = 0;

      const frame = await firstFrameOf(copy.id, administrator.value);

      expect(frame).toBe(PLAIN_FRAME);
      expect(presetWorld.calls).toEqual([]);
    },
  );

  it("a cookie that is not shaped like a session reads no session store and no binding", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();
    expect(await firstFrameOf(copy.id, administrator.value)).toBe(
      CANDIDATE_FRAME,
    );
    presetWorld.calls.length = 0;
    const readsBefore = sessionReadsSoFar();

    const frame = await firstFrameOf(copy.id, "not-a-session-value");

    expect(frame).toBe(PLAIN_FRAME);
    expect(presetWorld.calls).toEqual([]);
    expect(sessionReadsSoFar()).toBe(readsBefore);
  });
});

describe("an anonymous visitor costs nothing", () => {
  it("reads neither the session store nor the binding store for a bound design's owner", async () => {
    const { copy } = await aBoundCopyWithItsAdministrator();
    presetWorld.calls.length = 0;
    const readsBefore = sessionReadsSoFar();

    const frame = await firstFrameOf(copy.id, undefined);

    expect(frame).toBe(PLAIN_FRAME);
    expect(sessionReadsSoFar()).toBe(readsBefore);
    expect(presetWorld.calls).toEqual([]);
  });
});

describe("a design the request may not see is never asked about", () => {
  it("answers a malformed id without reading the repository, the sessions or the binding", async () => {
    const { administrator } = await aBoundCopyWithItsAdministrator();
    presetWorld.calls.length = 0;
    const readsBefore = sessionReadsSoFar();

    await visitPage("../../etc/passwd", administrator.value);

    expect(loadOwned).not.toHaveBeenCalled();
    expect(presetWorld.calls).toEqual([]);
    expect(sessionReadsSoFar()).toBe(readsBefore);
  });

  it("asks no binding for an administrator whose request carries no visitor cookie and owns nothing", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();
    presetWorld.calls.length = 0;

    await visitPage(copy.id, administrator.value, false);

    expect(loadOwned).not.toHaveBeenCalled();
    expect(presetWorld.calls).toEqual([]);
  });

  it("asks no binding when the stored row is one the load seam refuses", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();
    loadOwned.mockRejectedValue(new InvalidDesignError("an unknown body"));
    presetWorld.calls.length = 0;

    await visitPage(copy.id, administrator.value);

    expect(loadOwned).toHaveBeenCalledOnce();
    expect(presetWorld.calls).toEqual([]);
  });

  it("asks no binding when the repository itself fails, and the failure is not swallowed", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();
    loadOwned.mockRejectedValue(new Error(DRIVER_FAILURE_MARKER));
    presetWorld.calls.length = 0;

    await expect(visitPage(copy.id, administrator.value)).rejects.toThrow(
      DRIVER_FAILURE_MARKER,
    );

    expect(presetWorld.calls).toEqual([]);
  });
});

describe("stores that fail or answer late", () => {
  it("draws the plain editor, and reads no binding, when the session store fails for the whole request", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();
    currentAccountWorld().failOn("sessions.findLive");
    presetWorld.calls.length = 0;

    const frame = await firstFrameOf(copy.id, administrator.value);

    expect(frame).toBe(PLAIN_FRAME);
    expect(presetWorld.calls).toEqual([]);
  });

  it("draws the plain editor when the session store answers something that is not a lookup", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();
    currentAccountWorld().intercept("sessions.findLive", () =>
      Promise.resolve(undefined),
    );
    presetWorld.calls.length = 0;

    const frame = await firstFrameOf(copy.id, administrator.value);

    expect(frame).toBe(PLAIN_FRAME);
    expect(presetWorld.calls).toEqual([]);
  });

  it("waits for a slow session store and still draws update mode", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();
    currentAccountWorld().intercept("sessions.findLive", async (real) => {
      await new Promise((resolve) => setTimeout(resolve, 40));
      return real();
    });

    const frame = await firstFrameOf(copy.id, administrator.value);

    expect(frame).toBe(CANDIDATE_FRAME);
  });

  it("waits for a slow binding store and still draws update mode", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();
    const bindingOf = presetWorld.fake.bindingOf.bind(presetWorld.fake);
    vi.spyOn(presetWorld.fake, "bindingOf").mockImplementation(
      async (designId) => {
        await new Promise((resolve) => setTimeout(resolve, 40));
        return bindingOf(designId);
      },
    );

    const frame = await firstFrameOf(copy.id, administrator.value);

    expect(frame).toBe(CANDIDATE_FRAME);
  });

  it("draws the plain editor when the binding store throws before it returns a promise", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();
    vi.spyOn(presetWorld.fake, "bindingOf").mockImplementation(() => {
      throw new Error(DRIVER_FAILURE_MARKER);
    });

    const frame = await firstFrameOf(copy.id, administrator.value);

    expect(frame).toBe(PLAIN_FRAME);
  });

  it("draws the plain editor when the binding store answers a kind it does not define", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();
    vi.spyOn(presetWorld.fake, "bindingOf").mockResolvedValue({
      kind: "maybe",
      presetId: "p",
    } as never);

    const frame = await firstFrameOf(copy.id, administrator.value);

    expect(frame).toBe(PLAIN_FRAME);
  });

  it("draws the plain editor when the binding store answers nothing at all", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();
    vi.spyOn(presetWorld.fake, "bindingOf").mockResolvedValue(
      undefined as never,
    );

    const frame = await firstFrameOf(copy.id, administrator.value);

    expect(frame).toBe(PLAIN_FRAME);
  });
});

describe("one request never answers for another", () => {
  it("gives each of three overlapping renders its own frame when the binding answers out of order", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();
    const bindingOf = presetWorld.fake.bindingOf.bind(presetWorld.fake);
    vi.spyOn(presetWorld.fake, "bindingOf").mockImplementation(
      async (designId) => {
        await new Promise((resolve) => setTimeout(resolve, 40));
        return bindingOf(designId);
      },
    );
    const unboundId = aDesignId();

    const frames = await Promise.all([
      firstFrameOf(copy.id, administrator.value),
      firstFrameOf(copy.id, undefined),
      firstFrameOf(unboundId, administrator.value),
    ]);

    expect(frames).toEqual([CANDIDATE_FRAME, PLAIN_FRAME, PLAIN_FRAME]);
  });

  it("keeps an administrator's yes from reaching the visitor who renders right after, and after that", async () => {
    const { administrator, copy } = await aBoundCopyWithItsAdministrator();

    const frames = [
      await firstFrameOf(copy.id, administrator.value),
      await firstFrameOf(copy.id, undefined),
      await firstFrameOf(copy.id, administrator.value),
      await firstFrameOf(aDesignId(), administrator.value),
    ];

    expect(frames).toEqual([
      CANDIDATE_FRAME,
      PLAIN_FRAME,
      CANDIDATE_FRAME,
      PLAIN_FRAME,
    ]);
  });
});
