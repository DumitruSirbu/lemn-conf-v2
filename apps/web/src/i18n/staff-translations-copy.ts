import type { ContentTranslator } from "./content";
import type { AppLocale } from "./routing";

// **The words of „Traduceri"** (M14 W5, the `staffTranslations` namespace): the page, its rows, the side panel and the two
// dialogs. Literal keys throughout, never a key built from a template, so a missing leaf is a compile error (ADR 0095
// decision 1). The panel's own read model composes the group names and each row's place from the same namespace.

/** The words a refusal of the server or of the live check is told in, by the closed code the server answers with. */
function refusalWordsOf(translate: ContentTranslator) {
  return {
    "unknown-key": translate("staffTranslations.refusals.unknownKey"),
    "unknown-locale": translate("staffTranslations.refusals.unknownLocale"),
    unparseable: translate("staffTranslations.refusals.unparseable"),
    "shape-differs": translate("staffTranslations.refusals.shapeDiffers"),
    "syntax-typed": translate("staffTranslations.refusals.syntaxTyped"),
    empty: translate("staffTranslations.refusals.empty"),
    "too-long": translate("staffTranslations.refusals.tooLong"),
    "not-nfc": translate("staffTranslations.refusals.notNfc"),
    "control-character": translate(
      "staffTranslations.refusals.controlCharacter",
    ),
    "new-link-or-address": translate(
      "staffTranslations.refusals.newLinkOrAddress",
    ),
    "nothing-to-keep": translate("staffTranslations.answers.nothingToKeep"),
    "nothing-to-confirm": translate(
      "staffTranslations.answers.nothingToConfirm",
    ),
    "unknown-field": translate("staffTranslations.refusals.unknownKey"),
  } as const satisfies Readonly<Record<string, string>>;
}

function groupWordsOf(translate: ContentTranslator) {
  return {
    configurator: translate("staffTranslations.groups.configurator"),
    price: translate("staffTranslations.groups.price"),
    catalog: translate("staffTranslations.groups.catalog"),
    review: translate("staffTranslations.groups.review"),
    account: translate("staffTranslations.groups.account"),
    mail: translate("staffTranslations.groups.mail"),
    errors: translate("staffTranslations.groups.errors"),
    staff: translate("staffTranslations.groups.staff"),
  } as const;
}

function languageWordsOf(translate: ContentTranslator) {
  return {
    languageOn: {
      ro: translate("staffTranslations.languageOnRo"),
      ru: translate("staffTranslations.languageOnRu"),
    },
  } as const satisfies { readonly languageOn: Record<AppLocale, string> };
}

function pageWordsOf(translate: ContentTranslator) {
  return {
    title: translate("staffTranslations.title"),
    forbiddenTitle: translate("staffTranslations.forbiddenTitle"),
    forbiddenBody: translate("staffTranslations.forbiddenBody"),
    versionsButton: translate("staffTranslations.versionsButton"),
    publishButton: translate("staffTranslations.publishButton"),
    publishButtonCount: (count: number) =>
      translate("staffTranslations.publishButtonCount", { count }),
    languageGroupLabel: translate("staffTranslations.languageGroupLabel"),
    tableLabel: translate("staffTranslations.tableLabel"),
    columnText: translate("staffTranslations.columnText"),
    columnState: translate("staffTranslations.columnState"),
    columnActions: translate("staffTranslations.columnActions"),
    loading: translate("staffTranslations.states.loading"),
    emptyMissingTitle: translate("staffTranslations.states.emptyMissingTitle"),
    emptyMissingBody: (group: string) =>
      translate("staffTranslations.states.emptyMissingBody", { group }),
    emptyFilterTitle: translate("staffTranslations.states.emptyFilterTitle"),
    emptyFilterBody: translate("staffTranslations.states.emptyFilterBody"),
    emptySearchTitle: (query: string) =>
      translate("staffTranslations.states.emptySearchTitle", { query }),
    emptySearchBody: translate("staffTranslations.states.emptySearchBody"),
    publishedNote: (sequenceNumber: number) =>
      translate("staffTranslations.states.publishedNote", { sequenceNumber }),
    closeNote: translate("staffTranslations.states.closeNote"),
    restoredNote: (sequenceNumber: number) =>
      translate("staffTranslations.versions.restored", { sequenceNumber }),
    keyCopied: translate("staffTranslations.keyCopied"),
    whoUnknown: translate("staffTranslations.whoUnknown"),
  };
}

