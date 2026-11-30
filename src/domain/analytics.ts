import { addMonthsISO, compareISO, daysBetween, financialYearStart, startOfMonth } from './dates';
import { directLending, federationHome, punctuality } from './federation';
import { needsFieldVisit } from './machines';
import { sum } from './money';
import { byPeriod, inSpan, type ByPeriod } from './periods';
import type { ID, ISODate, LoanPurpose, Paise, Society } from './types';
import { isFederationBook } from './types';
import { positionOf, type WorldState } from './world';

/**
 * The network at a glance, for the federation's owners: the General Manager,
 * the Assistant Registrar and the Apex Officer. Every society's loans and the
 * federation's own direct members together, this financial year. Pure: a
 * function of the world, like every other read model.
 */

export type Health = 'GOOD' | 'WATCH' | 'RISK';

export interface MonthFlow {
  readonly month: ISODate;
  /** Paid out to members that month. */
  readonly disbursed: Paise;
  /** Received from members that month. */
  readonly collected: Paise;
  /** Instalments that fell due that month. */
  readonly due: Paise;
  /** Received against what fell due, 0 to 1; undefined when nothing fell due. */
  readonly efficiency: number | undefined;
  /** What came back up to the federation that month: societies' remittances, and its own members' payments. */
  readonly fromSocieties: Paise;
  readonly fromDirect: Paise;
}

export interface AgeingBucket {
  readonly label: string;
  readonly loans: number;
  readonly principal: Paise;
}

export interface LeagueRow {
  readonly society: Society;
  readonly outstanding: Paise;
  /** Sanctioned against the credit limit, 0 to 1. */
  readonly limitUsed: number;
  /** Members' principal past grace, as a share of what they owe, 0 to 1. */
  readonly atRisk: number;
  /** Repayments to the federation made in full on the day, 0 to 1; undefined before the first. */
  readonly onTime: number | undefined;
  readonly borrowers: number;
  readonly health: Health;
}

export type CameBackKey =
  | 'fromSocieties'
  | 'fromDirect'
  | 'societiesPrincipal'
  | 'societiesInterest'
  | 'directPrincipal'
  | 'directInterest';

export interface NetworkAnalytics {
  readonly asOf: ISODate;
  readonly yearFrom: ISODate;
  readonly headline: {
    /** Principal every member still owes, to their society or to the federation. */
    readonly outstanding: Paise;
    readonly disbursedYear: Paise;
    readonly collectedYear: Paise;
    /** Principal past grace as a share of all principal owed, 0 to 1. */
    readonly atRisk: number;
    readonly activeLoans: number;
    readonly borrowers: number;
  };
  readonly months: readonly MonthFlow[];
  /**
   * What came back up to the federation, by week, month or year: in all, and
   * split into principal and interest, from the societies and from its own
   * members. The last yearly span is this financial year.
   */
  readonly cameBack: ByPeriod<CameBackKey>;
  /** Repayments by societies to the federation this year, paid in full on the day. */
  readonly remittancesOnTime: { readonly onTime: number; readonly total: number };
  readonly byLender: { readonly societies: Paise; readonly direct: Paise };
  readonly byPurpose: ReadonlyArray<{ readonly purpose: LoanPurpose; readonly outstanding: Paise; readonly loans: number }>;
  readonly ageing: readonly AgeingBucket[];
  readonly funnel: {
    readonly applied: number;
    readonly visited: number;
    readonly approved: number;
    readonly paidOut: number;
    readonly rejected: number;
    /** Average days from applying to a decision, and from approval to payout. */
    readonly daysToDecide: number | undefined;
    readonly daysToPay: number | undefined;
  };
  readonly league: readonly LeagueRow[];
  readonly income: {
    /** Interest societies paid the federation this year. */
    readonly fromSocieties: Paise;
    /** Interest the federation's own members paid it this year. */
    readonly fromDirect: Paise;
  };
  readonly funds: { readonly setAside: Paise; readonly lent: Paise; readonly free: Paise } | undefined;
}

