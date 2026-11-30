import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Keeps a person's Launchpad store in step with their Sales Portal main store.
 *
 * The two apps keep separate store lists — `dealerships` here, `stores` in the
 * Launchpad — describing the same rooftops under the same names, so the match
 * is by name (case-insensitive). The Launchpad does the same in reverse
 * (lib/sales-portal-sync there), so a move made in either app shows in both.
 *
 * Setting the main store to "None" leaves the Launchpad store alone: "None"
 * here means "notify me for every store", which says nothing about where
 * someone works. A store with no Launchpad twin (Test Store) does the same.
 *
 * Runs with the service role, after the caller has checked the user may
 * change main stores. Failures are logged, not thrown — the main store
 * itself has already been saved.
 */
export async function syncStoreFromMainStore(
  userId: string,
  dealershipId: string | null,
): Promise<void> {
  if (!dealershipId) return;
  const admin = createAdminClient();

  const { data: dealership } = await admin
    .from("dealerships")
    .select("name")
    .eq("id", dealershipId)
    .maybeSingle();
  if (!dealership?.name) return;

  const { data: store } = await admin
    .from("stores")
    .select("id")
    .ilike("name", dealership.name.trim().replace(/[\\%_]/g, (c) => `\\${c}`))
    .limit(1)
    .maybeSingle();
  if (!store) return;

  const { error } = await admin
    .from("profiles")
    .update({ store_id: store.id })
    .eq("id", userId);
  if (error) {
    console.error("[launchpad-sync] could not set Launchpad store", {
      userId,
      dealershipId,
      message: error.message,
    });
  }
}
