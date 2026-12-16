// The weekly GM Report: its lines, and the arithmetic for totals and pacing.
// Shared by the server pages and the client form (which recalculates as the GM
// types), so nothing here touches the database.
import { monthEndISODate, weekdayIndex } from "@/lib/format";
import { projectToPeriodEnd } from "@/lib/projection";

/** Every figure a week's entry holds (month to date). */
export const ENTRY_FIELDS = [
  "new_sold",
  "new_pvr",
  "new_fi_pvr",
  "used_sold",
  "used_pvr",
  "used_fi_pvr",
  "sprinter_sold",
  "sprinter_pvr",
  "sprinter_fi_pvr",
  "service_hours",
  "cp_hours_per_ro",
  "service_gross",
  "parts_gross",
  "expenses",
  "sales_appts_set",
  "sales_appts_shown",
  "service_appts",
  "service_appts_shown",
  "new_inventory",
  "new_over_180",
  "used_inventory",
  "used_over_60",
] as const;

export type Field = (typeof ENTRY_FIELDS)[number];
export type Figures = Record<Field, number>;

/**
 * The budget has the same lines. Units sold live in store_budgets (so the
 * dashboard and the report share one number); the rest in gm_report_budgets.
 */
export const UNIT_BUDGET_COLUMN = {
  new_sold: "new_units",
  used_sold: "used_units",
  sprinter_sold: "sprinter_units",
} as const satisfies Partial<Record<Field, string>>;

export const GM_BUDGET_FIELDS = ENTRY_FIELDS.filter(
  (f) => !(f in UNIT_BUDGET_COLUMN),
) as Exclude<Field, keyof typeof UNIT_BUDGET_COLUMN>[];

/**
 * How a line paces:
 *  - total:     a running total, projected to month end the way the
 *               dashboard projects units (counts, gross, hours, expenses)
 *  - average:   a per-vehicle or per-RO figure, shown as it stands
 *  - inventory: a count on hand today, compared with budget
 */
export type Kind = "total" | "average" | "inventory";
export type Format = "count" | "money" | "hours" | "ratio";

export interface Line {
  field: Field;
  label: string;
  kind: Kind;
  format: Format;
  /** Lower is the good direction (expenses, aged inventory). */
  lowerIsBetter?: boolean;
  /** Neither direction is good or bad (total units on hand). */
  neutral?: boolean;
  /** Only for stores that report Sprinters. */
  sprinter?: boolean;
}

export interface Section {
  title: string;
  lines: Line[];
  /** The computed total row at the foot of the section. */
  total?: "variable" | "fixed";
}

export const SECTIONS: Section[] = [
  {
    title: "Vehicle Sales & Variable Gross Profit",
    total: "variable",
    lines: [
      { field: "new_sold", label: "New Vehicles Sold", kind: "total", format: "count" },
      { field: "new_pvr", label: "New Vehicle PVR", kind: "average", format: "money" },
      { field: "new_fi_pvr", label: "New F&I PVR", kind: "average", format: "money" },
      { field: "used_sold", label: "Pre-Owned Vehicles Sold", kind: "total", format: "count" },
      { field: "used_pvr", label: "Pre-Owned Vehicle PVR", kind: "average", format: "money" },
      { field: "used_fi_pvr", label: "Pre-Owned F&I PVR", kind: "average", format: "money" },
      { field: "sprinter_sold", label: "Sprinter Vehicles Sold", kind: "total", format: "count", sprinter: true },
      { field: "sprinter_pvr", label: "Sprinter Vehicle PVR", kind: "average", format: "money", sprinter: true },
      { field: "sprinter_fi_pvr", label: "Sprinter F&I PVR", kind: "average", format: "money", sprinter: true },
    ],
  },
  {
    title: "Fixed Operations",
    total: "fixed",
    lines: [
      { field: "service_hours", label: "Total Service Hours Sold", kind: "total", format: "hours" },
      { field: "cp_hours_per_ro", label: "Customer Pay Hours per RO", kind: "average", format: "ratio" },
      { field: "service_gross", label: "Service Gross Profit", kind: "total", format: "money" },
      { field: "parts_gross", label: "Parts Gross Profit", kind: "total", format: "money" },
    ],
  },
  {
    title: "Expenses",
    lines: [
      { field: "expenses", label: "Typical Monthly Expenses", kind: "total", format: "money", lowerIsBetter: true },
    ],
  },
  {
    title: "Sales & Service Pipeline",
    lines: [
      { field: "sales_appts_set", label: "Sales Appointments Set", kind: "total", format: "count" },
      { field: "sales_appts_shown", label: "Sales Appointments Shown", kind: "total", format: "count" },
      { field: "service_appts", label: "Service Appointments", kind: "total", format: "count" },
      { field: "service_appts_shown", label: "Service Appointments Shown", kind: "total", format: "count" },
    ],
  },
  {
    title: "Inventory Management",
    lines: [
      { field: "new_inventory", label: "New Vehicle Inventory – Units", kind: "inventory", format: "count", neutral: true },
      { field: "new_over_180", label: "New Vehicles Over 180 Days", kind: "inventory", format: "count", lowerIsBetter: true },
      { field: "used_inventory", label: "Pre-Owned Inventory – Units", kind: "inventory", format: "count", neutral: true },
      { field: "used_over_60", label: "Pre-Owned Vehicles Over 60 Days", kind: "inventory", format: "count", lowerIsBetter: true },
    ],
  },
];

