import { beforeEach, describe, expect, it, vi } from "vitest";

import { scheduleEmailChangeRevertedNotice } from "@/lib/server/account/email-change-reverted-notice";
import { schedulePasswordChangedNotice } from "@/lib/server/account/password-changed-notice";

import {
  ACME,
  ACME_HOST,
  BETA_HOST,
} from "../organization/directory-for-tests";
import { serveRequestsFrom } from "../../../support/request-world";

// M18 W6b S7 (D9): a notice scheduled with `after()` writes its mail in the words of the organization its request named
// when it was scheduled, not of whatever the process is serving by the time the task runs. The two notices that were
// not covered by `foreign-chains-organization.test.ts` (which holds `queueAccountMail` itself to this) are held here, with
// the readiness `prepareAccountMail` makes as the thing that carries the organization into the mail.

const afterTasks = vi.hoisted(() => [] as (() => unknown)[]);
const prepared = vi.hoisted(() => [] as unknown[]);
const queued = vi.hoisted(() => [] as { readiness: unknown; order: unknown }[]);

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => unknown) => {
    afterTasks.push(task);
  },
}));
vi.mock("@/lib/server/account/queue-account-mail", () => ({
  prepareAccountMail: (organization: unknown) => {
    prepared.push(organization);
    return { kind: "ready", readiness: { organization } };
  },
  queueAccountMail: (readiness: unknown, order: unknown) => {
    queued.push({ readiness, order });
  },
}));

beforeEach(() => {
  afterTasks.length = 0;
  prepared.length = 0;
  queued.length = 0;
});

async function runAfterTasks(): Promise<void> {
  for (const task of afterTasks.splice(0)) await task();
}

describe("the password-changed notice", () => {
  it("is prepared for the organization it was scheduled under, though the host names another when it runs", async () => {
    serveRequestsFrom(ACME_HOST);
    schedulePasswordChangedNotice(ACME.id, {
      email: "ana@example.test",
      locale: "ro",
    });
    serveRequestsFrom(BETA_HOST);

    await runAfterTasks();

    expect(prepared).toEqual([ACME.id]);
    expect(queued).toHaveLength(1);
    expect(queued[0]?.readiness).toEqual({ organization: ACME.id });
  });
});

describe("the notice to the address an account left", () => {
  it("is prepared for the organization it was scheduled under, though the host names another when it runs", async () => {
    serveRequestsFrom(ACME_HOST);
    scheduleEmailChangeRevertedNotice({
      organization: ACME.id,
      leftEmail: "left@example.test",
      restoredEmail: "restored@example.test",
      locale: "ro",
    });
    serveRequestsFrom(BETA_HOST);

    await runAfterTasks();

    expect(prepared).toEqual([ACME.id]);
    expect(queued).toHaveLength(1);
    expect(queued[0]?.readiness).toEqual({ organization: ACME.id });
  });

  it("is never scheduled for a revert that lands on the address it leaves, so no organization is prepared", async () => {
    scheduleEmailChangeRevertedNotice({
      organization: ACME.id,
      leftEmail: "Same@Example.test",
      restoredEmail: "same@example.test",
      locale: "ro",
    });

    await runAfterTasks();

    expect(prepared).toEqual([]);
  });
});
