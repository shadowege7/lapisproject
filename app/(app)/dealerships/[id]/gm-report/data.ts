import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  ENTRY_FIELDS,
  GM_BUDGET_FIELDS,
  emptyFigures,
  type Figures,
} from "@/lib/gm-report";

/*
 * Reads for the GM Report. The report tables are closed to everyone's own
 * client, so these use the admin client — every caller has already passed
 * gmReportAccess for this store.
 */

export interface Stamp {
  at: string;
  by: string | null;
}

export interface BudgetLoad {
  figures: Figures;
  /** False until the GM has saved a budget for the month. */
  set: boolean;
  created: Stamp | null;
  updated: Stamp | null;
}

export interface WeekEntry {
  weekStart: string;
  through: string;
  figures: Figures;
  updated: Stamp;
}

async function names(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return new Map();
  const { data } = await createAdminClient()
    .from("profiles")
    .select("id, full_name, email")
    .in("id", wanted);
  return new Map((data ?? []).map((p) => [p.id, p.full_name || p.email]));
}

export async function loadBudget(dealershipId: string, month: string): Promise<BudgetLoad> {
  const admin = createAdminClient();
  const [{ data: units }, { data: row }] = await Promise.all([
    admin
      .from("store_budgets")
      .select("new_units, used_units, sprinter_units")
      .eq("dealership_id", dealershipId)
      .eq("month", month)
      .maybeSingle(),
    admin
      .from("gm_report_budgets")
      .select("*")
      .eq("dealership_id", dealershipId)
      .eq("month", month)
      .maybeSingle(),
  ]);

  const figures = emptyFigures();
  figures.new_sold = units?.new_units ?? 0;
  figures.used_sold = units?.used_units ?? 0;
  figures.sprinter_sold = units?.sprinter_units ?? 0;
  if (row) for (const f of GM_BUDGET_FIELDS) figures[f] = Number(row[f] ?? 0);

  const who = await names([row?.created_by, row?.updated_by]);
  return {
    figures,
    set: !!row,
    created: row ? { at: row.created_at, by: who.get(row.created_by ?? "") ?? null } : null,
    updated: row ? { at: row.updated_at, by: who.get(row.updated_by ?? "") ?? null } : null,
  };
}

/** Every saved week of the month, oldest first. */
export async function loadWeeks(dealershipId: string, month: string): Promise<WeekEntry[]> {
  const { data } = await createAdminClient()
    .from("gm_report_entries")
    .select("*")
    .eq("dealership_id", dealershipId)
    .eq("month", month)
    .order("week_start", { ascending: true });
  const rows = data ?? [];
  const who = await names(rows.map((r) => r.updated_by));
  return rows.map((r) => {
    const figures = emptyFigures();
    for (const f of ENTRY_FIELDS) figures[f] = Number(r[f] ?? 0);
    return {
      weekStart: r.week_start,
      through: r.through_date,
      figures,
      updated: { at: r.updated_at, by: who.get(r.updated_by ?? "") ?? null },
    };
  });
}

/**
 * The month just ended still needs its final numbers: it was in use (a week
 * or a budget saved) but nothing has been saved through its last day.
 */
export async function needsFinalNumbers(
  dealershipId: string,
  month: string,
  monthEnd: string,
): Promise<boolean> {
  const admin = createAdminClient();
  const [{ data: weeks }, { data: budget }] = await Promise.all([
    admin
      .from("gm_report_entries")
      .select("through_date")
      .eq("dealership_id", dealershipId)
      .eq("month", month),
    admin
      .from("gm_report_budgets")
      .select("month")
      .eq("dealership_id", dealershipId)
      .eq("month", month)
      .maybeSingle(),
  ]);
  const used = (weeks?.length ?? 0) > 0 || !!budget;
  return used && !(weeks ?? []).some((w) => w.through_date === monthEnd);
}
