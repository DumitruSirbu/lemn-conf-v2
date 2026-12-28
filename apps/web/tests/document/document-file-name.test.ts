import { describe, expect, it } from "vitest";

import { documentFileName } from "@/document/document-file-name";

const FILE_NAME_PATTERN = /^(bucatarie|kuhnya)-\d{4}-\d{2}-\d{2}\.pdf$/u;

/** A day as the customer's clock reads it, with the UTC day made different: a name made from UTC would say the 28th. */
function localDayThatIsAnotherDayInUtc(): Date {
  const date = new Date(Date.UTC(2026, 11, 28, 1, 0, 0));
  return Object.assign(date, {
    getFullYear: () => 2026,
    getMonth: () => 11,
    getDate: () => 27,
  });
}

describe("the document's file name", () => {
  it("names a Romanian kitchen and the day, in ASCII", () => {
    expect(documentFileName("ro", new Date(2026, 11, 27, 9, 30))).toBe(
      "bucatarie-2026-12-27.pdf",
    );
  });

  it("names a Russian kitchen in Latin letters, so no file system or e-mail client has to carry Cyrillic", () => {
    expect(documentFileName("ru", new Date(2026, 11, 27, 9, 30))).toBe(
      "kuhnya-2026-12-27.pdf",
    );
  });

  it("pads the month and the day to two digits", () => {
    expect(documentFileName("ro", new Date(2027, 0, 5, 12, 0))).toBe(
      "bucatarie-2027-01-05.pdf",
    );
  });

  it.each(["ro", "ru"] as const)(
    "reads the date on the customer's own clock, not in UTC, in %s",
    (locale) => {
      expect(documentFileName(locale, localDayThatIsAnotherDayInUtc())).toMatch(
        /-2026-12-27\.pdf$/u,
      );
    },
  );

  it.each(["ro", "ru"] as const)(
    "matches the pattern the acceptance criterion states, in %s",
    (locale) => {
      expect(documentFileName(locale, new Date(2026, 5, 9))).toMatch(
        FILE_NAME_PATTERN,
      );
    },
  );

  it("takes no design: nothing of a kitchen's id or address can reach the name", () => {
    expect(documentFileName.length).toBe(2);
  });
});
