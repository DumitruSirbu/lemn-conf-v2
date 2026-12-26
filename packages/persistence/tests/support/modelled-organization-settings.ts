import type { OrganizationId } from "../../src/organization-directory.js";
import type { OrganizationSettings } from "../../src/organization-settings.js";
import { ScopedExecutor } from "../../src/scoped-executor.js";
import type { NeonStatement, ScopedDriver } from "../../src/scoped-executor.js";
import { asNeonExecutor } from "./recording-scoped-executor.js";
import { recordedStatement } from "./recording-scoped-executor.js";
import type { RecordedStatement } from "./recording-scoped-executor.js";

/**
 * `organization_settings` as a model behind a scoped executor: it answers `NeonOrganizationSettingsStore`'s one
 * statement as the table and its policy would, so the contract runs against the store's own statement text, values and
 * reply reading. It is a model: that Postgres answers this statement this way is shown only by the live suite.
 *
 * The statement is recognised by its full text, written out below and not read from the builder, so a statement that
 * drifts (a predicate dropped, a column renamed) is an unrecognised one and the model throws, never a second fake that
 * agrees with whatever it is sent. A row is visible to the statement only when the policy's context and the statement's
 * own predicate both name its organization.
 */
const READ_TEXT =
  "select to_jsonb(s.locales) as locales, s.default_locale, s.display_name, s.notification_address, " +
  "s.uses_deployment_notification_address, s.uses_deployment_shop_phone, s.uses_deployment_origin " +
  "from organization_settings s where s.organization_id = ?::bigint";

const CONTEXT_TEXT = "select set_config('app.org_id', ?::text, true)";

/** A row as the driver answers it: the column names of the statement, `locales` as parsed JSON. */
export type ModelledSettingsRow = Record<string, unknown>;

export interface ModelledSettingsTable {
  /** Test setup: the owner's insert of one row, in the shape the driver answers. */
  readonly rowsByOrganization: Map<number, ModelledSettingsRow>;
  /** Every statement the model was sent, text with each interpolation as `?`, in order. */
  readonly statements: RecordedStatement[];
  plant(organization: OrganizationId, settings: OrganizationSettings): void;
  executorFor(organization: OrganizationId): ScopedExecutor<NeonStatement>;
}

export function rowOf(settings: OrganizationSettings): ModelledSettingsRow {
  return {
    locales: [...settings.locales],
    default_locale: settings.defaultLocale,
    display_name: settings.displayName,
    notification_address: settings.notificationAddress,
    uses_deployment_notification_address:
      settings.usesDeploymentNotificationAddress,
    uses_deployment_shop_phone: settings.usesDeploymentShopPhone,
    uses_deployment_origin: settings.usesDeploymentOrigin,
  };
}

export function newModelledSettingsTable(): ModelledSettingsTable {
  const rowsByOrganization = new Map<number, ModelledSettingsRow>();
  const statements: RecordedStatement[] = [];
  const driverFor = (): ScopedDriver<RecordedStatement> => ({
    sql: recordedStatement,
    transaction(sent) {
      statements.push(...sent);
      return Promise.resolve(answerTo(sent, rowsByOrganization));
    },
  });
  return {
    rowsByOrganization,
    statements,
    plant(organization, settings) {
      rowsByOrganization.set(organization, rowOf(settings));
    },
    executorFor(organization) {
      return asNeonExecutor(new ScopedExecutor(organization, driverFor()));
    },
  };
}

function answerTo(
  sent: readonly RecordedStatement[],
  rows: ReadonlyMap<number, ModelledSettingsRow>,
): unknown {
  const [context, read, ...unexpected] = sent;
  if (
    context === undefined ||
    read === undefined ||
    unexpected.length > 0 ||
    flattened(context.text) !== CONTEXT_TEXT ||
    flattened(read.text) !== READ_TEXT
  ) {
    throw new Error(
      `the model recognises a context statement and the one read, and was sent: ${sent.map(({ text }) => flattened(text)).join(" | ")}`,
    );
  }
  const [contextOrganization] = context.values;
  const [boundOrganization] = read.values;
  const visible = [...rows]
    .filter(
      ([organization]) =>
        organization === contextOrganization &&
        organization === boundOrganization,
    )
    .map(([, row]) => ({ ...row }));
  return [[], visible];
}

function flattened(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
