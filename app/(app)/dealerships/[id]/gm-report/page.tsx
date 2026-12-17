import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { gmReportAccess, gmReportStoreIds } from "@/lib/gm-report-access";
import {
  APP_TIME_ZONE,
  formatMonth,
  formatShortDay,
  monthEndISODate,
  monthStartISODate,
  todayISODate,
} from "@/lib/format";
import { dayOf, emptyFigures, shiftMonthStart, weekStartFor } from "@/lib/gm-report";
import { StoreSwitcher } from "../reports/store-switcher";
import { loadBudget, loadWeeks, needsFinalNumbers, type Stamp } from "./data";
import { WeekForm } from "./week-form";

const stampDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: APP_TIME_ZONE, month: "short", day: "numeric" });

const monthName = (month: string) => formatMonth(month).split(" ")[0];

/**
 * The weekly GM Report for one store.
 *
 * The store's General Manager fills it in (this month, and last month until
 * its final numbers are in); executives and super admins read it. Everyone
 * else gets a 404 — see gmReportAccess.
 */
export default async function GmReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    month?: string;
    week?: string;
    saved?: string;
    budget?: string;
    error?: string;
  }>;
}) {
  const { id: dealershipId } = await params;
  const query = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const access = await gmReportAccess(user, dealershipId);
  if (!access.canView || !access.store) notFound();
  const store = access.store;

  const current = monthStartISODate();
  const lastMonth = shiftMonthStart(current, -1);
  const today = todayISODate();
  const requested = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month ?? "") ? `${query.month}-01` : current;
  const month = requested > current ? current : requested;
  const isCurrent = month === current;
  const monthEnd = monthEndISODate(month);
  // This month, and last month so its final numbers can go in.
  const editable = access.canEdit && (isCurrent || month === lastMonth);

  const [budget, weeks, finishLastMonth, switchIds] = await Promise.all([
    loadBudget(dealershipId, month),
    loadWeeks(dealershipId, month),
    access.canEdit && isCurrent
      ? needsFinalNumbers(dealershipId, lastMonth, monthEndISODate(lastMonth))
      : Promise.resolve(false),
    gmReportStoreIds(user),
  ]);

  // A new month starts with its budget — unless last month still needs
  // finishing, which comes first.
  // Only for the store's own GM: a super admin dropping in to read it isn't sent off.
  const isStoreGm = user.budgetStoreId === dealershipId;
  if (editable && isStoreGm && isCurrent && !budget.set && !finishLastMonth && !query.error) {
    redirect(`/dealerships/${dealershipId}/gm-report/budget`);
  }

  // Which day the numbers run through when the GM opens the report: today
  // (California time) this month, or the last day when finishing last month.
  const defaultThrough = isCurrent ? today : monthEnd;
  const openWeek = editable ? weekStartFor(defaultThrough) : null;

  const weekStarts = [...new Set([...weeks.map((w) => w.weekStart), ...(openWeek ? [openWeek] : [])])].sort();
  const selected =
    query.week && weekStarts.includes(query.week)
      ? query.week
      : (openWeek ?? weeks.at(-1)?.weekStart ?? null);
  const entry = weeks.find((w) => w.weekStart === selected) ?? null;
  // A week not saved yet starts from the latest earlier week, so the GM only
  // changes what moved.
  const carried = !entry && editable ? weeks.filter((w) => w.weekStart < (selected ?? "")).at(-1) ?? null : null;
  const figures = entry?.figures ?? carried?.figures ?? emptyFigures();
  // The week being filled in starts at today's date, even if it was last
  // saved a day or two ago; an earlier week keeps the date it was saved with.
  const through = selected === openWeek ? defaultThrough : (entry?.through ?? defaultThrough);

  const supabase = await createClient();
  const { data: switchable } = switchIds.size > 1
    ? await supabase.from("dealerships").select("id, name, sort_order").in("id", [...switchIds]).is("archived_at", null).order("sort_order", { ascending: true, nullsFirst: false }).order("name")
    : { data: [] };

  const base = `/dealerships/${dealershipId}/gm-report`;
  const href = (m: string, week?: string) =>
    `${base}?month=${m.slice(0, 7)}${week ? `&week=${week}` : ""}`;

  const stamp = (s: Stamp | null) => (s ? `${stampDay(s.at)}${s.by ? ` by ${s.by}` : ""}` : "");
  const changed =
    budget.created && budget.updated && stampDay(budget.created.at) !== stampDay(budget.updated.at)
      ? ` · changed ${stampDay(budget.updated.at)}`
      : "";

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <Link href="/dashboard" className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-400">
        ← Dashboard
      </Link>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            GM Report · {formatMonth(month)}
          </p>
          <h1 className="text-2xl tracking-tight">{store.name}</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {entry
              ? `Numbers through ${formatShortDay(entry.through)} — day ${dayOf(entry.through)} of ${dayOf(monthEnd)}. Saved ${stamp(entry.updated)}.`
              : editable
                ? carried
                  ? `Not saved yet — starting from the ${formatShortDay(carried.through)} numbers.`
                  : "Not saved yet."
                : null}
          </p>
          <nav className="mt-2 flex gap-4 text-sm font-medium print:hidden" aria-label="Month">
            <Link href={href(shiftMonthStart(month, -1))} className="text-blue-700 hover:underline dark:text-blue-400">
              ← {monthName(shiftMonthStart(month, -1))}
            </Link>
            {isCurrent ? null : (
              <Link href={href(shiftMonthStart(month, 1))} className="text-blue-700 hover:underline dark:text-blue-400">
                {monthName(shiftMonthStart(month, 1))} →
              </Link>
            )}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {access.canEdit ? null : (
            <StoreSwitcher stores={switchable ?? []} currentId={dealershipId} section="gm-report" />
          )}
          {weekStarts.length > 0 ? (
            <div role="group" aria-label="Week" className="flex flex-wrap items-center gap-1 rounded-full border border-zinc-200 bg-white p-1 dark:border-zinc-800 dark:bg-[var(--surface)]">
              <span className="px-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Week of</span>
              {weekStarts.map((w) => (
                <Link
                  key={w}
                  href={href(month, w)}
                  aria-current={w === selected ? "page" : undefined}
                  className={`rounded-full px-3 py-1.5 text-sm font-medium ${
                    w === selected ? "btn-primary" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  }`}
                >
                  {formatShortDay(w)}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {query.saved ? <Banner tone="good">Saved.</Banner> : null}
      {query.budget === "saved" ? <Banner tone="good">Budget saved.</Banner> : null}
      {query.error ? <Banner tone="bad">Couldn&apos;t save: {query.error}</Banner> : null}

      {finishLastMonth ? (
        <Banner tone="warn">
          {monthName(lastMonth)} is over — put in its final numbers, through{" "}
          {formatShortDay(monthEndISODate(lastMonth))}.{" "}
          <Link href={href(lastMonth)} className="font-semibold underline">
            Finish {monthName(lastMonth)}
          </Link>
        </Banner>
      ) : null}
      {editable && !isCurrent ? (
        <Banner tone="warn">
          Final numbers for {monthName(month)}: set “Numbers through” to {formatShortDay(monthEnd)} and save.
        </Banner>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-transparent dark:text-zinc-300">
        {budget.set ? (
          <span>
            <strong className="text-zinc-900 dark:text-zinc-100">Budget set {stamp(budget.created)}</strong>
            {changed}
          </span>
        ) : (
          <span>No budget set for {monthName(month)}.</span>
        )}
        {access.canEdit && isCurrent ? (
          <Link
            href={`${base}/budget`}
            className="rounded-full border border-zinc-300 bg-white px-3 py-1 text-sm font-semibold text-zinc-800 hover:border-blue-400 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-100"
          >
            {budget.set ? "Edit budget" : "Set budget"}
          </Link>
        ) : null}
        {!access.canEdit ? <span>View only.</span> : null}
      </div>

      {entry || editable ? (
        <WeekForm
          key={`${month}-${selected}`}
          dealershipId={dealershipId}
          month={month}
          daysInMonth={dayOf(monthEnd)}
          tracksSprinters={store.tracks_sprinters}
          figures={figures}
          budget={budget.figures}
          budgetSet={budget.set}
          through={through}
          minThrough={month}
          maxThrough={isCurrent ? today : monthEnd}
          editable={editable}
        />
      ) : (
        <p className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-700">
          No GM Report saved for {formatMonth(month)}.
        </p>
      )}
    </div>
  );
}

function Banner({ tone, children }: { tone: "good" | "bad" | "warn"; children: React.ReactNode }) {
  const style = {
    good: "bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-300",
    bad: "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300",
    warn: "bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200",
  }[tone];
  return (
    <p role={tone === "bad" ? "alert" : "status"} className={`rounded-lg px-4 py-3 text-sm ${style}`}>
      {children}
    </p>
  );
}
