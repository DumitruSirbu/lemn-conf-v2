import { exportedKitchenNotesStatement } from "../../src/account-kitchen-notes-statement.js";
import {
  countListedStatement,
  deleteKitchenStatement,
  duplicateStatement,
  exportAllStatement,
  hideKitchenStatement,
  listFirstPageStatement,
  listPageAfterStatement,
  lockKitchenStatement,
  markSentStatement,
  measureExportStatement,
  renameStatement,
} from "../../src/account-kitchen-statements.js";
import {
  confirmEmailChangeStatement,
  findRevertAddressStatement,
  isAddressReservedStatement,
  issueEmailChangeTokenStatement,
  lockTokenAccountStatement,
  retireEmailChangeTokensStatement,
  revertEmailChangeStatement,
  revokeSessionsOfUsedTokenStatement,
} from "../../src/account-email-change-statements.js";
import {
  changePasswordStatements,
  completeResetStatements,
  confirmEmailStatement,
  createUnverifiedStatement,
  fillProfileBlanksStatement,
  findByIdStatement,
  findByLiveTokenStatement,
  findByNormalFormStatement,
  findProfileStatement,
  issueTokenStatement,
  replacePasswordHashStatement,
  replaceUnverifiedRegistrationStatement,
  updateProfileStatement,
} from "../../src/account-statements.js";
import type { StatementListBuilder } from "../../src/scoped-executor.js";
import {
  createSessionStatement,
  findLiveStatement,
  revokeAllSessionsOfAccountStatement,
  revokeSessionStatement,
  touchSessionStatement,
} from "../../src/session-statements.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";

/** Every statement builder W4b converted, with the inputs a probe hands it: one entry per method of the plan's section 5. */
export interface CataloguedBuilder {
  readonly name: string;
  readonly build: StatementListBuilder<RecordedStatement>;
}

