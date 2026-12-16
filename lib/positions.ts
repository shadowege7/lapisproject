/**
 * The position whose holders may set the budget for their own store — the
 * one set as their main store. Matched by name, ignoring case and spacing, so
 * renaming the position (say, to "GM") switches this off until the name here
 * is updated too.
 */
export const BUDGET_POSITION = "General Manager";

export function isBudgetPosition(name: string | null | undefined): boolean {
  return (
    !!name &&
    name.trim().replace(/\s+/g, " ").toLowerCase() === BUDGET_POSITION.toLowerCase()
  );
}
