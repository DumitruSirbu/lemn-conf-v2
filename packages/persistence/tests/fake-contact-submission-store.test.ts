import { describe, expect, it } from "vitest";

import {
  FakeContactSubmissionStore,
  FakeContactSubmissionTables,
} from "../src/fake-contact-submission-store.js";
import {
  DIGEST_A,
  DIGEST_B,
  FAKE_DESIGN_ID,
  FAKE_NAME,
  aDesignSubmission,
} from "./support/contact-submission-fixtures.js";
import {
  describeContactSubmissionStoreContract,
  describeContactSubmissionStoreTwoOrganizationContract,
  proposing,
} from "./support/contact-submission-store-contract.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";

let idCounter = 0;
function newClientRequestId(): string {
  idCounter += 1;
  return `fake-store-test-${String(idCounter).padStart(8, "0")}`;
}

describe("FakeContactSubmissionStore", () => {
  describeContactSubmissionStoreContract({
    createStore: (options) =>
      new FakeContactSubmissionStore(FAKE_ORGANIZATION_A, options),
    newClientRequestId,
  });

  describeContactSubmissionStoreTwoOrganizationContract(
    "FakeContactSubmissionStore",
    () => {
      const tables = new FakeContactSubmissionTables();
      return Promise.resolve({
        a: new FakeContactSubmissionStore(FAKE_ORGANIZATION_A, {}, tables),
        b: new FakeContactSubmissionStore(FAKE_ORGANIZATION_B, {}, tables),
      });
    },
    newClientRequestId,
  );

  describe("beyond the contract, what only the fake can show", () => {
    it("holds each organization's rows apart, and the same reference once in each", async () => {
      const tables = new FakeContactSubmissionTables();
      const reference = "LM-AAAAAAAA";
      const inA = new FakeContactSubmissionStore(
        FAKE_ORGANIZATION_A,
        { proposeReference: () => reference },
        tables,
      );
      const inB = new FakeContactSubmissionStore(
        FAKE_ORGANIZATION_B,
        { proposeReference: () => reference },
        tables,
      );

      const recordedInA = await inA.record(
        aDesignSubmission(newClientRequestId()),
      );
      const recordedInB = await inB.record(
        aDesignSubmission(newClientRequestId()),
      );

      expect([recordedInA, recordedInB]).toEqual([
        { kind: "stored", reference, isNew: true, isNotified: false },
        { kind: "stored", reference, isNew: true, isNotified: false },
      ]);
      expect([inA, inB].map((store) => store.heldSubmissions().length)).toEqual(
        [1, 1],
      );
    });

    it("lets two organizations hold one request id, each its own row", async () => {
      const tables = new FakeContactSubmissionTables();
      const inA = new FakeContactSubmissionStore(
        FAKE_ORGANIZATION_A,
        {},
        tables,
      );
      const inB = new FakeContactSubmissionStore(
        FAKE_ORGANIZATION_B,
        {},
        tables,
      );
      const id = newClientRequestId();

      await inA.record(aDesignSubmission(id));
      await inB.record(aDesignSubmission(id, DIGEST_B));
      await inA.markNotified(id);

      expect(
        await inB.lookUp({ clientRequestId: id, payloadDigest: DIGEST_B }),
      ).toMatchObject({ kind: "stored", isNotified: false });
      expect(
        await inA.lookUp({ clientRequestId: id, payloadDigest: DIGEST_A }),
      ).toMatchObject({ kind: "stored", isNotified: true });
    });

    it("holds one row for a request however often it is recorded", async () => {
      const store = new FakeContactSubmissionStore(FAKE_ORGANIZATION_A);
      const id = newClientRequestId();

      await store.record(aDesignSubmission(id));
      await store.record(aDesignSubmission(id));

      expect(store.heldSubmissions()).toHaveLength(1);
    });

    it("keeps the first instant a request was marked, by the database's clock", async () => {
      const instants = [
        new Date(Date.UTC(2001, 0, 1)),
        new Date(Date.UTC(2002, 0, 1)),
      ];
      const store = new FakeContactSubmissionStore(FAKE_ORGANIZATION_A, {
        now: () => instants.shift() ?? new Date(0),
      });
      const id = newClientRequestId();
      await store.record(aDesignSubmission(id));

      await store.markNotified(id);
      await store.markNotified(id);

      const [held] = store.heldSubmissions();
      expect(held?.notifiedAt).toEqual(new Date(Date.UTC(2002, 0, 1)));
    });

    it("holds the contact the request carried, which no operation answers", async () => {
      const store = new FakeContactSubmissionStore(FAKE_ORGANIZATION_A);
      await store.record(aDesignSubmission(newClientRequestId()));

      const [held] = store.heldSubmissions();

      expect(held?.submission.contact.name).toBe(FAKE_NAME);
    });

    it("hands out copies, so a test cannot change what the store holds", async () => {
      const store = new FakeContactSubmissionStore(FAKE_ORGANIZATION_A);
      const id = newClientRequestId();
      await store.record(aDesignSubmission(id));
      const [held] = store.heldSubmissions();
      if (held === undefined) throw new Error("the store holds no row");

      (held.submission.contact as { name: string }).name = "changed";

      expect(store.heldSubmissions()[0]?.submission.contact.name).toBe(
        FAKE_NAME,
      );
    });

    it("refuses a proposal that is not a reference's shape, and stores nothing", async () => {
      const store = new FakeContactSubmissionStore(FAKE_ORGANIZATION_A, {
        proposeReference: () => "lowercase",
      });
      const id = newClientRequestId();

      await expect(store.record(aDesignSubmission(id))).rejects.toThrow(
        /reference must be/,
      );

      expect(
        await store.lookUp({ clientRequestId: id, payloadDigest: DIGEST_A }),
      ).toEqual({ kind: "absent" });
    });

    it("holds nothing after a look-up, which writes nothing", async () => {
      const store = new FakeContactSubmissionStore(FAKE_ORGANIZATION_A);
      const request = {
        clientRequestId: newClientRequestId(),
        payloadDigest: DIGEST_A,
      };

      await store.lookUp(request);
      await store.lookUp(request);

      expect(store.heldSubmissions()).toEqual([]);
    });

    it("answers the lower reference of two marks made at one instant, in whichever order they were stored", async () => {
      const store = new FakeContactSubmissionStore(FAKE_ORGANIZATION_A, {
        proposeReference: proposing("LM-ZZZZZZZZ", "LM-AAAAAAAA"),
        now: () => new Date(Date.UTC(2001, 0, 1)),
      });
      for (const id of [newClientRequestId(), newClientRequestId()]) {
        await store.record(aDesignSubmission(id));
        await store.markNotified(id);
      }

      const answer = await store.findSentReference({
        designId: FAKE_DESIGN_ID,
        revision: "7",
      });

      expect(answer).toEqual({ kind: "sent", reference: "LM-AAAAAAAA" });
    });

    it("changes nothing it holds by asking for a sent reference", async () => {
      const store = new FakeContactSubmissionStore(FAKE_ORGANIZATION_A);
      const id = newClientRequestId();
      await store.record(aDesignSubmission(id));
      await store.markNotified(id);
      const before = store.heldSubmissions();

      await store.findSentReference({
        designId: FAKE_DESIGN_ID,
        revision: "7",
      });

      expect(store.heldSubmissions()).toEqual(before);
    });
  });
});