const ACCOUNT_ID = "A".repeat(21);
const TOKEN_HASH = "a".repeat(64);
const OTHER_HASH = "b".repeat(64);
const PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;
const NEW_PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"C".repeat(22)}$${"D".repeat(43)}`;
const EMAIL = "probe@example.invalid";
const EXPIRES_AT = new Date("2030-01-01T00:00:00.000Z");
const PHONE = { entered: "069 000 111", normalForm: "+37369000111" };
const LIFETIMES = { client: 30, operator: 20, administrator: 10 };
const OWNER = { accountId: ACCOUNT_ID };
const MARK = { accountId: ACCOUNT_ID, designId: "d".repeat(21) };
const PASSWORD_CHANGE = {
  accountId: ACCOUNT_ID,
  expectedPasswordHash: PASSWORD_HASH,
  passwordHash: NEW_PASSWORD_HASH,
};
const CONFIRM_SUBJECT = {
  tokenHash: TOKEN_HASH,
  purpose: "email-change",
} as const;
const REVERT_SUBJECT = {
  tokenHash: TOKEN_HASH,
  purpose: "email-change-revert",
} as const;

export const W4B_BUILDERS: readonly CataloguedBuilder[] = [
  {
    name: "A1 findByNormalForm",
    build: (scope) => [findByNormalFormStatement(scope, EMAIL)],
  },
  {
    name: "A2 findById",
    build: (scope) => [findByIdStatement(scope, ACCOUNT_ID)],
  },
  {
    name: "A3 findProfile",
    build: (scope) => [findProfileStatement(scope, ACCOUNT_ID)],
  },
  {
    name: "A4 updateProfile",
    build: (scope) => [
      updateProfileStatement(scope, {
        accountId: ACCOUNT_ID,
        changes: { name: "Ana" },
      }),
    ],
  },
  {
    name: "A5 fillProfileBlanks",
    build: (scope) => [
      fillProfileBlanksStatement(scope, {
        accountId: ACCOUNT_ID,
        fill: { name: "Ana", address: "Chisinau", phone: PHONE },
      }),
    ],
  },
  {
    name: "A6 findByLiveToken",
    build: (scope) => [
      findByLiveTokenStatement(scope, {
        tokenHash: TOKEN_HASH,
        purpose: "reset-password",
      }),
    ],
  },
  {
    name: "A7 createUnverified",
    build: (scope) => [
      createUnverifiedStatement(scope, {
        account: {
          email: "Probe@Example.invalid",
          emailNormalForm: EMAIL,
          phone: PHONE,
          locale: "ro",
          privacyNoticeVersion: "2026-10-draft",
          passwordHash: PASSWORD_HASH,
        },
        accountId: ACCOUNT_ID,
      }),
    ],
  },
  {
    name: "A8 replaceUnverifiedRegistration",
    build: (scope) => [
      replaceUnverifiedRegistrationStatement(scope, {
        emailNormalForm: EMAIL,
        phone: undefined,
        locale: "ro",
        privacyNoticeVersion: "2026-10-draft",
        passwordHash: PASSWORD_HASH,
      }),
    ],
  },
  {
    name: "A9 issueToken",
    build: (scope) => [
      issueTokenStatement(scope, {
        accountId: ACCOUNT_ID,
        purpose: "reset-password",
        tokenHash: TOKEN_HASH,
        expiresAt: EXPIRES_AT,
        holdingEmailNormalForm: EMAIL,
      }),
    ],
  },
  {
    name: "A10 confirmEmail",
    build: (scope) => [
      confirmEmailStatement(scope, {
        tokenHash: TOKEN_HASH,
        accountId: ACCOUNT_ID,
        verifiedPasswordHash: PASSWORD_HASH,
      }),
    ],
  },
  {
    name: "A11 completeReset",
    build: (scope) =>
      completeResetStatements(scope, {
        tokenHash: TOKEN_HASH,
        passwordHash: NEW_PASSWORD_HASH,
      }),
  },
  {
    name: "A12 replacePasswordHash",
    build: (scope) => [replacePasswordHashStatement(scope, PASSWORD_CHANGE)],
  },
  {
    name: "A13 changePassword",
    build: (scope) => changePasswordStatements(scope, PASSWORD_CHANGE),
  },
  {
    name: "E1 issueEmailChangeToken",
    build: (scope) => [
      issueEmailChangeTokenStatement(scope, {
        accountId: ACCOUNT_ID,
        verifiedPasswordHash: PASSWORD_HASH,
        tokenHash: TOKEN_HASH,
        newEmail: "new@example.invalid",
        newEmailNormalForm: "new@example.invalid",
        expiresAt: EXPIRES_AT,
      }),
    ],
  },
  {
    name: "E2 retireEmailChangeTokens",
    build: (scope) => [retireEmailChangeTokensStatement(scope, ACCOUNT_ID)],
  },
  {
    name: "E3 confirmEmailChange",
    build: (scope) => [
      lockTokenAccountStatement(scope, CONFIRM_SUBJECT),
      confirmEmailChangeStatement(scope, {
        tokenHash: TOKEN_HASH,
        revertTokenHash: OTHER_HASH,
        revertExpiresAt: EXPIRES_AT,
      }),
      revokeSessionsOfUsedTokenStatement(scope, CONFIRM_SUBJECT),
    ],
  },
  {
    name: "E4 revertEmailChange",
    build: (scope) => [
      lockTokenAccountStatement(scope, REVERT_SUBJECT),
      revertEmailChangeStatement(scope, {
        tokenHash: TOKEN_HASH,
        passwordHash: PASSWORD_HASH,
      }),
      revokeSessionsOfUsedTokenStatement(scope, REVERT_SUBJECT),
    ],
  },
  {
    name: "E5 isAddressReserved",
    build: (scope) => [
      isAddressReservedStatement(scope, {
        emailNormalForm: EMAIL,
        exceptAccountId: ACCOUNT_ID,
      }),
    ],
  },
  {
    name: "E6 findRevertAddress",
    build: (scope) => [findRevertAddressStatement(scope, TOKEN_HASH)],
  },
  {
    name: "S1 create",
    build: (scope) => [
      createSessionStatement(scope, {
        tokenHash: TOKEN_HASH,
        accountId: ACCOUNT_ID,
        expectedPasswordHash: PASSWORD_HASH,
        absoluteExpiresAt: EXPIRES_AT,
      }),
    ],
  },
  {
    name: "S2 findLive",
    build: (scope) => [
      findLiveStatement(scope, {
        tokenHash: TOKEN_HASH,
        idleLifetimeSeconds: LIFETIMES,
      }),
    ],
  },
  {
    name: "S4 touch",
    build: (scope) => [
      touchSessionStatement(scope, {
        tokenHash: TOKEN_HASH,
        idleLifetimeSeconds: LIFETIMES,
      }),
    ],
  },
  {
    name: "S5 revoke",
    build: (scope) => [revokeSessionStatement(scope, TOKEN_HASH)],
  },
  {
    name: "S6 revokeAllForAccount",
    build: (scope) => [revokeAllSessionsOfAccountStatement(scope, ACCOUNT_ID)],
  },
  {
    name: "K1 listFirstPage",
    build: (scope) => [listFirstPageStatement(scope, { ...OWNER, limit: 12 })],
  },
  {
    name: "K2 listPageAfter",
    build: (scope) => [
      listPageAfterStatement(scope, {
        ...OWNER,
        limit: 12,
        after: { updatedAt: "2026-10-19T09:30:00.123456Z", id: ACCOUNT_ID },
      }),
    ],
  },
  {
    name: "K3 countListed",
    build: (scope) => [countListedStatement(scope, OWNER)],
  },
  {
    name: "K4 measureExport",
    build: (scope) => [measureExportStatement(scope, OWNER)],
  },
  {
    name: "K5 exportAll",
    build: (scope) => [exportAllStatement(scope, OWNER)],
  },
  {
    name: "K6 exportNotes",
    build: (scope) => [
      exportedKitchenNotesStatement(scope, { ...OWNER, kitchenIds: ["k1"] }),
    ],
  },
  {
    name: "K7 rename",
    build: (scope) => [renameStatement(scope, { ...MARK, name: "Nou" })],
  },
  {
    name: "K8 duplicate",
    build: (scope) => [
      duplicateStatement(scope, {
        ...MARK,
        name: "Copie",
        copyId: "c".repeat(21),
      }),
    ],
  },
  {
    name: "K9 hide",
    build: (scope) => [
      lockKitchenStatement(scope, MARK),
      hideKitchenStatement(scope, MARK),
    ],
  },
  {
    name: "K10 markDeleted",
    build: (scope) => [
      lockKitchenStatement(scope, MARK),
      deleteKitchenStatement(scope, MARK),
    ],
  },
  {
    name: "K11 markSent",
    build: (scope) => [markSentStatement(scope, MARK.designId)],
  },
];
