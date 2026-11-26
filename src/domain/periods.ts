import { addDaysISO, addMonthsISO, compareISO, endOfMonth, financialYear, financialYearStart, minISO } from './dates';
import type { ISODate } from './types';

/**
 * The spans a dashboard chart can be read in: the last eight weeks, the
 * months of this financial year, or the last three financial years. Each span
 * ends no later than today.
 */

export type Period = 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export const PERIODS: readonly Period[] = ['WEEKLY', 'MONTHLY', 'YEARLY'];

export interface Span {
  readonly label: string;
  readonly from: ISODate;
  readonly to: ISODate;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthOf = (d: ISODate) => MONTHS[Number(d.slice(5, 7)) - 1]!;

export function spansOf(clock: ISODate, period: Period): Span[] {
  const out: Span[] = [];
  if (period === 'WEEKLY') {
    for (let k = 7; k >= 0; k -= 1) {
      const to = addDaysISO(clock, -7 * k);
      const from = addDaysISO(to, -6);
      out.push({ label: `${Number(from.slice(8, 10))} ${monthOf(from)}`, from, to });
    }
  } else if (period === 'MONTHLY') {
    for (let from = financialYearStart(clock); compareISO(from, clock) <= 0; from = addMonthsISO(from, 1)) {
      out.push({ label: monthOf(from), from, to: minISO(endOfMonth(from), clock) });
    }
  } else {
    const start = financialYearStart(clock);
    for (let k = 2; k >= 0; k -= 1) {
      const from = addMonthsISO(start, -12 * k);
      out.push({ label: financialYear(from), from, to: minISO(addDaysISO(addMonthsISO(from, 12), -1), clock) });
    }
  }
  return out;
}

export const inSpan = (date: ISODate, span: Span) => compareISO(date, span.from) >= 0 && compareISO(date, span.to) <= 0;

/** One value per span for each named measure, for every period. */
export type ByPeriod<K extends string> = Record<Period, ReadonlyArray<{ readonly label: string } & Readonly<Record<K, number>>>>;

export function byPeriod<K extends string>(clock: ISODate, measure: (span: Span) => Record<K, number>): ByPeriod<K> {
  const out = {} as Record<Period, Array<{ label: string } & Record<K, number>>>;
  for (const p of PERIODS) out[p] = spansOf(clock, p).map((s) => ({ label: s.label, ...measure(s) }));
  return out;
}
