"use client";

import { useMemo, useState } from "react";
import {
  dayOf,
  formatFigure,
  inputFigure,
  paceFor,
  parseFigure,
  projector,
  sectionsFor,
  totals,
  versusBudget,
  type Field,
  type Figures,
} from "@/lib/gm-report";
import { formatCurrency } from "@/lib/format";
import { saveGmWeek } from "./actions";
import {
  CELL,
  Delta,
  FIGURE,
  FOOT_ROW,
  HEAD_CELL,
  INPUT,
  PaceCell,
  ProfitBand,
  ROW,
  SectionCard,
  SummaryCards,
} from "./report-table";

const MONEY = { kind: "total", format: "money" } as const;

/**
 * A week of the GM Report: month-to-date figures against the month's budget,
 * with totals and pacing worked out as the GM types (and as they move the
 * "numbers through" date, since pacing depends on it).
 *
 * The same component shows a report read-only: plain figures, no form.
 */
export function WeekForm({
  dealershipId,
  month,
  daysInMonth,
  tracksSprinters,
  figures,
  budget,
  budgetSet,
  through: initialThrough,
  minThrough,
  maxThrough,
  editable,
}: {
  dealershipId: string;
  month: string;
  daysInMonth: number;
  tracksSprinters: boolean;
  figures: Figures;
  budget: Figures;
  budgetSet: boolean;
  through: string;
  minThrough: string;
  maxThrough: string;
  editable: boolean;
}) {
  const sections = useMemo(() => sectionsFor(tracksSprinters), [tracksSprinters]);
  const formats = useMemo(
    () => new Map(sections.flatMap((s) => s.lines.map((l) => [l.field, l.format] as const))),
    [sections],
  );

  const [through, setThrough] = useState(initialThrough);
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      sections.flatMap((s) => s.lines.map((l) => [l.field, inputFigure(figures[l.field], l.format)])),
    ),
  );

  // What the boxes say now, as numbers.
  const current: Figures = editable
    ? ({
        ...figures,
        ...Object.fromEntries(
          Object.entries(typed).map(([f, raw]) => [f, parseFigure(raw, formats.get(f as Field) ?? "count")]),
        ),
      } as Figures)
    : figures;

  const validThrough = /^\d{4}-\d{2}-\d{2}$/.test(through) && through >= minThrough && through <= maxThrough;
  const project = projector(month, validThrough ? through : initialThrough);
  const mtd = totals(current, tracksSprinters);
  const paced = totals(current, tracksSprinters, project);
  const planned = totals(budget, tracksSprinters);
  const b = (n: number) => (budgetSet || n ? n : 0);

  const vsLine = (pace: number, target: number) => {
    const d = versusBudget(MONEY, pace, target);
    if (!d) return "No budget set";
    const joiner = d.text.endsWith("ahead") ? " of" : d.text === "on budget" ? " at" : "";
    return `${d.tone === "neutral" ? "" : d.up ? "▲ " : "▼ "}${d.text}${joiner} ${formatCurrency(target)}`;
  };
  const tone = (pace: number, target: number) => versusBudget(MONEY, pace, target)?.tone;

  const body = (
    <>
      <SummaryCards
        cards={[
          { label: "Variable gross · pacing", value: formatCurrency(paced.variable), line: vsLine(paced.variable, planned.variable), tone: tone(paced.variable, planned.variable) },
          { label: "Fixed gross · pacing", value: formatCurrency(paced.fixed), line: vsLine(paced.fixed, planned.fixed), tone: tone(paced.fixed, planned.fixed) },
          { label: "Dealership profit · pacing", value: formatCurrency(paced.profit), line: vsLine(paced.profit, planned.profit), dark: true },
        ]}
      />

      {sections.map((section) => (
        <div key={section.title} className="contents">
          <SectionCard title={section.title} headers={["Metric", "Month to date", "Budget", "Pacing"]}>
            <tbody>
              {section.lines.map((line) => {
                const value = current[line.field];
                return (
                  <tr key={line.field} className={ROW}>
                    <th scope="row" className={HEAD_CELL}>{line.label}</th>
                    <td className={CELL}>
                      {editable ? (
                        <input
                          name={line.field}
                          inputMode="decimal"
                          autoComplete="off"
                          value={typed[line.field] ?? ""}
                          onChange={(e) => setTyped((t) => ({ ...t, [line.field]: e.target.value }))}
                          aria-label={`${line.label}, month to date`}
                          className={INPUT}
                        />
                      ) : (
                        <span className={FIGURE}>{formatFigure(value, line.format)}</span>
                      )}
                    </td>
                    <td className={CELL}>
                      <span className={FIGURE}>
                        {budgetSet || budget[line.field] ? formatFigure(budget[line.field], line.format) : "—"}
                      </span>
                    </td>
                    <PaceCell line={line} value={value} pace={paceFor(line, value, project)} budget={b(budget[line.field])} />
                  </tr>
                );
              })}
            </tbody>
            {section.total ? (
              <tfoot>
                <tr className={FOOT_ROW}>
                  <th scope="row" className={HEAD_CELL + " font-bold"}>
                    {section.total === "variable" ? "Total Variable Gross Profit" : "Total Fixed Gross Profit"}
                  </th>
                  <td className={CELL}><span className={FIGURE}>{formatCurrency(mtd[section.total])}</span></td>
                  <td className={CELL}><span className={FIGURE}>{formatCurrency(planned[section.total])}</span></td>
                  <td className={CELL}>
                    <div className={FIGURE}>{formatCurrency(paced[section.total])}</div>
                    <Delta delta={versusBudget(MONEY, paced[section.total], planned[section.total])} />
                  </td>
                </tr>
              </tfoot>
            ) : null}
          </SectionCard>
          {section.title === "Expenses" ? (
            <ProfitBand
              cells={[
                "Variable + fixed gross − expenses",
                <span key="m" className={FIGURE}>{formatCurrency(mtd.profit)}</span>,
                <span key="b" className={FIGURE}>{formatCurrency(planned.profit)}</span>,
                <div key="p">
                  <div className={FIGURE}>{formatCurrency(paced.profit)}</div>
                  <ProfitDelta pace={paced.profit} target={planned.profit} />
                </div>,
              ]}
            />
          ) : null}
        </div>
      ))}
    </>
  );

  if (!editable) return <div className="flex flex-col gap-5">{body}</div>;

  return (
    <form action={saveGmWeek} className="flex flex-col gap-5">
      <input type="hidden" name="dealership_id" value={dealershipId} />
      <input type="hidden" name="month" value={month} />
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-[var(--surface)]">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Numbers through
          <input
            type="date"
            name="through_date"
            required
            min={minThrough}
            max={maxThrough}
            value={through}
            onChange={(e) => setThrough(e.target.value)}
            className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-transparent"
          />
        </label>
        <p className="flex-1 text-sm text-zinc-500">
          {validThrough ? `Day ${dayOf(through)} of ${daysInMonth}` : "Pick a day this month, up to today"}
        </p>
        <SaveButton />
      </div>
      {body}
      <div className="flex justify-end">
        <SaveButton />
      </div>
    </form>
  );
}

function ProfitDelta({ pace, target }: { pace: number; target: number }) {
  const d = versusBudget(MONEY, pace, target);
  if (!d) return null;
  return (
    <div className={`mt-0.5 text-xs font-semibold ${d.tone === "good" ? "text-emerald-300 dark:text-emerald-700" : d.tone === "bad" ? "text-red-300 dark:text-red-700" : "opacity-75"}`}>
      {d.tone === "neutral" ? null : <span aria-hidden>{d.up ? "▲ " : "▼ "}</span>}
      {d.text}
    </div>
  );
}

function SaveButton() {
  return (
    <button
      type="submit"
      className="btn-primary rounded-full px-5 py-2.5 text-sm font-semibold shadow-sm transition-colors"
    >
      Save
    </button>
  );
}
