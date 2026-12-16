import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { gmReportAccess } from "@/lib/gm-report-access";
import { formatMonth, monthStartISODate } from "@/lib/format";
import { shiftMonthStart } from "@/lib/gm-report";
import { loadBudget, loadWeeks } from "../data";
import { BudgetForm } from "../budget-form";

const monthName = (month: string) => formatMonth(month).split(" ")[0];

/**
 * The month's GM Report budget. The store's GM (or a super admin) sets it at
 * the start of the month and can come back to fix it any time that month.
 * Only for the month in progress.
 */
export default async function GmBudgetPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id: dealershipId } = await params;
  const { error } = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const access = await gmReportAccess(user, dealershipId);
  if (!access.store || !access.canView) notFound();
  if (!access.canEdit) redirect(`/dealerships/${dealershipId}/gm-report`);
  const store = access.store;

  const month = monthStartISODate();
  const lastMonth = shiftMonthStart(month, -1);
  const [budget, lastWeeks] = await Promise.all([
    loadBudget(dealershipId, month),
    loadWeeks(dealershipId, lastMonth),
  ]);
  // Last month as it finished — its latest saved week.
  const last = lastWeeks.at(-1) ?? null;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <Link
        href={`/dealerships/${dealershipId}/gm-report`}
        className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-400"
      >
        ← GM Report
      </Link>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          GM Report · {formatMonth(month)} budget
        </p>
        <h1 className="text-2xl tracking-tight">{store.name}</h1>
      </div>
      {error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          Couldn&apos;t save the budget: {error}
        </p>
      ) : null}
      <BudgetForm
        dealershipId={dealershipId}
        tracksSprinters={store.tracks_sprinters}
        budget={budget.figures}
        lastMonth={last?.figures ?? null}
        lastMonthLabel={monthName(lastMonth)}
        monthLabel={monthName(month)}
      />
    </div>
  );
}
