import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { hasLocale } from "next-intl";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { routing } from "@/i18n/routing";
import { cabinetTieringOf } from "@/lib/server/entitlement/cabinet-tiering";
import { cabinetLocksOf } from "@/lib/server/entitlement/page-cabinet-locks";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import { readNewKitchenDefaults } from "@/lib/server/price-dashboard/new-kitchen-defaults";
import { RoomScreen } from "@/room/room-screen";

export default async function RoomPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  // The route is a shell and nothing else (M7 criterion 17): one client component, no copy key, no
  // field, no style, no `"use client"` — which is what keeps the whole of Step 1's surface under
  // `src/room`, where the wave's lint gates read it.
  //
  // **It parses nothing, on purpose** (ruling R9). Next reuses a page segment on a back/forward
  // navigation, so a parse made here and handed down would describe the entry the customer left
  // rather than the one they are looking at; the screen reads `useSearchParams` instead, and D5 is
  // unrepresentable because there is no second reading of the URL to believe.
  //
  // `connection()` is what keeps the route out of the prerender manifest now that no request-time
  // input is consumed here (`next/dist/docs/01-app/03-api-reference/04-functions/connection.md`).
  // It replaces an `await searchParams` whose only remaining job was that side effect — a read
  // nobody used, which the next reader would have deleted as dead and silently made the route
  // static. `next build`'s route table is the check, not this comment.
  await connection();
  // The settings a kitchen created from this load starts with. The read waits at most its deadline, then gives the fixed
  // fallbacks (ADR 0178).
  const organization = await resolveRequestOrganization();
  const newKitchenSettings = await readNewKitchenDefaults(organization.id);
  // No design exists yet: a kitchen made here starts as the seeded one, and a tier does not depend on depth.
  const cabinetLocks = await cabinetLocksOf({
    organization,
    readCookies: cookies,
    nowMs: Date.now(),
    tiering: cabinetTieringOf(KITCHEN_L_DESIGN),
  });
  // Nothing locked is the screen's own default, so the prop is passed only when there is something to say.
  return cabinetLocks.length === 0 ? (
    <RoomScreen newKitchenSettings={newKitchenSettings} />
  ) : (
    <RoomScreen
      newKitchenSettings={newKitchenSettings}
      cabinetLocks={cabinetLocks}
    />
  );
}
