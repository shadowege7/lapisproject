import {
  formatFigure,
  versusBudget,
  type Field,
  type Figures,
  type Line,
  type Section,
  type Tone,
} from "@/lib/gm-report";

/*
 * The pieces both GM Report forms draw with: a section card, its table, the
 * profitability band and the summary cards. Plain markup, no state — the
 * forms own the numbers.
 */

export const TONE: Record<Tone, string> = {
  good: "text-emerald-600 dark:text-emerald-400",
  bad: "text-red-600 dark:text-red-400",
  neutral: "text-zinc-500",
};

export const FIGURE = "font-mono font-semibold tabular-nums";

export const INPUT =
  "w-28 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-right font-mono text-sm font-semibold tabular-nums outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 dark:border-zinc-700 dark:bg-transparent";

export function Delta({
  delta,
}: {
  delta: ReturnType<typeof versusBudget>;
}) {
  if (!delta) return null;
  return (
    <div className={`mt-0.5 text-xs font-semibold ${TONE[delta.tone]}`}>
      {delta.tone === "neutral" ? null : (
        <span aria-hidden>{delta.up ? "▲ " : "▼ "}</span>
      )}
      {delta.text}
    </div>
  );
}

export function SectionCard({
  title,
  headers,
  children,
}: {
  title: string;
  headers: string[];
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-[var(--surface)]">
      <h2 className="bg-blue-200 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-zinc-900 dark:bg-blue-900 dark:text-zinc-100">
        {title}
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="bg-zinc-50 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:bg-transparent">
              {headers.map((h, i) => (
                <th
                  key={h}
                  scope="col"
                  className={`px-4 py-2 ${i === 0 ? "text-left" : "text-right"}`}
                  style={{ width: i === 0 ? `${100 - (headers.length - 1) * 20}%` : "20%" }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          {children}
        </table>
      </div>
    </section>
  );
}

export const ROW = "border-t border-zinc-100 dark:border-zinc-800";
export const CELL = "px-4 py-2.5 text-right align-middle";
export const HEAD_CELL = "px-4 py-2.5 text-left font-medium";
export const FOOT_ROW =
  "border-t border-blue-200 bg-blue-50 font-bold dark:border-zinc-700 dark:bg-zinc-800/60";

/** One line's pacing cell: the projection (or value) and how it sits against budget. */
export function PaceCell({
  line,
  value,
  pace,
  budget,
}: {
  line: Line;
  value: number;
  pace: number;
  budget: number;
}) {
  if (line.kind === "inventory") {
    const delta = versusBudget(line, value, budget);
    return (
      <td className={CELL}>
        {delta ? (
          <>
            <div className={`${FIGURE} ${delta.tone === "neutral" ? "" : TONE[delta.tone]}`}>
              {delta.text}
            </div>
            <div className="mt-0.5 text-xs text-zinc-500">vs budget, today</div>
          </>
        ) : (
          <div className={`${FIGURE} text-zinc-400`}>—</div>
        )}
      </td>
    );
  }
  // A projection is an estimate: projected hours read as whole hours.
  const shown = line.kind === "total" && line.format === "hours" ? { ...line, format: "count" as const } : line;
  return (
    <td className={CELL}>
      <div className={FIGURE}>{formatFigure(pace, shown.format)}</div>
      <Delta delta={versusBudget(shown, pace, budget)} />
    </td>
  );
}

export function SummaryCards({
  cards,
}: {
  cards: { label: string; value: string; line: React.ReactNode; tone?: Tone; dark?: boolean }[];
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {cards.map((c) => (
        <div
          key={c.label}
          className={
            c.dark
              ? "rounded-xl bg-[var(--obsidian)] p-4 text-[var(--marble)] dark:bg-[var(--marble)] dark:text-[var(--obsidian)]"
              : "rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-[var(--surface)]"
          }
        >
          <p className={`text-xs font-semibold uppercase tracking-wide ${c.dark ? "opacity-75" : "text-zinc-500"}`}>
            {c.label}
          </p>
          <p className={`mt-1 text-2xl ${FIGURE}`}>{c.value}</p>
          <p className={`mt-0.5 text-sm font-semibold ${c.dark ? "" : c.tone ? TONE[c.tone] : "text-zinc-500"}`}>
            {c.line}
          </p>
        </div>
      ))}
    </div>
  );
}

/** Overall Dealership Profitability: a dark band after Expenses. */
export function ProfitBand({ cells }: { cells: React.ReactNode[] }) {
  return (
    <section className="overflow-hidden rounded-xl bg-[var(--obsidian)] text-[var(--marble)] dark:border dark:border-zinc-700">
      <h2 className="border-b border-white/10 px-4 py-2.5 text-xs font-bold uppercase tracking-wider opacity-80">
        Overall Dealership Profitability
      </h2>
      <div className="overflow-x-auto">
        <div
          className="grid min-w-[560px] items-center gap-x-0 px-0 py-3 text-sm"
          style={{ gridTemplateColumns: `${100 - (cells.length - 1) * 20}% repeat(${cells.length - 1}, 20%)` }}
        >
          {cells.map((cell, i) => (
            <div key={i} className={`px-4 ${i === 0 ? "text-left opacity-80" : "text-right"}`}>
              {cell}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export type { Field, Figures, Section };
