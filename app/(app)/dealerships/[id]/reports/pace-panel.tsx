import { formatCurrency, formatMonth } from "@/lib/format";
import { projectMonthEnd } from "@/lib/projection";
import {
  budgetUnits,
  cumulativeUnits,
  cutoffDay,
  daysInMonth,
  hasMonth,
  monthTotals,
  shiftMonth,
  signed,
  type InsightDay,
} from "@/lib/insights";
import { PaceChart } from "./pace-chart";
import { saveBudget } from "../budget-actions";

interface Budget {
  new_units: number;
  used_units: number;
  sprinter_units: number;
}

const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

/**
 * Dealership Insights → Pace. Where the month stands against its budget and
 * against earlier months at the same point, and the running-units chart.
 *
 * For the month in progress, "same point" means through the last day whose
 * numbers are in (see cutoffDay). A finished month is compared whole.
 * Last year's month only appears once there is data for it.
 */
export function PacePanel({
  dealershipId,
  viewMonth,
  currentMonth,
  today,
  todayLogged,
  sprinters,
  rows,
  budget,
  canSetBudget,
  budgetSaved = false,
  budgetError,
}: {
  dealershipId: string;
  viewMonth: string;
  currentMonth: string;
  today: string;
  todayLogged: boolean;
  sprinters: boolean;
  /** Daily rows covering the viewed month, the month before, and the same month last year. */
  rows: InsightDay[];
  budget: Budget | null;
  /** Whether they may set this store's budget. Only offered for the month in progress. */
  canSetBudget: boolean;
  budgetSaved?: boolean;
  budgetError?: string;
}) {
  const isPast = viewMonth < currentMonth;
  const cut = cutoffDay(viewMonth, currentMonth, today, todayLogged);
  const monthDays = daysInMonth(viewMonth);
  const prevMonth = shiftMonth(viewMonth, -1);
  const lastYear = shiftMonth(viewMonth, -12);
  const prevDays = daysInMonth(prevMonth);
  const label = formatMonth(viewMonth).split(" ")[0];
  const prevLabel = formatMonth(prevMonth).split(" ")[0];

  const now = monthTotals(rows, viewMonth, cut, sprinters);
  const budgetTotal = budgetUnits(budget, sprinters);

  // Projected units the same way the New / Used cards round them: each
  // category on its own, then summed, so the two never disagree.
  const projected = isPast
    ? now.units
    : Math.round(projectMonthEnd(now.n, todayLogged)) +
      Math.round(projectMonthEnd(now.u, todayLogged)) +
      (sprinters ? Math.round(projectMonthEnd(now.s, todayLogged)) : 0);

  const daysLeft = isPast ? 0 : monthDays - cut;
  const toGo = budgetTotal - now.units;

  // New / used (/ Sprinter) against the budget pace: what each should have
  // sold by now if the month's budget were spread evenly over its days.
  const categories =
    budgetTotal > 0
      ? (
          [
            { label: "New", sold: now.n, budget: budget!.new_units },
            { label: "Used", sold: now.u, budget: budget!.used_units },
            ...(sprinters ? [{ label: "Sprinter", sold: now.s, budget: budget!.sprinter_units }] : []),
          ] as const
        ).map((c) => {
          const expected = isPast ? c.budget : (c.budget * cut) / monthDays;
          const tracking = isPast ? c.sold : Math.round(projectMonthEnd(c.sold, todayLogged));
          return { ...c, expected, tracking, ahead: c.sold - expected };
        })
      : [];

  // Same point last month (capped to its length) and last year.
  const comparisons: { label: string; through: number; units: number; gross: number }[] = [];
  for (const m of [prevMonth, lastYear]) {
    if (cut === 0 || !hasMonth(rows, m)) continue;
    const through = Math.min(cut, daysInMonth(m));
    const t = monthTotals(rows, m, through, sprinters);
    comparisons.push({ label: formatMonth(m), through, units: t.units, gross: t.gross });
  }

  const tile =
    "break-inside-avoid rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-[var(--surface)]";
  const tileLabel = "text-xs font-medium uppercase tracking-wide text-zinc-500";
  const tileValue = "mt-1 font-mono text-xl font-semibold tabular-nums";

  const versus = (diff: number) =>
    diff === 0 ? "on budget" : `${Math.abs(diff)} ${diff > 0 ? "over" : "under"} budget`;

  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold">
        Pace
        <span className="ml-2 font-normal text-zinc-400">
          {isPast
            ? `${formatMonth(viewMonth)}, full month`
            : cut > 0
              ? `through the ${ordinal(cut)}`
              : "nothing logged yet this month"}
        </span>
      </h2>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className={tile}>
          <p className={tileLabel}>Budget</p>
          {budgetTotal > 0 ? (
            <>
              <p className={tileValue}>{budgetTotal} units</p>
              <p className="mt-0.5 text-xs text-zinc-500">
                {budget!.new_units} new · {budget!.used_units} used
                {sprinters ? ` · ${budget!.sprinter_units} Sprinter` : ""}
              </p>
            </>
          ) : (
            <>
              <p className={`${tileValue} text-zinc-400`}>—</p>
              <p className="mt-0.5 text-xs text-zinc-500">No budget set for {label}.</p>
            </>
          )}
          {budgetSaved ? (
            <p role="status" className="mt-2 text-xs font-medium text-green-700 dark:text-green-400">
              Budget saved.
            </p>
          ) : null}
          {budgetError ? (
            <p role="alert" className="mt-2 text-xs font-medium text-red-700 dark:text-red-400">
              Couldn&apos;t save the budget: {budgetError}
            </p>
          ) : null}
          {canSetBudget && !isPast ? (
            <BudgetEditor
              dealershipId={dealershipId}
              budget={budget}
              sprinters={sprinters}
              label={budgetTotal > 0 ? "Edit budget" : "Set budget"}
              open={!!budgetError}
            />
          ) : null}
        </div>

        <div className={tile}>
          <p className={tileLabel}>{isPast ? "Sold" : "Tracking"}</p>
          <p className={`${tileValue} ${isPast ? "" : "text-blue-700 dark:text-blue-400"}`}>
            {projected} units
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            {budgetTotal > 0
              ? `${versus(projected - budgetTotal)}${
                  isPast ? ` · ${Math.round((projected / budgetTotal) * 100)}% of budget` : ""
                }`
              : isPast
                ? `${now.days} day${now.days === 1 ? "" : "s"} logged`
                : `${now.units} sold so far`}
          </p>
        </div>

        <div className={tile}>
          {isPast ? (
            <>
              <p className={tileLabel}>Gross per unit</p>
              <p className={tileValue}>
                {now.units > 0 ? formatCurrency(now.gross / now.units) : "—"}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500">{formatCurrency(now.gross)} total</p>
            </>
          ) : budgetTotal > 0 && toGo > 0 && daysLeft > 0 ? (
            <>
              <p className={tileLabel}>Needed per day</p>
              <p className={tileValue}>{(toGo / daysLeft).toFixed(1)} units</p>
              <p className="mt-0.5 text-xs text-zinc-500">
                {toGo} to go in {daysLeft} day{daysLeft === 1 ? "" : "s"}
                {cut > 0 ? ` · averaging ${(now.units / cut).toFixed(1)} so far` : ""}
              </p>
            </>
          ) : budgetTotal > 0 && toGo <= 0 ? (
            <>
              <p className={tileLabel}>Budget</p>
              <p className={tileValue}>Reached</p>
              <p className="mt-0.5 text-xs text-zinc-500">
                {now.units} sold against {budgetTotal}
              </p>
            </>
          ) : (
            <>
              <p className={tileLabel}>Daily average</p>
              <p className={tileValue}>{cut > 0 ? (now.units / cut).toFixed(1) : "—"} units</p>
              <p className="mt-0.5 text-xs text-zinc-500">
                {daysLeft} day{daysLeft === 1 ? "" : "s"} left in {label}
              </p>
            </>
          )}
        </div>
      </div>

      {categories.length ? (
        <ul className={`mt-3 grid grid-cols-1 gap-3 ${categories.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
          {categories.map((c) => {
            // Within half a unit counts as on pace: units are whole cars.
            const state = cut === 0 || c.budget <= 0 ? "none" : Math.abs(c.ahead) < 0.5 ? "on" : c.ahead > 0 ? "ahead" : "behind";
            const gap = Math.round(Math.abs(c.ahead));
            const vsBudget = c.tracking - c.budget;
            return (
              <li key={c.label} className={tile}>
                <div className="flex items-center justify-between gap-2">
                  <p className={tileLabel}>{c.label}</p>
                  {state === "none" ? null : (
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold ${
                        state === "behind"
                          ? "text-red-600 dark:text-red-400"
                          : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      <span aria-hidden>{state === "behind" ? "▼" : state === "ahead" ? "▲" : "●"}</span>
                      {isPast
                        ? state === "on"
                          ? "Hit budget"
                          : `${gap} ${state === "ahead" ? "over" : "under"} budget`
                        : state === "on"
                          ? "On budget pace"
                          : `${gap} ${state === "ahead" ? "ahead of" : "behind"} budget pace`}
                    </span>
                  )}
                </div>
                <p className={tileValue}>
                  {c.sold.toLocaleString("en-US")}
                  <span className="ml-1 text-sm font-normal text-zinc-500">
                    of {c.budget} {isPast ? "budget" : "budgeted"}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-zinc-500">
                  {c.budget <= 0
                    ? "No budget set for this type"
                    : isPast
                      ? `${Math.round((c.sold / c.budget) * 100)}% of budget`
                      : `Pace for today ${c.expected.toFixed(1)} · tracking ${c.tracking}${
                          vsBudget === 0 ? ", on budget" : `, ${Math.abs(vsBudget)} ${vsBudget > 0 ? "over" : "under"} budget`
                        }`}
                </p>
              </li>
            );
          })}
        </ul>
      ) : null}

      {comparisons.length ? (
        <ul className="mt-3 flex flex-col gap-2 sm:flex-row">
          {comparisons.map((c) => {
            const du = now.units - c.units;
            const dg = now.gross - c.gross;
            return (
              <li
                key={c.label}
                className="flex-1 rounded-xl border border-zinc-200 bg-white px-4 py-3 text-sm dark:border-zinc-800 dark:bg-[var(--surface)]"
              >
                <p className="text-xs text-zinc-500">
                  vs {c.label}
                  {isPast ? ", full month" : `, same point (1st–${ordinal(c.through)})`}
                </p>
                <p className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <span>
                    <span className="font-mono font-semibold tabular-nums">{signed(du)}</span>{" "}
                    <span className="text-zinc-500">
                      units ({now.units} vs {c.units})
                    </span>
                  </span>
                  <span>
                    <span className="font-mono font-semibold tabular-nums">
                      {dg === 0 ? "$0" : `${dg > 0 ? "+" : "−"}${formatCurrency(Math.abs(dg))}`}
                    </span>{" "}
                    <span className="text-zinc-500">gross</span>
                  </span>
                </p>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="mt-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-[var(--surface)]">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-zinc-500">
          Running units by day
        </p>
        <PaceChart
          monthLabel={label}
          previousLabel={prevLabel}
          daysInMonth={monthDays}
          current={cut > 0 ? cumulativeUnits(rows, viewMonth, cut, sprinters) : []}
          previous={hasMonth(rows, prevMonth) ? cumulativeUnits(rows, prevMonth, prevDays, sprinters) : []}
          lastYearLabel={formatMonth(lastYear)}
          lastYear={
            hasMonth(rows, lastYear) ? cumulativeUnits(rows, lastYear, daysInMonth(lastYear), sprinters) : []
          }
          budget={budgetTotal}
        />
      </div>
    </section>
  );
}

/**
 * The month's budget, editable in place. A plain <details>, so it opens and
 * closes without any client script; saving goes back to Insights.
 */
function BudgetEditor({
  dealershipId,
  budget,
  sprinters,
  label,
  open,
}: {
  dealershipId: string;
  budget: Budget | null;
  sprinters: boolean;
  label: string;
  open: boolean;
}) {
  const fields: [string, keyof Budget][] = [
    ["New", "new_units"],
    ["Used", "used_units"],
    ...(sprinters ? ([["Sprinter", "sprinter_units"]] as [string, keyof Budget][]) : []),
  ];
  return (
    <details className="group/budget mt-2 print:hidden" open={open}>
      <summary className="inline-block cursor-pointer list-none rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-semibold text-zinc-700 hover:border-blue-400 hover:text-blue-700 dark:border-zinc-700 dark:text-zinc-200 dark:hover:text-blue-400 [&::-webkit-details-marker]:hidden">
        <span className="group-open/budget:hidden">{label}</span>
        <span className="hidden group-open/budget:inline">Cancel</span>
      </summary>
      <form action={saveBudget} className="mt-2 flex flex-wrap items-end gap-2">
        <input type="hidden" name="dealership_id" value={dealershipId} />
        <input type="hidden" name="from" value="insights" />
        {fields.map(([text, name]) => (
          <label key={name} className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
            {text}
            <input
              type="number"
              name={name}
              min={0}
              step={1}
              inputMode="numeric"
              defaultValue={budget?.[name] ?? 0}
              className="w-16 rounded-md border border-zinc-300 bg-transparent px-2 py-1.5 text-sm tabular-nums outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 dark:border-zinc-700"
            />
          </label>
        ))}
        <button
          type="submit"
          className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          Save
        </button>
      </form>
    </details>
  );
}
