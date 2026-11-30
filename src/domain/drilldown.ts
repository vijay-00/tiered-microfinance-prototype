import { compareISO, financialYearStart } from './dates';
import { directLending, federationHome } from './federation';
import { needsFieldVisit } from './machines';
import { formatPaise, sum } from './money';
import { ageingReport, collectionDues, type AgeingKey } from './reporting';
import type { ApplicationStatus, ID, ISODate, LoanPurpose } from './types';
import { societyShortName } from './types';
import { isFederationBook } from './types';
import { positionOf, type WorldState } from './world';

/**
 * What lies behind one bar, slice or point of a dashboard chart: the loans,
 * payments or applications that make it up. Clicking any chart opens this.
 * Pure, like every other read model.
 */

export type DrillQuery =
  /** Money paid out to members and collected from them, network-wide, in a span. */
  | { readonly kind: 'FLOW'; readonly from: ISODate; readonly to: ISODate; readonly label: string }
  /**
   * What came back up to the federation in a span: remittances and its own
   * members' payments; in all, or only the principal or the interest in them,
   * and from both or only one route.
   */
  | {
      readonly kind: 'CAME_BACK';
      readonly from: ISODate;
      readonly to: ISODate;
      readonly label: string;
      readonly part?: 'PRINCIPAL' | 'INTEREST';
      readonly via?: 'SOCIETY' | 'FEDERATION';
    }
  /** Loans paid out to members in a span, network-wide. */
  | { readonly kind: 'PAID_OUT'; readonly from: ISODate; readonly to: ISODate; readonly label: string }
  /** Every running loan, and what its member still owes. */
  | { readonly kind: 'OWED'; readonly label: string; readonly minDaysLate?: number }
  /** The members, by name, with what each owes; or only those borrowing. */
  | { readonly kind: 'MEMBERS'; readonly label: string; readonly borrowing?: boolean }
  /** Each society's credit limit, and how much of it is sanctioned. */
  | { readonly kind: 'LIMITS' }
  /** The funds the federation set aside to lend to its own members. */
  | { readonly kind: 'FUNDS' }
  /** One society's interest in from members and out to the federation, in a span. */
  | { readonly kind: 'INTEREST'; readonly societyId: ID; readonly from: ISODate; readonly to: ISODate; readonly label: string }
  /** Instalments that fell due in a span, and what was paid against them; network-wide, or for one society. */
  | { readonly kind: 'COLLECTION'; readonly from: ISODate; readonly to: ISODate; readonly label: string; readonly societyId?: ID }
  /** Loans owed, by who lent them. */
  | { readonly kind: 'LENDER'; readonly lender: 'SOCIETY' | 'FEDERATION' }
  /** Loans owed, of one kind. */
  | { readonly kind: 'PURPOSE'; readonly purpose: LoanPurpose; readonly label: string }
  /** Loans so many days past due, network-wide or for one society. */
  | { readonly kind: 'AGE'; readonly min: number; readonly max: number | null; readonly label: string; readonly societyId?: ID }
  /** One society's loans in an ageing bucket, exactly as its ageing report sorts them. */
  | { readonly kind: 'SOCIETY_AGE'; readonly societyId: ID; readonly bucket: AgeingKey; readonly label: string }
  /** This year's applications that reached a step. */
  | { readonly kind: 'FUNNEL'; readonly step: 'APPLIED' | 'VISITED' | 'APPROVED' | 'PAID_OUT'; readonly label: string }
  /** Sanctioned to societies, not yet drawn. */
  | { readonly kind: 'UNDRAWN' }
  /** What each society owes the federation. */
  | { readonly kind: 'SOCIETIES_OWE' };

export interface DrillRow {
  readonly cells: readonly string[];
  /** Where the row opens, if anywhere. */
  readonly href?: string;
}

export interface DrillSection {
  readonly title: string;
  readonly columns: ReadonlyArray<{ readonly label: string; readonly right?: boolean }>;
  readonly rows: readonly DrillRow[];
  readonly empty: string;
  /** The section's total, shown under the table. */
  readonly total?: string;
}

export interface Drill {
  readonly title: string;
  readonly sub: string;
  readonly figures: ReadonlyArray<{ readonly label: string; readonly value: string }>;
  readonly sections: readonly DrillSection[];
}

