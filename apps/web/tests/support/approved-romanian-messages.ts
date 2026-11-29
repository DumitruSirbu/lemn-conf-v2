import { isDeepStrictEqual } from "node:util";

// Gate O1: the sole Romanian wording corpus for `ro.json`: approved copy plus the leaves marked `Drafted` in a comment
// (grep `Drafted`; carrying a leaf is not approval). `romanian-copy-lock.test.ts` holds the whole catalogue to this object
// by deep equality, so a leaf missing here, or one that differs, fails it. `isRomanianCopyApproved` answers about this
// object's shape, not about who approved the words.
export const APPROVED_ROMANIAN_MESSAGES = {
  brand: "Lemnaria",
  meta: {
    title: "{brand} — configurator bucătărie",
    description: "Configurează-ți bucătăria direct în model.",
  },
  configure: {
    step: "Pasul {step, number} din {totalSteps, number}",
    stepPill: "{step, number}/{totalSteps, number}",
    title: "Configurare",
    locale: "RO",
    localeMenu: "Limba interfeței: română. Schimbă limba",
    back: "Cameră",
    orbitHint: "Atinge un dulap pentru a-l edita · trage pentru a roti",
    cameraGroupLabel: "Vedere cameră",
    cameraPresets: {
      overview: "Vedere generală",
      wallA: "Perete A",
      wallB: "Perete B",
      wallC: "Perete C",
    },
    loading: "Se încarcă modelul 3D…",
    overflowWarning:
      "Dulapurile marcate depășesc lungimea peretelui. Modifică lățimile sau elimină un dulap.",
    backAction: "Înapoi",
    // The confirmation both back links open. Heading and the two bodies re-drafted for autosave and approved as drafted
    // by the owner on 2026-10-20 (relayed; plan M8B Lot 2 section 14, CG12 and U15c; ADR 0113 decision 2): nothing is
    // lost on leaving, so neither body says "pierdute". The client body is shown only on a definite signed-in client
    // answer, the visitor body on every other state. The owner's earlier wording ("Modificările vor fi pierdute …")
    // is withdrawn.
    backConfirm: {
      title: "Te întorci la pasul anterior?",
      bodyClient:
        "Modificările tale se salvează automat. Dacă te întorci la pasul anterior, bucătăria rămâne salvată și poți începe una nouă.",
      bodyVisitor:
        "Modificările se păstrează automat în acest browser. Dacă te întorci la pasul anterior, bucătăria rămâne păstrată și poți începe una nouă.",
      confirm: "Înapoi la cameră",
      stay: "Rămân aici",
    },
    reviewCta: "Verifică designul",
  },
  // Approved by the owner, 2026-10-18 (relayed), as drafted in M8C waves P4 and P6 (`refusal.tooLarge` included; plan
  // section 3.4; ADR 0113 decision 2): the save-as-preset button and its dialog. No frame draws any of it. `generatedName*`
  // is the name shown when none is typed: shape, walls and the kitchen's colour, rendered per locale from stored facts
  // and never stored (ADR 0112 Amendment A); the owner approved its format, "În formă de L, 3200 × 2400 mm, alb", with
  // the finish lower-cased. The refusal sentences answer the preset route's codes and state no bound (ADR 0113 decision
  // 5). The Russian is an agent's draft the owner has not read, and stays unapproved (ADR 0095 decision 2, fourth
  // step).
  presetSave: {
    open: "Salvează ca preset",
    intro: "Presetul păstrează bucătăria așa cum arată acum.",
    nameLabel: "Nume (opțional)",
    confirm: "Salvează",
    close: "Închide",
    waiting: "Se salvează modificările tale…",
    saving: "Se salvează presetul…",
    saved: "Presetul a fost salvat.",
    generatedName: "{shape}, {walls} mm, {finish}",
    generatedNameNoFinish: "{shape}, {walls} mm",
    refusal: {
      findings:
        "Bucătăria are încă probleme semnalate în editor. Rezolvă-le, apoi încearcă din nou.",
      missingSink: "Pentru preset, bucătăria are nevoie de o chiuvetă.",
      missingHob: "Pentru preset, bucătăria are nevoie de o plită.",
      missingSinkAndHob:
        "Pentru preset, bucătăria are nevoie de o chiuvetă și de o plită.",
      stale:
        "Bucătăria s-a schimbat între timp. Reîncarcă pagina și încearcă din nou.",
      nameRefused:
        "Numele nu este acceptat. Încearcă un nume mai scurt, fără caractere speciale.",
      imageRefused: "Imaginea nu a fost acceptată. Încearcă din nou.",
      tooLarge:
        "Pentru preset, bucătăria este prea mare. Elimină câteva elemente și încearcă din nou.",
      // Drafted, not approved, and owed owner approval at the M13 close (W6c, `409 PRESET_LIBRARY_FULL`): it gives no figure,
      // because the library bound is provisional. The Russian is an agent's draft.
      libraryFull:
        "Biblioteca de presete este plină. Șterge un preset din ecranul „Presete”, apoi salvează din nou.",
      // Drafted, not approved, and owed owner approval at the M13 close (W8b, `422 PRESET_MATERIAL_NOT_OFFERED` of a preset made from
      // a customer's kitchen). The Russian is an agent's draft.
      materialNotOffered:
        "Materialul acestei bucătării nu mai este oferit. Presetul nu a fost salvat.",
      presetLimit: "Astăzi nu se mai pot salva alte presete. Încearcă mâine.",
      saveLimit:
        "Salvările sunt oprite pentru moment. Încearcă din nou puțin mai târziu.",
      unavailable:
        "Presetele nu se pot salva acum. Încearcă din nou mai târziu.",
      notSaved:
        "Modificările tale nu au putut fi salvate, așa că presetul nu se poate salva acum.",
      failed: "Presetul nu a putut fi salvat. Încearcă din nou.",
    },
  },
  // The editor while it updates a preset (M13 W5g; frames S5H to S5K, `Presete administrare.dc.html:244-245, 325-329`).
  // The frames' own words: `intro` (S5I's body), `confirm` (S5I's button), `saved` (S5J), `failed` (S5K's body; the frame's
  // title "Presetul nu a fost salvat" is not drawn, the dialog's one status line carries the body alone), `presetsBack`
  // and `badge` (S5H). The owner's own words: `open`, "Actualizează presetul" (ruling O-1). Drafted, not approved, and owed
  // owner approval at the M13 close: `changed` (the answer of a `409 PRESET_CHANGED`), `roomDiffers` (a `409
  // PRESET_ROOM_DIFFERS`) and `gone` (W6c: the answer of a `404` on an update), which no frame draws. The Russian is an agent's draft the owner has not read.
  presetUpdate: {
    open: "Actualizează presetul",
    intro:
      "Clienții noi îl văd așa în Pasul 1. Bucătăriile începute deja din acest preset nu se schimbă. Acțiunea apare în jurnal.",
    confirm: "Salvează presetul",
    saved:
      "Presetul „{name}” a fost salvat. Bucătăriile noi îl folosesc de acum.",
    failed:
      "Nu am putut salva presetul. Modificările au rămas în editor. Încearcă din nou în câteva minute.",
    changed:
      "Presetul a fost schimbat între timp. Modificările tale au rămas în editor. Reîncarcă pagina, apoi salvează din nou.",
    roomDiffers:
      "Camera presetului nu mai este cea din această copie, așa că nu poate fi actualizat. Modificările au rămas în editor.",
    gone: "Presetul nu mai poate fi actualizat din această copie: a fost șters sau schimbat. Modificările au rămas în editor. Reîncarcă pagina.",
    presetsBack: "Presete",
    badge: "Editezi un preset",
  },
  // Approved by the owner, 2026-10-18 (relayed), as drafted in M8C wave P8 (plan section 3.6, the owner's Q-6 ruling of
  // 2026-10-17; ADR 0113 decision 2), with the two pop-up failure sentences settled by O-1 (see them below): Step 1's
  // preset wait (1D), its list (1E) and the Preview pop-up. `heading` and `waiting` are frames 1D and 1E's own words;
  // the rest are no frame's: the
  // mockup's per-card *Folosește* is superseded by the ruling (ADR 0003 decision 4b, amended; ADR 0104 Amendment F), so
  // the card says `preview`, the pop-up says `select`, and the list's way out to generation is `skip`. `composingNotice`
  // replaces 1F's `noPresetNotice` after a customer was shown presets and chose to generate: that sentence says no
  // preset fits, which is then untrue. The Russian is an agent's draft the owner has not read, and stays unapproved
  // (ADR 0095 decision 2, fourth step).
  presetChooser: {
    heading: "Bucătării care încap",
    waiting: "Verificăm ce presete încap în camera ta…",
    preview: "Previzualizează",
    adjusted: "Ajustată ca să intre în camera ta",
    skip: "Generează o bucătărie nouă",
    previous: "Anterior",
    next: "Următorul",
    close: "Închide previzualizarea",
    select: "Alege acest preset",
    selecting: "Se creează bucătăria ta…",
    // approved by the owner 2026-10-18 (relayed), O-1. What the pop-up says when copying the chosen preset into a new
    // kitchen failed; its own, since `room.compose.saveFailed` speaks of a kitchen already drawn on the room screen.
    selectFailed:
      "Nu am putut crea bucătăria din acest preset. Încearcă din nou.",
    // wording accepted by the owner 2026-10-18 (relayed), O-1. The day's limit on new kitchens, as v2 words it
    // (`Presete.dc.html#1g-limit`).
    selectLimitReached:
      "Astăzi nu se mai pot crea alte bucătării. Încearcă mâine.",
    composingNotice:
      "Compunem o bucătărie pe măsura camerei tale — durează puțin mai mult.",
  },
  // Frame 1A's or 1B's wording as written, except `cornerQuestion` (the owner's) and `wallLabel.wallC` (drafted: no
  // frame draws a U's third wall).
  room: {
    title: "Cameră",
    shapeQuestion: "Ce formă are camera?",
    shapeLead: "Alege conturul pereților pe care va sta bucătăria.",
    shapes: {
      linear: {
        name: "Liniară",
        detail: "Un singur perete",
        short: "Liniară",
      },
      L: {
        name: "În formă de L",
        detail: "Doi pereți, un colț",
        short: "În L",
      },
      U: {
        name: "În formă de U",
        detail: "Trei pereți",
        short: "În U",
      },
    },
    dimensionsLater: "Dimensiunile se cer după ce alegi forma.",
    planCaption: "Plan de sus · previzualizare",
    // Whole millimetres, the unit the fields take: a departure from frame 1B's *"A · 3,60 m"* (ADR 0126).
    planWallLabel: "{wall} · {millimetres, number, ::group-off} mm",
    // The owner's wording, a departure from frame 1B's *"Încotro merge cotul?"*.
    cornerQuestion: "În care parte se află colțul bucătăriei?",
    cornerHint: "nu se deduce din lățimi",
    cornerLeft: "La stânga",
    cornerRight: "La dreapta",
    wallLabel: {
      wallA: "Perete A",
      wallB: "Perete B",
      wallC: "Perete C",
    },
    // Drafted, not frame wording: frame 1B draws neither a hint nor a help control. The number is the run the customer
    // wants furnished, not the wall (ADR 0120 Amendments C1 and D1). In a room with a corner the length is measured
    // from it, corner cabinet included, so walls B and C say so and wall A says it in `cornerText`.
    lengthsHint: "Introdu lungimea dulapurilor dorite, nu lungimea peretelui.",
    lengthHelp: {
      wallA: {
        name: "Ce lungime introduc la Perete A?",
        text: "Lungimea pe care vrei să o ocupe dulapurile pe peretele A. Poate fi mai mică decât peretele, dacă vrei dulapuri doar pe o parte din el.",
        cornerText:
          "Lungimea pe care vrei să o ocupe dulapurile pe peretele A, măsurată de la colț (inclusiv dulapul de colț). Poate fi mai mică decât peretele, dacă vrei dulapuri doar pe o parte din el.",
      },
      wallB: {
        name: "Ce lungime introduc la Perete B?",
        text: "Lungimea pe care vrei să o ocupe dulapurile pe peretele B, măsurată de la colț (inclusiv dulapul de colț). Poate fi mai mică decât peretele, dacă vrei dulapuri doar pe o parte din el.",
      },
      wallC: {
        name: "Ce lungime introduc la Perete C?",
        text: "Lungimea pe care vrei să o ocupe dulapurile pe peretele C, măsurată de la colț (inclusiv dulapul de colț). Poate fi mai mică decât peretele, dacă vrei dulapuri doar pe o parte din el.",
      },
    },
    heightLabel: "Înălțimea camerei",
    // The box's suffix: the fields take whole millimetres, where frame 1B draws *m* (ADR 0126).
    unitMillimetres: "mm",
    back: "Înapoi",
    continue: "Continuă",
    // Sub-state 1C, owner-approved (the Russian in `ru.json` likewise). Departs from frame 1C: *"Acest perete"* is the
    // noun ADR 0120 Amendment C1 rules false, and the *"alege o formă liniară"* clause survives as `orChooseLinear`.
    // No leaf carries a digit, a unit or a bound (ADR 0120 decision 3); `unreadable` spells the unit out, never
    // abbreviating it (ADR 0126).
    issue: {
      wallTooShort:
        "Lungimea aceasta e mai mică decât putem mobila. Mărește valoarea.",
      wallTooLong:
        "Lungimea aceasta e mai mare decât putem mobila. Introdu doar porțiunea pe care vrei dulapuri.",
      heightTooLow:
        "La înălțimea aceasta nu încap dulapurile de sus. Verifică valoarea.",
      heightTooHigh:
        "Înălțimea aceasta e mai mare decât putem construi. Verifică valoarea.",
      roomTooSmall:
        "Cu lungimile acestea, după dulapul de colț nu mai rămâne loc pentru chiuvetă și plită. Mărește una dintre lungimi.",
      shapeNotBuildable:
        "Pentru forma aceasta nu putem propune încă o bucătărie. Alege altă formă.",
      orChooseLinear: "Sau alege o formă liniară.",
      unreadable: "Scrie valoarea în milimetri, doar cu cifre.",
    },
    // Frame 1C's plan label, *"B prea scurt"*; `tooLong` mirrors it.
    planWallIssue: {
      tooShort: "{wall} prea scurt",
      tooLong: "{wall} prea lung",
    },
    presetsAfterValid: "Presetele apar după ce toate valorile sunt valide.",
    // D1C's *Sugestii* card, as written (`Desktop.dc.html:248, 250`); its action is the *Liniară* chip's own handler.
    suggestion: {
      title: "Sugestii",
      switchToLinear: "Treci la formă liniară pe peretele A",
    },
    // Frame 1F's wording as written, with drafted leaves: `role.preparation` (no frame draws the worktop priority),
    // `rowLabel` (the separator belongs to the locale) and `failed` (says the composition did not complete, nothing
    // about the room; a room-level reason is 1C's sentence).
    // Owner ruling, verbatim: *"instead of așezat => inclus, related to 'nu încape' => nu poate fi inclus and to be
    // mentioned that walls size didnt provide enough space to fit all cabinets"* (ADR 0110 Amendment F). So
    // `status.placed`, `status.notPlaced`, `rule` and `dropped` follow it.
    // `stepsLabel`: owner wording *"not Ce includem but Ce este inclus"*; keep the passive *inclus* voice it
    // shares with `status.placed`. `noPresetNotice` keeps *nu încape*: its subject is a preset fitting the room,
    // not a cabinet.
    // Frame 1F's last sentence (*"Pragurile exacte sunt decizie de produs nefinalizată"*) is deliberately absent: it
    // announces a product decision since taken.
    compose: {
      title: "Preset",
      heading: "Ți-o construim pe a ta",
      roomSummary:
        "{shape} · {wallA, number, ::group-off} × {wallB, number, ::group-off} mm · h {height, number, ::group-off} mm",
      // Drafted, not approved: no frame draws a straight kitchen's 1F summary; `roomSummary`'s shape without the
      // wall B clause, the field `requiredFieldsFor("linear")` names.
      roomSummaryLinear:
        "{shape} · {wallA, number, ::group-off} mm · h {height, number, ::group-off} mm",
      // Drafted, not approved: `roomSummary`'s shape with a third length for the walls `wallsOf("U")` names. Only
      // numbers and separators, so the Russian is the same sentence with `мм`.
      roomSummaryU:
        "{shape} · {wallA, number, ::group-off} × {wallB, number, ::group-off} × {wallC, number, ::group-off} mm · h {height, number, ::group-off} mm",
      noPresetNotice:
        "Niciun preset gata făcut nu încape aici. Compunem una pe măsura camerei tale — durează puțin mai mult.",
      stepsLabel: "Ce este inclus, în ordinea priorității",
      role: {
        fridge: "Frigider",
        sink: "Chiuvetă",
        preparation: "Blat de lucru",
        hob: "Plită și cuptor",
        storage: "Depozitare",
      },
      // The sixth 1F row. Owner-approved wording, chosen over the short form (the Russian in `ru.json` likewise); a
      // departure from the mockup's five rows. No sentence explains *nu poate fi inclus*: the domain publishes no
      // reason (ADR 0113 decision 5).
      dishwasher: "Nișă mașină de spălat vase",
      rowLabel: "{role} · {extent}",
      rowWidth: "{millimetres, number, ::group-off}",
      storageExtent: "restul peretelui",
      status: {
        pending: "se calculează",
        placed: "inclus",
        notPlaced: "nu poate fi inclus",
      },
      rule: "Regula: pe pereți scurți păstrăm întâi chiuveta și gătitul, apoi depozitarea; ce nu poate fi inclus este scos și marcat, nu înghesuit.",
      busy: "Se compune…",
      dropped:
        "Dimensiunile pereților nu au lăsat destul spațiu pentru toate dulapurile, așa că nu am putut include: {roles}. Restul bucătăriei e compus pe măsura camerei tale.",
      failed:
        "Compunerea nu s-a putut finaliza. Întoarce-te la dimensiuni și încearcă din nou.",
      // Drafted, not approved: no frame draws a hand-off. `saveFailed` differs from `failed`: that one has no kitchen
      // behind it and sends the customer back to the dimensions, this one has the kitchen drawn and offers `retry`.
      saveFailed:
        "Bucătăria e gata, dar nu am putut-o deschide. Încearcă din nou.",
      // Drafted, not approved: the day's limit on new designs is reached. It says the limit returns tomorrow, names no
      // count and no address, and offers no retry, since the kitchen is composed and the room stays on screen.
      limitReached:
        "Astăzi nu se mai pot crea alte bucătării. Limita revine mâine, iar camera ta rămâne aici.",
      retry: "Încearcă din nou",
    },
  },
  panel: {
    close: "Închide panoul",
    done: "Gata",
    remove: "Elimină dulapul",
    headerMeta:
      "Perete {wall} · {bandLabel} · {widthMm, number, ::group-off} × {heightMm, number, ::group-off} mm",
    replaceTitleOccupied: "Înlocuiește",
    replaceTitleEmpty: "Adaugă aici un dulap",
    bandWords: {
      base: {
        one: "bază",
        many: "baze",
      },
      wall: {
        one: "suspendat",
        many: "suspendate",
      },
      column: {
        one: "coloană",
        many: "coloane",
      },
    },
    countForBody:
      "{count, plural, one {# dulap} few {# dulapuri} other {# dulapuri}} {bandWord} de {widthMm, number, ::group-off}",
    countForSlot:
      "{count, plural, one {# dulap} few {# dulapuri} other {# dulapuri}} intră în {widthMm, number, ::group-off} × {heightMm, number, ::group-off} mm",
    noOffersForBody:
      "Niciun alt dulap {bandWord} nu încape aici. Șterge dulapul actual, pentru a obține mai mult spațiu.",
    noOffersForSlot:
      "Niciun dulap din catalog nu intră în {widthMm, number, ::group-off} × {heightMm, number, ::group-off} mm. Șterge un dulap vecin ca să obții mai mult spațiu.",
    noOffersTooWide:
      "Spațiul liber are {widthMm, number, ::group-off} mm, mai mult decât cel mai lat dulap din catalog ({maxWidthMm, number, ::group-off} mm). Niciun dulap nu poate ocupa tot spațiul liber existent. O parte din spațiul liber poate rămâne goală, sau îl poți împărți adăugând un alt dulap lângă el.",
    noOffersTooNarrow:
      "Spațiul liber are {widthMm, number, ::group-off} mm, mai puțin decât cel mai îngust dulap din catalog ({minWidthMm, number, ::group-off} mm). Spațiul poate rămâne gol; se închide pe măsură ce lărgești dulapul de lângă el.",
    offerSize:
      "{widthMm, number, ::group-off} × {heightMm, number, ::group-off} mm",
    currentBadge: "Actual",
    probeUnavailable:
      "Modelul 3D se pregătește — poți alege în câteva momente.",
    readOnlyNotice:
      "Poți vedea această configurație, dar nu o poți modifica din acest browser.",
    readOnlyReason: "Doar vizualizare",
    accessCheckingNotice:
      "Se verifică dacă poți modifica această configurație. Până atunci o poți doar vedea.",
    accessCheckingReason: "Se verifică accesul",
    accessUncheckableNotice:
      "Nu am reușit să verific dacă poți modifică această configurație. Până când verificarea reușește o poți doar vizualiza — o modificare făcută acum nu s-ar salva.",
    accessUncheckableReason: "Acces neverificat",
    accessRetryLabel: "Încearcă din nou",
    saveConflictNotice:
      "Această configurație a fost modificată în altă filă sau pe alt dispozitiv, așa că modificarea ta nu a fost salvată. Reîncarcă pentru a vedea versiunea salvată — se pierde ce ai schimbat aici — sau înlocuiește cu ce vezi acum, iar cealaltă versiune se pierde.",
    saveConflictReloadLabel: "Reîncarcă versiunea salvată",
    saveConflictOverwriteLabel: "Înlocuiește cu ce vezi acum",
    readOnlyRefusedNotice:
      "Modificarea nu a fost salvată: acest browser nu poate modifica această configurație. Ce vezi pe ecran nu este salvat și se pierde dacă închizi sau reîncarci pagina. Deschide configuratorul într-o filă nouă dacă vrei să faci modificări pe care le poți salva.",
    saveFailedNotice:
      "Modificarea este aplicată pe ecran și încercăm în continuare să o salvăm. Nu o schimba și nu reîncărca pagina: o reîncărcare acum ar șterge versiunea care așteaptă să fie salvată.",
    saveStoppedNotice:
      "Salvarea s-a oprit pentru această configurație și nu va reporni singură. Ce vezi pe ecran nu este salvat și se pierde dacă închizi sau reîncarci pagina. Deschide configuratorul într-o filă nouă și reia modificările acolo.",
    // Drafted, not approved: the limit on saves paused the write; the change stays on screen and goes by itself.
    savePausedNotice:
      "Salvarea este întreruptă până la {time}. Modificările rămân pe ecran și se vor salva singure la acea oră. Nu reîncărca pagina până atunci: o reîncărcare ar șterge versiunea care așteaptă să fie salvată.",
    finishTitle: "Finisaje",
    finishApproximationNote:
      "Culoarea de pe ecran și cea din vizualizare sunt orientative — nuanța finală se alege pe mostra fizică.",
    finishPickerLabel: "Alege culoarea",
    handleTitle: "Mâner",
    handleLabels: {
      steel: "Bară inox",
      black: "Bară neagră",
      push: "Push-to-open",
    },
    // Drafted, not approved: the cabinet follows the kitchen's handle again.
    handleFollowsKitchen: "Ca restul bucătăriei",
    widthTitle: "Lățime",
    widthValue: "{widthMm, number, ::group-off} mm",
    widthStepLabels: {
      narrower: "−50 mm",
      wider: "+50 mm",
    },
    widthStepAriaLabels: {
      narrower: "Micșorează lățimea cu 50 mm",
      wider: "Mărește lățimea cu 50 mm",
    },
    widthStepNote:
      "Lățimea se schimbă din 50 în 50 mm, mutând latura dulapului din contul spațiului liber alăturat — întâi spre dreapta, apoi spre stânga. Când un buton este gri, sub el scrie de ce.",
    // The mirrored sentence for a right-hand room, otherwise word for word.
    widthStepNoteRight:
      "Lățimea se schimbă din 50 în 50 mm, mutând latura dulapului din contul spațiului liber alăturat — întâi spre stânga, apoi spre dreapta. Când un buton este gri, sub el scrie de ce.",
    widthChoiceNote:
      "Coloana e formată din lățimile afișate, așa că alegi una dintre ele în loc să reglezi din 50 în 50 mm. Alegerea schimbă lățimea întregii coloane, nu doar a acestui dulap.",
    structuralTitle: "Dulap structural",
    structuralReasons: {
      corner:
        "Dulapul din colț nu poate fi înlocuit, șters sau redimensionat. Alege un dulap de lângă el.",
    },
    finishFollowsKitchen: "Preia culoarea bucătăriei",
  },
  price: {
    startingPrefix: "De la",
    amountWithCurrency: "{amount} MDL",
    overflowingTotalWarning:
      "Prețul include și dulapurile ce depășesc mărimea peretelui și necesită ajustări",
    emptyKitchenPrompt:
      "Pentru a afișa un preț estimativ adaugă-ți cel puțin un dulap din catalog",
  },
  priceBreakdown: {
    title: "De ce acest preț?",
    disclaimer:
      "Prețul afișat este estimativ. Nu include transport, blat sau electrocasnice — suma finală se stabilește după măsurare.",
    note: "Pretul afișat este estimativ. Nu reprezintă o ofertă comercială finală. Oferta comercială finală se stabilește doar după măsurarile exacte.",
    close: "Închide",
    placementLabel: "{bodyLabel} {widthMm, number, ::group-off}",
    groupHeading: "Perete {wall} · {bandWord}",
    bandHeadings: {
      base: "bază",
      wall: "suspendate",
      column: "coloane",
    },
    wholeKitchenLabel: "{categoryWord} · {tierName}",
    wholeKitchenCategories: {
      accessory: "Accesorii",
      hardware: "Feronerie",
      material: "Material",
    },
    included: "inclus",
    notIncluded: "nu este inclus",
    // Drafted, approved as drafted by the owner (2026-11-11): the Romanian was the agent's draft of the M10 copy (plan M10, wave T1), pending the owner's
    // approval of the M10 Romanian copy as drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095
    // decision 2, and is never pinned here.
    // the depth line of the price breakdown (frame C3); the percentage is the published rule's value.
    depthLine:
      "Adâncime {cabinetDepthMm, number, ::group-off} mm · adaos {percent} %",
    depthLineScope: "dulapurile care se adâncesc",
  },
  // Frames 3A and 3B as written; the room line gives millimetres where the frame draws metres (ADR 0126).
  review: {
    title: "Verifică designul",
    roundedUpNote: "Preț de pornire, rotunjit în sus.",
    bodyCount:
      "{bodyCount, plural, one {# dulap} few {# dulapuri} other {# dulapuri}}",
    roomLine: {
      linear: "{shape} · {wallA, number, ::group-off} mm · {bodies}",
      L: "{shape} · {wallA, number, ::group-off} × {wallB, number, ::group-off} mm · {corner} · {bodies}",
      U: "{shape} · {wallA, number, ::group-off} × {wallB, number, ::group-off} × {wallC, number, ::group-off} mm · {bodies}",
      cornerLeft: "cot la stânga",
      cornerRight: "cot la dreapta",
    },
    refusalReasons: {
      PRICING_FAILED:
        "Nu am putut calcula prețul acestei bucătării, așa că oferta nu poate fi cerută acum.",
      NO_CABINET:
        "Adaugă cel puțin un dulap în bucătărie înainte să ceri oferta.",
      BODIES_PAST_WALL:
        "Unele dulapuri depășesc lungimea peretelui. Modifică lățimile sau elimină un dulap înainte să ceri oferta.",
    },
  },
  reviewScreen: {
    callToAction: "Cere oferta",
    editGroup: "Editează",
    changeSettings: "Schimbă",
    view3d: "Vezi în 3D",
    saving:
      "Se salvează modificările tale. Poți cere oferta imediat ce salvarea se termină.",
    conflict:
      "Bucătăria a fost modificată în altă filă sau pe alt dispozitiv, așa că modificarea ta nu a fost salvată. Alege în editor ce versiune păstrezi, apoi cere oferta.",
    openEditor: "Deschide editorul",
    topBarTitle: "Verificare",
  },
  globalSettings: {
    open: "Setări globale",
    title: "Setări pentru toată bucătăria",
    appliesTo:
      "Se aplică {bodyCount, plural, one {singurului dulap din bucătărie} few {tuturor celor # dulapuri} other {tuturor celor # dulapuri}}. Nu se setează pentru fiecare dulap în parte.",
    groupHeadings: {
      material: "Materialul dulapului și al fronturilor",
      hardware: "Feronerie",
    },
    groupAnchors: {
      material: "Față de materialul inclus",
      hardware: "Față de feroneria inclusă",
    },
    tierDelta: "de la {addedAmount}",
    materialWarning: "Schimbarea materialului recalculează întreaga estimare.",
    depthHeading: "Adâncimea dulapurilor",
    depthOption: "{cabinetDepthMm, number, ::group-off} mm",
    depthWarning:
      "Schimbarea adâncimii blatului reconstruiește toate dulapurile și schimbă prețul acestora.",
    // Drafted, approved as drafted by the owner (2026-11-11): the Romanian was the agent's draft of the M10 copy (plan M10, wave T1), pending the owner's
    // approval of the M10 Romanian copy as drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095
    // decision 2, and is never pinned here.
    // `depthNotePriced` is the sentence the depth control shows (frame C3S); it replaced `depthNote`, retired by wave T2.
    // `kitchenHandle*` is the whole-kitchen handle row (frame C2); its options are `panel.handleLabels`.
    depthNotePriced:
      "{percent, plural, =0 {Adâncimea de {cabinetDepthMm, number, ::group-off} mm nu schimbă prețul.} other {Adâncimea de {cabinetDepthMm, number, ::group-off} mm scumpește dulapurile care se adâncesc cu # %.}}",
    // Drafted, approved as drafted by the owner (2026-11-11): the agent's draft of the one line a whole-kitchen group shows when the editor has no price
    // book (plan M10, wave T4; Q3 split, R-b; OQ-11g). It carries no figure and no option. The Russian is an agent draft.
    pricesUnavailable: "Prețurile nu pot fi afișate acum",
    kitchenHandleHeading: "Mânere",
    kitchenHandleHint:
      "Se pune pe toate dulapurile care au mâner. Mânerul unui singur dulap îl poți schimba apoi din editorul lui.",
    colourHeading: "Culoarea bucătăriei",
    colourNote:
      "Culoarea nu schimbă prețul bucătăriei. Dulapurile cu o culoare individuală la modificarea culorii pentru întreagă bucătărie își păstrează culoarea.",
    colourWarning:
      "Fiecare material are propriile culori, așa că la schimbarea materialului culoarea bucătăriei preia culoarea implicită a materialului nou.",
    apply: "Aplică",
    cancel: "Renunță",
    materialResetConfirm: {
      title: "Culorile alese se vor pierde",
      body: "Ai ales alte culori pentru {chosenCount, plural, one {# dulap} few {# dulapuri} other {# dulapuri}}. Fiecare material are propriile culori disponibile, iar la modificarea lui e setată culoarea implicită a materialului nou.",
      globalBody:
        "Ai ales o culoare pentru toată bucătăria. Fiecare material are propriile culori disponibile, iar la modificarea lui e setată culoarea implicită a materialului nou.",
      confirm: "Schimbă materialul",
      back: "Păstrează culorile",
    },
    applyRefused:
      "Nu am putut aplica „{settingName}”: {reason} Nimic nu a fost schimbat.",
    pillMaterial: "{tierName}",
    pillColourValue: "{colourValue}",
    pillHardware: "{categoryWord} {tierName}",
    pillDepth: "Adâncime {cabinetDepthMm, number, ::group-off}",
    pillNameAllSettings: "{openLabel}: {settings}",
    pillNameJoin: ", ",
  },
  webglUnavailable: {
    titleMobile: "Dispozitivul acesta nu poate afișa 3D",
    titleDesktop: "Browserul acesta nu poate afișa 3D",
    bodyMobile:
      "Configurarea se face direct în model, așa că nu putem continua fără 3D. Deschide configuratorul pe alt telefon sau pe calculator — sau lasă-ne datele și îl configurăm împreună.",
    bodyDesktop:
      "Configurarea se face direct în model, așa că nu putem continua fără 3D. Încearcă alt browser sau activează accelerarea grafică — ori lasă-ne datele și îl configurăm împreună.",
    contactLink: "Vreau să mă contactați",
    noFakePreview:
      "Nu afișăm o previzualizare statică falsă: fără 3D nu există configurare reală, deci nici preț.",
  },
  designLoadError: {
    title: "Nu am putut deschide acest link",
    bodyNotFound:
      "Linkul acesta nu mai corespunde niciunei configurații salvate. Posibil că a fost ștearsă sau linkul este invalid.",
    bodyInvalid:
      "Linkul acesta nu poate întoarce nici o configurare validă. Ne pare rău.",
    // Drafted, approved as drafted (ADR 0113); the owner may reword later.
    bodyUnavailable:
      "Această configurație nu este disponibilă în acest browser. Se deschide doar în browserul în care a fost creată.",
    startOver: "Începe o configurare nouă",
    // Drafted, not approved: the sentence of the page a refused read is answered with, on any page the interceptor
    // counts. It names no count and no address, and tells the customer to try again soon.
    tooManyRequests:
      "Prea multe cereri într-un timp scurt. Încearcă din nou peste puțin timp.",
    // Drafted, not approved: the label of the one link on that page, the same words as the share control's own.
    tryAgain: "Încearcă din nou",
    // Approved by the owner, 2026-10-20 (relayed; O25), as drafted: the sentence a signed-in client reads in place of the
    // reason. The Russian twin was approved in the same ruling.
    bodyClient:
      "Bucătăria nu este disponibilă. Poate a fost ștearsă sau ascunsă, sau a fost creată în alt browser fără cont.",
  },
  // Drafted, approved as drafted (ADR 0113); the owner may reword later.
  share: {
    title: "Link de vizualizare",
    description:
      "Oricine are linkul poate vedea designul, dar nu îl poate modifica.",
    create: "Creează link",
    reissue: "Creează un link nou",
    active: "Un link de vizualizare este activ.",
    reissueWarning: "Linkul vechi nu va mai funcționa.",
    shownOnce: "Copiază linkul acum — nu îl vom mai putea afișa.",
    copy: "Copiază",
    copied: "Copiat",
    revoke: "Dezactivează linkul",
    revoked: "Linkul a fost dezactivat.",
    error: "Nu am putut actualiza linkul. Încearcă din nou.",
    // No other approved label to borrow for the retry after a failed status read, so it has its own.
    retry: "Încearcă din nou",
  },
  // Frames 4A to 4C's wording as drawn, drafted under Q10 wherever no frame writes one (the no-design variants, the
  // e-mail input, the field errors but the two frame 4B writes, the outcomes, the unavailable sentence); none approved.
  // No response time (Q26): the frame's phone hint is not carried. `consent` and `consentProvisionalMarker` are a SLOT
  // (Q7 (b)): provisional until the owner supplies the privacy text, carried here as the lock carries a drafted leaf.
  // `outcomes.designNotCurrent` asks for a second look and does not say the design changed (criterion 13).
  contact: {
    topBarTitle: "Contact",
    heading: "Unde îți trimitem oferta?",
    subheading:
      "Design-ul tău se atașează automat. Un consultant îl verifică și revine cu prețul final.",
    headingNoDesign: "Cum te putem contacta?",
    subheadingNoDesign:
      "Spune-ne cum putem să te contactăm, iar un consultant revine la tine ca să configurăm bucătăria împreună.",
    nameLabel: "Nume",
    namePlaceholder: "Numele tău",
    phoneLabel: "Telefon",
    phonePlaceholder: "0__ ___ ___",
    localityLabel: "Oraș sau localitate",
    localityPlaceholder: "Chișinău",
    emailLabel: "Adresa de e-mail",
    emailPlaceholder: "nume@exemplu.md",
    channelLabel: "Cum preferi să fii contactat?",
    channels: {
      phone: "Telefon",
      whatsapp: "WhatsApp",
      // The frame's chip hyphen is U+2011, so the word cannot wrap at it.
      email: "E\u2011mail",
    },
    consent: "Sunt de acord cu prelucrarea datelor pentru a primi oferta.",
    consentProvisionalMarker: "Text provizoriu",
    fillNotice: "Completăm datele care lipsesc în profilul contului {email}.",
    callToAction: "Trimite cererea",
    sending: "Se trimite…",
    sendingLine: "Nu închide pagina — atașăm design-ul la cerere.",
    sendingLineNoDesign: "Nu închide pagina — trimitem cererea ta.",
    reviewLink: "Verifică designul",
    retry: "Încearcă din nou",
    unavailable:
      "Momentan nu putem primi cereri prin acest formular. Încearcă din nou puțin mai târziu.",
    fieldErrors: {
      REQUIRED: "Completează acest câmp.",
      TOO_LONG: "Textul este prea lung. Scurtează-l.",
      FORBIDDEN_CHARACTER:
        "Textul conține un caracter pe care nu îl putem primi. Șterge-l și încearcă din nou.",
      MALFORMED: "Adresa de e-mail pare greșită. Verific-o.",
      PHONE_MOLDOVAN_INCOMPLETE:
        "Numărul pare incomplet. Așteptăm 8 cifre după prefix.",
      PHONE_MOLDOVAN_TOO_MANY_DIGITS:
        "Numărul are prea multe cifre pentru Moldova (după prefix sunt 8). Dacă numărul nu este din Moldova, scrie-l cu + și prefixul țării, de exemplu +40 722 123 456.",
      PHONE_MOLDOVAN_SECOND_ZERO:
        "După 0 sau +373 nu poate urma încă un 0. Dacă folosești prefixul internațional, scrie + în loc de 00.",
      PHONE_INTERNATIONAL_INCOMPLETE:
        "Numărul internațional pare incomplet. Verifică dacă ai scris toate cifrele de după +.",
      PHONE_INTERNATIONAL_TOO_MANY_DIGITS:
        "Numărul internațional are prea multe cifre. Un număr are cel mult 15 cifre, cu tot cu prefixul țării.",
      PHONE_FORMAT_UNRECOGNISED:
        "Nu recunoaștem formatul numărului. Scrie-l cu 0 la început sau cu + și prefixul țării.",
      CONSENT_NOT_GIVEN:
        "Avem nevoie de acordul tău ca să putem trimite oferta.",
    },
    outcomes: {
      refused:
        "Unele câmpuri nu sunt completate corect. Verifică-le și trimite din nou.",
      conflict:
        "Cererea nu a putut fi înregistrată în forma ei de acum. Trimite-o încă o dată.",
      designNotCurrent:
        "Înainte să trimitem cererea, verifică din nou designul.",
      limited:
        "Prea multe cereri într-un timp scurt. Poți trimite din nou după ora {time}.",
      limitedTomorrow:
        "Din păcate, ai încercat să generezi o bucătărie de prea multe ori într-un timp scurt. Te încurajăm să revii mâine, după ora {time}.",
    },
  },
  // Frames 5A and 5B's wording as drawn where the frame's sentence is true, drafted where it is not (Q10 (a)); none
  // approved, and the owner reads five groups: the saved sentence (`din acest browser`, not `pe telefon`: ADR 0114 B7),
  // the channel lines (`channelLine`'s phone and e-mail arms, `channelLineWithoutValue` shown after a reload), 5B's
  // kept sentences and box title (Q18: kept while the page is open), `retryAutomatically`, `noRequest` and `notShown`.
  // No response time (Q8, Q26), no e-mailed link (Q11, Q43); the shop's number is in no leaf, it is `shop-phone.ts`'s.
  // `nextStepsProvisionalMarker` and the three `nextStep*` leaves are a SLOT (Q9): provisional until the owner confirms
  // them line by line, carried here as the lock carries a drafted leaf.
  submissionResult: {
    topBarTitle: "Cerere trimisă",
    sentHeading: "Cererea a plecat",
    referenceLabel: "Număr cerere",
    copy: "Copiază",
    copied: "Copiat",
    // Drafted, not approved (provisional until the owner reads them): the done page's card holding the customer's own
    // design address, and its note that the address opens the design for editing in this browser only.
    designLinkLabel: "Linkul designului tău",
    designLinkNote:
      "Linkul deschide designul pentru editare doar în acest browser.",
    channelLine:
      "{channel, select, phone {Te sunăm la {contact}.} whatsapp {Te sunăm pe WhatsApp la {contact}.} other {Îți scriem la {contact}.}}",
    channelLineWithoutValue:
      "Te contactăm pe canalul ales, la datele pe care le-ai completat în cerere.",
    savedSentence:
      "Design-ul este salvat — îl poți redeschide oricând din acest browser.",
    nextStepsTitle: "Ce urmează",
    nextStepsProvisionalMarker: "Text provizoriu",
    nextStepVerify:
      "Un consultant verifică dacă toate corpurile intră în camera ta așa cum le-ai așezat.",
    nextStepFinalPrice: "Primești prețul final.",
    nextStepMeasure: "Dacă ești de acord, programăm măsurarea la fața locului.",
    backToDesign: "Înapoi la design",
    reviewLink: "Verifică designul",
    sendOnWhatsapp: "Trimite design-ul pe WhatsApp",
    openWhatsapp: "Deschide WhatsApp",
    // Drafted, none approved: the customer's voice to the shop (neither register), with the request and the link.
    whatsappMessageToShop:
      "Bună ziua! Designul bucătăriei mele din configuratorul Lemnaria, cererea {reference}: {link}",
    noRequest:
      "Nu avem nicio cerere trimisă pentru acest design, în forma lui de acum.",
    notShown:
      "Nu putem arăta acum starea cererii tale. Încearcă din nou puțin mai târziu.",
    // Drafted, none approved: the view of a kitchen already sent for. `{phone}` is the shop's display form.
    alreadySentHeading: "Cererea pentru această bucătărie a fost deja trimisă",
    // Drafted, not approved (provisional): re-drafted to ask for no request number, which no customer screen shows.
    alreadySentAdvice:
      "Ai greșit ceva în cerere? Sună-ne la {phone} — găsim cererea după numărul tău de telefon.",
    alreadySentChangedKitchen:
      "Dacă schimbi bucătăria, poți trimite o cerere nouă pentru ea.",
    callShop: "Sună direct la noi",
    failureHeading: "Nu am putut trimite cererea",
    failureLostConnection: "Conexiunea s-a întrerupt.",
    failureNotSent: "Cererea nu a ajuns la noi. Încearcă din nou.",
    failureKept:
      "Design-ul și datele tale rămân aici cât timp pagina este deschisă — nu ai pierdut nimic.",
    failureKeptNoDesign:
      "Datele tale rămân aici cât timp pagina este deschisă — nu ai pierdut nimic.",
    keptTitle: "Păstrat cât timp pagina este deschisă",
    keptContact: "Datele de contact completate",
    waitingForConnection: "Așteptăm conexiunea…",
    retryAutomatically:
      "Când revine conexiunea, încercăm din nou automat, cât timp pagina rămâne deschisă. Nu trebuie să introduci datele din nou.",
  },
  // Drafted, not approved: the shop's notice, whose language is the owner's to rule (Q34).
  leadNotice: {
    subject: "Cerere din configurator {reference}",
    line: "{label}: {value}",
    figure: "{label} {amount}",
    labels: {
      reference: "Referință",
      locale: "Limba clientului",
      name: "Nume",
      phone: "Telefon",
      locality: "Localitate",
      channel: "Canal preferat",
      email: "E-mail",
      room: "Cameră",
      price: "Preț",
    },
    channels: {
      phone: "Apel telefonic",
      whatsapp: "WhatsApp",
      email: "E-mail",
    },
    callbackLine: "Cerere de apel, fără bucătărie configurată.",
    emptyValue: "—",
    // Drafted, not approved: the HTML notice's words (provisional until the owner reads the preview). `kitchen.unavailable`
    // also opens the text part when no link could be made; `groupCount` takes CLDR's arms, so 0 reads "0 corpuri".
    tagline: "configurator bucătărie",
    heading: "Cerere nouă din configurator",
    kitchen: {
      button: "Vezi bucătăria în 3D",
      note: "Link de vizualizare: se deschide fără cont.",
      unavailable: "Linkul 3D nu a putut fi creat. Lista completă e mai jos.",
      linkLabel: "Bucătăria în 3D",
    },
    clientHeading: "Client",
    actions: {
      call: "Sună",
      whatsapp: "Scrie pe WhatsApp",
      email: "Scrie un e-mail",
    },
    summaryHeading: "Pe scurt",
    groupCount:
      "{heading} — {count, plural, one {# corp} few {# corpuri} other {# corpuri}}",
    appendixHeading: "Lista corpurilor (pentru verificare)",
    revisionLabel: "Revizia",
    noReply:
      "Trimis din configuratorul Lemnaria. Nu răspunde la acest e-mail — contactează clientul direct.",
    preheader: "{lead} · {name}",
    preheaderWithLocality: "{lead} · {name} · {locality}",
  },
  band: {
    base: "bază",
    wall: "suspendat",
    top: "rând de sus",
    column: "coloană",
  },
  finish: {
    pal: {
      alb: "Alb",
      "stejar-bardolino": "Stejar Bardolino Natur",
      "stejar-halifax": "Stejar Halifax Natur",
      antracit: "Antracit",
      "gri-havanna": "Gri Havanna",
      "nuc-warmia": "Nuc Warmia Maro",
    },
    veneer: {
      stejar: "Stejar",
      nuc: "Nuc",
    },
  },
  // Relocated byte for byte from `sample-price-book.ts` (ADR 0106): owner-authored, locked at the wording it shipped
  // with, so a reword is an unapproved change. The two brand tiers name no `name` leaf on purpose: *Hettich* and
  // *Blum* render from the book's own field in every locale.
  priceBook: {
    hardware: {
      standard: {
        name: "Standard",
        description: "Balamale și glisiere fără amortizare, închidere simplă.",
      },
      "soft-close": {
        description: "Balamale și glisiere cu amortizare, de la Hettich.",
      },
      premium: {
        description: "Balamale și glisiere cu amortizare, de la Blum.",
      },
    },
    material: {
      melamine: {
        name: "PAL melaminat",
        description: "Materialul standard al bucătăriei.",
      },
      "painted-mdf": {
        name: "MDF vopsit mat",
        description: "Fronturi din MDF vopsit mat, pentru toată bucătăria.",
      },
      veneer: {
        name: "Furnir natural",
        description: "Fronturi furniruite natural, pentru toată bucătăria.",
      },
    },
    accessory: {
      "sink-protective-cover": {
        name: "Protecție de aluminiu pentru dulapul chiuvetei",
        description:
          "Montată în dulapul chiuvetei, împotriva umidității și a scurgerilor.",
      },
      "dish-drying-rack": {
        name: "Uscător de vase",
        description: "Montat în dulapul suspendat deasupra chiuvetei.",
      },
    },
  },
  catalog: {
    emptySlot: "Spațiu liber",
    unknownKind: "Dulap",
    bodyLabelWithDoors:
      "{name} {doors, plural, one {# ușă} few {# uși} other {# uși}}",
    kinds: {
      base_cabinet: "Dulap bază",
      dishwasher_housing: "Nișă mașină de spălat vase",
      induction_cooktop: "Plită cu inducție",
      tall_unit: "Coloană",
      fridge_housing: "Nișă frigider integrat",
      fridge_freestanding: "Frigider",
      wall_cabinet: "Dulap suspendat",
      open_shelf_unit: "Etajeră deschisă",
      extractor_hood: "Hotă",
      corner_base_x: "Dulap bază de colț",
      corner_base_return: "Racord bază de colț",
      corner_wall_return: "Dulap suspendat de colț",
      corner_wall_return_top: "Dulap de colț {rowWord}",
    },
    entries: {
      "base-cabinet": "Dulap bază",
      "base-3drawer": "Dulap bază 3 sertare",
      "base-panbank": "Sertare pentru oale",
      "base-hob-2drawer": "Dulap plită și 2 sertare",
      "base-hob-oven": "Dulap plită și cuptor",
      "base-bottle-cargo": "Cargo îngust pentru sticle",
      "base-sink": "Dulap pentru chiuvetă",
      "base-dishwasher": "Nișă mașină de spălat vase",
      "wall-cabinet": "Dulap suspendat",
      "wall-lift": "Dulap suspendat rabatabil",
      "open-shelf": "Etajeră deschisă",
      hood: "Hotă",
      "tall-pantry": "Coloană cămară",
      "tall-oven-tower": "Coloană cuptor + microunde",
      "tall-fridge-housing": "Nișă frigider integrat",
      "fridge-free": "Frigider, liber",
    },
  },
  rejection: {
    VOID_SELECTED: "Aici nu se află niciun dulap.",
    TARGET_NOT_FOUND:
      "Selecția nu mai există. Alege din nou un dulap sau un spațiu liber.",
    INVALID_OCCURRED_AT:
      "Momentul modificării nu este valid, așa că nu am salvat nimic.",
    BODY_PROBE_UNAVAILABLE:
      "Modelul 3D nu este încă pregătit, așa că nu pot adăuga un dulap. Încearcă din nou în câteva momente.",
    ACCESSORY_NOT_DELETABLE:
      "„{label}” face parte din dulapul de sub ea și nu poate fi ștearsă separat.",
    NOT_DELETABLE:
      "„{label}” face parte din structura bucătăriei și nu poate fi șters.",
    NOT_IN_LIBRARY: "Dulapul acesta nu există în catalog.",
    NOT_INSERTABLE:
      "„{label}” face parte din configurația inițială și nu poate fi adăugat din catalog.",
    TARGET_NOT_REPLACEABLE:
      "„{label}” face parte din structura bucătăriei și nu poate fi înlocuit.",
    BAND_MISMATCH:
      "{slotBand, select, base {„{label}” este un dulap suspendat: nu are soclu și nici blat, deci nu poate sta pe podea.} other {„{label}” este un dulap de bază și nu poate fi montat pe perete. Doar coloanele pot depăși un nivel.}}",
    WIDTH_TOO_LARGE:
      "„{label}” are {requiredMm, number, ::group-off} mm lățime, iar spațiul liber are doar {availableMm, number, ::group-off} mm.",
    WIDTH_TOO_SMALL:
      "„{label}” are nevoie de cel puțin {requiredMm, number, ::group-off} mm lățime, iar spațiul liber are doar {availableMm, number, ::group-off} mm.",
    WIDTH_TOO_SMALL_UNKNOWN_FLOOR:
      "„{label}” nu poate fi adăugat: lățimea minimă din catalog nu este o valoare validă.",
    WIDTH_NOT_SUPPORTED_NO_WIDTH:
      "„{label}” nu poate fi construit la nicio lățime pe care o acceptă și dulapurile de deasupra.",
    WIDTH_NOT_SUPPORTED_COLUMN:
      "„{label}” este într-o coloană care suportă o lățime {widthsMadeClause}, iar acum are {availableMm, number, ::group-off} mm.",
    WIDTH_NOT_SUPPORTED_BODY:
      "„{label}” se face {widthsMadeClause}, iar spațiul liber are {availableMm, number, ::group-off} mm.",
    OPENING_TOO_SHORT:
      "Spațiul liber are doar {availableMm, number, ::group-off} mm înălțime; sub {minimumMm, number, ::group-off} mm nu se poate încadra un dulap.",
    HEIGHT_EXCEEDS_LEVEL:
      "„{label}” are {requiredMm, number, ::group-off} mm înălțime și nu încape pe acest nivel de {availableMm, number, ::group-off} mm. Doar coloanele pot depăși un nivel.",
    HEIGHT_TOO_LARGE:
      "„{label}” are {requiredMm, number, ::group-off} mm înălțime, iar spațiul liber are {availableMm, number, ::group-off} mm.",
    NO_SNAP_POSITION:
      "„{label}” nu poate fi adăugat la nici un nivel al acestei coloane. Verifică dacă înălțimea este corectă și dacă spațiul liber are suficientă înălțime.",
    BUILT_SIZE_MISMATCH:
      "„{label}” s-a construit la {builtMm, number, ::group-off} mm în loc de {requiredMm, number, ::group-off} mm, așa că nu l-am așezat.",
    MEASUREMENT_UNUSABLE:
      "Nu am putut măsura dulapul „{label}” după ce a fost construit, așa că nu l-am adăugat.",
    COLUMN_MISMATCH:
      "„{label}” ar ieși înafara coloanei în care a fost adăugat.",
    NOT_RESIZABLE: "„{label}” nu își poate schimba lățimea.",
    WIDTH_UNCHANGED:
      "„{label}” are deja {widthMm, number, ::group-off} mm lățime.",
    NO_EMPTY_SPACE:
      "„{label}” nu poate ajunge la {requestedMm, number, ::group-off} mm: coloana ar mai avea nevoie de {deltaMm, number, ::group-off} mm, dar {sides}.",
    COLUMN_MEMBER_NOT_RESIZABLE:
      "„{label}” nu poate fi redimensionat: în aceeași coloană există „{memberLabel}”, care nu își poate schimba lățimea.",
    RESIZE_OPENS_GAP: "„{label}” nu poate fi redimensionat aici: {sides}.",
    COLUMN_KEY_COLLISION:
      "„{label}” nu poate ajunge la {requestedMm, number, ::group-off} mm: {sides}.",
    COLUMN_HOOD_FLOOR:
      "„{label}” nu poate coborî la {requestedMm, number, ::group-off} mm: hota de deasupra are {hoodWidthMm, number, ::group-off} mm.",
    NON_INTEGER_MILLIMETRES:
      "Dimensiunea calculată ({field}: {valueMm} mm) nu este un număr întreg de milimetri.",
    FINISH_NOT_SUPPORTED:
      "„{label}” nu are uși, deci nu i se poate schimba finisajul.",
    FINISH_NOT_OFFERED:
      "Culoarea selectată nu e disponibilă pentru materialul ales. Alege din culorile disponibile sau schimbă materialul.",
    HANDLE_NOT_SUPPORTED: "„{label}” nu are mânere.",
    UNKNOWN_MATERIAL_TIER:
      "Materialul ales nu mai este disponibil. Alege altă variantă.",
    UNKNOWN_HARDWARE_TIER:
      "Feroneria aleasă nu mai este disponibilă. Alege altă variantă.",
    UNKNOWN_HANDLE: "Acest tip de mâner nu există.",
    UNKNOWN_CABINET_DEPTH:
      "Adâncimea aleasă nu este disponibilă. Alege una dintre adâncimile oferite.",
    parts: {
      emptySpaceSide:
        "{sideReason, selectordinal, =0 {în dreapta nu este spațiu liber} =1 {în dreapta spațiul liber este insuficient} =2 {în dreapta s-ar obține un spațiu liber peste alte dulapuri} =3 {în dreapta dulapul nu se încadrează în acestă coloană} =4 {în stânga nu este spațiu liber} =5 {în stânga spațiul liber este insuficient} =6 {în stânga s-ar obține un spațiu liber peste alte dulapuri} other {în stânga dulapul nu se încadrează în acestă coloană}}",
      sidesJoin: ", iar ",
      widthsMadeBetween:
        "între {minMm, number, ::group-off} și {maxMm, number, ::group-off} mm",
      widthsMadeAt: "la {minMm, number, ::group-off} mm",
      widthsMadeList: "doar în {sizes} mm",
      widthsJoin: " sau ",
    },
    DEPENDENT_MEMBER_NOT_REBUILDABLE:
      "„{label}” nu poate fi adăugat aici: „{memberLabel}”, care stă deasupra, nu poate fi reconstruit la adâncimea coloanei.",
  },
  // The account screens' wording, approved by the owner as drafted on 2026-10-20 (ADR 0113 decision 2): Lot 2's (relayed;
  // open questions O27 and O25) and Lot 1's, including `privacyNotice` (answered by the owner directly). The Russian was
  // approved in the same rulings; it is never pinned by literal (ADR 0095 decision 2, layer 4).
  accountMail: {
    noReply: "Trimis din configuratorul Lemnaria. Nu răspunde la acest e-mail.",
    linkFallback:
      "Dacă butonul nu se deschide, copiază această adresă în browser:",
    confirmEmail: {
      subject: "Confirmă adresa de e-mail pentru contul Lemnaria",
      intro:
        "Ai creat un cont Lemnaria. Deschide link-ul de mai jos și introdu parola contului ca să confirmi adresa de e-mail.",
      action: "Confirmă adresa",
      note: "Link-ul se poate folosi o singură dată. Dacă nu ai creat tu contul, ignoră acest mesaj.",
    },
    alreadyRegistered: {
      subject: "Ai deja un cont Lemnaria",
      intro:
        "Cineva a încercat să creeze un cont Lemnaria cu această adresă, dar ea are deja un cont. Poți intra în cont; dacă ai uitat parola, o poți reseta de acolo.",
      action: "Intră în cont",
      note: "Dacă nu ai încercat tu, nu trebuie să faci nimic.",
    },
    resetPassword: {
      subject: "Resetează parola contului Lemnaria",
      intro:
        "Am primit o cerere de resetare a parolei. Deschide link-ul de mai jos și alege o parolă nouă.",
      action: "Alege o parolă nouă",
      note: "Link-ul se poate folosi o singură dată. Dacă nu ai cerut tu resetarea, ignoră acest mesaj: parola ta nu s-a schimbat.",
    },
    passwordChanged: {
      subject: "Parola contului Lemnaria a fost schimbată",
      intro:
        "Parola contului tău a fost schimbată, iar sesiunile deschise au fost închise.",
      note: "Dacă nu ai făcut tu schimbarea, resetează imediat parola din pagina de autentificare.",
    },
    emailChange: {
      subject: "Confirmă noua adresă de e-mail a contului Lemnaria",
      intro:
        "Ai cerut ca această adresă să devină adresa contului tău Lemnaria. Deschide link-ul de mai jos ca să confirmi schimbarea.",
      action: "Confirmă adresa nouă",
      note: "Link-ul se poate folosi o singură dată. După confirmare vei intra în cont cu noua adresă, iar sesiunile deschise pe toate dispozitivele se închid. Dacă nu ai cerut tu schimbarea, ignoră acest mesaj: adresa contului nu se schimbă.",
    },
    emailChangeAddressInUse: {
      subject: "Această adresă are deja un cont Lemnaria",
      intro:
        "Cineva a cerut ca un alt cont Lemnaria să folosească această adresă, dar ea are deja un cont. Poți intra în cont; dacă ai uitat parola, o poți reseta de acolo.",
      action: "Intră în cont",
      note: "Dacă nu ai nicio legătură cu această cerere, nu trebuie să faci nimic: contul tău nu s-a schimbat.",
    },
    emailChanged: {
      subject: "Adresa contului Lemnaria s-a schimbat",
      intro:
        "Adresa de e-mail a contului tău Lemnaria a fost schimbată, iar sesiunile deschise au fost închise. De acum contul nu mai folosește această adresă. Dacă nu ai făcut tu schimbarea, o poți anula cu link-ul de mai jos, alegând o parolă nouă.",
      action: "Anulează schimbarea",
      note: "Link-ul se poate folosi o singură dată și expiră. După anulare, adresa contului redevine aceasta, parola se schimbă, iar sesiunile deschise se închid. Dacă schimbarea e a ta, nu trebuie să faci nimic.",
    },
    // The notice to the address an account has just left by an undo (2026-10-20, S13d security review; drafted by the
    // agent, pre-approved as drafted by the owner, O28b, ADR 0113 decision 2). It names no remedy: a reset there
    // would reach no account, since the address is neither held nor reserved after the revert.
    emailChangeReverted: {
      subject: "Contul Lemnaria a revenit la adresa anterioară",
      intro:
        "Adresa unui cont Lemnaria, care folosea această adresă, a fost schimbată înapoi la cea anterioară, la cererea proprietarului contului, prin link-ul de anulare.",
      note: "Contul nu mai folosește această adresă. Nu trebuie să faci nimic.",
    },
    emailChangeRequested: {
      subject: "Cineva a cerut schimbarea adresei contului Lemnaria",
      intro:
        "Cineva a cerut ca adresa contului tău Lemnaria să devină {address}. Dacă ai fost tu, nu trebuie să faci nimic.",
      action: "Resetează parola",
      note: "Dacă nu ai fost tu, resetează parola cu link-ul de mai sus: o resetare anulează schimbarea cât timp ea nu a fost confirmată. Dacă schimbarea a fost deja confirmată, îți trimitem un al doilea mesaj, cu un link prin care o poți anula.",
    },
  },
  accountForm: {
    emailLabel: "E-mail",
    emailPlaceholder: "nume@exemplu.md",
    passwordLabel: "Parolă",
    newPasswordLabel: "Parolă nouă",
    passwordHint:
      "Cel puțin {min, number} caractere. Poți folosi o frază; spațiile sunt permise.",
    passwordCount: "{count, number} / {min, number}",
    showPassword: "Arată",
    hidePassword: "Ascunde",
    showPasswordName: "Arată parola",
    hidePasswordName: "Ascunde parola",
    fieldSummary:
      "{count, plural, one {Verifică câmpul marcat.} few {Verifică cele # câmpuri marcate.} other {Verifică cele # câmpuri marcate.}}",
    rateLimitedMinutes:
      "<strong>Prea multe încercări.</strong> Încearcă din nou peste {minutes, number} min.",
    rateLimitedAt:
      "<strong>Prea multe încercări.</strong> Încearcă din nou după ora {time}.",
    rateLimitedTomorrowAt:
      "<strong>Prea multe încercări.</strong> Încearcă din nou mâine, după ora {time}.",
    rateLimitedFallback:
      "<strong>Prea multe încercări.</strong> Încearcă din nou puțin mai târziu.",
    rateLimitedCountdown:
      "<strong>Prea multe încercări.</strong> Încearcă din nou peste {minutes, number}:{seconds}",
    rateLimitedReady: "Poți încerca din nou.",
    unavailableTitle: "Serviciul nu este disponibil acum",
    unavailableBody: "Nu am schimbat nimic. Încearcă din nou în câteva minute.",
    retry: "Încearcă din nou",
    requestFailedTitle: "Cererea nu a putut fi trimisă",
    requestFailedBody: "Reîncarcă pagina și încearcă din nou.",
    requestFailedTokenBody:
      "Deschide din nou link-ul din e-mail și încearcă din nou.",
    reloadPage: "Reîncarcă pagina",
    offlineTitle: "Conexiunea s-a întrerupt",
    offlineBody: "Nu ai pierdut nimic din ce ai scris.",
    challengeLoading: "Se verifică dacă ești om…",
    challengeFailed: "Verificarea anti-robot nu a reușit. Încearcă din nou.",
    challengeUnavailable:
      "Verificarea nu se poate încărca acum. Încearcă din nou mai târziu.",
    challengeWaiting: "Butonul se activează după verificarea de securitate.",
    checkInboxHelpTitle: "Nu a ajuns e-mailul?",
    checkInboxSpam: "Verifică folderul Spam sau Promoții.",
    checkInboxNewest:
      "Folosește cel mai recent e-mail: un link nou îl anulează pe cel vechi.",
  },
  accountFieldErrors: {
    emailRequired: "Scrie adresa de e-mail.",
    emailMalformed:
      "Adresa nu pare corectă. Verifică „@” și domeniul (ex.: nume@exemplu.md).",
    emailTooLong: "Adresa este prea lungă.",
    emailForbiddenCharacter: "Adresa conține caractere care nu sunt permise.",
    passwordTooShort:
      "Parola trebuie să aibă cel puțin {min, number} caractere.",
    passwordTooLong: "Parola poate avea cel mult {max, number} de caractere.",
    passwordIsEmail: "Parola nu poate fi adresa ta de e-mail.",
    passwordBreached:
      "Această parolă apare în scurgeri de date publice, așa că nu e sigură. Alege alta — de exemplu o frază din câteva cuvinte.",
    passwordNotText: "Parola nu a putut fi citită. Scrie-o din nou.",
    passwordRequired: "Scrie parola.",
    phoneMoldovanIncomplete:
      "Numărul pare incomplet. Un număr din Moldova are 9 cifre (ex.: 069 123 456).",
    phoneMoldovanTooManyDigits: "Numărul are prea multe cifre.",
    phoneMoldovanSecondZero: "După 0 urmează codul operatorului, nu încă un 0.",
    phoneInternationalIncomplete: "Numărul internațional pare incomplet.",
    phoneInternationalTooManyDigits:
      "Numărul internațional are prea multe cifre.",
    phoneFormatUnrecognised:
      "Nu recunoaștem formatul. Scrie numărul cu prefixul țării (ex.: +373 69 123 456).",
    phoneTooLong: "Numărul este prea lung.",
    phoneForbiddenCharacter: "Numărul conține caractere care nu sunt permise.",
    nameTooLong: "Numele este prea lung.",
    nameForbiddenCharacter: "Numele conține caractere care nu sunt permise.",
    addressTooLong: "Adresa este prea lungă.",
    addressForbiddenCharacter: "Adresa conține caractere care nu sunt permise.",
    noteRequired: "Scrie ceva în notă înainte să o salvezi.",
    noteNotText: "Nota nu a putut fi citită ca text. Scrie-o din nou.",
    noteTooLong:
      "Nota poate avea cel mult {max, number, ::group-off} de caractere.",
    noteForbiddenCharacter:
      "Nota conține un caracter care nu se poate salva: o tabulare, un retur de car, un caracter de control sau un marcaj invizibil de direcție. Rândurile noi sunt permise. Scoate caracterul și încearcă din nou.",
    noteNotJudged:
      "Nota nu a putut fi salvată din cauza unei neconcordanțe a aplicației. Încearcă din nou; dacă se repetă, anunță un administrator.",
    statusRequired: "Alege un status.",
    statusNotText: "Statusul nu a putut fi citit. Alege-l din nou.",
    statusNotInList: "Statusul ales nu este în listă. Alege altul.",
  },
  accountShell: {
    backToConfigurator: "Înapoi la configurator",
    localeMenu: "Limba",
  },
  accountForgot: {
    metaTitle: "Parolă uitată — {brand}",
    headerTitle: "Parolă uitată",
    title: "Ai uitat parola?",
    body: "Scrie adresa contului. Îți trimitem un link pentru o parolă nouă.",
    submit: "Trimite link-ul de resetare",
    submitting: "Se trimite…",
    remembered: "Ți-ai amintit?",
    logIn: "Intră în cont",
    sentTitle: "Verifică-ți e-mailul",
    sentBody:
      "Dacă există un cont confirmat cu această adresă, ți-am trimis un link pentru o parolă nouă. Link-ul este valabil 30 de minute.",
  },
  accountRegister: {
    metaTitle: "Cont nou — {brand}",
    headerTitle: "Cont nou",
    title: "Creează un cont",
    body: "Cu un cont îți deschizi bucătăriile de pe orice dispozitiv.",
    phoneLabel: "Telefon (opțional, neverificat)",
    phonePlaceholder: "069 123 456",
    phoneHint:
      "Îl folosim doar ca să te putem suna despre oferta ta. Nu îl verificăm prin SMS.",
    legal:
      "Contul este un contract pentru serviciu; vezi cum folosim datele în <notice>Nota de confidențialitate</notice>. Personalul Lemnaria poate vedea bucătăriile salvate în cont.",
    noticeNewTab: "(se deschide într-o filă nouă)",
    submit: "Creează contul",
    submitting: "Se creează…",
    haveAccount: "Ai deja cont?",
    logIn: "Intră în cont",
  },
  accountCheckInbox: {
    headerTitle: "Verifică e-mailul",
    title: "Verifică-ți e-mailul",
    body: "Dacă datele sunt corecte, ți-am trimis un e-mail la <strong>{email}</strong>. Deschide link-ul din el și introdu parola ca să confirmi adresa.",
    validity: "Link-ul este valabil 24 de ore.",
    retryOrLogIn:
      "Poți încerca din nou înregistrarea cu aceeași adresă, sau <link>intră în cont</link> dacă ai confirmat deja.",
    wrongAddress: "Am greșit adresa",
  },
  accountLogin: {
    metaTitle: "Intră în cont — {brand}",
    headerTitle: "Intră în cont",
    title: "Intră în cont",
    submit: "Intră în cont",
    submitting: "Se verifică…",
    forgot: "Ai uitat parola?",
    noAccount: "Nu ai cont?",
    createOne: "Creează unul",
    invalidCredentials:
      "E-mailul sau parola nu se potrivesc. Dacă datele sunt corecte, verifică-ți e-mailul: s-ar putea să trebuiască întâi să confirmi adresa.",
    sessionExpired:
      "Sesiunea ta a expirat. Intră din nou în cont ca să continui.",
    signedOutEverywhere: "Te-am deconectat de pe toate dispozitivele.",
    passwordMaybeChanged:
      "Dacă ți-ai schimbat parola, autentifică-te cu parola nouă.",
  },
  accountVerify: {
    metaTitle: "Confirmă adresa — {brand}",
    headerTitle: "Confirmă adresa",
    title: "Confirmă adresa de e-mail",
    lead: "Introdu parola pe care ai ales-o la crearea contului.",
    submit: "Confirmă și intră în cont",
    submitting: "Se confirmă…",
    invalidLink:
      "Link-ul sau parola nu sunt valabile. Verifică parola și folosește cel mai recent e-mail primit de la noi. Dacă ai confirmat deja adresa, <link>intră în cont</link>.",
    confirmedTitle: "Adresa este confirmată",
    confirmedBody: "Te-am conectat. Te ducem înapoi la configurator…",
  },
  accountReset: {
    metaTitle: "Parolă nouă — {brand}",
    headerTitle: "Parolă nouă",
    title: "Alege o parolă nouă",
    body: "O vei folosi de acum ca să intri în cont.",
    submit: "Salvează parola nouă",
    submitting: "Se salvează…",
    changedTitle: "Parola a fost schimbată",
    changedBody:
      "Te-am deconectat de pe toate dispozitivele, pentru siguranță. Intră în cont cu parola nouă.",
    logIn: "Intră în cont",
    linkInvalidTitle: "Link-ul nu mai este valabil",
    linkInvalidBody:
      "A expirat, a fost folosit sau a fost înlocuit de unul mai nou.",
    requestNewLink: "Cere un link nou",
  },
  accountNotFound: {
    title: "Pagina nu există",
    body: "Adresa nu duce la nicio pagină din cont.",
  },
  accountForbidden: {
    title: "Nu ai acces la această pagină",
    body: "Contul cu care ești conectat nu poate deschide această pagină.",
  },
  accountControl: {
    signIn: "Intră în cont",
    menuName: "Contul meu",
    signedInAs: "Conectat ca",
    myKitchens: "Bucătăriile mele",
    profile: "Profil",
    // The staff menu row that leaves the configurator for the staff area (plan P-L3-9). Reworded by the owner on
    // 2026-11-14 (M12 item 4) to "Panoul de administrare" and moved last: owner-given wording, so approved. It is no longer
    // the words of `staffShell.areaName`, which keeps "Zona personalului" (approved as drafted, O-L3-7, 2026-10-20). The
    // Russian "Панель администрирования" is an agent's draft the owner has not read.
    staffArea: "Panoul de administrare",
    close: "Închide",
    signOutHere: "Ieși din cont",
    signOutEverywhere: "Ieși de pe toate dispozitivele",
    signedOutToast: "Ai ieșit din cont.",
    signOutFailed: "Nu am putut încheia sesiunea. Încearcă din nou.",
  },
  logoutEverywhere: {
    title: "Ieși de pe toate dispozitivele?",
    description: "Te deconectăm de pe toate dispozitivele, inclusiv acesta.",
    confirm: "Ieși peste tot",
    busy: "Se deconectează…",
    cancel: "Anulează",
    unavailable:
      "Nu am putut închide sesiunile. Nu am schimbat nimic. Încearcă din nou.",
  },
  sessionExpiredSheet: {
    title: "Sesiunea a expirat",
    body: "Intră din nou în cont ca să poți salva. Bucătăria rămâne deschisă aici.",
    returnNote:
      "După ce intri, te ducem înapoi la bucătărie. Modificările nesalvate nu se păstrează.",
    signIn: "Intră în cont",
    later: "Mai târziu",
  },
  // The card Step 1 shows once to a visitor who has just left an edited editor (Lot 2 frame A16B / DA16B, re-triggered
  // under autosave; plan M8B Lot 2 section 14.2, U15-4 and U15-5). Drafted by the agent and approved as drafted by the
  // owner on 2026-10-20 (relayed; O28a, O28b; ADR 0113 decision 2). The title and the buttons are the frame's own
  // wording. It says the kitchen is kept in this browser and can be attached to an account; it never says the kitchen is
  // saved in an account.
  visitorAccountCard: {
    title: "Am păstrat bucătăria.",
    body: "Bucătăria rămâne păstrată în acest browser, dar fără cont nu o poți deschide de pe alt dispozitiv. Dacă îți creezi un cont din acest browser, o poți atașa contului.",
    createAccount: "Creează cont",
    notNow: "Nu acum",
  },
  // The three kitchen-count plurals (claimDialog.question, claimDialog.claimedTitle, accountKitchens.count) put "de" in
  // `other`, so 20, 21, 99, 100, 120 and 200 read "N de bucătării" while 2 to 19 and 101 to 119 read "N bucătării" (CLDR
  // Romanian: few is 0 and n mod 100 from 2 to 19; other is n mod 100 of 0 or 20 to 99). Owner ruling 2026-10-20 (O17,
  // C30), which overrides the 2026-09-10 "without de" ruling for kitchens only and approves this wording (ADR 0113
  // decision 2). The cabinet plurals are untouched.
  claimDialog: {
    title: "Atașezi bucătăriile din acest browser?",
    question:
      "{count, plural, one {Am găsit <strong># bucătărie</strong> făcută în acest browser fără cont. O atașezi contului ca s-o deschizi de pe orice dispozitiv?} few {Am găsit <strong># bucătării</strong> făcute în acest browser fără cont. Le atașezi contului ca să le deschizi de pe orice dispozitiv?} other {Am găsit <strong># de bucătării</strong> făcute în acest browser fără cont. Le atașezi contului ca să le deschizi de pe orice dispozitiv?}}",
    warning:
      "Odată atașate, rămân în contul tău și nu pot fi mutate în alt cont. Dacă nu este dispozitivul tău, alege „Nu acum”.",
    confirm: "Atașează",
    busy: "Se atașează…",
    cancel: "Nu acum",
    claimedTitle:
      "{count, plural, =0 {Nu mai era nimic de atașat} one {<check>✓</check> # bucătărie atașată} few {<check>✓</check> # bucătării atașate} other {<check>✓</check> # de bucătării atașate}}",
    continue: "Continuă",
    openKitchens: "Deschide Bucătăriile mele",
  },
  accountKitchens: {
    metaTitle: "Bucătăriile mele — {brand}",
    title: "Bucătăriile mele",
    loading: "Se încarcă bucătăriile",
    count:
      "{count, plural, one {# bucătărie} few {# bucătării} other {# de bucătării}}",
    sortNewestFirst: "Cele mai recente întâi",
    sentBadge: "Trimisă",
    draftBadge: "Ciornă",
    modified: "Modificată {when}",
    meta: "{shape} · {walls} mm",
    open: "Deschide",
    openNamed: "Deschide {name}",
    loadMore: "Încarcă mai multe",
    loadingMore: "Se încarcă…",
    emptyTitle: "Nu ai încă nicio bucătărie salvată.",
    emptyBody: "Când salvezi una, o găsești aici, pe orice dispozitiv.",
    startKitchen: "Începe o bucătărie",
    moreActions: "Mai multe acțiuni pentru {name}",
    close: "Închide",
    cancel: "Anulează",
    menuRename: "Redenumește",
    menuDuplicate: "Duplică",
    menuShare: "Link de partajare",
    menuDelete: "Șterge",
    menuHide: "Ascunde",
    renameLabel: "Nume",
    renameRequired: "Scrie un nume.",
    renameSave: "Salvează",
    renameSaving: "Se salvează…",
    copyName: "{name} (copie)",
    copying: "Se creează copia…",
    copyCreated: "✓ Copie creată",
    copyFailed: "Nu am putut crea copia. Încearcă din nou.",
    alreadyGone: "Bucătăria nu mai este în lista ta.",
    sentMeanwhile:
      "Bucătăria a fost trimisă între timp, așa că nu se mai poate șterge. O poți ascunde.",
    notSentMeanwhile:
      "Bucătăria nu a fost trimisă, așa că nu se poate ascunde. O poți șterge.",
    deleteTitle: "Ștergi bucătăria „{name}”?",
    deleteBody:
      "O ștergem din lista ta și nu o vei mai putea deschide sau recupera.",
    deleteConfirm: "Șterge",
    deleteBusy: "Se șterge…",
    deleted: "Bucătăria a fost ștearsă.",
    hideTitle: "Ascunzi o bucătărie trimisă?",
    hideBody:
      "Ai trimis-o deja magazinului. Dacă o ascunzi, dispare din lista ta și <strong>nu o vei mai putea deschide sau edita</strong>. Nu este o ștergere: echipa Lemnaria o vede în continuare. <strong>Doar personalul magazinului o poate face din nou vizibilă.</strong> Dacă ai un link de partajare activ, se oprește.",
    hideConfirm: "Ascunde",
    hideBusy: "Se ascunde…",
    hidden: "Bucătăria a fost ascunsă.",
    shareTitle: "Link de partajare",
    shareBody:
      "Oricine are link-ul poate vedea bucătăria, fără s-o poată modifica.",
    shareLinkLabel: "Link",
    shareActive: "Link-ul este activ.",
    shareCreate: "Creează link-ul",
    shareReissue: "Creează un link nou",
    shareReissueWarning: "Link-ul vechi nu va mai funcționa.",
    shareShownOnce: "Copiază link-ul acum — nu îl vom mai putea afișa.",
    shareCopy: "Copiază link-ul",
    shareCopied: "Copiat",
    shareStop: "Oprește link-ul",
    shareStopWarning: "Cine are link-ul nu va mai putea vedea bucătăria.",
    shareStopping: "Se oprește…",
    shareStopped: "Link-ul a fost oprit.",
    shareError: "Nu am putut actualiza link-ul. Încearcă din nou.",
  },
  accountProfile: {
    metaTitle: "Profil — {brand}",
    title: "Profil",
    nameLabel: "Nume (opțional)",
    namePlaceholder: "ex.: Ana Popescu",
    addressLabel: "Adresă / localitate (opțional)",
    addressPlaceholder: "ex.: Orhei",
    phoneLabel: "Telefon (opțional, neverificat)",
    phonePlaceholder: "069 123 456",
    phoneHint:
      "Îl folosim doar ca să te putem suna despre oferta ta. Nu îl verificăm prin SMS. Îl poți șterge oricând.",
    submit: "Salvează modificările",
    submitting: "Se salvează…",
    saved: "Salvat",
    nothingToSave: "Nimic de salvat",
    privacyNotice: "Nota de confidențialitate",
    privacyNoticeNewTab: "(se deschide într-o filă nouă)",
    exportTooLarge:
      "Contul tău are prea multe bucătării pentru o singură descărcare. Nu am pregătit niciun fișier.",
  },
  accountPassword: {
    metaTitle: "Schimbă parola — {brand}",
    title: "Schimbă parola",
    currentPasswordLabel: "Parola actuală",
    newPasswordLabel: "Parola nouă",
    currentPasswordWrong: "Parola actuală nu este corectă.",
    submit: "Schimbă parola",
    submitting: "Se schimbă…",
    changedTitle: "Parola a fost schimbată",
    changedBody: "Te-am deconectat de pe celelalte dispozitive.",
    backToProfile: "Înapoi la Profil",
    changedSignInBody: "Autentifică-te din nou, cu parola nouă.",
    logIn: "Intră în cont",
  },
  accountEmailChange: {
    metaTitle: "Confirmă adresa nouă — {brand}",
    title: "Confirmă adresa nouă",
    lead: "Apasă „Confirmă” ca să folosești noua adresă pentru cont. Dacă nu ai cerut această schimbare, închide pagina.",
    confirm: "Confirmă",
    confirming: "Se confirmă…",
    changedTitle: "Adresa a fost schimbată.",
    changedBody: "Folosește noua adresă ca să intri în cont.",
    logIn: "Intră în cont",
    linkInvalidTitle: "Link-ul nu mai este valabil",
    linkInvalidBody:
      "A expirat, a fost folosit sau a fost înlocuit. Dacă ai confirmat deja adresa, intră în cont cu adresa nouă. Altfel, cere un link nou din Profil.",
    openProfile: "Deschide Profilul",
    changeControl: "Schimbă e-mailul",
    sheetTitle: "Schimbă e-mailul",
    newEmailLabel: "E-mail nou",
    passwordHint: "Ne trebuie ca să confirmăm că ești tu.",
    send: "Trimite link-ul de confirmare",
    sending: "Se trimite…",
    cancel: "Anulează",
    sentTitle: "Verifică e-mailul",
    sentBody:
      "Dacă adresa poate fi folosită, ți-am trimis un link la ea. Până confirmi, contul folosește adresa veche.",
    close: "Închide",
  },
  // The undo page the old address's `email-changed` notice links to (Lot 2 plan section 14.3.3, R-13; ADR 0172
  // Amendment H). Drafted by the agent and approved as drafted by the owner on 2026-10-20 (relayed; O28b; ADR 0113
  // decision 2). The lead warns against reusing the old password because the person who moved the account knows it; the
  // done screen says the address is restored and every session ended; the invalid-link screen offers no reset, since a
  // reset mail goes to the address the account now holds.
  //
  // `passwordUnchanged` (2026-10-20, S13d security review F1; drafted by the agent, pre-approved as drafted by the
  // owner, ADR 0113 decision 2): the field error beside the new password when it is the one the account holds now. It
  // does not catch a password an intruder set first; the owner accepted that residual.
  accountRevertEmail: {
    metaTitle: "Anulează schimbarea adresei — {brand}",
    title: "Anulează schimbarea adresei",
    lead: "Adresa contului revine la cea veche. Alege o parolă nouă, nu o refolosi pe cea veche: cine a schimbat adresa o poate cunoaște. Dacă schimbarea e a ta, închide pagina.",
    submit: "Anulează schimbarea",
    submitting: "Se anulează…",
    doneTitle: "Adresa a fost restabilită",
    doneBody:
      "Contul folosește din nou adresa veche. Te-am deconectat de pe toate dispozitivele, pentru siguranță. Intră în cont cu adresa veche și cu parola nouă.",
    logIn: "Intră în cont",
    linkInvalidTitle: "Link-ul nu mai este valabil",
    linkInvalidBody:
      "A expirat, a fost folosit sau a fost înlocuit. Dacă ai anulat deja schimbarea, intră în cont cu adresa veche și cu parola nouă.",
    passwordUnchanged:
      "Aceasta este parola pe care o are acum contul. Alege una pe care nu ai folosit-o niciodată aici.",
  },
  accountExport: {
    metaTitle: "Exportă datele mele — {brand}",
    title: "Exportă datele mele",
    // Drafted, approved as drafted by the owner (O-L3-7, relayed 2026-10-20; ADR 0174 decisions 4 and 5): the sentence
    // names what the download holds. It is the Lot 2 frame A12A's own sentence without "cererile tale către magazin", which
    // stay out; the staff notes on the person's kitchens join the file as text and date, with no staff author (O-L3-6,
    // wave L3-S9). The owner may reword later.
    lead: "Primești un fișier JSON cu profilul tău, toate bucătăriile (inclusiv cele trimise și cele ascunse) și notele personalului despre ele.",
    submit: "Descarcă datele",
    submitting: "Se pregătește…",
    preparing: "Se pregătește fișierul…",
    downloaded: "Fișierul este gata. Descărcarea a început.",
    downloadedHint: "Dacă descărcarea nu a pornit, încearcă din nou.",
    downloadAgain: "Descarcă din nou",
    backToProfile: "Înapoi la Profil",
  },
  privacyNotice: {
    metaTitle: "Notă de confidențialitate — {brand}",
    badge: "Pagină provizorie",
    title: "Notă de confidențialitate",
    placeholder:
      "Textul notei de confidențialitate nu este încă publicat. Această pagină ține locul versiunii {version}.",
  },
  // Drafted, approved as drafted by the owner (O-L3-7, relayed 2026-10-20; ADR 0174 decision 5): the staff area's frame
  // (Lot 3 frames S1A, S1B, S1D). The words are the frames' own, bar `backTo`, which makes the frame's button label ("Înapoi
  // la Bucătării clienți") follow the first page the person can open. The owner may reword later.
  staffShell: {
    areaName: "Zona personalului",
    menu: "Meniu",
    roleLabel: "Rol:",
    roleOperator: "Operator",
    roleAdministrator: "Administrator",
    navKitchens: "Bucătării clienți",
    navAudit: "Jurnal de audit",
    // Not part of the O-L3-7 approval above: the label is the v4 frame's own word (`Presete administrare.dc.html:199`), added
    // by M13 W3.
    navPresets: "Presete",
    backTo: "Înapoi la {name}",
  },
  // Drafted, approved as drafted by the owner (O-L3-7, relayed 2026-10-20; ADR 0174 decision 5): the staff kitchens list
  // (Lot 3 frames S2A to S2F and DS2A to DS2F). The words are the frames' own, bar the label of the search box, which
  // names the client (ADR 0173), the sort of "Ciorne" and "Toate", the "Fără cont" cell, the unrecognised status and
  // the empty and no-result texts the frames do not draw. The owner may reword later.
  staffKitchens: {
    title: "Bucătării clienți",
    loading: "Se încarcă bucătăriile",
    filterSegment: "Afișează",
    segmentSent: "Trimise",
    segmentDrafts: "Ciorne",
    segmentAll: "Toate",
    searchLabel: "Caută după e-mailul sau numele clientului",
    searchPlaceholder: "ex.: ana.popescu@mail.md",
    searchClear: "Șterge căutarea",
    searchTooLong:
      "Căutarea poate avea cel mult {max, number, ::group-off} de caractere.",
    searchRefused: "Căutarea conține un caracter care nu poate fi folosit.",
    statusLabel: "Status cerere",
    statusAll: "Toate stările",
    statusNew: "Nouă",
    statusContacted: "Contactat",
    statusOfferSent: "Ofertă trimisă",
    statusClosed: "Închisă",
    statusUnrecognised: "Status necunoscut",
    statusOnlyForSent: "Disponibil doar la „Trimise”",
    countSent:
      "{count, plural, one {{count, number, ::group-off} bucătărie trimisă} few {{count, number, ::group-off} bucătării trimise} other {{count, number, ::group-off} de bucătării trimise}}",
    countDrafts:
      "{count, plural, one {{count, number, ::group-off} ciornă} few {{count, number, ::group-off} ciorne} other {{count, number, ::group-off} de ciorne}}",
    countAll:
      "{count, plural, one {{count, number, ::group-off} bucătărie} few {{count, number, ::group-off} bucătării} other {{count, number, ::group-off} de bucătării}}",
    sortSent: "Cele mai recent trimise întâi",
    sortModified: "Cele mai recent modificate întâi",
    columnImage: "Imagine",
    columnKitchen: "Bucătărie",
    columnClient: "Client (profil)",
    columnPhone: "Telefon (profil)",
    columnState: "Stare",
    columnSentAt: "Trimisă la",
    columnModified: "Ultima modificare",
    columnAction: "Acțiune",
    badgeSent: "Trimisă",
    badgeDraft: "Ciornă",
    badgeHidden: "Ascunsă de client",
    noAccount: "Fără cont",
    noValue: "—",
    phoneUnverified: "neverificat",
    noPhone: "fără telefon",
    unnamedKitchen: "Bucătărie fără nume",
    sentOn: "Trimisă {date}",
    modifiedAgo: "Modificată {when}",
    open: "Deschide",
    openNamed: "Deschide {name}",
    emptySentTitle: "Nicio bucătărie trimisă încă.",
    emptySentBody: "Când un client trimite o bucătărie, o vezi aici.",
    emptyDraftsTitle: "Nicio ciornă.",
    emptyDraftsBody: "Ciornele clienților apar aici.",
    emptyAllTitle: "Nicio bucătărie încă.",
    emptyAllBody: "Bucătăriile clienților apar aici.",
    noResultsTitle: "Niciun rezultat pentru „{query}”.",
    noResultsBody: "Verifică e-mailul sau numele.",
    noResultsStatusTitle: "Nicio bucătărie cu acest status.",
    noResultsStatusBody: "Alege alt status sau arată toate stările.",
    clearStatus: "Arată toate stările",
    loadMore: "Încarcă mai multe",
    loadingMore: "Se încarcă…",
    showing:
      "Se afișează {from, number, ::group-off}–{to, number, ::group-off} din {total, number, ::group-off}",
    pagesLabel: "Pagini",
    previousPage: "Pagina anterioară",
    nextPage: "Pagina următoare",
    pageNumber: "Pagina {page, number, ::group-off}",
  },
  // Drafted, approved as drafted by the owner (O-L3-7, relayed 2026-10-20; ADR 0174 decision 5): the staff kitchen page
  // (Lot 3 frames S3A, S3B, S3C, S3H and S3I). The words are the frames' own, bar the summary headings and
  // "Varianta actuală", which tell which copy of the kitchen is on screen, and the texts of a kitchen whose document
  // this build cannot read and of a browser without WebGL. The owner may reword later.
  staffKitchen: {
    title: "Bucătăria clientului",
    loading: "Se încarcă bucătăria",
    loadingSub: "Se încarcă…",
    viewOnly: "Doar vizualizare",
    viewLabel: "Vizualizarea 3D a bucătăriei",
    viewCurrent: "Varianta actuală",
    viewNoWebgl: "Vizualizarea 3D nu este disponibilă în acest browser.",
    open3d: "Deschide în 3D",
    // Drafted, not approved (M12 W6a; ADR 0185 decision 1): the v3 mockup's link card, which ADR 0174 decision 5 does
    // not cover. `linkCopied` and `linkCopyRefused` are the agent's own, no frame writes them.
    linkTitle: "Link către bucătărie",
    linkBadge: "Doar citire",
    linkCopy: "Copiază linkul",
    linkCopied: "Linkul a fost copiat.",
    linkCopyRefused:
      "Linkul nu a putut fi copiat. Selectează-l și copiază-l manual.",
    linkNote:
      "Se deschide într-o filă nouă, în 3D, fără comenzi de editare și fără „Cere oferta”.",
    subSent: "Trimisă de {email} · {date}",
    subSentNoAccount: "Trimisă fără cont · {date}",
    subDraft: "Ciornă a {email} · modificată {when}",
    subDraftNoAccount: "Ciornă fără cont · modificată {when}",
    hiddenBanner:
      "Clientul a ascuns această bucătărie și nu o mai poate deschide.",
    summaryTitleSent: "Configurația trimisă",
    summaryTitleCurrent: "Configurația actuală",
    summaryShape: "Formă",
    summaryWalls: "Pereți",
    summaryWallsValue: "{walls} mm",
    summaryMaterial: "Material",
    summaryHardware: "Feronerie",
    summaryFinish: "Finisaj fronturi",
    summaryBodies: "Corpuri",
    summaryPrice: "Preț estimat",
    summaryPriceNote:
      "Preț „de la”, nu ofertă. Oferta exactă se face în alt instrument.",
    statusLastChange: "Ultima schimbare: {name}, {when}",
    draftNoStatus: "Ciorna nu are cerere trimisă, deci nu are status.",
    requestTitle: "Cerere",
    requestContactNote:
      "Datele de contact din cerere sunt în e-mailul trimis magazinului.",
    profileTitle: "Contul clientului",
    profileTag: "Din profil",
    profileEmail: "E-mail",
    profileName: "Nume",
    profilePhone: "Telefon",
    // Drafted, not approved (M12 W6f; ADR 0185 decision 7): the address row is the profile form's label without its
    // "(opțional)"; "Sună" and "Scrie" are the v3 mockup's words, and the two sentences carry the value the link acts on
    // into its accessible name.
    profileAddress: "Adresă / localitate",
    profileCall: "Sună",
    profileCallTo: "Sună la {number}",
    profileWrite: "Scrie",
    profileWriteTo: "Scrie la {email}",
    accessLogged: "Accesul este înregistrat în jurnal.",
    notFoundTitle: "Bucătăria nu este disponibilă.",
    notFoundBody: "Poate nu există sau nu ai voie să o vezi.",
    cannotShowTitle: "Nu putem afișa bucătăria",
    cannotShowBody:
      "Documentul ei nu poate fi citit de această versiune a aplicației. Datele clientului și ale cererii rămân afișate.",
  },
  // Drafted, approved as drafted by the owner (O-L3-7, relayed 2026-10-20; ADR 0174 decision 5): the notes of the staff kitchen
  // page (Lot 3 frames S3B, S3F, S3F2 and S3F3). The words are the frames' own, bar the data line, which drops the erasure
  // clause (O-L3-6, plan C-L3-1), the notice that only the newest notes are shown (the server returns no more), the empty
  // list, the sentences of a refused or an unauthorised note, and the date joined to how long ago. The owner may reword later.
  staffNotes: {
    title: "Note",
    count:
      "{count, plural, one {{count, number, ::group-off} notă} few {{count, number, ::group-off} note} other {{count, number, ::group-off} de note}}",
    newestFirst: "Cele mai noi întâi",
    truncated:
      "Se afișează cele mai recente {count, plural, one {{count, number, ::group-off} notă} few {{count, number, ::group-off} note} other {{count, number, ::group-off} de note}}. Cele mai vechi nu sunt afișate aici.",
    empty: "Nu există nicio notă încă.",
    when: "{date} · {ago}",
    fieldLabel: "Adaugă o notă",
    fieldPlaceholder: "Scrie nota aici",
    counter: "{count, number, ::group-off} / {max, number, ::group-off}",
    submit: "Salvează nota",
    submitting: "Se salvează…",
    saved: "Nota a fost salvată",
    errorTitle: "Nota nu a fost salvată",
    errorBody:
      "Nu am putut salva nota. Textul a rămas în câmp. Încearcă din nou.",
    forbiddenBody: "Contul tău nu poate adăuga note. Textul a rămas în câmp.",
    kitchenGoneBody:
      "Bucătăria nu mai este disponibilă, deci nota nu a fost salvată. Textul a rămas în câmp.",
    dataLine:
      "Notele fac parte din datele clientului: apar în exportul datelor clientului. Nu pot fi șterse și nu trebuie să conțină datele personale ale altor persoane.",
  },
  // Drafted, approved as drafted by the owner (O-L3-7): the status control and the unhide dialog of the staff kitchen page
  // (Lot 3 frames S3D, S3E and S3G) and the session sheet of the staff frame (frames S1C and S2F). The words are the frames'
  // own, bar every refusal, the share-link sentence of the unhide dialog (the link revoked at hide stays revoked, plan C-L3-6),
  // and the sheet's re-check, which the frames do not draw. The owner may reword later.
  staffActions: {
    statusSelectLabel: "Schimbă statusul",
    statusPlaceholder: "Alege un status",
    statusSave: "Salvează",
    statusSaving: "Se salvează…",
    statusSaved: "Status salvat",
    statusErrorTitle: "Statusul nu a fost salvat",
    statusErrorBody: "Nu am schimbat nimic. Încearcă din nou.",
    statusChangedMeanwhile:
      "Statusul a fost schimbat între timp de altcineva. Am citit din nou bucătăria; alegerea ta a rămas.",
    statusNotRecognised:
      "Statusul salvat acum nu este recunoscut de această versiune a aplicației, așa că nu poate fi schimbat de aici. Anunță un administrator.",
    statusChangedMeanwhileUnread:
      "Statusul a fost schimbat între timp de altcineva. Alegerea ta a rămas; dacă starea afișată nu se schimbă, reîncarcă pagina.",
    statusNotSentUnread:
      "Cererea nu a fost trimisă, deci nu are status. Dacă starea afișată nu se schimbă, reîncarcă pagina.",
    statusNotSent:
      "Cererea nu a fost trimisă, deci nu are status. Am citit din nou bucătăria.",
    statusForbiddenBody: "Contul tău nu poate schimba statusul.",
    statusKitchenGoneBody:
      "Bucătăria nu mai este disponibilă, deci statusul nu a fost salvat.",
    unhideAction: "Fă-o din nou vizibilă",
    unhideTitle: "Faci bucătăria din nou vizibilă?",
    unhideBody:
      "Clientul o va vedea din nou în Bucătăriile mele și o va putea edita. Acțiunea apare în jurnal.",
    unhideNotHiddenUnread: "Bucătăria nu mai este ascunsă.",
    unhideGone:
      "Bucătăria nu mai este disponibilă. Dacă pagina nu se schimbă, reîncarcă-o.",
    sessionOtherAccount:
      "Dacă intri cu alt cont, pagina se reîncarcă și ce ai scris în ea se pierde.",
    unhideShareNote:
      "Dacă clientul avea un link de partajare, acesta nu este reactivat.",
    unhideConfirm: "Fă-o vizibilă",
    unhideBusy: "Se face vizibilă…",
    unhideCancel: "Anulează",
    unhideDone: "Bucătăria este din nou vizibilă pentru client.",
    unhideNotHidden: "Bucătăria nu mai este ascunsă. Am citit-o din nou.",
    unhideForbiddenBody: "Contul tău nu poate face bucătării din nou vizibile.",
    sessionTitle: "Sesiunea a expirat",
    sessionBody: "Intră din nou în cont.",
    sessionBodyKeepsText:
      "Intră din nou în cont. Ce ai scris în notă rămâne în câmp.",
    sessionSignIn: "Intră în cont",
    sessionNewTab:
      "Se deschide într-o filă nouă. Această pagină rămâne neschimbată.",
    sessionRecheck: "Am intrat din nou",
    sessionRechecking: "Se verifică…",
    sessionStillSignedOut:
      "Încă nu ești în cont. Intră în fila nouă, apoi apasă din nou.",
    sessionRecheckFailed: "Nu am putut verifica acum. Încearcă din nou.",
  },
  // Drafted, approved as drafted by the owner (O-L3-7, relayed 2026-10-20; ADR 0174 decision 5): the audit log page
  // (Lot 3 frames S8A to S8E and DS8A to DS8E). The action labels, the column names, the filters and the empty and
  // no-result texts are the frames' own; the row, page and filter-error sentences are new. The owner may reword later.
  staffAudit: {
    title: "Jurnal de audit",
    readOnlyNote: "Jurnalul nu poate fi modificat.",
    loading: "Se încarcă jurnalul",
    filterPerson: "Persoană",
    filterPersonAll: "Toate persoanele",
    filterAction: "Acțiune",
    filterActionAll: "Toate acțiunile",
    filterFrom: "De la",
    filterTo: "Până la",
    dayInvalid:
      "Alege o zi din anii {first, number, ::group-off}–{last, number, ::group-off}.",
    rangeInverted: "„De la” nu poate fi după „Până la”.",
    clearFilters: "Șterge filtrele",
    columnWhen: "Când",
    columnWho: "Cine",
    columnAction: "Acțiune",
    columnObject: "Obiect",
    actionKitchenOpened: "a deschis bucătăria",
    actionNoteAdded: "a adăugat o notă",
    actionStatusChanged: "a schimbat statusul",
    actionKitchenUnhidden: "a făcut vizibilă bucătăria",
    actionKitchensListed: "a deschis lista",
    actionAuditViewed: "a deschis jurnalul",
    actionKitchenViewed3d: "a deschis bucătăria în 3D",
    actionPriceDraftChanged: "a pregătit o modificare de preț",
    actionPriceDraftReverted: "a anulat o modificare de preț pregătită",
    actionPriceBulkChanged: "a schimbat prețurile în bloc",
    actionPricePublished: "a publicat prețurile",
    // Reworded in X2 review: the action only brings a version's prices into the draft. Owner approval pending (OQ-11).
    actionPriceRestoredToDraft: "a adus în ciornă prețurile unei versiuni",
    actionCatalogueItemActiveChanged: "a activat sau a dezactivat un articol",
    actionKitchenDefaultsSaved: "a salvat setările implicite",
    actionKitchenSeen: "a marcat bucătăria ca văzută",
    actionPriceCatalogueViewed: "a deschis panoul de prețuri",
    // Frame wording: S8 draws "a ascuns presetul" (`Presete administrare.dc.html:257`).
    actionPresetHidden: "a ascuns presetul",
    // Drafted (M13 O-3, owner-approved as drafted; no frame draws it): the opposite of "a ascuns presetul".
    actionPresetShown: "a arătat presetul",
    // Drafted (M13 O-3, owner-approved as drafted; no frame draws it).
    actionPresetMoved: "a mutat presetul",
    // Frame wording: S8 draws "a modificat presetul" (`Presete administrare.dc.html:257`).
    actionPresetEdited: "a modificat presetul",
    // Drafted (coordinator draft 2026-11-15, owner approval owed at the M13 close; no frame draws it).
    actionPresetDeleted: "a șters presetul",
    // Drafted (M13 W2d item 2: listed now, its rows appear once W8 is built).
    actionPresetMadeFromKitchen: "a făcut un preset din bucătărie",
    actionUnknown: "Acțiune necunoscută",
    // Owner wording (M13 O-11): the audit log names a removed preset, and a preset no column can name, only "Preset".
    // The word is the frame's too, where it is the sub-line under a live preset's name (`Presete administrare.dc.html:257`).
    presetUnnamed: "Preset",
    detailStatusChanged: "{from} → {to}",
    detailVersionSent: "versiunea trimisă",
    detailVersionCurrent: "versiunea curentă",
    detailRows:
      "{count, plural, one {# rând} few {# rânduri} other {# de rânduri}}",
    detailPage: "pagina {page, number, ::group-off} · {rows}",
    detailPageSearch:
      "pagina {page, number, ::group-off} · {rows} · cu căutare",
    detailPageFilters:
      "pagina {page, number, ::group-off} · {rows} · cu filtre",
    emptyTitle: "Nicio acțiune înregistrată încă.",
    emptyBody: "Accesul personalului la bucătării apare aici.",
    noResultsTitle: "Nicio acțiune pentru filtrele alese.",
    noResultsBody: "Schimbă persoana, acțiunea sau intervalul.",
  },
  // Drafted, not approved: the Romanian is the agent's draft of wave U5's new copy, pending the owner's approval as
  // drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095 decision 2, and is never pinned here.
  staffAuditDetail: {
    changeKinds: {
      cabinet: "preț de dulap",
      cabinetSize: "preț pe mărime de dulap",
      hardware: "preț de feronerie",
      material: "adaos de material",
      depthRule: "regula de adâncime",
      accessory: "preț de accesoriu",
      provisional: "sume provizorii",
      hardwareTierCreated: "clasă de feronerie nouă",
      accessoryCreated: "accesoriu nou",
      createdRowText: "text al unui rând creat",
      itemDeleted: "ștergerea unui articol",
      bulkGroup: "modificare în bloc",
      discardAll: "renunțare la ciornă",
    },
    itemKinds: {
      cabinet: "dulap",
      material: "material",
      hardware: "clasă de feronerie",
      finish: "culoare",
      handle: "mâner",
      accessory: "accesoriu",
    },
    defaultsFields: {
      material: "material",
      hardware: "feronerie",
      depth: "adâncime",
      finish: "culoare",
      handle: "mâner",
      topRowHandle: "mânerul rândului de sus",
    },
    sectionVersion: "o versiune din istoric",
    detailVersion: "versiunea {sequenceNumber, number, ::group-off}",
    detailFromVersion: "din versiunea {sequenceNumber, number, ::group-off}",
    detailChanges:
      "{count, plural, one {# modificare} few {# modificări} other {# de modificări}}",
    detailProvisionalOn: "cu sume provizorii",
    detailProvisionalOff: "fără sume provizorii",
    detailWidth: "{widthMm, number, ::group-off} mm",
  },
  // Drafted, approved as drafted by the owner (2026-11-11): the Romanian was the agent's draft of the M10 copy (plan M10, wave T1), pending the owner's
  // approval of the M10 Romanian copy as drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095
  // decision 2, and is never pinned here.
  // The words of the manufacturer price dashboard (mockup frames D1 to D9). Deactivating or activating an item applies at once (A-17), so
  // those dialogs say "Se aplică imediat." and not the mockup's "Intră în vigoare când publici"; price saves, creation and
  // deletion go through publishing and keep that line (A-18). Text is Romanian only (A-21): no RU-tab labels, and a created
  // row's form says Russian comes later from the translation feature. No leaf carries a figure: amounts, percentages and
  // dimensions are parameters.
  priceDashboard: {
    nav: {
      groupCustomers: "Clienți",
      groupCatalog: "Catalog",
      groupPrices: "Prețuri",
      cabinets: "Dulapuri",
      hardware: "Feronerie",
      materials: "Materiale",
      accessories: "Accesorii",
      defaults: "Setări implicite",
      publish: "Publicare prețuri",
      note: "Meniul arată doar secțiunile permise rolului tău.",
      pendingChip:
        "{count, plural, one {{count, number, ::group-off} preț de publicat} few {{count, number, ::group-off} prețuri de publicat} other {{count, number, ::group-off} de prețuri de publicat}}",
      allPublished: "Toate prețurile sunt publicate",
      // Drafted, approved as drafted by the owner (2026-11-11): the agent's draft of the spoken name of the kitchens link's count in the menu, said with
      // `itemWithBadge` (plan M10, wave K4b; OQ-11j). The Russian is an agent draft.
      changedKitchens:
        "{count, plural, one {O bucătărie modificată după ce ai văzut-o} few {{count, number, ::group-off} bucătării modificate după ce le-ai văzut} other {{count, number, ::group-off} de bucătării modificate după ce le-ai văzut}}",
      // Drafted, not approved: the spoken name of the menu's link to the publish page, a separator.
      itemWithBadge: "{name}, {label}",
    },
    common: {
      save: "Salvează",
      cancel: "Anulează",
      close: "Închide",
      edit: "Editează",
      activate: "Activează",
      deactivate: "Dezactivează",
      delete: "Șterge",
      addToPending: "Adaugă la „De publicat”",
      actionsFor: "Acțiuni pentru {name}",
      moreActionsFor: "Mai multe acțiuni: {name}",
      activeValue: "Activ: {amount}",
      activeValueWithHint: "Activ: {amount} · {hint}",
      activeShort: "activ {amount}",
      activeThenPending: "activ {active} · de publicat",
      percent: "{percent} %",
      percentPlus: "+{percent} %",
      priceSavedNotice: "Salvat. Prețul nou intră în vigoare când publici.",
      textSavedNotice: "Salvat. Textul nou intră în vigoare când publici.",
      createdTextNote:
        "Textul se scrie doar în română. Rusa se adaugă mai târziu, din funcția de traduceri; până atunci, clienții care folosesc rusa văd româna.",
      keyedTextNote:
        "Textul acestui rând vine din fișierele de traduceri și nu se editează aici.",
    },
    chips: {
      active: "Activ",
      inactive: "Inactiv",
      defaultChoice: "Implicit",
      modified: "Modificat",
      customerSupplied: "Furnizat de client",
      structural: "Structural",
      pending: "De publicat",
      inactiveInUse:
        "Inactiv · folosit în {count, plural, one {{count, number, ::group-off} bucătărie} few {{count, number, ::group-off} bucătării} other {{count, number, ::group-off} de bucătării}}",
    },
    units: {
      mm: "mm",
      currency: "lei",
      perDoor: "lei / ușă",
      perHinge: "lei / balama",
      perSlidePair: "lei / pereche",
      perMechanism: "lei / mecanism",
    },
    errors: {
      notNumber:
        "Scrie doar cifre și o virgulă pentru bani, de exemplu {example}.",
      negative: "Suma nu poate fi negativă.",
      // Drafted, not approved: a rate that is never free, refused at zero and when empty.
      aboveZero: "Completează un preț mai mare decât zero.",
      tooManyDecimals: "Cel mult două zecimale, de exemplu {example}.",
      notMultipleOfTen:
        "Prețul se scrie în multipli de {step} lei, de exemplu {example}.",
      tooBig: "Suma este prea mare.",
      empty: "Completează suma. Scrie zero dacă nu se adaugă nimic.",
      percentEmpty:
        "Completează procentul. Scrie zero dacă adâncimea nu schimbă prețul.",
      percentNotWhole: "Scrie un număr întreg, de exemplu {example}.",
      percentNegative: "Procentul nu poate fi negativ.",
      percentTooBig: "Cel mult {max} %.",
      priceNotPositiveAtWidth:
        "La {widthMm, number, ::group-off} mm prețul ar ieși zero sau negativ. Micșorează pasul „în minus”.",
      priceNotPositiveAtHeight:
        "La {heightMm, number, ::group-off} mm prețul ar ieși zero sau negativ. Micșorează pasul de înălțime.",
      // Drafted, not frame wording: the frames draw only the narrow-step and height-step causes of a zero price.
      priceNotPositive: "Cu valorile acestea un preț ar ieși zero sau negativ.",
      fixToSave:
        "Corectează câmpul ca să poți salva. O valoare greșită nu se salvează niciodată.",
      saveFailed: "Nu am putut salva. Nu am schimbat nimic. Încearcă din nou.",
      // Drafted, not approved: a Save of several prices that landed some and then failed. It does not say nothing changed,
      // because the draft already holds what the earlier writes did.
      savePartlyFailed:
        "Nu am putut salva toate prețurile. Cele dinainte s-au salvat; încearcă din nou pentru celelalte.",
      changedMeanwhile:
        "Altcineva a schimbat între timp datele. Le-am citit din nou; încearcă din nou.",
      textEmpty: "Completează textul.",
      textTooLong: "Textul este prea lung. Scurtează-l.",
      textForbiddenCharacter:
        "Textul conține un caracter care nu se poate folosi. Folosește litere, cifre și semne obișnuite.",
      textStatesAnAmount:
        "Textul nu poate spune un preț sau un procent. Prețurile se scriu în câmpurile lor.",
    },
    diff: {
      amountPercent: "{signedAmount} · {signedPercent} %",
      amountUnderOne: "{signedAmount} · sub un procent",
      points:
        "{sign}{count, plural, one {# punct} few {# puncte} other {# de puncte}}",
    },
    cabinets: {
      title: "Dulapuri",
      subtitle:
        "Tipurile de dulap din configurator. Prețul la mărimea implicită se schimbă direct în tabel; pașii de lățime, în pagina dulapului.",
      basisNote: "PAL melaminat, fără feronerie. Clic pe preț ca să-l schimbi.",
      searchLabel: "Caută dulap",
      searchPlaceholder: "ex.: suspendat",
      searchClear: "Golește căutarea",
      emptySearchTitle: "Niciun dulap pentru „{query}”.",
      emptySearchBody: "Verifică denumirea sau golește căutarea.",
      // Drafted, not approved: the empty list under "Doar modificate", and a book with no cabinet to draw.
      emptyChangedTitle: "Niciun dulap modificat pentru „{query}”.",
      emptyListTitle: "Niciun dulap de afișat.",
      filterChanged: "Doar modificate",
      bulkAction: "Modifică prețurile cu %",
      groupBase: "Dulapuri bază",
      groupWall: "Dulapuri suspendate",
      groupTall: "Coloane",
      groupCorner: "Piese de colț",
      groupCount:
        "{count, plural, one {{count, number, ::group-off} dulap} few {{count, number, ::group-off} dulapuri} other {{count, number, ::group-off} dulapuri}}",
      groupPending: "{count, number, ::group-off} de publicat",
      columnCabinet: "Dulap",
      columnWidth: "Lățime",
      columnPrice: "Preț la mărimea implicită",
      widthFixed: "fix {widths} mm",
      // Drafted, not approved: separators of a row's widths and price, and the structural row's note without the chip's word.
      widthsJoined: "{head} / {tail}",
      widthRange:
        "{minMm, number, ::group-off}–{maxMm, number, ::group-off} mm",
      priceBasisWithActive: "{basis} · {active}",
      structuralNote: "pus automat în bucătăriile în L și U",
      widthDefault: "implicit {widthMm, number, ::group-off}",
      widthFollowsBase: "implicit: după dulapul de jos",
      nameWithWidth: "{name} {widthMm, number, ::group-off}",
      proposed: "propus",
      priceBasis: "{widthMm, number, ::group-off} mm · PAL",
      priceBasisHeight:
        "{widthMm, number, ::group-off} mm × {heightMm, number, ::group-off} · PAL",
      customerSuppliedShort: "Furnizat de client · nu influențează prețul",
      structuralShort: "Structural · pus automat în bucătăriile în L și U",
      noEffectOnPrice: "nu influențează prețul",
      editPriceAria: "Modifică prețul: {name}",
      editPriceLabel: "Preț la {widthMm, number, ::group-off} mm",
      editHint: "Enter salvează la „De publicat” · Esc anulează",
      selectRowAria: "Bifează {name}",
    },
    rule: {
      title: "Reguli de preț pentru toate dulapurile",
      subtitle:
        "Se aplică întregului catalog. Se publică la fel ca orice preț.",
      deepKitchenLabel: "Bucătărie adâncă ({depthMm, number, ::group-off} mm)",
      scope: "Dulapurile care se adâncesc",
      hint: "Se aplică dulapurilor care se adâncesc. Feroneria și accesoriile nu se schimbă. Prețurile finale se rotunjesc la {roundTo}.",
      activeValue: "Activ: +{percent} %.",
      savedNotice: "Salvat în „De publicat”. Intră în vigoare când publici.",
      isNew: "Regulă nouă",
    },
    bulk: {
      title: "Modifică prețurile cu %",
      scopeLabel: "Pentru",
      scopeAll: "Toate dulapurile",
      scopeGroup: "Un grup",
      scopeSelected: "Dulapurile bifate",
      groupLabel: "Grupul",
      changeLabel: "Modificare",
      changeHint: "Cu minus pentru reducere, de exemplu −{example}.",
      previewTitle: "Previzualizare",
      preview:
        "{cabinetCount, plural, one {{cabinetCount, number, ::group-off} dulap} few {{cabinetCount, number, ::group-off} dulapuri} other {{cabinetCount, number, ::group-off} dulapuri}}, {priceCount, plural, one {{priceCount, number, ::group-off} preț} few {{priceCount, number, ::group-off} prețuri} other {{priceCount, number, ::group-off} de prețuri}}. Exemplu: {example}.",
      explainer:
        "Se schimbă proporțional prețul la mărimea implicită, pașii de lățime, ușa în plus, pasul de înălțime și prețurile pe mărime. Rezultatele se rotunjesc la {roundTo}. Merg la „De publicat”, nu direct la clienți.",
      adding: "Se adaugă…",
      previewExample:
        "{name} {widthMm, number, ::group-off} mm: {before} → {after}",
      errors: {
        empty: "Scrie procentul, de exemplu +{example}.",
        zero: "Zero la sută nu schimbă niciun preț. Scrie alt procent.",
        outOfRange: "Procentul trebuie să fie între {lowest} și {highest}.",
        nothingChanges:
          "Cu acest procent, după rotunjire, niciun preț nu s-ar schimba. Alege un procent mai mare.",
        noCabinets: "Bifează cel puțin un dulap.",
        priceNotPositive:
          "Prețul dulapului „{name}” ar ieși zero sau negativ. Alege un procent mai mic sau scoate dulapul din alegere.",
        priceAlreadyNotPositive:
          "Prețul dulapului „{name}” este deja zero sau negativ. Corectează mai întâi prețul, apoi aplică procentul.",
        priceTooLarge:
          "Un preț ar depăși cât poate costa un dulap. Alege un procent mai mic.",
        cannotApply:
          "Procentul nu poate fi aplicat acestor prețuri. Nu am schimbat nimic.",
      },
    },
    cabinet: {
      dimensionsHeading: "Dimensiuni",
      dimensionsNote: "din modelul 3D · doar citire",
      defaultWidth: "Lățime implicită",
      minWidth: "Lățime minimă",
      maxWidth: "Lățime maximă",
      widthStep: "Pas",
      availableWidths: "Lățimi disponibile",
      bodyHeight: "Înălțime finită",
      maxHeight: "Înălțime maximă",
      depthInKitchen:
        "Adâncime · bucătărie {kitchenDepthMm, number, ::group-off}",
      sourceGenerator: "din generatorul de bucătării",
      sourceSameAsWidth: "aceeași cu lățimea disponibilă",
      sourceToConfirm: "de confirmat de tine",
      followsOpening: "după golul din perete",
      doors: "Uși",
      doorsRange:
        "{low, number, ::group-off} · {high, number, ::group-off} de la {atMm, number, ::group-off} mm",
      drawers: "Sertare",
      hasHandle: "Mâner",
      canColour: "Se poate colora",
      yes: "Da",
      no: "Nu",
      developerNote:
        "Dimensiunile și structura dulapului se schimbă doar de dezvoltator.",
      priceHeading: "Preț",
      priceIntro:
        "Prețul dulapului în PAL melaminat, fără feronerie. Materialul se aplică în procente, iar feroneria se adaugă automat.",
      fieldAnchor: "Preț la {widthMm, number, ::group-off} mm",
      fieldPlus: "Fiecare {stepMm, number, ::group-off} mm în plus",
      fieldMinus: "Fiecare {stepMm, number, ::group-off} mm în minus",
      fieldDoor: "Ușă în plus (de la {atMm, number, ::group-off} mm)",
      fieldHeightStep: "Fiecare {stepMm, number, ::group-off} mm de înălțime",
      anchorHint: "Activ: {amount} · PAL, fără feronerie",
      doorHint:
        "Activ: {amount}. Doar panoul ușii; balamalele ei sunt deja în Feronerie.",
      heightStepHint:
        "Activ: {amount} · față de {referenceMm, number, ::group-off} mm, în plus și în minus",
      summaryBase: "{widthMm, number, ::group-off} mm costă {amount}.",
      summarySteps:
        "Fiecare {stepMm, number, ::group-off} mm în plus adaugă {plusAmount}, fiecare {stepMm, number, ::group-off} mm în minus scade {minusAmount}.",
      summaryDoor:
        "Sub {atMm, number, ::group-off} mm are {doorCount, plural, one {o ușă} few {{doorCount, number, ::group-off} uși} other {{doorCount, number, ::group-off} uși}} mai puțin: −{amount}.",
      summaryHeight:
        "Fiecare {stepMm, number, ::group-off} mm de înălțime sub {referenceMm, number, ::group-off} scade {amount}.",
      summaryRounding: "Lățimile intermediare se rotunjesc în sus.",
      summaryFixedSize: "{widthMm, number, ::group-off} mm: {amount}",
      // Drafted, not frame wording: the frames join a fixed-size row's sizes with a comma and end the sentence.
      summaryFixedJoined: "{head}, {tail}",
      summaryFixedEnd: "{sizes}.",
      hardwareHeading: "Feronerie (automată, doar citire)",
      hardwareLine:
        "La {widthMm, number, ::group-off} mm: {quantities} → +{amount} cu {className}.",
      hardwareLineActive:
        "Activ · la {widthMm, number, ::group-off} mm: {quantities} → +{amount} cu {className}.",
      hardwareLinePending:
        "De publicat · la {widthMm, number, ::group-off} mm: {quantities} → +{amount} cu {className}.",
      hardwareNone: "Acest dulap nu are mecanisme de feronerie.",
      hardwareLink: "Feronerie →",
      // Drafted, not frame wording: the frame joins the mechanisms with a plus.
      hardwareJoined: "{head} + {tail}",
      hingeCount:
        "{count, plural, one {{count, number, ::group-off} balama} few {{count, number, ::group-off} balamale} other {{count, number, ::group-off} de balamale}}",
      slidePairCount:
        "{count, plural, one {{count, number, ::group-off} pereche de glisiere} few {{count, number, ::group-off} perechi de glisiere} other {{count, number, ::group-off} de perechi de glisiere}}",
      liftCount:
        "{count, plural, one {{count, number, ::group-off} mecanism rabatabil} few {{count, number, ::group-off} mecanisme rabatabile} other {{count, number, ::group-off} de mecanisme rabatabile}}",
      previewHeading: "Prețul dulapului",
      previewIntro:
        "Activ acum și după salvare. Toate prețurile se rotunjesc la {roundTo}.",
      // Drafted, not frame wording: a width row of the table and the label a phone card gives each price.
      previewWidth: "{widthMm, number, ::group-off} mm",
      previewCellLabel: "{column} · {kind}",
      columnWidth: "Lățime",
      columnDoors: "Uși",
      columnActive: "Activ",
      columnNew: "Nou",
      withHardware: "Cu feronerie",
      withHardwareOn: "Prețul include feroneria",
      withHardwareOff: "Fără feronerie",
      depthToggle:
        "Adâncime {shallowMm, number, ::group-off} / {deepMm, number, ::group-off}",
      depthToggleOn: "{deepMm, number, ::group-off} mm · +{percent} %",
      depthToggleOnPending:
        "{deepMm, number, ::group-off} mm · Activ +{activePercent} % · De publicat +{pendingPercent} %",
      depthToggleOff: "{shallowMm, number, ::group-off} mm",
      depthToggleDisabled:
        "Prețul nu se schimbă la {deepMm, number, ::group-off} mm",
      columnMaterialPercent: "{name} +{percent} %",
      columnMaterialPercentPending:
        "{name} +{percent} % · De publicat +{pendingPercent} %",
      columnWallRow:
        "{heightMm, number, ::group-off} mm · rândul de perete · PAL",
      columnTopRow: "{heightMm, number, ::group-off} mm · rândul de sus · PAL",
      columnHeight: "Înălțime {heightMm, number, ::group-off} mm · PAL",
      widthRoundedUp:
        "{widthMm, number, ::group-off} → ca {roundedMm, number, ::group-off}",
      doorCount:
        "{doorCount, plural, one {{doorCount, number, ::group-off} ușă} few {{doorCount, number, ::group-off} uși} other {{doorCount, number, ::group-off} uși}}",
      doorsFromHere:
        "de aici {doorCount, plural, one {o ușă} few {{doorCount, number, ::group-off} uși} other {{doorCount, number, ::group-off} uși}}",
      pendingNotice:
        "Prețul nou este în „De publicat” și intră în vigoare când publici.",
      customerSupplied: "Clientul oferă acest obiect; nu influențează prețul.",
      hoodNote:
        "Pentru hota încorporată lipsește încă dulapul ei din catalog. Până atunci, orice hotă rămâne în afara prețului.",
      structuralNote:
        "Nu apare în catalogul clientului; este pus automat în bucătăriile în L și U, cu prețul de aici.",
      sinkNote:
        "Dulapul pentru chiuvetă aduce automat accesoriile lui; regulile sunt în Accesorii.",
    },
    hardware: {
      title: "Feronerie",
      subtitle:
        "Clasele de feronerie din care alege clientul. Fiecare clasă are aceleași mecanisme, cu prețul ei pe bucată.",
      addAction: "Adaugă clasă de feronerie",
      tableLabel: "Clase de feronerie",
      columnClass: "Clasă",
      columnHinge: "Balama",
      columnSlide: "Glisieră (pereche)",
      columnPush: "Push-to-open",
      columnLift: "Mecanism rabatabil",
      // Drafted, not approved: the push-runner column, price and hint wording await the owner.
      columnPushRunner: "Glisieră push-to-open",
      columnState: "Stare",
      newTitle: "Clasă nouă de feronerie",
      nameLabel: "Nume",
      descriptionLabel: "Descriere",
      activeLabel: "Activă în configurator",
      activeHintNew:
        "O clasă nouă se creează inactivă. O activezi după ce îi publici prețurile.",
      activeHint:
        "Clienții o pot alege. Când e inactivă, nu o mai pot alege; la deschiderea unei bucătării salvate care o folosește, aleg altă opțiune dintre cele rămase. Se aplică imediat.",
      deleteHeading: "Șterge clasa",
      deleteHint:
        "Poți șterge doar o clasă nefolosită în bucătării salvate și care nu e implicită. Altfel, dezactivează-o.",
      deleteAction: "Șterge clasa",
      deleteNotice: "Ștergerea intră în vigoare când publici.",
      pricesHeading: "Prețuri pe bucată",
      pricesHint:
        "Aceleași mecanisme pentru fiecare clasă. Prețurile noi intră în vigoare când publici.",
      priceHinge: "Preț pe balama",
      priceSlide: "Preț pe glisieră",
      priceSlideHint: "Un sertar primește o pereche de glisiere.",
      pricePush: "Preț pe mecanism push-to-open",
      priceLift: "Preț pe mecanism rabatabil",
      priceLiftHint: "Pentru dulapul suspendat rabatabil",
      pricePushRunner: "Preț pe glisieră push-to-open",
      pricePushRunnerHint:
        "Un sertar al unui corp push-to-open primește acest preț în locul prețului pe glisieră.",
      // Drafted, not approved: the approved sentence, with the push-runner exception added.
      newPricesNote:
        "Completează prețurile; un mecanism pe care clasa nu-l are se lasă la zero, în afară de prețul pe glisieră push-to-open.",
      createAction: "Creează clasa",
      // Drafted, not approved: the button that saves a created class's new name.
      renameAction: "Redenumește",
      createdNotice:
        "Clasa a fost creată în „De publicat”. O activezi după ce publici.",
      createdRemoved: "Clasa a fost scoasă din „De publicat”.",
      // Drafted, not approved: the server refused a new class that the form had let through. Nothing was written, and no
      // retry would change the answer, so it sends the person back to what they typed.
      createRefused:
        "Clasa nu poate fi adăugată așa. Nu am schimbat nimic; verifică numele și prețurile.",
    },
    materials: {
      title: "Materiale",
      subtitle:
        "Materialul se alege pentru toată bucătăria. Se aplică în procente la prețul dulapurilor, nu la feronerie și nu la accesorii.",
      referenceNote:
        "PAL melaminat este referința: prețurile dulapurilor sunt în PAL. Culoarea nu schimbă prețul.",
      tableLabel: "Materiale",
      columnMaterial: "Material",
      columnSurcharge: "Adaos față de PAL",
      columnColours: "Culori",
      columnState: "Stare",
      referenceRow: "referință · nu se editează",
      colourCount:
        "{count, plural, one {{count, number, ::group-off} culoare} few {{count, number, ::group-off} culori} other {{count, number, ::group-off} de culori}}",
      usageDrift:
        "Numărul se schimbă pe măsură ce clienții își deschid bucătăriile.",
      inactiveBanner:
        "Clienții nu îl mai pot alege. Când un client deschide o bucătărie care îl folosește, alege altă opțiune. Numărul se schimbă pe măsură ce clienții își deschid bucătăriile.",
      activeLabel: "Activ în configurator",
      activeHint:
        "Clienții îl pot alege pentru toată bucătăria. Dezactivarea se aplică imediat.",
      coloursManaged: "{count, number, ::group-off} · se gestionează separat",
      coloursLabel: "Culori",
      usedInKitchens: "Folosit în bucătării salvate",
      surchargeHeading: "Adaos",
      surchargeHint:
        "Se aplică prețului dulapurilor; feroneria și accesoriile nu se schimbă. Intră în vigoare când publici.",
      exampleTitle:
        "Exemplu · {cabinetName} {widthMm, number, ::group-off} mm, fără feronerie",
      exampleActive: "activ: {before} → {after}",
      exampleNew: "{before} → {after}",
      exampleDeep:
        "La adâncime {deepMm, number, ::group-off}: {before} → {after}",
      exampleNote:
        "Prețurile finale se rotunjesc la {roundTo}. Într-o bucătărie mai mare, adaosul crește odată cu prețul dulapurilor. Clientul vede o singură linie: „{customerLine}”.",
      // Drafted, not approved: the leaves of the material page and list that the frames draw without words of their own. MDF
      // is painted, so it offers a picker and no list to count.
      colourPicker: "Selector de culori",
      colourPickerManaged: "Selector de culori · se gestionează separat",
      surchargeEmpty:
        "Completează procentul. Scrie zero dacă materialul nu se scumpește.",
      nameLabel: "Nume",
      descriptionLabel: "Descriere",
      inactiveBannerPlain:
        "Clienții nu îl mai pot alege. Când un client deschide o bucătărie care îl folosește, alege altă opțiune.",
      deleteHeading: "Șterge materialul",
      deleteHint:
        "Poți șterge doar un material nefolosit în bucătării salvate și care nu e implicit. Altfel, dezactivează-l.",
      deleteAction: "Șterge materialul",
      deleteNotice: "Ștergerea intră în vigoare când publici.",
    },
    accessories: {
      title: "Accesorii",
      subtitle: "Extra care se adaugă automat la un tip de dulap.",
      addAction: "Adaugă accesoriu",
      tableLabel: "Accesorii",
      columnAccessory: "Accesoriu",
      columnAddedTo: "Se adaugă la",
      columnPrice: "Preț",
      columnState: "Stare",
      ruleSinkCover:
        "Câte unul pentru fiecare dulap pentru chiuvetă, întotdeauna.",
      ruleDryingRack:
        "Câte unul pentru fiecare chiuvetă care are un dulap suspendat deasupra.",
      ruleLinked:
        "Câte unul pentru fiecare „{cabinetName}” din bucătărie, automat.",
      builtInNote:
        "Textul și regula acestui accesoriu sunt fixe; aici se schimbă doar prețul și starea.",
      newTitle: "Accesoriu nou",
      nameLabel: "Nume",
      descriptionLabel: "Descriere",
      linkLabel: "Se adaugă automat la",
      linkHint:
        "Lista conține tipurile de dulap din Dulapuri pe care le furnizează producătorul.",
      linkFixedNote: "Tipul de dulap se alege la creare și nu se mai schimbă.",
      linkRequired: "Alege tipul de dulap la care se adaugă accesoriul.",
      activeLabel: "Activ",
      activeHint:
        "Când e inactiv, accesoriul nu se mai adaugă în nicio bucătărie. Se aplică imediat.",
      priceHeading: "Preț",
      priceHint: "Intră în vigoare când publici.",
      pricePerPiece: "Preț pe bucată",
      createAction: "Creează accesoriul",
      // Drafted, not approved: the form's one reason for Create being off while every value is valid.
      createNeedsLink: "Alege tipul de dulap ca să poți crea accesoriul.",
      createdNotice:
        "Accesoriul a fost creat în „De publicat”. Îl activezi după ce publici.",
      // Drafted, not approved: the accessory screens' own words for a creation, a rename, a deletion and a refused link.
      activeHintNew:
        "Un accesoriu nou se creează inactiv. Îl activezi după ce îi publici prețul.",
      linkPlaceholder: "Alege tipul de dulap",
      linkRefused:
        "Accesoriul nu poate fi legat de acest tip de dulap. Alege altul din listă.",
      createRefused:
        "Accesoriul nu poate fi adăugat așa. Nu am schimbat nimic; verifică numele, tipul de dulap și prețul.",
      renameAction: "Redenumește",
      deleteHeading: "Șterge accesoriul",
      deleteHint:
        "Poți șterge doar un accesoriu creat aici și nefolosit în bucătării salvate. Altfel, dezactivează-l.",
      deleteAction: "Șterge accesoriul",
      deleteNotice: "Ștergerea intră în vigoare când publici.",
      createdRemoved: "Accesoriul a fost scos din „De publicat”.",
    },
    lifecycle: {
      deactivateTitle: "Dezactivezi „{name}”?",
      whatHappens: "Ce se întâmplă",
      usedBy:
        "{count, plural, one {O bucătărie salvată folosește} few {{count, number, ::group-off} bucătării salvate folosesc} other {{count, number, ::group-off} de bucătării salvate folosesc}} această opțiune.",
      clientsCannotChoose: "Clienții nu mai pot alege această opțiune.",
      replacementExplained:
        "Când un client deschide o bucătărie care folosește această opțiune, i se cere să aleagă altă opțiune dintre cele rămase. Prețul se recalculează după alegere.",
      accessoryRemovedExplained:
        "Accesoriul nu se mai adaugă; clientul este anunțat când își deschide bucătăria. Dacă îl activezi din nou, revine.",
      appliesImmediately: "Se aplică imediat.",
      remaining: "Rămân disponibile: {options}.",
      deactivateConfirm: "Dezactivează",
      activateTitle: "Activezi „{name}”?",
      activateBody: "Clienții pot alege din nou această opțiune.",
      activateConfirm: "Activează",
      activateNotPublished:
        "Se poate activa doar după ce prețurile sunt publicate.",
      lastActiveTitle: "Nu poți dezactiva „{name}”",
      lastActiveBody: "Trebuie să rămână cel puțin o opțiune activă.",
      defaultCannotChange:
        "Este implicit. Alege alt implicit în Setări implicite.",
      deleteTitle: "Ștergi „{name}”?",
      deleteBody: "Ștergerea intră în vigoare când publici.",
      deleteBlockedTitle: "Nu poți șterge „{name}”",
      deleteBlockedBody:
        "Nu poți șterge „{name}”: {count, plural, one {o bucătărie salvată folosește} few {{count, number, ::group-off} bucătării salvate folosesc} other {{count, number, ::group-off} de bucătării salvate folosesc}} această opțiune. O poți dezactiva; clientului i se va cere atunci să aleagă altă opțiune.",
      deactivateInstead: "Dezactivează în schimb",
      fixedDefaultCannotChange:
        "Este opțiunea implicită a catalogului și rămâne mereu disponibilă.",
      cannotJudge:
        "Nu putem verifica acum dacă se poate. Încearcă din nou mai târziu.",
      usageUnavailable:
        "Nu am putut număra bucătăriile salvate care folosesc această opțiune, așa că nu schimbăm nimic acum. Încearcă din nou.",
      deleteBlockedInactiveBody:
        "Nu poți șterge „{name}”: bucătăriile salvate încă folosesc această opțiune. Este deja dezactivată; clienții aleg altă opțiune când își deschid bucătăria.",
      deleteBlockedAccessoryBody:
        "Nu poți șterge „{name}”: {count, plural, one {o bucătărie salvată folosește} few {{count, number, ::group-off} bucătării salvate folosesc} other {{count, number, ::group-off} de bucătării salvate folosesc}} acest accesoriu. Îl poți dezactiva; accesoriul nu se mai adaugă, iar clientul este anunțat când își deschide bucătăria.",
      deleteBlockedAccessoryInactiveBody:
        "Nu poți șterge „{name}”: bucătăriile salvate încă folosesc acest accesoriu. Este deja dezactivat; accesoriul nu se mai adaugă, iar clientul este anunțat când își deschide bucătăria.",
      deleteBlockedUncountedBody:
        "Nu poți șterge „{name}”: bucătării salvate folosesc această opțiune. O poți dezactiva; clientului i se va cere atunci să aleagă altă opțiune.",
      deleteBlockedAccessoryUncountedBody:
        "Nu poți șterge „{name}”: bucătării salvate folosesc acest accesoriu. Îl poți dezactiva; accesoriul nu se mai adaugă, iar clientul este anunțat când își deschide bucătăria.",
      working: "Se aplică…",
      // Drafted, not approved: said while the saved kitchens that use an option are counted, before a dialog can open.
      counting: "Numărăm bucătăriile salvate care folosesc această opțiune…",
      deleteCreatedBody:
        "Opțiunea nu a fost încă publicată. Ștergerea o scoate din „De publicat”.",
      // Drafted, not approved: the dialogs' words for an accessory, which is earned and never chosen, so none says "option".
      usedByAccessory:
        "{count, plural, one {O bucătărie salvată îl folosește} few {{count, number, ::group-off} bucătării salvate îl folosesc} other {{count, number, ::group-off} de bucătării salvate îl folosesc}}.",
      clientsNoLongerGetAccessory: "Clienții nu îl mai primesc în bucătărie.",
      activateAccessoryBody: "Accesoriul se adaugă din nou în bucătării.",
      usageUnavailableAccessory:
        "Nu am putut număra bucătăriile salvate care folosesc acest accesoriu, așa că nu schimbăm nimic acum. Încearcă din nou.",
      countingAccessory:
        "Numărăm bucătăriile salvate care folosesc acest accesoriu…",
      builtInAccessoryCannotBeDeleted:
        "Vine odată cu catalogul și nu se șterge. Îl poți dezactiva.",
      deleteCreatedAccessoryBody:
        "Accesoriul nu a fost încă publicat. Ștergerea îl scoate din „De publicat”.",
      alwaysPresentCannotChange:
        "Se adaugă întotdeauna, ca protecție, și nu se dezactivează.",
      alwaysPresentCannotBeDeleted:
        "Se adaugă întotdeauna, ca protecție, și nu se șterge.",
    },
    publish: {
      title: "Publicare prețuri",
      subtitle:
        "Toate prețurile pregătite și încă nepublicate, din toate secțiunile. Poți corecta o valoare direct aici sau renunța la ea (↺).",
      subtitleMobile:
        "{count, plural, one {Un preț pregătit} few {{count, number, ::group-off} prețuri pregătite} other {{count, number, ::group-off} de prețuri pregătite}}, din toate secțiunile.",
      tabPending: "De publicat",
      tabHistory: "Istoric versiuni",
      columnChange: "Ce s-a schimbat",
      columnActive: "Activ acum",
      columnNew: "Nou",
      columnDifference: "Diferență",
      sectionCabinets: "Dulapuri",
      sectionRules: "Reguli de preț",
      sectionMaterials: "Materiale",
      sectionHardware: "Feronerie",
      sectionAccessories: "Accesorii",
      changeCount:
        "{count, plural, one {{count, number, ::group-off} modificare} few {{count, number, ::group-off} modificări} other {{count, number, ::group-off} de modificări}}",
      newValueAria: "Valoare nouă: {name}, {field}",
      revertAria: "Renunță la modificarea pentru {name}",
      bulkRowName: "{signedPercent} % la {group}",
      bulkRowSummary:
        "{cabinetCount, plural, one {{cabinetCount, number, ::group-off} dulap} few {{cabinetCount, number, ::group-off} dulapuri} other {{cabinetCount, number, ::group-off} dulapuri}} · {priceCount, plural, one {{priceCount, number, ::group-off} preț} few {{priceCount, number, ::group-off} prețuri} other {{priceCount, number, ::group-off} de prețuri}}",
      bulkRowHide: "ascunde",
      bulkRowShow: "arată",
      exampleLine: "{name} {widthMm, number, ::group-off}: {before} → {after}",
      versionNameLabel: "Numele versiunii",
      versionNameHint: "Îl vezi doar tu, în Istoric versiuni.",
      provisionalLabel: "Sume provizorii",
      provisionalHint:
        "Cât timp e pornit, clientul vede că cifrele sunt provizorii. Oprește-l când prețurile sunt cele reale ale magazinului.",
      provisionalOn: "Pornit · cifrele sunt provizorii",
      provisionalOff: "Oprit",
      provisionalChanges: "Se schimbă la publicare",
      helpTitle: "Ce face publicarea",
      helpPrices:
        "Prețurile se schimbă doar aici. În Dulapuri, Feronerie, Materiale și Accesorii doar le pregătești.",
      helpActivation:
        "La publicare, toate prețurile de mai jos devin active deodată: pentru bucătăriile noi și pentru cele deja salvate de clienți.",
      helpNotice:
        "Clientul care își deschide o bucătărie salvată vede o singură dată o notificare că prețurile s-au actualizat.",
      helpApproximate:
        "Toate prețurile din configurator sunt orientative; prețul final se stabilește la magazin.",
      publishAction:
        "Publică {count, plural, one {un preț} few {{count, number, ::group-off} prețuri} other {{count, number, ::group-off} de prețuri}}",
      publishing: "Se publică…",
      unsentAmountHint:
        "Ai o valoare scrisă în „Nou” care nu a fost trimisă. Trimite-o cu Enter sau închide câmpul cu Esc, apoi publică.",
      confirmTitle: "Publici „{versionName}”?",
      confirmBody:
        "{count, plural, one {Prețul nou devine activ} few {Cele {count, number, ::group-off} prețuri noi devin active} other {Cele {count, number, ::group-off} de prețuri noi devin active}} imediat în toate bucătăriile, și în cele deja salvate de clienți. Clienții vor vedea o notificare că prețurile s-au actualizat.",
      confirmAction: "Publică",
      provisionalOffTitle: "Oprești „Sume provizorii”?",
      provisionalOffWarningTitle: "Cifrele devin prețurile magazinului",
      provisionalOffWarning:
        "După publicare, clienții nu mai văd mențiunea că cifrele sunt provizorii. Prețurile rămân orientative.",
      provisionalOffCheck:
        "Am verificat toate prețurile și sunt cele ale magazinului.",
      provisionalOffConfirm: "Oprește sumele provizorii",
      emptyTitle: "Nu ai prețuri de publicat",
      emptyBody:
        "Când salvezi un preț nou în Dulapuri, Feronerie, Materiale sau Accesorii, apare aici. Clienții văd acum versiunea {versionId}.",
      latestVersions: "Ultimele versiuni",
      publishedTitle: "Versiunea {versionId} „{versionName}” este activă.",
      publishedBody: "Prețurile noi se văd acum în toate bucătăriile.",
      failedTitle: "Versiunea nu a fost publicată",
      failedBody:
        "Serverul nu a răspuns sau conexiunea s-a întrerupt. Prețurile active nu s-au schimbat, iar cele pregătite sunt păstrate.",
      retry: "Încearcă din nou",
      blockedInUse:
        "Nimic nu a fost publicat. „{name}” a început să fie folosit în bucătării salvate și nu mai poate fi șters. Renunță la ștergere și publică din nou.",
      blockedIsDefault:
        "Nimic nu a fost publicat. „{name}” este acum implicit în Setări implicite și nu poate fi șters. Renunță la ștergere sau alege alt implicit, apoi publică din nou.",
      // Drafted, not approved: the Romanian is the agent's draft of wave U5's new copy, pending the owner's approval as
      // drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095 decision 2, and is never pinned here.
      versionNameEmpty: "Scrie un nume pentru versiune.",
      versionNameTooLong: "Numele este prea lung. Scrie unul mai scurt.",
      versionNameForbidden:
        "Numele are un caracter care nu e permis. Scrie doar litere, cifre și semne obișnuite.",
      // Drafted, not approved: the Romanian is the agent's draft of wave U5's review-round copy, pending the owner's
      // approval as drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095 decision 2, never pinned.
      bulkScopeAll: "toate dulapurile",
      candidateRefusedTitle: "Prețurile pregătite nu pot fi publicate",
      candidateRefusedBody:
        "Lista de prețuri care ar rezulta nu trece verificarea catalogului, de exemplu pentru că un preț ar ieși zero sau negativ. Nimic nu s-a publicat. Corectează sau anulează (↺) o modificare din listă și încearcă din nou.",
      // Drafted, not approved: the Romanian is the agent's draft of wave U5's visual-round copy, pending the owner's
      // approval as drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095 decision 2, never pinned.
      noDifference: "fără diferență",
      // Drafted, not approved: the Romanian is an agent draft awaiting the owner's approval as drafted. The Russian is
      // an agent draft, unapproved under ADR 0095 decision 2, never pinned.
      unreadableTitle: "Ciorna nu poate fi citită",
      unreadableBody:
        "Ce ai pregătit nu mai poate fi afișat sau publicat. Prețurile active nu s-au schimbat. Poți renunța la ciornă și o iei de la capăt.",
      staleDraftTitle: "Unele prețuri pregătite nu mai pot fi aplicate",
      staleDraftBody:
        "Ce ai pregătit nu se mai potrivește cu prețurile active, așa că nu poate fi publicat. Prețurile active nu s-au schimbat. Poți renunța la modificările de mai jos una câte una sau la toată ciorna.",
      staleDraftWholeBook:
        "Ce ai pregătit nu se mai potrivește cu prețurile active, așa că nu poate fi publicat, și nu se vede care modificare strică lista. Prețurile active nu s-au schimbat. Poți renunța doar la toată ciorna.",
      staleChangeKept: "{name}: modificare pregătită.",
      staleChangeWholeDraftOnly:
        "{name}: nu se poate anula singură, doar împreună cu toată ciorna.",
      noActiveVersion:
        "Nu există încă nicio versiune publicată, așa că nu se poate publica nimic și nu se poate restaura nimic. Prețurile pregătite sunt păstrate.",
      writeCandidateRefused:
        "Lista care ar rezulta nu ar trece verificarea catalogului, așa că nu s-a schimbat nimic. Prețurile pregătite sunt păstrate.",
      answerUnreadableTitle: "Nu am putut citi răspunsul serverului",
      answerUnreadableBody:
        "Este posibil ca versiunea să fi fost publicată. Reîncarcă pagina ca să vezi ce s-a publicat; prețurile pregătite se văd acolo dacă nu s-au publicat.",
      unchangedDraftTitle: "Ce ai pregătit nu diferă de prețurile active",
      unchangedDraftBody:
        "Modificările pregătite se anulează între ele, așa că lista nu are ce arăta și nu e nimic de publicat. Prețurile active nu s-au schimbat. Poți renunța la ciornă și o iei de la capăt.",
      discardAction: "Renunță la ciornă",
      discardTitle: "Renunți la toate prețurile pregătite?",
      discardBody:
        "Toate prețurile din „De publicat” se șterg și nu mai pot fi aduse înapoi. Prețurile active nu se schimbă.",
      discarding: "Se șterge…",
      discardedBody:
        "Ciorna a fost ștearsă. Prețurile active nu s-au schimbat.",
      discardChangedMeanwhile:
        "Ciorna s-a schimbat între timp, așa că nu am șters nimic. Reîncarcă pagina înainte să încerci din nou.",
      refusalChange: "{name}: modificarea nu mai poate fi aplicată.",
      refusalPriceNotPositive:
        "{name}: la {widthMm, number, ::group-off} × {heightMm, number, ::group-off} mm prețul ar ieși zero sau negativ.",
      refusalPriceTooLarge:
        "{name}: la {widthMm, number, ::group-off} × {heightMm, number, ::group-off} mm prețul ar fi prea mare.",
      refusalPercent: "{name}: procentul iese din limitele permise.",
      refusalLink: "{name}: dulapul la care se adaugă nu poate fi prețuit.",
      refusalCabinet: "{name}: lista nu poate calcula prețul acestui dulap.",
      refusalUnnamed: "Lista nu poate calcula prețurile catalogului.",
      refusalsMore: "Alte probleme: {count, number, ::group-off}.",
      rowDeleted: "Șters",
    },
    history: {
      subtitle:
        "Istoricul îl vezi doar tu. Bucătăriile folosesc mereu versiunea activă, niciodată una veche.",
      columnVersion: "Versiune",
      columnName: "Nume",
      columnPublishedAt: "Publicată la",
      columnChanges: "Modificări",
      stateActive: "Activă",
      statePreparing: "În pregătire",
      stateArchived: "Arhivată",
      stateArchivedReadOnly: "Arhivată · doar citire",
      pendingRowName: "Prețuri de publicat",
      notPublished: "nepublicată",
      detailSubtitle:
        "Publicată la {date} · {count, plural, one {o modificare} few {{count, number, ::group-off} modificări} other {{count, number, ::group-off} de modificări}} față de {previousId}",
      columnInVersion: "În {versionId}",
      restoreHeading: "Revii la aceste prețuri?",
      restoreBody:
        "„Restaurează” pune în „De publicat” prețurile din {versionId}. Ele înlocuiesc ce ai pregătit pentru aceleași prețuri; restul modificărilor tale rămân. Nimic nu se schimbă pentru clienți până nu publici.",
      restoreAction: "Restaurează prețurile din {versionId}",
      restoreTitle: "Restaurezi prețurile din {versionId}?",
      restoreDialogBody:
        "{count, plural, one {Un preț diferă} few {{count, number, ::group-off} prețuri diferă} other {{count, number, ::group-off} de prețuri diferă}} de cele active și de cele pregătite. Ele se pun la „De publicat” și înlocuiesc ce ai pregătit pentru aceleași prețuri; restul modificărilor tale rămân. Nimic nu se publică până nu publici.",
      // Drafted, not approved: the Romanian is the agent's draft of wave U5's new copy, pending the owner's approval as
      // drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095 decision 2, and is never pinned here.
      restoring: "Se adaugă…",
      restoredNotice:
        "Prețurile au fost adăugate la „De publicat”. Nimic nu s-a publicat.",
      nothingToRestore:
        "Prețurile din {versionId} nu diferă de cele active și de cele pregătite.",
      firstVersion:
        "Aceasta este prima versiune: nu are o versiune anterioară cu care să fie comparată.",
      // Drafted, not approved: the Romanian is the agent's draft of wave U5's review-round copy, pending the owner's
      // approval as drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095 decision 2, never pinned.
      versionNotFound:
        "Versiunea nu mai există sau nu poate fi citită. Nimic nu s-a adăugat la „De publicat”.",
      restoreCandidateRefused:
        "Prețurile din această versiune nu pot fi adăugate: lista care ar rezulta nu trece verificarea catalogului. Nimic nu s-a adăugat la „De publicat”.",
      // Drafted, not approved: the Romanian is the agent's draft of wave U5's visual-round copy, pending the owner's
      // approval as drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095 decision 2, never pinned.
      restoreReplaces:
        "Prețuri pregătite de tine care se înlocuiesc: {count, number, ::group-off}.",
      // Drafted, not approved: the Romanian is an agent draft awaiting the owner's approval as drafted. The Russian is
      // an agent draft, unapproved under ADR 0095 decision 2, never pinned.
      pageFailed:
        "Nu am putut citi pagina cerută. Rămâne afișată cea de dinainte.",
    },
    defaults: {
      title: "Setări implicite",
      subtitle:
        "Cu ce pornește o bucătărie nouă. Clientul le poate schimba în configurator.",
      appliesNote:
        "Se aplică imediat după „Salvează”, fără publicare: nu schimbă niciun preț. Bucătăriile deja salvate nu se schimbă.",
      frontMaterial: "Material fronturi",
      frontMaterialHint: "Materialul cu care pornește o bucătărie nouă.",
      hardware: "Feronerie",
      hardwareHint: "Clasa de feronerie a unei bucătării noi.",
      depth: "Adâncimea dulapurilor",
      depthHint: "Pentru dulapurile care se adâncesc.",
      colour: "Culoarea bucătăriei",
      colourHint: "Din paleta materialului implicit.",
      colourReset:
        "Materialul ales nu are culoarea {unavailableColour}. Culoarea implicită devine {replacementColour}.",
      handles: "Mânere",
      handlesHint: "Pe fiecare dulap care are mâner.",
      topRow: "Rândul de sus",
      topRowHint:
        "Dulapurile din rândul de sus se deschid de obicei fără mâner.",
      modified: "Modificat",
      savedTitle: "Salvat. Bucătăriile noi pornesc de acum cu aceste setări.",
      savedBody: "Bucătăriile deja salvate nu se schimbă.",
      itemUnavailable: "O opțiune aleasă nu mai este disponibilă. Alege alta.",
    },
  },
  // The staff presets page (M13 frames S5A, S5C). `title`, `createHint`, `emptyTitle` and `navPresets` are the frames' own
  // words (`Presete administrare.dc.html:199, 242, 320`). Drafted, not approved: `loading`, which the frames do not draw
  // (they show skeleton cards and no words). Owner approval of it is owed at the M13 close.
  // The words of a grid card are the frames' own, except `moveUpNamed` and `moveDownNamed`: the badge words, the toggle
  // words and the "Mută" labels are the data and markup of the `psg` block (`Presete administrare.dc.html:386`,
  // `ContBlocks2.dc.html:180-186`, glyphs "✓", "⊘", "▲", "▼", "⋮⋮" left to the markup), and `meta` is the sample's own
  // sentence shape (`:238`, "În L · 3200 × 2400 mm"), with the shape named by the product's own short names (M13 P-17).
  // Drafted, not approved: `moveUpNamed` and `moveDownNamed`, which are not from the frames. Owner approval of both
  // is owed at the M13 close.
  // The words of a move and of a hide or show. The frames' own (`Presete administrare.dc.html:321-324`, `:239`): `moving`,
  // `orderSaving`, `orderSaved`, `orderFailedTitle`, `orderFailedBody` and `hiddenToast`. Drafted, approved as drafted by
  // the owner (2026-11-15, ruling O-3): `orderChanged`, the line of a `409`, which no frame draws. Drafted, not approved,
  // and owed owner approval at the M13 close: `shownToast` (the frames draw only the hide), `visibilityFailedTitle` and
  // `visibilityFailedBody` (no frame draws a failed hide or show; they borrow the order's failure wording, M13 P-7), and
  // `visibilityGone`, the line of a `404` on a hide or show, which no frame draws. The preview's (W4c): `previewTitle` and
  // `previewClose` are frame S5G's own words ("Previzualizare: {name}", "Închide"; `Presete administrare.dc.html:330`).
  // Drafted, not approved, and owed owner approval at the M13 close (W6e): every `delete*` leaf and `deleted`, the
  // words of the card's "Șterge", its confirm dialog and the answers to it (M13 P-19, P-7). No frame draws them.
  staffPresets: {
    title: "Presete",
    createHint: "Presetele noi se creează din editor, cu „Salvează ca preset”.",
    loading: "Se încarcă presetele",
    emptyTitle: "Niciun preset încă. Creează unul din editor.",
    meta: "{shape} · {walls} mm",
    badgeVisible: "Vizibil",
    badgeHidden: "Ascuns",
    dragNamed: "Trage presetul {name}",
    edit: "Editează în 3D",
    editNamed: "Editează în 3D presetul {name}",
    moveUp: "Mută mai sus",
    moveUpNamed: "Mută mai sus presetul {name}",
    moveDown: "Mută mai jos",
    moveDownNamed: "Mută mai jos presetul {name}",
    hide: "Ascunde",
    show: "Arată",
    hideNamed: "Ascunde presetul {name}",
    showNamed: "Arată presetul {name}",
    preview: "Previzualizează",
    previewNamed: "Previzualizează {name}",
    moving: "Se mută…",
    orderSaving: "Se salvează ordinea…",
    orderSaved: "Ordinea a fost salvată",
    orderFailedTitle: "Ordinea nu a fost schimbată",
    orderFailedBody:
      "Nu am putut salva ordinea. Ordinea a revenit la cea de dinainte. Încearcă din nou în câteva minute.",
    orderChanged:
      "Altcineva a schimbat ordinea între timp. Am încărcat ordinea actuală.",
    hiddenToast: "„{name}” este ascuns. Nu mai apare în Pasul 1.",
    shownToast: "„{name}” este vizibil. Apare din nou în Pasul 1.",
    visibilityFailedTitle: "Vizibilitatea nu a fost schimbată",
    visibilityFailedBody:
      "Nu am putut salva schimbarea. Presetul a rămas cum era. Încearcă din nou în câteva minute.",
    visibilityGone: "Presetul nu mai există. Am reîncărcat lista.",
    previewTitle: "Previzualizare: {name}",
    previewClose: "Închide",
    delete: "Șterge",
    deleteNamed: "Șterge presetul {name}",
    deleteTitle: "Ștergi presetul?",
    deleteBody:
      "Presetul dispare din Pasul 1 și din această listă. Bucătăriile începute deja din el nu se schimbă. Ștergerea nu poate fi anulată; dacă vrei doar să nu mai apară în Pasul 1, folosește „Ascunde”. Acțiunea apare în jurnal.",
    deleteConfirm: "Șterge presetul",
    deleteCancel: "Anulează",
    deleteBusy: "Se șterge…",
    deleted: "Presetul „{name}” a fost șters.",
    deleteChanged:
      "Altcineva a schimbat lista între timp. Presetul nu a fost șters. Am încărcat lista actuală.",
    deleteGone: "Presetul fusese deja șters. Am încărcat lista actuală.",
    deleteFailedTitle: "Presetul nu a fost șters",
    deleteFailedBody:
      "Nu am putut șterge presetul. Nimic nu s-a schimbat. Încearcă din nou în câteva minute.",
  },
  // Drafted, not approved: the Romanian is the agent's draft of the M10 copy (plan M10, wave T1), pending the owner's
  // approval of the M10 Romanian copy as drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095
  // decision 2, and is never pinned here.
  // The words of the staff view of a kitchen the client changed after it was seen (frames D10A to D10D), including the daily digest.
  // The status names are not repeated: the digest takes them as parameters from `staffKitchens`.
  staffChanges: {
    badge: "Modificată după ce ai văzut-o",
    filter: "Doar modificate",
    toolbarCount:
      "{count, plural, one {O bucătărie modificată după ce ai văzut-o · apare prima} few {{count, number, ::group-off} bucătării modificate după ce le-ai văzut · apar primele} other {{count, number, ::group-off} de bucătării modificate după ce le-ai văzut · apar primele}}",
    seenAndChangedAgain: "Văzută {seen} · modificată din nou {changed}",
    subSentModified: "Trimisă de {email} · {date} · modificată {when}",
    subSentNoAccountModified: "Trimisă fără cont · {date} · modificată {when}",
    markedSeen: "Marcată ca văzută. Statusul cererii nu s-a schimbat.",
    versionLabel: "Versiunea",
    versionSent: "Trimisă · {date}",
    versionCurrent: "Actuală · {when}",
    rowDiffers: "diferă",
    rowRemoved: "scos în versiunea actuală",
    rowWasInSent: "în cea trimisă: {value}",
    // Drafted, not approved (M12 W6c; ADR 0185 decision 3): the v3 mockup's words for a cabinet added after sending
    // ("Nou după trimitere") and for the list's "Extinde tot" / "Restrânge tot". The per-group count is the agent's own,
    // worded as the other cabinet counts are (the bare noun in every arm).
    rowNewAfterSending: "Nou după trimitere",
    cabinetsExpandAll: "Extinde tot",
    cabinetsCollapseAll: "Restrânge tot",
    cabinetGroupCount:
      "{count, plural, one {{count, number, ::group-off} corp} few {{count, number, ::group-off} corpuri} other {{count, number, ::group-off} corpuri}}",
    estimateSent: "Estimare · trimisă",
    estimateCurrent: "Estimare · actuală",
    // Drafted, not approved (M12 W6b; ADR 0185 decision 5): the v3 mockup's price card, whose words it writes for the two
    // lines and the "Diferă" marker. The signed-difference line and the three notes by cause are the agent's own: the
    // mockup's "Clientul a modificat…" is true only when the client edited, so an unchanged kitchen, and a kitchen whose
    // copy this build cannot read, have sentences that claim nothing more than today's book and rules.
    estimateSameLabel: "Trimis și actual",
    estimateAtSendingLabel: "La trimitere",
    estimateNowLabel: "Acum",
    estimateDiffers: "Diferă",
    estimateDifference: "Diferență: {amount}",
    estimateNoteSame: "Prețul nu s-a schimbat de la trimitere.",
    estimateNoteClientChanged: "Clientul a modificat bucătăria după trimitere.",
    estimateNoteUnchanged:
      "Bucătăria nu s-a schimbat de la trimitere; prețul de acum se calculează cu prețurile și regulile de azi.",
    estimateNoteUnknown:
      "Prețul de acum se calculează cu prețurile și regulile de azi.",
    highlightNote:
      "Rândurile evidențiate diferă între versiuni; nu arătăm o comparație detaliată.",
    cabinetsUnavailable:
      "Lista corpurilor nu poate fi afișată pentru această versiune.",
    changedWhileOpen:
      "Clientul a modificat din nou bucătăria cât timp era deschisă. Reîncarcă pagina ca să vezi versiunea nouă.",
    markSeenFailed:
      "Nu am putut marca bucătăria ca văzută. Marcajul rămâne până o deschizi din nou.",
    noChangedTitle: "Nicio bucătărie modificată după ce ai văzut-o.",
    noChangedBody: "Când un client modifică o bucătărie trimisă, o vezi aici.",
    showAllKitchens: "Arată toate bucătăriile",
    estimateSentMissing: "Nu avem estimarea trimisă",
    estimateEmpty: "Bucătăria nu are corpuri",
    estimateRefusedUnavailable:
      "Prețurile nu pot fi folosite acum, deci estimarea lipsește. Încearcă din nou mai târziu.",
    estimateRefusedNotPriceable:
      "Bucătăria actuală are o componentă fără preț în lista de prețuri, deci nu are estimare.",
    estimateRefusedUnreadable:
      "Bucătăria actuală nu poate fi citită sau are un corp pe care lista de prețuri nu îl cunoaște, deci nu are estimare.",
    estimateRefusedReplacement:
      "Bucătăria actuală folosește o opțiune care nu mai este disponibilă, deci nu are estimare până o schimbă clientul.",
    digest: {
      title:
        "{count, plural, one {O bucătărie modificată după ce ai văzut-o} few {{count, number, ::group-off} bucătării modificate după ce le-ai văzut} other {{count, number, ::group-off} de bucătării modificate după ce le-ai văzut}}",
      intro:
        "Clienții au modificat aceste bucătării trimise după ce le-ai deschis ultima dată.",
      tableLabel: "Bucătării modificate",
      columnKitchen: "Bucătărie",
      columnClient: "Client",
      columnSent: "Trimisă",
      columnModified: "Modificată",
      rowSent: "trimisă {date}",
      rowModified: "modificată {when}",
      open: "Deschide",
      // Drafted, approved as drafted by the owner (2026-11-11): the agent's draft of the digest's line about kitchens
      // left for the next e-mail when the message is full (plan M10, wave K4; OQ-11j). The Russian is an agent draft.
      moreWaiting:
        "{count, plural, one {Mai așteaptă o bucătărie modificată; apare în următorul e-mail.} few {Mai așteaptă {count, number, ::group-off} bucătării modificate; apar în următorul e-mail.} other {Mai așteaptă {count, number, ::group-off} de bucătării modificate; apar în următorul e-mail.}}",
      footer:
        "Primești acest e-mail cel mult o dată pe zi, doar când există modificări noi. O bucătărie nu mai apare aici după {days, plural, one {o zi} few {{days, number, ::group-off} zile} other {{days, number, ::group-off} de zile}} de la trimitere sau după ce o treci la „{offerSentStatus}” sau „{closedStatus}”.",
    },
  },
  // Drafted, not approved: the Romanian is the agent's draft of the M10 copy (plan M10, wave T1), pending the owner's
  // approval of the M10 Romanian copy as drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095
  // decision 2, and is never pinned here.
  // The words of the customer's one-time notice that prices were updated (frames C1 and C4C).
  customerPriceNotice: {
    body: "Prețurile s-au actualizat de la ultima vizită. Prețul afișat este cel actual.",
    acknowledge: "Am înțeles",
    alsoUpdated: "Prețurile s-au actualizat și de la ultima vizită.",
  },
  // Drafted, not approved: the Romanian is the agent's draft of the M10 copy (plan M10, wave T1), pending the owner's
  // approval of the M10 Romanian copy as drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095
  // decision 2, and is never pinned here.
  // The words of the sheet a saved kitchen opens with when an option it uses is no longer offered (frames C4A to C4D).
  replacementSheet: {
    title: "Unele opțiuni nu mai sunt disponibile",
    bodyOne:
      "Producătorul nu mai oferă: {items}. Alege o opțiune dintre cele disponibile ca să vezi prețul actualizat.",
    bodyMany:
      "Producătorul nu mai oferă: {items}. Alege câte o opțiune pentru fiecare; prețul apare când le-ai ales pe toate.",
    unavailable: "nu mai este disponibil",
    unavailableAria: "{name} nu mai este disponibil",
    choose: "Alege",
    change: "Schimbă",
    priceAfterChoosing: "Prețul apare după ce alegi",
    priceAfterApplying: "Prețul apare după ce aplici",
    exitHint: "Poți ieși din bucătărie cu ‹, sus. Revii când vrei.",
    headerMaterialToChoose: "Material de ales",
    chooserAppliesTo:
      "Se aplică {bodyCount, plural, one {singurului dulap din bucătărie} few {tuturor celor {bodyCount, number, ::group-off} dulapuri} other {tuturor celor {bodyCount, number, ::group-off} dulapuri}}.",
    chooseFromRemaining: "Alege dintre opțiunile rămase.",
    strikethroughNote: "Nu mai este oferit.",
    settingsNoLongerOffered: "Nu mai este oferit.",
    accessoryRemoved: "{name} nu mai este oferit și a fost scos din bucătărie.",
    changedMaterial: "Material schimbat în {name}. Prețul a fost actualizat.",
    changedHardware: "Feronerie schimbată în {name}. Prețul a fost actualizat.",
    changedHandle: "Mânere schimbate în {name}. Prețul a fost actualizat.",
    // Drafted, approved as drafted by the owner (2026-11-11): the agent's draft of the confirmation a lone colour replacement shows, built on the
    // `changedMaterial` pattern, so it carries the new colour's `{name}` and no figure (plan M10, wave T5; Q5 split;
    // OQ-11h). The Russian is an agent draft.
    changedColour: "Culoare schimbată în {name}. Prețul a fost actualizat.",
    // Drafted, approved as drafted by the owner (2026-11-11): the agent's draft of the one sentence the sheet says while a material row is owed, built
    // from the owner's words of 2026-11-10 (plan m10-c4-sheet-message-plan; OQ-11i). The Russian is an agent draft.
    materialAndColoursUnavailable:
      "Materialul și culorile lui nu mai sunt disponibile. Alege alt material.",
    // Drafted, approved as drafted by the owner (2026-11-11): the agent's draft of the row for a vanished choice no code can name (a created class), so
    // no `{name}` and never a raw id (plan M10, wave T4; Q3 split, ruling 2; OQ-11g). The Russian is an agent draft.
    unnamedOptionUnavailable: "O opțiune aleasă nu mai este disponibilă",
  },
  // Drafted, not approved: the Romanian is the agent's draft of the M10 copy (plan M10, wave T1), pending the owner's
  // approval of the M10 Romanian copy as drafted (OQ-11). The Russian is an agent draft, unapproved under ADR 0095
  // decision 2, and is never pinned here.
  // The words of the closable note above the price of a kitchen already sent (frames C5A and C5AD).
  sentKitchenNote: {
    body: "Ai trimis deja această bucătărie. Modificările se văd și la noi, dar spune-ne la telefon dacă e ceva important.",
    close: "Închide nota",
  },
} as const;

export function isRomanianCopyApproved(actual: unknown): boolean {
  return isDeepStrictEqual(actual, APPROVED_ROMANIAN_MESSAGES);
}
