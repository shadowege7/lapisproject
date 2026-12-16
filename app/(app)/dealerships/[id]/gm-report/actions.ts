"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { gmReportAccess } from "@/lib/gm-report-access";
import { monthStartISODate, todayISODate } from "@/lib/format";
import {
  GM_BUDGET_FIELDS,
  SECTIONS,
  emptyFigures,
  monthOf,
  parseFigure,
  shiftMonthStart,
  weekStartFor,
  type Figures,
} from "@/lib/gm-report";

/**
 * Reads the form's figures for the lines this store has. Counts and hours
 * can't go below zero; dollar figures can (a loser deal drags a PVR negative).
 */
function readFigures(formData: FormData, tracksSprinters: boolean): Figures {
  const figures = emptyFigures();
  for (const section of SECTIONS) {
    for (const line of section.lines) {
      if (line.sprinter && !tracksSprinters) continue;
      const value = parseFigure(String(formData.get(line.field) ?? ""), line.format);
      figures[line.field] = line.format === "money" ? value : Math.max(0, value);
    }
  }
  return figures;
}

/** Signs in and checks this person may fill in this store's report. */
async function editorFor(dealershipId: string, back: string) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const access = await gmReportAccess(user, dealershipId);
  if (!access.canEdit || !access.store) {
    redirect(`${back}?error=${encodeURIComponent("Only this store's General Manager can change its GM Report.")}`);
  }
  return { user, store: access.store };
}

/**
 * Saves a week's month-to-date numbers. The week comes from "Numbers
 * through": a later save in the same week replaces it, other weeks stay put.
 *
 * For the month in progress, and for the month just ended — so the GM can
 * put in its final numbers (through the last day) once it's over. Anything
 * older is closed.
 */
export async function saveGmWeek(formData: FormData) {
  const dealershipId = String(formData.get("dealership_id") ?? "");
  const base = `/dealerships/${dealershipId}/gm-report`;
  const { user, store } = await editorFor(dealershipId, base);

  const current = monthStartISODate();
  const month = String(formData.get("month") ?? current);
  const back = month === current ? base : `${base}?month=${month.slice(0, 7)}&`;
  const sep = month === current ? "?" : "";
  if (month !== current && month !== shiftMonthStart(current, -1)) {
    redirect(`${base}?error=${encodeURIComponent("Only this month and last month can be changed.")}`);
  }
  const today = todayISODate();
  const through = String(formData.get("through_date") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(through) || monthOf(through) !== month || through > today) {
    redirect(`${back}${sep}error=${encodeURIComponent("Pick a “numbers through” date in that month, no later than today.")}`);
  }
  const weekStart = weekStartFor(through);

  const { error } = await createAdminClient()
    .from("gm_report_entries")
    .upsert(
      {
        dealership_id: dealershipId,
        week_start: weekStart,
        month,
        through_date: through,
        ...readFigures(formData, store.tracks_sprinters),
        updated_at: new Date().toISOString(),
        updated_by: user.id,
      },
      { onConflict: "dealership_id,week_start" },
    );
  if (error) {
    redirect(`${back}${sep}week=${weekStart}&error=${encodeURIComponent(error.message)}`);
  }

  revalidatePath(base);
  revalidatePath("/dashboard");
  redirect(`${back}${sep}week=${weekStart}&saved=1`);
}

/**
 * Saves the month's budget. Units sold go to store_budgets — the same numbers
 * the dashboard and Insights pace against — and everything else to
 * gm_report_budgets. Only for the month in progress; the GM can come back and
 * change it any time that month.
 */
export async function saveGmBudget(formData: FormData) {
  const dealershipId = String(formData.get("dealership_id") ?? "");
  const base = `/dealerships/${dealershipId}/gm-report`;
  const { user, store } = await editorFor(dealershipId, `${base}/budget`);

  const month = monthStartISODate();
  const figures = readFigures(formData, store.tracks_sprinters);
  const now = new Date().toISOString();
  const admin = createAdminClient();

  const { data: existing } = await admin
    .from("gm_report_budgets")
    .select("dealership_id")
    .eq("dealership_id", dealershipId)
    .eq("month", month)
    .maybeSingle();

  const gm = Object.fromEntries(GM_BUDGET_FIELDS.map((f) => [f, figures[f]]));
  const { error } = await admin.from("gm_report_budgets").upsert(
    {
      dealership_id: dealershipId,
      month,
      ...gm,
      updated_at: now,
      updated_by: user.id,
      ...(existing ? {} : { created_at: now, created_by: user.id }),
    },
    { onConflict: "dealership_id,month" },
  );

  // Units: only the columns this store uses, so a store without Sprinters
  // never has its Sprinter budget touched.
  const { error: unitsError } = error
    ? { error: null }
    : await admin.from("store_budgets").upsert(
        {
          dealership_id: dealershipId,
          month,
          new_units: figures.new_sold,
          used_units: figures.used_sold,
          ...(store.tracks_sprinters ? { sprinter_units: figures.sprinter_sold } : {}),
          updated_at: now,
          updated_by: user.id,
        },
        { onConflict: "dealership_id,month" },
      );

  const problem = error ?? unitsError;
  if (problem) {
    redirect(`${base}/budget?error=${encodeURIComponent(problem.message)}`);
  }

  revalidatePath(base);
  revalidatePath(`/dealerships/${dealershipId}`);
  revalidatePath(`/dealerships/${dealershipId}/reports`);
  revalidatePath("/dashboard");
  redirect(`${base}?budget=saved`);
}
