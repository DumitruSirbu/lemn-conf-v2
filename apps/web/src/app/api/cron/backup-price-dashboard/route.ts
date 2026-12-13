import { NextResponse, type NextRequest } from "next/server";

import type { BackupStatus } from "@/lib/server/backup-price-dashboard";
import { runPriceDashboardBackup } from "@/lib/server/backup-price-dashboard";
import { isAuthorizedCronRequest } from "@/lib/server/cron-auth";
import { getOrganizationDirectory } from "@/lib/server/organization/organization-directory-instance";

// Talks to Postgres and Blob with Node's `crypto`; must not run on the Edge runtime.
export const runtime = "nodejs";
// Reads `request.headers` on every call and must never serve a cached/stale response.
export const dynamic = "force-dynamic";

/** The same answers as `backup-designs`: a backup that did not happen must not look like one that did. A failed export
 *  is `503`; a failed rotation is `200` (the snapshot was written) and shows in the body's `status`. */
const HTTP_STATUS_BY_BACKUP_STATUS: Record<BackupStatus, number> = {
  ok: 200,
  "rotation-failed": 200,
  "export-failed": 503,
};

/** Daily backup of every manufacturer's price dashboard tables (price-book versions, availability log and head, kitchen
 *  defaults, translations) to Vercel Blob under `backups/organizations/<id>/price-dashboard/`, triggered by the cron
 *  declared in `vercel.json`. The organizations are listed from the directory and never resolved from the request's
 *  host. The body lists each organization's outcome by id, with a stable error code and never an exception message; a
 *  failure in any organization is `503`, and the others are still backed up. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isAuthorizedCronRequest(request.headers)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await runPriceDashboardBackup({
    listOrganizations: (filter) =>
      getOrganizationDirectory().listOrganizations(filter),
  });
  return NextResponse.json(result, {
    status: HTTP_STATUS_BY_BACKUP_STATUS[result.status],
  });
}
