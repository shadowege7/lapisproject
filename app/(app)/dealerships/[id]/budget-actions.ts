"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { monthStartISODate } from "@/lib/format";

/**
 * Sets a store's unit goal for a month.
 *
 * Two kinds of people may do it:
 *  - Anyone with budget access (super admins, or "Allow budget editing"),
 *    for any store. Written with their own client, so the
 *    `store_budgets_write` policy decides.
 *  - A General Manager, for their main store only. The database policy doesn't
 *    know about positions, so it's checked here instead — position and main
 *    store come from the profile (only a super admin can change either), and
 *    the store must be one they can see and not archived — and then written
 *    with the admin client. A GM can't write budgets any other way: their own
 *    client is still refused by the policy.
 *
 * `from=insights` sends them back to Dealership Insights instead of the store page.
 */
export async function saveBudget(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const dealershipId = String(formData.get("dealership_id") ?? "");
  const back =
    formData.get("from") === "insights"
      ? `/dealerships/${dealershipId}/reports`
      : `/dealerships/${dealershipId}`;
  const fail = (message: string): never =>
    redirect(`${back}?budget_error=${encodeURIComponent(message)}`);

  if (!user.isActive) redirect("/login?error=Your+account+has+been+disabled");

  const supabase = await createClient();
  let asGeneralManager = false;

  if (!user.canEditBudgets) {
    if (!user.budgetStoreId || user.budgetStoreId !== dealershipId) {
      fail("You can only set the budget for your own store.");
    }
    // Their own client: returns the store only if they have access to it.
    const { data: store } = await supabase
      .from("dealerships")
      .select("id, archived_at")
      .eq("id", dealershipId)
      .maybeSingle();
    if (!store) fail("You can only set the budget for your own store.");
    if (store?.archived_at) fail("This store is archived.");
    asGeneralManager = true;
  }

  // Only ever the current month: the form is for setting this month's goal,
  // and accepting an arbitrary month from a form field would let a stray value
  // rewrite a past month's target.
  const month = monthStartISODate();

  const count = (name: string) => {
    const value = Math.trunc(Number(formData.get(name) ?? 0));
    return Number.isFinite(value) && value > 0 ? value : 0;
  };

  const row = {
    dealership_id: dealershipId,
    month,
    new_units: count("new_units"),
    used_units: count("used_units"),
    sprinter_units: count("sprinter_units"),
    updated_at: new Date().toISOString(),
    updated_by: user.id,
  };

  const { error } = asGeneralManager
    ? await createAdminClient()
        .from("store_budgets")
        .upsert(row, { onConflict: "dealership_id,month" })
    : await supabase
        .from("store_budgets")
        .upsert(row, { onConflict: "dealership_id,month" });

  if (error) fail(error.message);

  revalidatePath(`/dealerships/${dealershipId}`);
  revalidatePath(`/dealerships/${dealershipId}/reports`);
  revalidatePath("/dashboard");
  redirect(`${back}?budget=saved`);
}
