import type { StatementScope } from "./scoped-executor.js";
import { sqlFragment, statementFrom } from "./sql-fragment.js";
import type { SqlFragment } from "./sql-fragment.js";

/**
 * `NeonKitchenUsageReader`'s statements (ADR 0178 A-17 and A-18). Each counts the saved designs of one organization
 * that a client has not deleted (`designs.deleted_by_client_at`, `0016`), one design once. Every builder takes its
 * organization from the scope alone (ADR 0197 decision 7), and a fragment takes it as an operand, so a design of
 * another organization is never counted, and never makes an item look in use. The two that count in SQL read the
 * stored document as it was written, which is exact only where migration rewrites neither the path nor what it holds:
 * a tier id in `settings` and a body's build id are neither rewritten. A colour, a handle and a built-in accessory
 * are not counted here, because what counts as using them depends on what migration rewrites
 * (`readDesignPageStatement` serves those).
 */

/** The `settings` key that names the tier of each kind of whole-kitchen choice. */
export type TierSettingKey = "materialTierId" | "hardwareTierId";

export function tierSettingKeyOf(
  kind: "material" | "hardware",
): TierSettingKey {
  return kind === "material" ? "materialTierId" : "hardwareTierId";
}

export interface TierUsageInput {
  readonly settingKey: TierSettingKey;
  readonly tierId: string;
  /** Whether a design that names no tier is priced at this one, as the book's fallback. */
  readonly isFallback: boolean;
}

/**
 * What a tier predicate reads of the tier, each as a SQL expression: bound values where one tier is counted, columns of a
 * relation where a statement asks it of many (the publish's guard). The predicate adds the casts, so a count's text is the
 * same whichever way its operands are given.
 */
export interface TierUsageOperands {
  /** The organization whose designs are counted, as a bare value: the predicate adds the cast. */
  readonly organizationId: SqlFragment;
  readonly settingKey: SqlFragment;
  readonly tierId: SqlFragment;
  readonly isFallback: SqlFragment;
}

/**
 * The one definition of a counted design that chose a tier, over `designs d`: one of the organization that its client
 * has not deleted, whose settings name the tier, and, for the fallback tier, one whose settings name none (no
 * `settings`, or none of this key). A design that names another tier is not counted, whatever the fallback is. Both
 * the count below and the publish's guard (`price-book-statements.ts`) splice this text, so they cannot disagree
 * about who uses a tier.
 */
export function designChoosesTier(operands: TierUsageOperands): SqlFragment {
  const { organizationId, settingKey, tierId, isFallback } = operands;
  return sqlFragment`
    d.organization_id = ${organizationId}::bigint
      and d.deleted_by_client_at is null
      and coalesce(
        d.document #>> array['settings', ${settingKey}::text],
        case when ${isFallback}::boolean then ${tierId}::text end
      ) = ${tierId}::text
  `;
}

/** What a bodies predicate reads, each as a SQL expression, as `TierUsageOperands` does. */
export interface BodyUsageOperands {
  readonly organizationId: SqlFragment;
  /** The set the domain computed for a linked accessory (`buildIdsPricedAs`), never a list kept here, as a `text[]`. */
  readonly buildIds: SqlFragment;
}

/**
 * The one definition of a counted design that places at least one of the bodies, over `designs d`: one of the
 * organization that its client has not deleted. A `placements` that is not an array counts as none. Shared as
 * `designChoosesTier` is.
 */
export function designPlacesBodies(operands: BodyUsageOperands): SqlFragment {
  const { organizationId, buildIds } = operands;
  return sqlFragment`
    d.organization_id = ${organizationId}::bigint
      and d.deleted_by_client_at is null
      and exists (
        select 1
        from jsonb_array_elements(
          case when jsonb_typeof(d.document -> 'placements') = 'array' then d.document -> 'placements' else '[]'::jsonb end
        ) as placement
        where placement #>> '{body,buildId}' = any(${buildIds}::text[])
      )
  `;
}

export function countDesignsChoosingTierStatement<Statement>(
  scope: StatementScope<Statement>,
  input: TierUsageInput,
): Statement {
  const predicate = designChoosesTier({
    organizationId: sqlFragment`${scope.organizationId}`,
    settingKey: sqlFragment`${input.settingKey}`,
    tierId: sqlFragment`${input.tierId}`,
    isFallback: sqlFragment`${input.isFallback}`,
  });
  return statementFrom(
    scope.sql,
    sqlFragment`
    select count(*)::int as designs
    from designs d
    where ${predicate}
  `,
  );
}

export function countDesignsPlacingBodiesStatement<Statement>(
  scope: StatementScope<Statement>,
  buildIds: readonly string[],
): Statement {
  const predicate = designPlacesBodies({
    organizationId: sqlFragment`${scope.organizationId}`,
    buildIds: sqlFragment`${buildIds}`,
  });
  return statementFrom(
    scope.sql,
    sqlFragment`
    select count(*)::int as designs
    from designs d
    where ${predicate}
  `,
  );
}

/**
 * One page of the organization's designs a client has not deleted, in `id` order, as the stored rows: the reader
 * migrates each as the product does and asks the domain's own predicate of it. Keyset, not `offset`
 * (`design-row-source.ts`): a design saved during the walk cannot shift a later page. `afterId` is exclusive; the
 * empty text sorts before every id.
 */
export function readDesignPageStatement<Statement>(
  scope: StatementScope<Statement>,
  page: { readonly afterId: string; readonly pageSize: number },
): Statement {
  return scope.sql`
    select d.id, d.schema_version, d.document
    from designs d
    where d.organization_id = ${scope.organizationId}::bigint
      and d.deleted_by_client_at is null
      and d.id > ${page.afterId}::text
    order by d.id
    limit ${page.pageSize}::int
  `;
}
