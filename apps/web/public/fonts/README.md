# Fonts

`NotoSans-Regular.ttf` is the one font the consumer PDF embeds, so that ă, â, î, ș, ț and the Cyrillic letters print. It
is fetched by the browser from this origin and by nothing else: the page reads it with `fetch()`, which the policy's `connect-src 'self'`
governs (`font-src` governs `@font-face`, which this is not). A test pins its SHA-256.

| File                   | What it is                                      | SHA-256                                                            |
| ---------------------- | ----------------------------------------------- | ------------------------------------------------------------------ |
| `NotoSans-Regular.ttf` | Noto Sans Regular, version 2.015, 621,572 bytes | `478c558ea716033cd60c03438f628dfa75694dcf6b5f6d505a2f05fd2b4f3823` |
| `OFL.txt`              | SIL Open Font License 1.1, 4,396 bytes          | `cee9892f9f0cc8fe882c9e9537ee6a89621d86ee7ceaf70b02e2b2b1c25c061a` |

## Provenance

- **Font:** `fonts/NotoSans/hinted/ttf/NotoSans-Regular.ttf` of `notofonts/notofonts.github.io`, commit
  `927c66893c0e66891357875a401c6191729a8883`. That directory holds no licence file of its own.
- **Licence:** `OFL.txt` of `notofonts/latin-greek-cyrillic`, tag `NotoSans-v2.015`. Copyright "2022 The Noto Project
  Authors", with no Reserved Font Name, so embedding and subsetting are allowed.
- Both were downloaded once by the coordinator on 2026-12-27 and copied here unchanged. Nothing fetches them at build or
  run time.

Replace the font only together with its licence, its hash in the test, and this table.