function filterWordsOf(translate: ContentTranslator) {
  return {
    searchLabel: translate("staffTranslations.searchLabel"),
    searchPlaceholder: translate("staffTranslations.searchPlaceholder"),
    searchClear: translate("staffTranslations.searchClear"),
    groupLabel: translate("staffTranslations.groupFilterLabel"),
    groupAll: translate("staffTranslations.groupAll"),
    groups: groupWordsOf(translate),
    statusLabel: translate("staffTranslations.statusFilterLabel"),
    status: {
      all: translate("staffTranslations.statusAll"),
      unpublished: translate("staffTranslations.statusUnpublished"),
      review: translate("staffTranslations.statusReview"),
      missing: translate("staffTranslations.statusMissing"),
    },
    sourceLabel: translate("staffTranslations.sourceFilterLabel"),
    source: {
      all: translate("staffTranslations.sourceAll"),
      interface: translate("staffTranslations.sourceInterface"),
      catalog: translate("staffTranslations.sourceCatalog"),
    },
  };
}

function rowWordsOf(translate: ContentTranslator) {
  return {
    badges: {
      unpublished: translate("staffTranslations.badgeUnpublished"),
      unpublishedTip: translate("staffTranslations.badgeUnpublishedTip"),
      review: translate("staffTranslations.badgeReview"),
      reviewFileTip: translate("staffTranslations.badgeReviewFileTip"),
      reviewOtherTip: translate("staffTranslations.badgeReviewOtherTip"),
      missing: translate("staffTranslations.badgeMissing"),
      missingTip: translate("staffTranslations.badgeMissingTip"),
    },
    copyKeyFor: (key: string) =>
      translate("staffTranslations.copyKeyFor", { key }),
    moreFor: (key: string) => translate("staffTranslations.moreFor", { key }),
    lockedValueTip: translate("staffTranslations.lockedValueTip"),
    missingPrompt: translate("staffTranslations.missingPrompt"),
    pluralSummary: (count: number) =>
      translate("staffTranslations.pluralSummary", { count }),
    mailSummary: (count: number) =>
      translate("staffTranslations.mailSummary", { count }),
    editLink: translate("staffTranslations.editLink"),
    fieldLabel: (languageOn: string) =>
      translate("staffTranslations.fieldLabel", { languageOn }),
    otherLanguageWarning: (languageOn: string) =>
      translate("staffTranslations.otherLanguageWarning", { languageOn }),
    saving: translate("staffTranslations.saving"),
    saved: translate("staffTranslations.saved"),
    saveFailed: translate("staffTranslations.saveFailed"),
    retry: translate("staffTranslations.retry"),
    shortcutSave: translate("staffTranslations.shortcutSave"),
    shortcutCancel: translate("staffTranslations.shortcutCancel"),
    shortcutMove: translate("staffTranslations.shortcutMove"),
    shortcutEdit: translate("staffTranslations.shortcutEdit"),
    missingValue: (name: string) =>
      translate("staffTranslations.missingValue", { name }),
    extraValue: (name: string) =>
      translate("staffTranslations.extraValue", { name }),
    insertValue: (name: string) =>
      translate("staffTranslations.insertValue", { name }),
    branchesChip: (name: string) =>
      translate("staffTranslations.branchesChip", { name }),
    branchesTip: translate("staffTranslations.branchesTip"),
    refusals: refusalWordsOf(translate),
    answers: {
      changedMeanwhile: translate("staffTranslations.answers.changedMeanwhile"),
      nothingToPublish: translate("staffTranslations.answers.nothingToPublish"),
      confirmDroppedRequired: translate(
        "staffTranslations.answers.confirmDroppedRequired",
      ),
      versionNotFound: translate("staffTranslations.answers.versionNotFound"),
      tooLarge: translate("staffTranslations.answers.tooLarge"),
      unavailable: translate("staffTranslations.answers.unavailable"),
    },
    review: {
      fileWhy: translate("staffTranslations.review.fileWhy"),
      otherWhy: translate("staffTranslations.review.otherWhy"),
      fileHeading: (languageOn: string) =>
        translate("staffTranslations.review.fileHeading", { languageOn }),
      otherHeading: (languageOn: string) =>
        translate("staffTranslations.review.otherHeading", { languageOn }),
      before: translate("staffTranslations.review.before"),
      now: translate("staffTranslations.review.now"),
      nowOther: translate("staffTranslations.review.nowOther"),
      mine: translate("staffTranslations.review.mine"),
      keepMine: translate("staffTranslations.review.keepMine"),
      useFiles: translate("staffTranslations.review.useFiles"),
      stillValid: translate("staffTranslations.review.stillValid"),
    },
  };
}