const STATUS: Partial<Record<ApplicationStatus, string>> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Applied',
  UNDER_APPRAISAL: 'Being appraised',
  APPROVED: 'Approved',
  REJECTED: 'Turned down',
  POOLED: 'In a batch',
  DISBURSED: 'Paid out',
};

const within = (d: ISODate | undefined, from: ISODate, to: ISODate) => !!d && compareISO(d, from) >= 0 && compareISO(d, to) <= 0;
export function drill(state: WorldState, q: DrillQuery): Drill {
  const member = (id: ID) => state.members.find((m) => m.id === id);
  const society = (id: ID) => state.societies.find((s) => s.id === id);
  const lenderOf = (societyId: ID) => {
    const s = society(societyId);
    return isFederationBook(s) ? 'The federation' : (societyShortName(s) ?? societyId);
  };
  const purposeOf = (applicationId: ID) => state.applications.find((a) => a.id === applicationId)?.purpose;
  const loans = Object.values(state.loans);
  const active = loans.filter((l) => l.loan.status === 'ACTIVE');

  /** Active loans as rows: member, lender, kind, owed, days late. */
  const loanSection = (title: string, picked: typeof active, label: (p: LoanPurpose | undefined) => string): DrillSection => {
    const rows = picked
      .map((l) => ({ l, pos: positionOf(state, l.loan.id) }))
      .sort((a, b) => b.pos.principalOutstanding - a.pos.principalOutstanding);
    return {
      title,
      columns: [{ label: 'Member' }, { label: 'Lent by' }, { label: 'Loan type' }, { label: 'Owed', right: true }, { label: 'Days late', right: true }],
      rows: rows.map(({ l, pos }) => ({
        cells: [member(l.loan.memberId)?.name ?? l.loan.memberId, lenderOf(l.loan.societyId), label(purposeOf(l.loan.applicationId)), formatPaise(pos.principalOutstanding), pos.daysPastDue > 0 ? String(pos.daysPastDue) : 'On time'],
        href: `/loans/${l.loan.id}`,
      })),
      empty: 'No loans here.',
      total: rows.length ? `${rows.length} ${rows.length === 1 ? 'loan' : 'loans'} · ${formatPaise(sum(rows.map((r) => r.pos.principalOutstanding)))} owed` : undefined,
    };
  };
  const kindLabel = (p: LoanPurpose | undefined) => (p ? p.charAt(0) + p.slice(1).toLowerCase() : '–');

  switch (q.kind) {
    case 'FLOW': {
      const out = loans.filter((l) => within(l.loan.disbursedOn, q.from, q.to));
      const receipts = loans.flatMap((l) => l.receipts.filter((r) => within(r.receivedOn, q.from, q.to)).map((r) => ({ l, r })));
      const paidOut = sum(out.map((l) => l.loan.principal));
      const collected = sum(receipts.map((x) => x.r.amount));
      return {
        title: q.label,
        sub: 'Money paid out to members, and money members paid in',
        figures: [
          { label: 'Paid out', value: formatPaise(paidOut) },
          { label: 'Collected', value: formatPaise(collected) },
          { label: 'Loans paid out', value: String(out.length) },
          { label: 'Payments received', value: String(receipts.length) },
        ],
        sections: [
          {
            title: 'Paid out',
            columns: [{ label: 'Date' }, { label: 'Member' }, { label: 'Lent by' }, { label: 'Amount', right: true }],
            rows: out
              .sort((a, b) => compareISO(a.loan.disbursedOn, b.loan.disbursedOn))
              .map((l) => ({ cells: [l.loan.disbursedOn, member(l.loan.memberId)?.name ?? '', lenderOf(l.loan.societyId), formatPaise(l.loan.principal)], href: `/loans/${l.loan.id}` })),
            empty: 'Nothing was paid out.',
          },
          {
            title: 'Collected',
            columns: [{ label: 'Date' }, { label: 'Member' }, { label: 'How' }, { label: 'Amount', right: true }],
            rows: receipts
              .sort((a, b) => compareISO(a.r.receivedOn, b.r.receivedOn))
              .map(({ l, r }) => ({ cells: [r.receivedOn, member(l.loan.memberId)?.name ?? '', r.mode === 'UPI' ? 'UPI' : r.source === 'ADVANCE' ? 'From advance' : 'Cash', formatPaise(r.amount)], href: `/loans/${l.loan.id}` })),
            empty: 'Nothing was collected.',
          },
        ],
      };
    }
    case 'CAME_BACK': {
      // The part asked for: principal, interest, or all of it.
      const ofRemittance = (r: { interestPaid: number; principalPaid: number }) =>
        q.part === 'PRINCIPAL' ? r.principalPaid : q.part === 'INTEREST' ? r.interestPaid : r.interestPaid + r.principalPaid;
      const principalOf = (a: { overduePrincipal: number; currentPrincipal: number; prepaidPrincipal: number }) => a.overduePrincipal + a.currentPrincipal + a.prepaidPrincipal;
      const interestOf = (a: { overdueInterest: number; currentInterest: number }) => a.overdueInterest + a.currentInterest;
      const ofReceipt = (r: (typeof loans)[number]['receipts'][number]) =>
        q.part === 'PRINCIPAL' ? principalOf(r.allocation) : q.part === 'INTEREST' ? interestOf(r.allocation) : r.amount;
      const remitted = Object.values(state.tranches).flatMap((t) =>
        t.remittances.filter((r) => within(r.paidOn, q.from, q.to) && ofRemittance(r) > 0).map((r) => ({ t, r })),
      );
      const book = state.societies.find((s) => isFederationBook(s));
      const direct = loans
        .filter((l) => l.loan.societyId === book?.id)
        .flatMap((l) => l.receipts.filter((r) => within(r.receivedOn, q.from, q.to) && ofReceipt(r) > 0).map((r) => ({ l, r })));
      const fromSocieties = sum(remitted.map((x) => ofRemittance(x.r)));
      const fromDirect = sum(direct.map((x) => ofReceipt(x.r)));
      const what = q.part === 'PRINCIPAL' ? 'Principal' : q.part === 'INTEREST' ? 'Interest' : 'Money';
      const societies: DrillSection = {
        title: 'Through society: remittances',
        columns: [{ label: 'Date' }, { label: 'Society' }, { label: 'Interest', right: true }, { label: 'Principal', right: true }, { label: 'Total', right: true }],
        rows: remitted
          .sort((a, b) => compareISO(a.r.paidOn!, b.r.paidOn!))
          .map(({ t, r }) => ({
            cells: [r.paidOn!, (societyShortName(society(t.tranche.societyId)) ?? ''), formatPaise(r.interestPaid), formatPaise(r.principalPaid), formatPaise(r.interestPaid + r.principalPaid)],
            href: `/tranches/${t.tranche.id}`,
          })),
        empty: 'No society repaid in this time.',
      };
      const members: DrillSection = {
        title: 'Through federation: its own members',
        columns: [{ label: 'Date' }, { label: 'Member' }, { label: 'How' }, { label: 'Interest', right: true }, { label: 'Principal', right: true }, { label: 'Paid', right: true }],
        rows: direct
          .sort((a, b) => compareISO(a.r.receivedOn, b.r.receivedOn))
          .map(({ l, r }) => ({
            cells: [r.receivedOn, member(l.loan.memberId)?.name ?? '', r.mode === 'UPI' ? 'UPI' : 'Cash', formatPaise(interestOf(r.allocation)), formatPaise(principalOf(r.allocation)), formatPaise(r.amount)],
            href: `/loans/${l.loan.id}`,
          })),
        empty: 'No federation member paid in this time.',
      };
      return {
        title: q.label,
        sub: `${what} that came back up to the federation`,
        figures: [
          { label: 'Through society', value: formatPaise(fromSocieties) },
          { label: 'Through federation', value: formatPaise(fromDirect) },
          { label: 'In all', value: formatPaise(fromSocieties + fromDirect) },
        ],
        sections: q.via === 'SOCIETY' ? [societies] : q.via === 'FEDERATION' ? [members] : [societies, members],
      };
    }
    case 'PAID_OUT': {
      const out = loans.filter((l) => within(l.loan.disbursedOn, q.from, q.to)).sort((a, b) => compareISO(a.loan.disbursedOn, b.loan.disbursedOn));
      return {
        title: q.label,
        sub: 'Loans paid out to members, by their society or by the federation',
        figures: [
          { label: 'Paid out', value: formatPaise(sum(out.map((l) => l.loan.principal))) },
          { label: 'Loans', value: String(out.length) },
          { label: 'Members', value: String(new Set(out.map((l) => l.loan.memberId)).size) },
        ],
        sections: [
          {
            title: 'Loans paid out',
            columns: [{ label: 'Date' }, { label: 'Member' }, { label: 'Lent by' }, { label: 'Loan type' }, { label: 'Amount', right: true }],
            rows: out.map((l) => ({
              cells: [l.loan.disbursedOn, member(l.loan.memberId)?.name ?? '', lenderOf(l.loan.societyId), kindLabel(purposeOf(l.loan.applicationId)), formatPaise(l.loan.principal)],
              href: `/loans/${l.loan.id}`,
            })),
            empty: 'Nothing was paid out in this time.',
          },
        ],
      };
    }
    case 'OWED': {
      const picked = active.filter((l) => q.minDaysLate === undefined || positionOf(state, l.loan.id).daysPastDue >= q.minDaysLate);
      const owed = sum(picked.map((l) => positionOf(state, l.loan.id).principalOutstanding));
      const all = sum(active.map((l) => positionOf(state, l.loan.id).principalOutstanding));
      return {
        title: q.label,
        sub: q.minDaysLate === undefined ? 'Every running loan, and the principal its member still owes' : `Loans more than ${q.minDaysLate - 1} days late, against all principal owed`,
        figures: [
          { label: 'Owed', value: formatPaise(owed) },
          { label: 'Loans', value: String(picked.length) },
          { label: 'Members', value: String(new Set(picked.map((l) => l.loan.memberId)).size) },
          ...(q.minDaysLate === undefined ? [] : [{ label: 'Of all owed', value: all > 0 ? `${((owed / all) * 100).toFixed(1)}%` : '0.0%' }]),
        ],
        sections: [loanSection('Loans', picked, kindLabel)],
      };
    }
    case 'MEMBERS': {
      const grace = state.policy.graceDays;
      const rows = state.members
        .filter((m) => m.status === 'ACTIVE')
        .map((m) => {
          const theirs = active.filter((l) => l.loan.memberId === m.id).map((l) => ({ l, pos: positionOf(state, l.loan.id) }));
          const owed = sum(theirs.map((x) => x.pos.principalOutstanding));
          const late = Math.max(0, ...theirs.map((x) => x.pos.daysPastDue));
          return { m, theirs, owed, late };
        })
        .filter((x) => !q.borrowing || x.theirs.length > 0)
        .sort((a, b) => b.owed - a.owed || a.m.name.localeCompare(b.m.name));
      const borrowing = rows.filter((x) => x.theirs.length > 0);
      return {
        title: q.label,
        sub: q.borrowing ? 'The members with a loan running, and what each owes' : 'Every member on the register, and what each owes',
        figures: [
          { label: 'Members', value: String(rows.length) },
          { label: 'Borrowing', value: String(borrowing.length) },
          { label: 'Owed', value: formatPaise(sum(rows.map((x) => x.owed))) },
          { label: 'Share capital', value: formatPaise(sum(rows.map((x) => x.m.shareCapital))) },
        ],
        sections: [
          {
            title: 'Members',
            columns: [{ label: 'Member' }, { label: 'Number' }, { label: 'Village' }, { label: 'Society' }, { label: 'Owed', right: true }, { label: 'Standing' }],
            rows: rows.map(({ m, theirs, owed, late }) => ({
              cells: [
                m.name,
                m.membershipNo,
                m.village,
                lenderOf(m.societyId),
                theirs.length ? formatPaise(owed) : '–',
                theirs.length === 0 ? 'Not borrowing' : late > grace ? `${late} days late` : late > 0 ? `${late} days late, in grace` : 'On time',
              ],
              href: theirs[0] ? `/loans/${theirs[0].l.loan.id}` : undefined,
            })),
            empty: 'No member here yet.',
            total: rows.length ? `${rows.length} ${rows.length === 1 ? 'member' : 'members'} · ${formatPaise(sum(rows.map((x) => x.owed)))} owed` : undefined,
          },
        ],
      };
    }
    case 'LIMITS': {
      const rows = federationHome(state).societies;
      const limit = sum(rows.map((r) => r.society.creditLimit));
      const sanctioned = sum(rows.map((r) => r.sanctioned));
      const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : '0.0%');
      return {
        title: 'Credit limits',
        sub: 'What each society may borrow from the federation, and how much is sanctioned',
        figures: [
          { label: 'Credit limit', value: formatPaise(limit) },
          { label: 'Sanctioned', value: formatPaise(sanctioned) },
          { label: 'Limit used', value: pct(sanctioned, limit) },
        ],
        sections: [
          {
            title: 'Societies',
            columns: [{ label: 'Society' }, { label: 'Credit limit', right: true }, { label: 'Sanctioned', right: true }, { label: 'Used', right: true }, { label: 'Headroom', right: true }],
            rows: rows.map((r) => ({
              cells: [societyShortName(r.society), formatPaise(r.society.creditLimit), formatPaise(r.sanctioned), pct(r.sanctioned, r.society.creditLimit), formatPaise(r.headroom)],
              href: `/apex/societies/${r.society.id}`,
            })),
            empty: 'No member society yet.',
          },
        ],
      };
    }
    case 'FUNDS': {
      const funds = directLending(state);
      const picked = active.filter((l) => l.loan.societyId === funds?.book.id);
      return {
        title: 'Funds for direct lending',
        sub: 'What the federation set aside to lend to its own members, what is lent, and what is still free',
        figures: [
          { label: 'Set aside', value: formatPaise((funds?.available ?? 0) + (funds?.outstanding ?? 0)) },
          { label: 'Lent and owed', value: formatPaise(funds?.outstanding ?? 0) },
          { label: 'Still free', value: formatPaise(funds?.available ?? 0) },
        ],
        sections: [loanSection('Lent from these funds', picked, kindLabel)],
      };
    }
    case 'INTEREST': {
      const mine = loans.filter((l) => l.loan.societyId === q.societyId);
      const received = mine.flatMap((l) =>
        l.receipts
          .filter((r) => within(r.receivedOn, q.from, q.to))
          .map((r) => ({ l, r, interest: r.reconciliation.allocation.overdueInterest + r.reconciliation.allocation.currentInterest }))
          .filter((x) => x.interest > 0),
      );
      const paid = Object.values(state.tranches)
        .filter((t) => t.tranche.societyId === q.societyId)
        .flatMap((t) => t.remittances.filter((r) => within(r.paidOn, q.from, q.to) && r.interestPaid > 0).map((r) => ({ t, r })));
      const inSum = sum(received.map((x) => x.interest));
      const outSum = sum(paid.map((x) => x.r.interestPaid));
      return {
        title: q.label,
        sub: 'Interest in from members, and interest out to the federation',
        figures: [
          { label: 'From members', value: formatPaise(inSum) },
          { label: 'To the federation', value: formatPaise(outSum) },
          { label: 'Kept by the society', value: formatPaise(inSum - outSum) },
        ],
        sections: [
          {
            title: 'Interest from members',
            columns: [{ label: 'Date' }, { label: 'Member' }, { label: 'Paid', right: true }, { label: 'Of it, interest', right: true }],
            rows: received
              .sort((a, b) => compareISO(a.r.receivedOn, b.r.receivedOn))
              .map(({ l, r, interest }) => ({ cells: [r.receivedOn, member(l.loan.memberId)?.name ?? '', formatPaise(r.amount), formatPaise(interest)], href: `/loans/${l.loan.id}` })),
            empty: 'No member paid interest in this time.',
          },
          {
            title: 'Interest to the federation',
            columns: [{ label: 'Date' }, { label: 'Tranche' }, { label: 'Interest', right: true }],
            rows: paid.map(({ t, r }) => ({ cells: [r.paidOn!, t.tranche.sanctionRef, formatPaise(r.interestPaid)], href: `/tranches/${t.tranche.id}` })),
            empty: 'No interest went to the federation in this time.',
          },
        ],
      };
    }
    case 'COLLECTION': {
      const dues = state.societies
        .filter((s) => !q.societyId || s.id === q.societyId)
        .flatMap((s) => collectionDues(state, s.id, { from: q.from, to: q.to }).map((d) => ({ d, s })));
      const due = sum(dues.map((x) => x.d.instalment));
      const paid = sum(dues.map((x) => Math.min(x.d.paid, x.d.instalment)));
      return {
        title: q.label,
        sub: 'Each instalment that fell due, and what was paid against it',
        figures: [
          { label: 'Fell due', value: formatPaise(due) },
          { label: 'Paid', value: formatPaise(paid) },
          { label: 'Collected', value: due ? `${Math.round((paid / due) * 100)}%` : '–' },
          { label: 'Instalments', value: String(dues.length) },
        ],
        sections: [
          {
            title: 'Instalments',
            columns: [{ label: 'Due on' }, { label: 'Member' }, { label: 'Lent by' }, { label: 'Due', right: true }, { label: 'Paid', right: true }],
            rows: dues
              .sort((a, b) => compareISO(a.d.dueOn, b.d.dueOn))
              .map(({ d, s }) => ({ cells: [d.dueOn, d.memberName, isFederationBook(s) ? 'The federation' : societyShortName(s), formatPaise(d.instalment), formatPaise(d.paid)], href: `/loans/${d.loanId}` })),
            empty: 'Nothing fell due in this time.',
          },
        ],
      };
    }
    case 'LENDER': {
      const picked = active.filter((l) => (q.lender === 'FEDERATION') === isFederationBook(society(l.loan.societyId)));
      const title = q.lender === 'FEDERATION' ? 'Through federation' : 'Through society';
      const section = loanSection('Loans', picked, kindLabel);
      return {
        title,
        sub: q.lender === 'FEDERATION' ? 'Loans the federation made from its own funds to its own members' : 'Loans societies made to their members',
        figures: [
          { label: 'Loans', value: String(picked.length) },
          { label: 'Owed', value: formatPaise(sum(picked.map((l) => positionOf(state, l.loan.id).principalOutstanding))) },
        ],
        sections: [section],
      };
    }
    case 'PURPOSE': {
      const picked = active.filter((l) => purposeOf(l.loan.applicationId) === q.purpose);
      return {
        title: q.label,
        sub: 'Every running loan of this kind',
        figures: [
          { label: 'Loans', value: String(picked.length) },
          { label: 'Owed', value: formatPaise(sum(picked.map((l) => positionOf(state, l.loan.id).principalOutstanding))) },
          { label: 'Lent at first', value: formatPaise(sum(picked.map((l) => l.loan.principal))) },
        ],
        sections: [loanSection('Loans', picked, kindLabel)],
      };
    }
    case 'AGE': {
      const picked = active.filter((l) => {
        if (q.societyId && l.loan.societyId !== q.societyId) return false;
        const dpd = positionOf(state, l.loan.id).daysPastDue;
        return dpd >= q.min && (q.max === null || dpd <= q.max);
      });
      return {
        title: q.label,
        sub: q.societyId ? `${(societyShortName(society(q.societyId)) ?? '')}'s loans, by days past due` : 'Loans across the network, by days past due',
        figures: [
          { label: 'Loans', value: String(picked.length) },
          { label: 'Owed', value: formatPaise(sum(picked.map((l) => positionOf(state, l.loan.id).principalOutstanding))) },
        ],
        sections: [loanSection('Loans', picked, kindLabel)],
      };
    }
    case 'SOCIETY_AGE': {
      const bucket = ageingReport(state, q.societyId).buckets.find((b) => b.key === q.bucket);
      const rows = [...(bucket?.loans ?? [])].sort((a, b) => b.outstanding - a.outstanding);
      return {
        title: q.label,
        sub: `${(societyShortName(society(q.societyId)) ?? '')}'s loans in this group`,
        figures: [
          { label: 'Loans', value: String(rows.length) },
          { label: 'Owed', value: formatPaise(sum(rows.map((r) => r.outstanding))) },
          { label: 'Overdue now', value: formatPaise(sum(rows.map((r) => r.arrears))) },
        ],
        sections: [
          {
            title: 'Loans',
            columns: [{ label: 'Member' }, { label: 'Days late', right: true }, { label: 'Overdue now', right: true }, { label: 'Owed', right: true }],
            rows: rows.map((r) => ({ cells: [r.memberName, r.daysPastDue > 0 ? String(r.daysPastDue) : 'On time', formatPaise(r.arrears), formatPaise(r.outstanding)], href: `/loans/${r.loanId}` })),
            empty: 'No loans in this group.',
          },
        ],
      };
    }
    case 'FUNNEL': {
      const yearFrom = financialYearStart(state.clock);
      const apps = state.applications.filter((a) => compareISO(a.appliedOn, yearFrom) >= 0 && compareISO(a.appliedOn, state.clock) <= 0);
      const loanFor = (id: ID) => loans.find((l) => l.loan.applicationId === id);
      const picked = apps.filter((a) =>
        q.step === 'APPLIED'
          ? true
          : q.step === 'VISITED'
            ? !!a.fieldVisit || (!needsFieldVisit(a.purpose, state.policy) && a.status !== 'SUBMITTED')
            : q.step === 'APPROVED'
              ? a.decision?.outcome === 'APPROVED'
              : !!loanFor(a.id),
      );
      return {
        title: q.label,
        sub: "This year's applications that reached this step",
        figures: [
          { label: 'Applications', value: String(picked.length) },
          { label: 'Asked for', value: formatPaise(sum(picked.map((a) => a.requestedAmount))) },
        ],
        sections: [
          {
            title: 'Applications',
            columns: [{ label: 'Applied' }, { label: 'Member' }, { label: 'Lender' }, { label: 'Asked for', right: true }, { label: 'Where it is' }],
            rows: picked
              .sort((a, b) => compareISO(b.appliedOn, a.appliedOn))
              .map((a) => ({ cells: [a.appliedOn, member(a.memberId)?.name ?? '', lenderOf(a.societyId), formatPaise(a.requestedAmount), STATUS[a.status] ?? a.status], href: `/applications/${a.id}` })),
            empty: 'No application reached this step.',
          },
        ],
      };
    }
    case 'UNDRAWN': {
      const open = Object.values(state.tranches)
        .map((t) => ({ t, undrawn: t.tranche.sanctionedAmount - sum(t.tranche.drawdowns.map((d) => d.amount)) }))
        .filter((x) => x.undrawn > 0 && x.t.tranche.status !== 'CLOSED');
      return {
        title: 'Sanctioned, not drawn',
        sub: 'Funds the federation has promised societies that they have not yet drawn',
        figures: [
          { label: 'Not drawn', value: formatPaise(sum(open.map((x) => x.undrawn))) },
          { label: 'Tranches', value: String(open.length) },
        ],
        sections: [
          {
            title: 'Tranches',
            columns: [{ label: 'Sanction' }, { label: 'Society' }, { label: 'Sanctioned', right: true }, { label: 'Not drawn', right: true }],
            rows: open.map(({ t, undrawn }) => ({ cells: [t.tranche.sanctionRef, (societyShortName(society(t.tranche.societyId)) ?? ''), formatPaise(t.tranche.sanctionedAmount), formatPaise(undrawn)], href: `/tranches/${t.tranche.id}` })),
            empty: 'Every sanction has been drawn.',
          },
        ],
      };
    }
    case 'SOCIETIES_OWE': {
      const rows = federationHome(state).societies.filter((r) => r.outstanding > 0 || r.sanctioned > 0);
      return {
        title: 'With the societies',
        sub: 'What each society owes the federation',
        figures: [
          { label: 'Owed in all', value: formatPaise(sum(rows.map((r) => r.outstanding))) },
          { label: 'Societies', value: String(rows.length) },
        ],
        sections: [
          {
            title: 'Societies',
            columns: [{ label: 'Society' }, { label: 'Members borrowing', right: true }, { label: 'Drawn', right: true }, { label: 'Owes', right: true }],
            rows: rows.map((r) => ({ cells: [societyShortName(r.society), String(r.borrowing), formatPaise(r.drawn), formatPaise(r.outstanding)], href: '/apex/societies' })),
            empty: 'No society owes the federation anything.',
          },
        ],
      };
    }
  }
}