const AGE_STEPS: ReadonlyArray<{ label: string; max: number }> = [
  { label: 'Current', max: 0 },
  { label: '1 to 30 days', max: 30 },
  { label: '31 to 60 days', max: 60 },
  { label: '61 to 90 days', max: 90 },
  { label: 'Over 90 days', max: Number.POSITIVE_INFINITY },
];

const average = (xs: readonly number[]): number | undefined => (xs.length ? sum(xs) / xs.length : undefined);

function healthOf(atRisk: number, onTime: number | undefined): Health {
  if (atRisk >= 0.15 || (onTime !== undefined && onTime < 0.75)) return 'RISK';
  if (atRisk >= 0.05 || (onTime !== undefined && onTime < 0.9)) return 'WATCH';
  return 'GOOD';
}

export function networkAnalytics(state: WorldState): NetworkAnalytics {
  const yearFrom = financialYearStart(state.clock);
  const inYear = (d: ISODate) => compareISO(d, yearFrom) >= 0 && compareISO(d, state.clock) <= 0;
  const grace = state.policy.graceDays;
  const book = state.societies.find((s) => isFederationBook(s));
  const loans = Object.values(state.loans);
  const active = loans.filter((l) => l.loan.status === 'ACTIVE');
  const positions = new Map(active.map((l) => [l.loan.id, positionOf(state, l.loan.id)]));
  const owed = (ids: readonly ID[]) => sum(ids.map((id) => positions.get(id)?.principalOutstanding ?? 0));
  const outstanding = owed([...positions.keys()]);
  const late = active.filter((l) => positions.get(l.loan.id)!.daysPastDue > grace);

  // Money out and money in, month by month through the year.
  const months: MonthFlow[] = [];
  for (let month = yearFrom; compareISO(month, state.clock) <= 0; month = addMonthsISO(month, 1)) {
    const inMonth = (d: ISODate) => startOfMonth(d) === month && compareISO(d, state.clock) <= 0;
    const disbursed = sum(loans.filter((l) => inMonth(l.loan.disbursedOn)).map((l) => l.loan.principal));
    const collected = sum(loans.flatMap((l) => l.receipts.filter((r) => inMonth(r.receivedOn)).map((r) => r.amount)));
    const due = sum(loans.flatMap((l) => l.originalSchedule.filter((r) => inMonth(r.dueOn)).map((r) => r.instalment)));
    const fromSocieties = sum(
      Object.values(state.tranches).flatMap((t) => t.remittances.filter((r) => inMonth(r.paidOn)).map((r) => r.interestPaid + r.principalPaid)),
    );
    const fromDirect = sum(
      loans.filter((l) => l.loan.societyId === book?.id).flatMap((l) => l.receipts.filter((r) => inMonth(r.receivedOn)).map((r) => r.amount)),
    );
    months.push({ month, disbursed, collected, due, efficiency: due > 0 ? Math.min(1, collected / due) : undefined, fromSocieties, fromDirect });
  }

  const remittances = Object.values(state.tranches)
    .flatMap((t) => t.remittances)
    .filter((r) => inYear(r.paidOn));

  const byPurpose = new Map<LoanPurpose, { outstanding: Paise; loans: number }>();
  for (const l of active) {
    const purpose = state.applications.find((a) => a.id === l.loan.applicationId)?.purpose;
    if (!purpose) continue;
    const row = byPurpose.get(purpose) ?? { outstanding: 0, loans: 0 };
    byPurpose.set(purpose, { outstanding: row.outstanding + positions.get(l.loan.id)!.principalOutstanding, loans: row.loans + 1 });
  }

  const ageing = AGE_STEPS.map((step, i) => {
    const min = i === 0 ? 0 : AGE_STEPS[i - 1]!.max + 1;
    const inStep = active.filter((l) => {
      const dpd = positions.get(l.loan.id)!.daysPastDue;
      return i === 0 ? dpd <= 0 : dpd >= min && dpd <= step.max;
    });
    return { label: step.label, loans: inStep.length, principal: owed(inStep.map((l) => l.loan.id)) };
  });

  // From applying to being paid out, for this year's applications.
  const apps = state.applications.filter((a) => inYear(a.appliedOn));
  const decided = apps.filter((a) => a.decision);
  const paid = apps
    .map((a) => ({ a, loan: loans.find((l) => l.loan.applicationId === a.id)?.loan }))
    .filter((x) => x.loan);

  const home = federationHome(state);
  const league: LeagueRow[] = home.societies.map((row) => {
    const owedBy = row.track.atRisk;
    const atRisk = owedBy.share;
    const made = row.punctuality.length;
    const onTime = made ? row.punctuality.filter((p) => p === 'ON_TIME').length / made : undefined;
    return {
      society: row.society,
      outstanding: row.outstanding,
      limitUsed: row.society.creditLimit > 0 ? row.sanctioned / row.society.creditLimit : 0,
      atRisk,
      onTime,
      borrowers: row.borrowing,
      health: healthOf(atRisk, onTime),
    };
  });

  const direct = directLending(state);
  const directIds = active.filter((l) => l.loan.societyId === book?.id).map((l) => l.loan.id);

  return {
    asOf: state.clock,
    yearFrom,
    headline: {
      outstanding,
      disbursedYear: sum(loans.filter((l) => inYear(l.loan.disbursedOn)).map((l) => l.loan.principal)),
      collectedYear: sum(loans.flatMap((l) => l.receipts.filter((r) => inYear(r.receivedOn)).map((r) => r.amount))),
      atRisk: outstanding > 0 ? owed(late.map((l) => l.loan.id)) / outstanding : 0,
      activeLoans: active.length,
      borrowers: new Set(active.map((l) => l.loan.memberId)).size,
    },
    months,
    cameBack: byPeriod(state.clock, (span) => {
      const remitted = Object.values(state.tranches).flatMap((t) => t.remittances.filter((r) => inSpan(r.paidOn, span)));
      const received = loans.filter((l) => l.loan.societyId === book?.id).flatMap((l) => l.receipts.filter((r) => inSpan(r.receivedOn, span)));
      return {
        fromSocieties: sum(remitted.map((r) => r.interestPaid + r.principalPaid)),
        fromDirect: sum(received.map((r) => r.amount)),
        societiesPrincipal: sum(remitted.map((r) => r.principalPaid)),
        societiesInterest: sum(remitted.map((r) => r.interestPaid)),
        directPrincipal: sum(received.map((r) => r.allocation.overduePrincipal + r.allocation.currentPrincipal + r.allocation.prepaidPrincipal)),
        directInterest: sum(received.map((r) => r.allocation.overdueInterest + r.allocation.currentInterest)),
      };
    }),
    remittancesOnTime: { onTime: remittances.filter((r) => punctuality(r) === 'ON_TIME').length, total: remittances.length },
    byLender: { societies: outstanding - owed(directIds), direct: owed(directIds) },
    byPurpose: [...byPurpose].map(([purpose, v]) => ({ purpose, ...v })).sort((a, b) => b.outstanding - a.outstanding),
    ageing,
    funnel: {
      applied: apps.length,
      visited: apps.filter((a) => a.fieldVisit || (!needsFieldVisit(a.purpose, state.policy) && a.status !== 'SUBMITTED')).length,
      approved: apps.filter((a) => a.decision?.outcome === 'APPROVED').length,
      paidOut: paid.length,
      rejected: apps.filter((a) => a.decision?.outcome === 'REJECTED').length,
      daysToDecide: average(decided.map((a) => Math.max(0, daysBetween(a.appliedOn, a.decision!.on)))),
      daysToPay: average(paid.filter((x) => x.a.decision).map((x) => Math.max(0, daysBetween(x.a.decision!.on, x.loan!.disbursedOn)))),
    },
    league,
    income: { fromSocieties: home.totals.interestYear, fromDirect: direct?.interestYear ?? 0 },
    funds: direct ? { setAside: direct.available + direct.outstanding, lent: direct.outstanding, free: direct.available } : undefined,
  };
}