/** The sections as a store sees them: Sprinter lines only where it reports Sprinters. */
export function sectionsFor(tracksSprinters: boolean): Section[] {
  return SECTIONS.map((s) => ({
    ...s,
    lines: s.lines.filter((l) => tracksSprinters || !l.sprinter),
  }));
}

export function emptyFigures(): Figures {
  return Object.fromEntries(ENTRY_FIELDS.map((f) => [f, 0])) as Figures;
}

/** Reads a typed figure: "$2,150" → 2150, "1.8" → 1.8. Blank or junk → 0. */
export function parseFigure(raw: string, format: Format): number {
  const cleaned = raw.replace(/[$,\s]/g, "");
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return 0;
  // Whole dollars and whole counts, like the rest of the app; hours keep one
  // decimal and hours per RO two.
  if (format === "money" || format === "count") return Math.round(value);
  if (format === "hours") return Math.round(value * 10) / 10;
  return Math.round(value * 100) / 100;
}

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export function formatFigure(value: number, format: Format): string {
  if (format === "money") return money.format(value);
  if (format === "hours") return value.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (format === "ratio") return value.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return Math.round(value).toLocaleString("en-US");
}

/** Figures as the form shows them in its boxes (no $ or commas to fight with). */
export function inputFigure(value: number, format: Format): string {
  if (format === "money" || format === "count") return String(Math.round(value));
  return String(value);
}

// ---------------------------------------------------------------------------
// Pacing
// ---------------------------------------------------------------------------

/**
 * Projects a month-to-date total to month end: the same rule as the dashboard
 * (total ÷ days elapsed × days in the month), with the numbers counted
 * through `through` — the last day the GM's figures cover.
 */
export function projector(month: string, through: string) {
  const end = monthEndISODate(month);
  return (total: number) => projectToPeriodEnd(total, month, end, through, true);
}

export function paceFor(line: Line, value: number, project: (n: number) => number): number {
  return line.kind === "total" ? project(value) : value;
}

/** Units × (front PVR + F&I PVR), summed over new, pre-owned and Sprinter. */
export function variableGross(
  f: Figures,
  tracksSprinters: boolean,
  units: (n: number) => number = (n) => n,
): number {
  const one = (sold: number, pvr: number, fi: number) => units(sold) * (pvr + fi);
  return (
    one(f.new_sold, f.new_pvr, f.new_fi_pvr) +
    one(f.used_sold, f.used_pvr, f.used_fi_pvr) +
    (tracksSprinters ? one(f.sprinter_sold, f.sprinter_pvr, f.sprinter_fi_pvr) : 0)
  );
}

export function fixedGross(f: Figures, gross: (n: number) => number = (n) => n): number {
  return gross(f.service_gross) + gross(f.parts_gross);
}

export interface Totals {
  variable: number;
  fixed: number;
  expenses: number;
  profit: number;
}

/** Month-to-date totals (identity) or paced totals (with a projector). */
export function totals(
  f: Figures,
  tracksSprinters: boolean,
  project: (n: number) => number = (n) => n,
): Totals {
  const variable = variableGross(f, tracksSprinters, project);
  const fixed = fixedGross(f, project);
  const expenses = project(f.expenses);
  return { variable, fixed, expenses, profit: variable + fixed - expenses };
}

export type Tone = "good" | "bad" | "neutral";

/**
 * How a paced (or current) figure compares with its budget, in words:
 * "5 ahead", "$70 under", "4 over". Null when there is no budget to compare.
 */
export function versusBudget(
  line: Pick<Line, "kind" | "format" | "lowerIsBetter" | "neutral">,
  pace: number,
  budget: number,
): { text: string; tone: Tone; up: boolean } | null {
  if (!budget) return null;
  const raw = pace - budget;
  const diff =
    line.format === "count" ? Math.round(pace) - Math.round(budget) : raw;
  const shown = formatFigure(Math.abs(diff), line.format);
  const up = diff > 0;
  if (Math.abs(diff) < 0.005 || shown === "0" || shown === "$0") {
    return { text: "on budget", tone: "neutral", up: false };
  }
  const word =
    line.kind === "total"
      ? line.lowerIsBetter
        ? up ? "over" : "under"
        : up ? "ahead" : "behind"
      : up ? "over" : "under";
  const good = line.lowerIsBetter ? !up : up;
  return { text: `${shown} ${word}`, tone: line.neutral ? "neutral" : good ? "good" : "bad", up };
}

// ---------------------------------------------------------------------------
// Weeks
// ---------------------------------------------------------------------------

const pad2 = (n: number) => String(n).padStart(2, "0");

function shiftDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}

/**
 * The week a set of numbers belongs to: the Monday on or before `through`, but
 * never before the 1st — a month's report starts fresh, so the first week of a
 * month starts on the 1st whatever day that is.
 */
export function weekStartFor(through: string): string {
  const back = (weekdayIndex(through) + 6) % 7; // Monday = 0
  const monday = shiftDays(through, -back);
  const first = `${through.slice(0, 7)}-01`;
  return monday < first ? first : monday;
}

export function monthOf(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function shiftMonthStart(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-01`;
}

/** Day of the month of an ISO date. */
export function dayOf(iso: string): number {
  return Number(iso.slice(8, 10));
}
