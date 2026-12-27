import type { Capability } from "../account/capabilities.js";

/** The two kinds `organizations.kind` holds. */
export type AdminOrganizationKind = "consumer" | "manufacturer";

/** Every page of the staff area, in the navigation's order. */
export const ADMIN_PAGES = [
  "kitchens",
  "translations",
  "audit",
  "cabinets",
  "hardware",
  "materials",
  "accessories",
  "defaults",
  "publish",
  "presets",
  "settings",
  "team",
] as const;
export type AdminPage = (typeof ADMIN_PAGES)[number];

export const ADMIN_PAGE_CAPABILITY: Readonly<Record<AdminPage, Capability>> = {
  kitchens: "design.read.any",
  translations: "translation.edit",
  audit: "audit.read",
  cabinets: "price.edit",
  hardware: "price.edit",
  materials: "price.edit",
  accessories: "price.edit",
  defaults: "price.edit",
  publish: "price.edit",
  presets: "preset.manage",
  settings: "organization.manage",
  team: "user.manage",
};

/** The consumer organization shows no prices (owner, 2026-12-27), so it has no price dashboard. */
const PRICE_CAPABILITY: Capability = "price.edit";

/** Whether an organization of this kind has the page at all, whoever asks. A page it has not is not found. */
export function hasAdminPage(
  kind: AdminOrganizationKind,
  page: AdminPage,
): boolean {
  return (
    kind === "manufacturer" || ADMIN_PAGE_CAPABILITY[page] !== PRICE_CAPABILITY
  );
}

/**
 * The pages an account sees in an organization of this kind, in `ADMIN_PAGES` order. It takes the capabilities the
 * session holds, not its role: an unconfirmed address holds fewer than its role names.
 */
export function staffPagesFor(
  held: readonly Capability[],
  kind: AdminOrganizationKind,
): readonly AdminPage[] {
  return ADMIN_PAGES.filter(
    (page) =>
      hasAdminPage(kind, page) && held.includes(ADMIN_PAGE_CAPABILITY[page]),
  );
}
