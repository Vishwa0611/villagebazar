/** Money helpers. All calculations are done in integer paise to avoid floating point drift. */
export const toPaise = (v: string | number | null | undefined): number => Math.round(Number(v ?? 0) * 100);
export const fromPaise = (p: number): string => (Math.round(p) / 100).toFixed(2);
/** Percentage of an amount (in paise), rounded to nearest paisa. */
export const pctOf = (paise: number, pct: string | number): number => Math.round((paise * Number(pct)) / 100);
export const inr = (v: string | number | null | undefined): string =>
  "₹" + Number(v ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
