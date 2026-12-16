"use client";

import { useMemo, useState } from "react";
import {
  formatFigure,
  inputFigure,
  parseFigure,
  sectionsFor,
  totals,
  type Field,
  type Figures,
} from "@/lib/gm-report";
import { formatCurrency } from "@/lib/format";
import { saveGmBudget } from "./actions";
import {
  CELL,
  FIGURE,
  FOOT_ROW,
  HEAD_CELL,
  INPUT,
  ProfitBand,
  ROW,
  SectionCard,
  SummaryCards,
} from "./report-table";

/**
 * The month's budget, line by line, next to what the store reported for
 * last month. Totals work themselves out as the GM types. Units sold save to
 * the store's sales budget, so the dashboard picks them up too.
 */
export function BudgetForm({
  dealershipId,
  tracksSprinters,
  budget,
  lastMonth,
  lastMonthLabel,
  monthLabel,
}: {
  dealershipId: string;
  tracksSprinters: boolean;
  budget: Figures;
  /** Last month's final (or latest) numbers; null when there are none. */
  lastMonth: Figures | null;
  lastMonthLabel: string;
  monthLabel: string;
}) {
  const sections = useMemo(() => sectionsFor(tracksSprinters), [tracksSprinters]);
  const formats = useMemo(
    () => new Map(sections.flatMap((s) => s.lines.map((l) => [l.field, l.format] as const))),
    [sections],
  );
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      sections.flatMap((s) => s.lines.map((l) => [l.field, inputFigure(budget[l.field], l.format)])),
    ),
  );

  const current = {
    ...budget,
    ...Object.fromEntries(
      Object.entries(typed).map(([f, raw]) => [f, parseFigure(raw, formats.get(f as Field) ?? "count")]),
    ),
  } as Figures;

  const planned = totals(current, tracksSprinters);
  const actual = lastMonth ? totals(lastMonth, tracksSprinters) : null;
  const lastLine = (n: number | undefined) =>
    n === undefined ? `No ${lastMonthLabel} report` : `${lastMonthLabel} actual ${formatCurrency(n)}`;
  const actualCell = (value: number | undefined, format: Parameters<typeof formatFigure>[1]) => (
    <span className={`${FIGURE} text-zinc-500`}>{value === undefined ? "—" : formatFigure(value, format)}</span>
  );

  return (
    <form action={saveGmBudget} className="flex flex-col gap-5">
      <input type="hidden" name="dealership_id" value={dealershipId} />

      <SummaryCards
        cards={[
          { label: "Variable gross · budget", value: formatCurrency(planned.variable), line: lastLine(actual?.variable) },
          { label: "Fixed gross · budget", value: formatCurrency(planned.fixed), line: lastLine(actual?.fixed) },
          { label: "Dealership profit · budget", value: formatCurrency(planned.profit), line: lastLine(actual?.profit), dark: true },
        ]}
      />

      {sections.map((section) => (
        <div key={section.title} className="contents">
          <SectionCard title={section.title} headers={["Metric", `${lastMonthLabel} actual`, `${monthLabel} budget`]}>
            <tbody>
              {section.lines.map((line) => (
                <tr key={line.field} className={ROW}>
                  <th scope="row" className={HEAD_CELL}>{line.label}</th>
                  <td className={CELL}>{actualCell(lastMonth?.[line.field], line.format)}</td>
                  <td className={CELL}>
                    <input
                      name={line.field}
                      inputMode="decimal"
                      autoComplete="off"
                      value={typed[line.field] ?? ""}
                      onChange={(e) => setTyped((t) => ({ ...t, [line.field]: e.target.value }))}
                      aria-label={`${line.label}, ${monthLabel} budget`}
                      className={INPUT}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
            {section.total ? (
              <tfoot>
                <tr className={FOOT_ROW}>
                  <th scope="row" className={HEAD_CELL + " font-bold"}>
                    {section.total === "variable" ? "Total Variable Gross Profit" : "Total Fixed Gross Profit"}
                  </th>
                  <td className={CELL}>{actualCell(actual?.[section.total], "money")}</td>
                  <td className={CELL}><span className={FIGURE}>{formatCurrency(planned[section.total])}</span></td>
                </tr>
              </tfoot>
            ) : null}
          </SectionCard>
          {section.title === "Expenses" ? (
            <ProfitBand
              cells={[
                "Variable + fixed gross − expenses",
                <span key="a" className={`${FIGURE} opacity-75`}>{actual ? formatCurrency(actual.profit) : "—"}</span>,
                <span key="b" className={FIGURE}>{formatCurrency(planned.profit)}</span>,
              ]}
            />
          ) : null}
        </div>
      ))}

      <div className="flex justify-end">
        <button type="submit" className="btn-primary rounded-full px-5 py-2.5 text-sm font-semibold shadow-sm transition-colors">
          Save budget
        </button>
      </div>
    </form>
  );
}
