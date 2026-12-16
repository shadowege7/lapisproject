import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { CurrentUser } from "@/lib/auth";

export interface GmReportStore {
  id: string;
  name: string;
  tracks_sprinters: boolean;
  archived_at: string | null;
}

export interface GmReportAccess {
  store: GmReportStore | null;
  canView: boolean;
  canEdit: boolean;
}

const NONE: GmReportAccess = { store: null, canView: false, canEdit: false };

/**
 * Whether this person may see or fill in a store's GM Report.
 *
 *  - Edit: the store's General Manager (their position, and the store is their
 *    main store), or a super admin. Not once the store is archived.
 *  - View: anyone who can edit, plus holders of a position an admin has ticked
 *    "View every store's GM Report" (the executives).
 *
 * Only where an admin has switched the report on for the store, and only for a
 * store the person can see at all — the store is read with their own client,
 * so the database's own visibility rules decide that part.
 *
 * The report tables are closed to everyone's own client (RLS), so this check
 * is what stands between a request and the data: every page and action that
 * reads or writes a report calls it first, then uses the admin client.
 *
 * The new columns are read on their own, and a failed read counts as "off", so
 * the rest of the app keeps working if this code ever runs before its
 * migration has been applied.
 */
export async function gmReportAccess(
  user: CurrentUser,
  dealershipId: string,
): Promise<GmReportAccess> {
  if (!user.isActive || !dealershipId) return NONE;
  const supabase = await createClient();

  const [{ data: store }, { data: flag, error: flagError }] = await Promise.all([
    supabase
      .from("dealerships")
      .select("id, name, tracks_sprinters, archived_at")
      .eq("id", dealershipId)
      .maybeSingle(),
    supabase
      .from("dealerships")
      .select("gm_report_enabled")
      .eq("id", dealershipId)
      .maybeSingle(),
  ]);
  if (!store || flagError || !flag?.gm_report_enabled) return NONE;

  const canEdit =
    !store.archived_at && (user.isSuperAdmin || user.budgetStoreId === store.id);
  const canView = canEdit || user.isSuperAdmin || (await viewsAllGmReports(user));

  return canView ? { store, canView, canEdit } : NONE;
}

/** Their position is one an admin has ticked to view every store's GM Report. */
export async function viewsAllGmReports(user: CurrentUser): Promise<boolean> {
  if (!user.isActive) return false;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("positions(can_view_gm_reports)")
    .eq("id", user.id)
    .maybeSingle();
  if (error) return false;
  return data?.positions?.can_view_gm_reports ?? false;
}

/**
 * The stores whose GM Report this person may open, for the dashboard buttons
 * and the viewer's store switcher. Same rules as gmReportAccess, for many
 * stores at once.
 */
export async function gmReportStoreIds(user: CurrentUser): Promise<Set<string>> {
  if (!user.isActive) return new Set();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("dealerships")
    .select("id, gm_report_enabled, archived_at")
    .eq("gm_report_enabled", true);
  if (error || !data) return new Set();

  if (user.isSuperAdmin || (await viewsAllGmReports(user))) {
    return new Set(data.map((d) => d.id));
  }
  return new Set(
    data
      .filter((d) => d.id === user.budgetStoreId && !d.archived_at)
      .map((d) => d.id),
  );
}
