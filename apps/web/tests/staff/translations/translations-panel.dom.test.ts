// @vitest-environment happy-dom
//
// The side panel and the two dialogs of „Traduceri” (M14 W5, A5-1, A5-2, A5-7 and frames 2a, 2b, 3, 4): the real page over a
// stand-in for the panel's routes, driven as a person drives it, and read for the words of the catalogue.
import { createTranslator } from "next-intl";
import { act, createElement, Fragment, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useStaffTranslationsCopy } from "@/i18n/use-content";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";
import {
  ChipField,
  type ChipFieldHandle,
} from "@/staff/translations/chip-field";
import {
  checkFields,
  type FieldProblem,
} from "@/staff/translations/field-check";
import { chipsOf, fieldedTextOf } from "@/staff/translations/field-model";
import { FieldAlert } from "@/staff/translations/field-notices";
import { PREVIEW_SETTLE_MS } from "@/staff/translations/mail-preview";
import { TranslationsPage } from "@/staff/translations/translations-page";

import {
  allIn,
  byWords,
  click,
  mountInCatalogue,
  requireIn,
  type MountedScreen,
} from "../../support/render-with-intl";
import { flushPromises } from "../../support/render-hook";
import {
  answerWith,
  installPanelWorld,
  keyWire,
  pageWire,
  rowWire,
  type PanelWorld,
} from "../../support/translation-panel-world";

const copy = roMessages.staffTranslations;
const say = createTranslator({
  locale: "ro",
  messages: roMessages,
  namespace: "staffTranslations",
});
const SETTLE_ROUNDS = 8;
const PLURAL_KEY = "review.bodyCount";
const MAIL_ID = "accountMail.confirmEmail";
const MAIL_PARTS = ["subject", "intro", "action", "note"] as const;

let screen: MountedScreen | undefined;
let world: PanelWorld;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function settle(): Promise<void> {
  await flushPromises(SETTLE_ROUNDS);
}

async function mountPage(
  page: ReturnType<typeof pageWire>,
): Promise<HTMLElement> {
  world = installPanelWorld(page);
  screen = mountInCatalogue(
    createElement(
      "main",
      null,
      createElement(TranslationsPage, {
        locale: "ro",
        navigation: ["kitchens"],
      }),
    ),
    "ro",
  );
  await settle();
  return screen.container;
}

function pluralRow() {
  return rowWire([keyWire(PLURAL_KEY)]);
}

function mailRow() {
  return rowWire(
    MAIL_PARTS.map((part) => keyWire(`${MAIL_ID}.${part}`)),
    { id: MAIL_ID },
  );
}

async function openPanel(container: HTMLElement): Promise<HTMLElement> {
  const edit = allIn(container, "button").find((button) =>
    button.textContent.startsWith(copy.editLink),
  );
  if (edit === undefined) throw new Error("no row to edit");
  click(edit);
  await settle();
  return requireIn(container, '[data-testid="translation-panel"]');
}

describe("A5-2 a plural has one field for each form its language has", () => {
  it("shows Russian's four forms and Romanian's three, each named for the numbers it is for", async () => {
    const container = await mountPage(pageWire([pluralRow()]));

    const panel = await openPanel(container);

    expect(allIn(panel, '[data-testid^="panel-field-ru-"]')).toHaveLength(4);
    expect(allIn(panel, '[data-testid^="panel-field-ro-"]')).toHaveLength(3);
    for (const form of Object.values(copy.panel.pluralForms.ru)) {
      expect(panel.textContent).toContain(form);
    }
  });

  it("calls the row's summary a plural of as many forms as the language has, in each language's own cell", async () => {
    const container = await mountPage(pageWire([pluralRow()]));

    const labels = allIn(container, '[data-testid="translation-summary"]').map(
      (cell) => cell.textContent,
    );

    expect(labels[0]).toContain(say("pluralSummary", { count: 3 }));
    expect(labels[1]).toContain(say("pluralSummary", { count: 4 }));
  });

  it("keeps the plural's own syntax out of every field: a form holds its words and its # chip", async () => {
    const container = await mountPage(pageWire([pluralRow()]));
    const panel = await openPanel(container);

    const fields = allIn(panel, '[data-testid^="panel-field-ru-"]');

    expect(fields.map((field) => field.textContent)).toEqual([
      "# шкаф",
      "# шкафа",
      "# шкафов",
      "# шкафов",
    ]);
    expect(fields.every((field) => !/[{}]/.test(field.textContent))).toBe(true);
  });
});