function panelWordsOf(translate: ContentTranslator) {
  return {
    label: translate("staffTranslations.panel.label"),
    close: translate("staffTranslations.panel.close"),
    where: translate("staffTranslations.panel.where"),
    save: translate("staffTranslations.panel.save"),
    revertToFiles: translate("staffTranslations.panel.revertToFiles"),
    nextText: translate("staffTranslations.panel.nextText"),
    pluralExample: (example: string) =>
      translate("staffTranslations.panel.pluralExample", { example }),
    pluralForms: {
      ro: {
        one: translate("staffTranslations.panel.pluralForms.ro.one"),
        few: translate("staffTranslations.panel.pluralForms.ro.few"),
        other: translate("staffTranslations.panel.pluralForms.ro.other"),
      },
      ru: {
        one: translate("staffTranslations.panel.pluralForms.ru.one"),
        few: translate("staffTranslations.panel.pluralForms.ru.few"),
        many: translate("staffTranslations.panel.pluralForms.ru.many"),
        other: translate("staffTranslations.panel.pluralForms.ru.other"),
      },
    },
    branchLabel: (branch: string) =>
      translate("staffTranslations.panel.branchLabel", { branch }),
    mailFields: {
      subject: translate("staffTranslations.panel.mailFields.subject"),
      intro: translate("staffTranslations.panel.mailFields.intro"),
      action: translate("staffTranslations.panel.mailFields.action"),
      note: translate("staffTranslations.panel.mailFields.note"),
    },
    mailPreviewTitle: (language: string) =>
      translate("staffTranslations.panel.mailPreviewTitle", { language }),
    mailPreviewFrom: (sender: string) =>
      translate("staffTranslations.panel.mailPreviewFrom", { sender }),
    mailPreviewHint: translate("staffTranslations.panel.mailPreviewHint"),
    mailPreviewPending: translate("staffTranslations.panel.mailPreviewPending"),
    mailPreviewFailed: translate("staffTranslations.panel.mailPreviewFailed"),
  };
}

function dialogWordsOf(translate: ContentTranslator) {
  return {
    publish: {
      title: (count: number) =>
        translate("staffTranslations.publish.title", { count }),
      lead: translate("staffTranslations.publish.lead"),
      dialogLabel: translate("staffTranslations.publish.dialogLabel"),
      listLabel: translate("staffTranslations.publish.listLabel"),
      columnText: translate("staffTranslations.publish.columnText"),
      columnLanguage: translate("staffTranslations.publish.columnLanguage"),
      columnChange: translate("staffTranslations.publish.columnChange"),
      columnWho: translate("staffTranslations.publish.columnWho"),
      confirmedRow: translate("staffTranslations.publish.confirmedRow"),
      noPreviousText: translate("staffTranslations.publish.noPreviousText"),
      confirm: translate("staffTranslations.publish.confirm"),
      busy: translate("staffTranslations.publish.busy"),
      cancel: translate("staffTranslations.publish.cancel"),
      nothingTitle: translate("staffTranslations.publish.nothingTitle"),
      nothingBody: translate("staffTranslations.publish.nothingBody"),
    },
    versions: {
      title: translate("staffTranslations.versions.title"),
      lead: translate("staffTranslations.versions.lead"),
      tableLabel: translate("staffTranslations.versions.tableLabel"),
      columnNumber: translate("staffTranslations.versions.columnNumber"),
      columnWho: translate("staffTranslations.versions.columnWho"),
      columnWhen: translate("staffTranslations.versions.columnWhen"),
      columnCount: translate("staffTranslations.versions.columnCount"),
      liveNow: translate("staffTranslations.versions.liveNow"),
      restore: translate("staffTranslations.versions.restore"),
      restoreFor: (sequenceNumber: number) =>
        translate("staffTranslations.versions.restoreFor", { sequenceNumber }),
      restoreWarning: (count: number) =>
        translate("staffTranslations.versions.restoreWarning", { count }),
      restoreConfirm: translate("staffTranslations.versions.restoreConfirm"),
      restoreBusy: translate("staffTranslations.versions.restoreBusy"),
      loading: translate("staffTranslations.versions.loading"),
      close: translate("staffTranslations.versions.close"),
    },
  };
}

/** The panel's words, resolved for one language of the interface. */
export function resolveStaffTranslationsCopy(translate: ContentTranslator) {
  return {
    page: pageWordsOf(translate),
    filters: filterWordsOf(translate),
    row: rowWordsOf(translate),
    language: languageWordsOf(translate),
    panel: panelWordsOf(translate),
    dialogs: dialogWordsOf(translate),
  };
}

export type StaffTranslationsCopy = ReturnType<
  typeof resolveStaffTranslationsCopy
>;