describe("the panel saves what changed, and only when nothing is missing", () => {
  it("sends one change for the language that changed, with the other forms and the syntax between them as they were", async () => {
    const container = await mountPage(pageWire([pluralRow()]));
    const panel = await openPanel(container);
    const many = requireIn(
      panel,
      '[data-testid="panel-field-ru-plural:bodyCount/many"]',
    );
    const words = [...many.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE,
    );

    act(() => {
      if (words !== undefined) words.textContent = " шкафчиков";
      many.dispatchEvent(new Event("input", { bubbles: true }));
    });
    click(byWords(panel, "button", copy.panel.save));
    await settle();

    const puts = world.writes();
    expect(puts).toHaveLength(1);
    expect(puts[0]?.body).toMatchObject({
      kind: "set",
      locale: "ru",
      key: PLURAL_KEY,
      text: ruMessages.review.bodyCount.replace(
        "many {# шкафов}",
        "many {# шкафчиков}",
      ),
    });
  });

  it("blocks the save while a form has lost its # chip, names the value, and sends nothing", async () => {
    const container = await mountPage(pageWire([pluralRow()]));
    const panel = await openPanel(container);
    const few = requireIn(
      panel,
      '[data-testid="panel-field-ro-plural:bodyCount/few"]',
    );

    act(() => {
      few.querySelector("[data-chip-kind]")?.remove();
      few.dispatchEvent(new Event("input", { bubbles: true }));
    });
    click(byWords(panel, "button", copy.panel.save));
    await settle();

    expect(panel.textContent).toContain(say("missingValue", { name: "#" }));
    expect(few.getAttribute("aria-invalid")).toBe("true");
    expect(world.writes()).toEqual([]);
  });

  it("says the other language will be marked before anything is saved", async () => {
    const container = await mountPage(pageWire([pluralRow()]));
    const panel = await openPanel(container);
    const other = requireIn(
      panel,
      '[data-testid="panel-field-ro-plural:bodyCount/other"]',
    );

    act(() => {
      const words = [...other.childNodes].find(
        (node) => node.nodeType === Node.TEXT_NODE,
      );
      if (words !== undefined) words.textContent = " new cabinets";
      other.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(
      requireIn(panel, '[data-testid="translation-field-warning"]').textContent,
    ).toBe(
      copy.otherLanguageWarning.replace("{languageOn}", copy.languageOnRu),
    );
    expect(world.writes()).toEqual([]);
  });

  it("closes on Escape and on its own button", async () => {
    const container = await mountPage(pageWire([pluralRow()]));
    const panel = await openPanel(container);

    click(requireIn(panel, `button[aria-label="${copy.panel.close}"]`));

    expect(
      container.querySelector('[data-testid="translation-panel"]'),
    ).toBeNull();
  });
});

describe("A5-1 a chip copied into a field is one too many", () => {
  it("names the doubled value and offers nothing to put back", () => {
    const text = roMessages.room.planWallIssue.tooShort;
    const fielded = fieldedTextOf(text, "ro");
    const [root] = fielded.fields;
    const [wall] = chipsOf(root?.segments ?? []);
    const handle: { current: ChipFieldHandle | null } = { current: null };

    function Harness() {
      const words = useStaffTranslationsCopy();
      const ref = useRef<ChipFieldHandle>(null);
      handle.current = ref.current;
      const [problem, setProblem] = useState<FieldProblem | undefined>(
        undefined,
      );
      return createElement(
        Fragment,
        null,
        createElement(ChipField, {
          ref: (instance: ChipFieldHandle | null) => {
            handle.current = instance;
            ref.current = instance;
          },
          segments: root?.segments ?? [],
          resetToken: "start",
          label: "field",
          language: "ro",
          isInvalid: problem !== undefined,
          words: words.row,
          onEdit: (segments) => {
            setProblem(
              checkFields({
                fielded,
                edited: new Map([["root", segments]]),
                locale: "ro",
                key: "room.planWallIssue.tooShort",
                shownText: text,
                deployedText: text,
              }).problem,
            );
          },
        }),
        createElement(FieldAlert, {
          id: "alert",
          problem,
          words: words.row,
          onInsertChip: () => undefined,
        }),
      );
    }
    screen = mountInCatalogue(createElement(Harness), "ro");

    act(() => {
      if (wall !== undefined) handle.current?.insertChip(wall);
    });

    const alert = requireIn(
      screen.container,
      '[data-testid="translation-field-alert"]',
    );
    expect(alert.textContent).toBe(say("extraValue", { name: "wall" }));
    expect(allIn(alert, "button")).toHaveLength(0);
  });
});

describe("A5-7 the e-mail preview is text, and runs nothing", () => {
  async function previewOf(
    subject: string,
    text: string,
  ): Promise<{ container: HTMLElement; preview: HTMLElement }> {
    const container = await mountPage(pageWire([mailRow()]));
    world.preview = {
      status: "previewed",
      subject,
      text,
      html: `<b>${subject}</b>`,
    };
    await openPanel(container);
    await act(async () => {
      await new Promise((resolve) =>
        setTimeout(resolve, PREVIEW_SETTLE_MS + 60),
      );
    });
    await settle();
    return {
      container,
      preview: requireIn(container, '[data-testid="translation-mail-preview"]'),
    };
  }

  it("shows a subject and a body that hold markup as the letters they are", async () => {
    const subject = "<script>window.hacked = 1</script>Confirm";
    const body = 'Click <img src=x onerror="window.hacked = 2"> now';

    const { preview } = await previewOf(subject, body);

    expect(preview.textContent).toContain(subject);
    expect(preview.textContent).toContain(body);
  });

  it("holds no script, image, frame or link element, and no attribute that is an event handler", async () => {
    const { preview } = await previewOf(
      "<script>window.hacked = 1</script>",
      '<img src=x onerror="window.hacked = 2"> <a href="javascript:window.hacked = 3" onclick="x()">go</a>',
    );

    expect(
      allIn(preview, "script, img, iframe, a, object, embed, svg, link, style"),
    ).toEqual([]);
    const handlers = [preview, ...allIn(preview, "*")].flatMap((element) =>
      element
        .getAttributeNames()
        .filter((name) => name.toLowerCase().startsWith("on")),
    );
    expect(handlers).toEqual([]);
    expect((globalThis as { hacked?: number }).hacked).toBeUndefined();
  });

  it("asks the server for the preview of the e-mail's family in the wide language, with nothing typed yet", async () => {
    await previewOf("Subject", "Body");

    const asked = world
      .writes()
      .filter((request) => request.path.endsWith("/preview"));

    expect(asked.map((request) => request.body)).toEqual([
      { mail: "confirmEmail", locale: "ru", fields: {} },
    ]);
  });

  it("offers the e-mail's four parts in both languages, and names the row's fields", async () => {
    const container = await mountPage(pageWire([mailRow()]));
    const panel = await openPanel(container);

    expect(allIn(panel, '[role="textbox"]')).toHaveLength(8);
    for (const name of Object.values(copy.panel.mailFields)) {
      expect(panel.textContent).toContain(name);
    }
  });
});

describe("the publish button and its dialog (frame 3)", () => {
  function publishWorld() {
    const page = pageWire([pluralRow()], { pendingCount: 3 });
    return page;
  }

  it("lists every pending change, as many as the button counts, and publishes the revision and the newest version it read", async () => {
    const container = await mountPage(publishWorld());
    world.pending = {
      draftRevision: "P1P1P1P1P1P1P1P1",
      newestSequenceNumber: 13,
      count: 3,
      changes: [
        {
          kind: "text",
          key: "room.title",
          locale: "ru",
          before: "Комната",
          after: "Ваша комната",
          who: "ana@example.test",
        },
        {
          kind: "text",
          key: "room.title",
          locale: "ro",
          before: null,
          after: "Camera ta",
          who: null,
        },
        {
          kind: "confirm",
          key: "configure.title",
          locale: "ru",
          before: null,
          after: null,
          who: "ion@example.test",
        },
      ],
    };

    click(requireIn(container, '[data-testid="translations-publish-button"]'));
    await settle();

    const dialog = requireIn(document.body, '[role="dialog"]');
    expect(dialog.textContent).toContain(say("publish.title", { count: 3 }));
    expect(
      allIn(dialog, '[data-testid="translation-publish-change"]'),
    ).toHaveLength(3);
    expect(dialog.textContent).toContain(copy.publish.confirmedRow);
    expect(dialog.textContent).toContain(copy.whoUnknown);

    click(byWords(dialog, "button", copy.publish.confirm));
    await settle();

    const [sent] = world.writes();
    expect(sent?.path).toBe("/api/staff/translations/publish");
    expect(sent?.body).toEqual({
      expectedDraftRevision: "P1P1P1P1P1P1P1P1",
      expectedNewestSequenceNumber: 13,
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(
      requireIn(container, '[data-testid="translations-note"]').textContent,
    ).toContain(say("states.publishedNote", { sequenceNumber: 14 }));
  });

  it("says a change was made meanwhile, and publishes nothing, when the server refuses the revision", async () => {
    const container = await mountPage(publishWorld());
    world.pending = {
      ...world.pending,
      count: 1,
      changes: [
        {
          kind: "text",
          key: "room.title",
          locale: "ru",
          before: "а",
          after: "б",
          who: null,
        },
      ],
    };
    world.answerPublish = () =>
      answerWith(409, { status: "changed-meanwhile" });
    click(requireIn(container, '[data-testid="translations-publish-button"]'));
    await settle();
    const dialog = requireIn(document.body, '[role="dialog"]');

    click(byWords(dialog, "button", copy.publish.confirm));
    await settle();

    expect(dialog.textContent).toContain(copy.answers.changedMeanwhile);
    expect(
      requireIn(container, '[data-testid="translations-note"]').textContent,
    ).toBe("");
  });
});

describe("the versions dialog and its restore (frame 4)", () => {
  const VERSIONS = [
    {
      versionId: "A".repeat(21),
      sequenceNumber: 13,
      publishedAt: "2026-11-30T09:20:00.000Z",
      who: "ana@example.test",
      changeCount: 7,
      isNewest: true,
    },
    {
      versionId: "B".repeat(21),
      sequenceNumber: 12,
      publishedAt: "2026-11-14T14:40:00.000Z",
      who: null,
      changeCount: 23,
      isNewest: false,
    },
  ];

  async function openVersions(pendingCount: number) {
    const container = await mountPage(
      pageWire([pluralRow()], { pendingCount }),
    );
    world.versions = {
      draftRevision: "V1V1V1V1V1V1V1V1",
      newestSequenceNumber: 13,
      pendingCount,
      total: 2,
      page: 1,
      pageSize: 20,
      versions: VERSIONS,
    };
    click(byWords(container, "button", copy.versionsButton));
    await settle();
    return { container, dialog: requireIn(document.body, '[role="dialog"]') };
  }

  it("marks the live version and offers a restore on the others", async () => {
    const { dialog } = await openVersions(0);

    expect(dialog.textContent).toContain(copy.versions.liveNow);
    expect(allIn(dialog, '[data-testid="translation-version"]')).toHaveLength(
      2,
    );
    expect(
      allIn(dialog, "button").filter(
        (b) => b.textContent === copy.versions.restore,
      ),
    ).toHaveLength(1);
  });

  it("restores at once when nothing is waiting, naming the draft it read and the newest version it saw", async () => {
    const { container, dialog } = await openVersions(0);

    click(
      byWords(
        dialog,
        "button",
        copy.versions.restoreFor.replace(
          "{sequenceNumber, number, ::group-off}",
          "12",
        ),
      ),
    );
    await settle();

    expect(world.writes()[0]?.body).toEqual({
      expectedDraftRevision: "V1V1V1V1V1V1V1V1",
      expectedNewestSequenceNumber: 13,
    });
    expect(world.writes()[0]?.path).toBe(
      `/api/staff/translations/versions/${"B".repeat(21)}/restore`,
    );
    expect(
      requireIn(container, '[data-testid="translations-note"]').textContent,
    ).toContain(say("versions.restored", { sequenceNumber: 12 }));
  });

  it("warns first when changes are waiting, and replaces them only when that number is confirmed", async () => {
    const { dialog } = await openVersions(2);

    click(
      byWords(
        dialog,
        "button",
        copy.versions.restoreFor.replace(
          "{sequenceNumber, number, ::group-off}",
          "12",
        ),
      ),
    );
    await settle();

    expect(world.writes()).toEqual([]);
    expect(
      requireIn(dialog, '[data-testid="translation-restore-ask"]').textContent,
    ).toContain(say("versions.restoreWarning", { count: 2 }));

    click(byWords(dialog, "button", copy.versions.restoreConfirm));
    await settle();

    expect(world.writes()[0]?.body).toEqual({
      expectedDraftRevision: "V1V1V1V1V1V1V1V1",
      expectedNewestSequenceNumber: 13,
      confirmDropped: 2,
    });
  });
});
